// Vista 3D low-poly del archipiélago (Three.js).

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Hex, HEX_DIRS, hexKey, hexToWorld, hexesInRange, worldToHex } from '../shared/hex';
import { GameMap, PortKind, Terrain, Tile, isSeenBy } from '../shared/mapgen';
import { Rng } from '../shared/rng';
import { Board } from '../shared/board';
import { GameState } from '../shared/game';
import { UnitKind, hpOf, isShielded, isVertex, maxHp } from '../shared/army';

const TERRAIN_COLOR: Record<Terrain, string> = {
  bosque: '#3f7d3a',
  pradera: '#8cc152',
  campos: '#e2c046',
  colinas: '#c4693f',
  montanas: '#8a8f99',
  minas: '#4d6b5f',
  paramo: '#cdb98a',
  mar: '#2f7fb5',
};

const TERRAIN_HEIGHT: Record<Terrain, number> = {
  bosque: 0.14, pradera: 0.12, campos: 0.1, colinas: 0.2, montanas: 0.28, minas: 0.24, paramo: 0.08, mar: 0,
};

export const PORT_COLOR: Record<PortKind, string> = {
  madera: '#3f7d3a', lana: '#8cc152', trigo: '#e2c046', arcilla: '#c4693f',
  hierro: '#8a8f99', esmeralda: '#25c48a', generico: '#f2efe6',
};

const BASE_Y = 0.1; // altura del borde de arena

const mat = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.85, ...extra });

const MATS = {
  sand: mat('#e9d6a0'),
  shallow: mat('#6fd0c4', { roughness: 0.6 }),
  trunk: mat('#6b4a2b'),
  pine: mat('#2f6b34'),
  pineLight: mat('#3d8a3f'),
  rock: mat('#7d828c'),
  rockDark: mat('#5f646d'),
  snow: mat('#f4f6f8'),
  clay: mat('#b5562f'),
  wheat: mat('#f0cf55'),
  wool: mat('#fbfbf5'),
  sheepHead: mat('#2b2b2b'),
  crystal: mat('#2fe0a0', { emissive: '#0f8a5f', emissiveIntensity: 0.6, roughness: 0.25, metalness: 0.1 }),
  dead: mat('#8c7a5b'),
  wood: mat('#8b5e34'),
  fog: mat('#6f878d', { roughness: 1 }),
  fogPuff: mat('#a9bcc0', { roughness: 1 }),
  tokenSide: mat('#d8c9a3'),
  highlight: new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9 }),
};

const GEO = {
  hexTop: new THREE.CylinderGeometry(0.92, 0.95, 1, 6),
  hexSand: new THREE.CylinderGeometry(1.0, 1.02, 0.5, 6),
  hexShallow: new THREE.CylinderGeometry(1.0, 1.0, 0.1, 6),
  cone: new THREE.ConeGeometry(1, 1, 6),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 6),
  ico: new THREE.IcosahedronGeometry(1, 0),
  box: new THREE.BoxGeometry(1, 1, 1),
  octa: new THREE.OctahedronGeometry(1, 0),
  fog: new THREE.CylinderGeometry(1.0, 1.0, 1.1, 6),
};

export interface HoverInfo {
  tile: Tile;
  screen: { x: number; y: number };
}

export class MapView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;

  private map: GameMap | null = null;
  private world = new THREE.Group();
  private tileGroups = new Map<string, THREE.Group>();
  private portGroups: { group: THREE.Group; key: string }[] = [];
  private fogGroup = new THREE.Group();
  private ocean!: THREE.Mesh;
  private oceanBase!: Float32Array;
  private highlight: THREE.LineLoop;
  private sun!: THREE.DirectionalLight;
  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BASE_Y);
  private fogPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.6);
  private pointer = new THREE.Vector2();
  private tokenCache = new Map<number, THREE.Texture>();
  private clock = new THREE.Clock();
  /** Piezas ya vistas (las nuevas aparecen con un rebote). */
  private seenPieces: Set<string> | null = null;
  private pops = new Map<string, { obj: THREE.Object3D; base: THREE.Vector3; start: number }>();
  private showAll = false;
  /** Jugador desde cuya perspectiva se dibuja la niebla. */
  private viewer = 0;

  private piecesGroup = new THREE.Group();
  private targetsGroup = new THREE.Group();
  private board: Board | null = null;
  private lastState: GameState | null = null;
  private targetMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.75, depthWrite: false });
  private targetDiscMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.22, depthWrite: false });
  private targetRingMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, depthWrite: false, depthTest: false });
  private pickedDiscMat = new THREE.MeshBasicMaterial({ color: '#ffd34a', transparent: true, opacity: 0.5, depthWrite: false });
  private pickedRingMat = new THREE.MeshBasicMaterial({ color: '#ffd34a', transparent: true, opacity: 1, depthWrite: false, depthTest: false });

  onHover: (info: HoverInfo | null) => void = () => {};
  onClickTile: (tile: Tile) => void = () => {};
  onClickTarget: (id: string) => void = () => {};

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color('#123a44');
    this.scene.fog = new THREE.Fog('#123a44', 45, 110);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 300);
    this.camera.position.set(0, 26, 22);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = 1.25;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 70;
    this.controls.screenSpacePanning = false;

    this.setupLights();
    this.scene.add(this.world);
    this.scene.add(this.fogGroup);
    this.scene.add(this.piecesGroup);
    this.scene.add(this.targetsGroup);

    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 6;
      pts.push(new THREE.Vector3(Math.cos(a) * 0.97, 0, Math.sin(a) * 0.97));
    }
    this.highlight = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), MATS.highlight);
    this.highlight.visible = false;
    this.scene.add(this.highlight);

    this.bindInput();
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    this.renderer.setAnimationLoop(() => this.tick());
  }

  // ── Construcción de escena ───────────────────────────────────────────────

  private setupLights() {
    this.scene.add(new THREE.HemisphereLight('#dff1ff', '#4a6b3a', 1.1));
    this.sun = new THREE.DirectionalLight('#fff3dc', 2.2);
    this.sun.position.set(-18, 30, 12);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun);
  }

  setMap(map: GameMap, board: Board) {
    this.map = map;
    this.board = board;
    this.lastState = null;
    this.seenPieces = null;
    this.pops.clear();
    this.piecesGroup.clear();
    this.targetsGroup.clear();
    this.world.clear();
    this.tileGroups.clear();
    this.portGroups = [];

    const extent = (map.radius + 2) * 2;

    // Lecho marino profundo + océano animado
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), mat('#0f4a52'));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.2;
    this.world.add(floor);

    const oceanGeo = new THREE.PlaneGeometry(extent * 2.2, extent * 2.2, 90, 90);
    oceanGeo.rotateX(-Math.PI / 2);
    this.oceanBase = Float32Array.from(oceanGeo.attributes.position.array as Float32Array);
    this.ocean = new THREE.Mesh(
      oceanGeo,
      new THREE.MeshStandardMaterial({
        color: '#1f9aa3', flatShading: true, transparent: true, opacity: 0.8, roughness: 0.25, metalness: 0.05,
      }),
    );
    this.ocean.receiveShadow = true;
    this.world.add(this.ocean);

    // Sombras ajustadas al tamaño del mapa
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -extent;
    sc.right = sc.top = extent;
    sc.updateProjectionMatrix();

    const landKeys = new Set(Object.values(map.tiles).filter((t) => t.terrain !== 'mar').map(hexKey));

    for (const [key, tile] of Object.entries(map.tiles)) {
      if (tile.terrain === 'mar') {
        // Aguas someras junto a la costa
        const nearLand = hexesInRange(tile, 1).some((h) => landKeys.has(hexKey(h)));
        if (nearLand) {
          const g = new THREE.Group();
          const m = new THREE.Mesh(GEO.hexShallow, MATS.shallow);
          m.position.y = -0.32;
          m.receiveShadow = true;
          g.add(m);
          placeAt(g, tile);
          this.world.add(g);
          this.tileGroups.set(key, g);
        }
        continue;
      }
      const g = this.buildLandTile(tile);
      this.world.add(g);
      this.tileGroups.set(key, g);
    }

    for (const port of map.ports) {
      const g = this.buildPort(port.land, port.dir, port.kind);
      this.world.add(g);
      this.portGroups.push({ group: g, key: hexKey(port.land) });
    }

    this.refreshFog();
    this.frameCamera();
  }

  private buildLandTile(tile: Tile): THREE.Group {
    const g = new THREE.Group();
    const rng = new Rng(`deco:${tile.q},${tile.r}`);
    const h = TERRAIN_HEIGHT[tile.terrain];
    const top = BASE_Y + h;

    const sand = new THREE.Mesh(GEO.hexSand, MATS.sand);
    sand.position.y = BASE_Y - 0.25;
    sand.receiveShadow = true;
    g.add(sand);

    const ground = new THREE.Mesh(GEO.hexTop, mat(TERRAIN_COLOR[tile.terrain]));
    ground.scale.y = h;
    ground.position.y = BASE_Y + h / 2;
    ground.receiveShadow = true;
    ground.castShadow = true;
    g.add(ground);

    this.decorate(g, tile.terrain, top, rng);

    if (tile.number !== null) {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.06, 28), [
        MATS.tokenSide,
        new THREE.MeshStandardMaterial({ map: this.tokenTexture(tile.number), roughness: 0.9 }),
        MATS.tokenSide,
      ]);
      disc.position.y = top + 0.03;
      disc.rotation.y = -Math.PI / 2;
      disc.castShadow = true;
      g.add(disc);
    }

    placeAt(g, tile);
    return g;
  }

  /** Posiciones aleatorias en el anillo exterior (el centro queda libre para la ficha). */
  private scatter(rng: Rng, n: number, rMin = 0.42, rMax = 0.72) {
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rng.range(-0.35, 0.35);
      const r = rng.range(rMin, rMax);
      pts.push({ x: Math.cos(a) * r, z: Math.sin(a) * r });
    }
    return pts;
  }

  private decorate(g: THREE.Group, terrain: Terrain, top: number, rng: Rng) {
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz = sx, ry = 0) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.scale.set(sx, sy, sz);
      mesh.rotation.y = ry;
      mesh.castShadow = true;
      g.add(mesh);
      return mesh;
    };

    switch (terrain) {
      case 'bosque':
        for (const p of this.scatter(rng, rng.int(6, 8))) {
          const s = rng.range(0.75, 1.15);
          add(GEO.cyl, MATS.trunk, p.x, top + 0.05 * s, p.z, 0.03 * s, 0.1 * s);
          add(GEO.cone, rng.next() > 0.5 ? MATS.pine : MATS.pineLight, p.x, top + 0.25 * s, p.z, 0.13 * s, 0.34 * s, 0.13 * s, rng.range(0, 6));
        }
        break;
      case 'montanas':
        for (const p of this.scatter(rng, 3, 0.4, 0.58)) {
          const s = rng.range(0.85, 1.2);
          add(GEO.cone, rng.next() > 0.5 ? MATS.rock : MATS.rockDark, p.x, top + 0.24 * s, p.z, 0.3 * s, 0.48 * s, 0.3 * s, rng.range(0, 6));
          add(GEO.cone, MATS.snow, p.x, top + 0.41 * s, p.z, 0.12 * s, 0.14 * s, 0.12 * s);
        }
        break;
      case 'colinas':
        for (const p of this.scatter(rng, 3, 0.45, 0.62)) {
          add(GEO.ico, MATS.clay, p.x, top + 0.02, p.z, 0.24, 0.12, 0.2, rng.range(0, 6));
        }
        for (const p of this.scatter(rng, 3, 0.5, 0.7)) {
          add(GEO.box, MATS.clay, p.x, top + 0.04, p.z, 0.1, 0.06, 0.06, rng.range(0, 6));
        }
        break;
      case 'campos':
        for (let row = -2; row <= 2; row++) {
          for (const side of [-1, 1]) {
            const z = row * 0.13;
            const x = side * rng.range(0.45, 0.55);
            add(GEO.box, MATS.wheat, x, top + 0.04, z, 0.32, 0.08, 0.07);
          }
        }
        break;
      case 'pradera':
        for (const p of this.scatter(rng, rng.int(2, 4), 0.42, 0.65)) {
          const ry = rng.range(0, Math.PI * 2);
          const sheep = new THREE.Group();
          const body = new THREE.Mesh(GEO.ico, MATS.wool);
          body.scale.set(0.09, 0.07, 0.07);
          body.castShadow = true;
          const head = new THREE.Mesh(GEO.box, MATS.sheepHead);
          head.scale.set(0.04, 0.04, 0.04);
          head.position.set(0.09, 0.02, 0);
          sheep.add(body, head);
          sheep.position.set(p.x, top + 0.07, p.z);
          sheep.rotation.y = ry;
          g.add(sheep);
        }
        break;
      case 'minas':
        for (const p of this.scatter(rng, 4, 0.4, 0.62)) {
          const s = rng.range(0.7, 1.2);
          const c = add(GEO.octa, MATS.crystal, p.x, top + 0.13 * s, p.z, 0.07 * s, 0.18 * s, 0.07 * s, rng.range(0, 6));
          c.rotation.z = rng.range(-0.3, 0.3);
        }
        add(GEO.ico, MATS.rockDark, 0.5, top + 0.03, -0.3, 0.18, 0.1, 0.16);
        break;
      case 'paramo':
        for (const p of this.scatter(rng, 4, 0.35, 0.65)) {
          add(GEO.ico, MATS.dead, p.x, top + 0.02, p.z, rng.range(0.06, 0.12), 0.05, rng.range(0.06, 0.1), rng.range(0, 6));
        }
        break;
      default:
        break;
    }
  }

  private buildPort(land: Hex, dir: number, kind: PortKind): THREE.Group {
    const g = new THREE.Group();
    const d = hexToWorld(HEX_DIRS[dir]);
    const angle = Math.atan2(d.z, d.x);
    const base = hexToWorld(land);

    // Muelle de madera saliendo hacia el mar
    const pier = new THREE.Mesh(GEO.box, MATS.wood);
    pier.scale.set(0.55, 0.05, 0.22);
    pier.position.set(0.85, BASE_Y + 0.03, 0);
    pier.castShadow = true;
    const pole = new THREE.Mesh(GEO.cyl, MATS.wood);
    pole.scale.set(0.025, 0.5, 0.025);
    pole.position.set(1.05, BASE_Y + 0.25, 0.08);
    pole.castShadow = true;
    const inner = new THREE.Group();
    inner.add(pier, pole);
    inner.rotation.y = -angle;
    g.add(inner);

    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: portTexture(kind), depthWrite: false }));
    label.scale.set(1.5, 0.75, 1);
    const lp = new THREE.Vector3(1.05, BASE_Y + 0.95, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), -angle);
    label.position.copy(lp);
    g.add(label);

    g.position.set(base.x, 0, base.z);
    return g;
  }

  private tokenTexture(n: number): THREE.Texture {
    const cached = this.tokenCache.get(n);
    if (cached) return cached;
    // Ficha de pergamino con aro dorado (la tapa del cilindro mapea el círculo inscrito).
    const S = 256;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#b08a48';
    ctx.fillRect(0, 0, S, S);
    const grad = ctx.createRadialGradient(S * 0.42, S * 0.38, 10, S / 2, S / 2, S * 0.48);
    grad.addColorStop(0, '#fbf3df');
    grad.addColorStop(1, '#e2cda0');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S * 0.44, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#8a6a38';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(138,106,56,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S * 0.39, 0, Math.PI * 2);
    ctx.stroke();

    const red = n === 6 || n === 8;
    ctx.fillStyle = red ? '#a8261c' : '#3a2816';
    ctx.font = `bold ${red ? 112 : 100}px "Cinzel", Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(n), S / 2, S * 0.45);
    const pips = 6 - Math.abs(7 - n);
    for (let i = 0; i < pips; i++) {
      ctx.beginPath();
      ctx.arc(S / 2 + (i - (pips - 1) / 2) * 18, S * 0.76, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    this.tokenCache.set(n, tex);
    return tex;
  }

  // ── Niebla de guerra ─────────────────────────────────────────────────────

  setShowAll(v: boolean) {
    this.showAll = v;
    this.refreshFog();
  }

  setViewer(player: number) {
    this.viewer = player;
    this.refreshFog();
  }

  // ── Piezas de juego ──────────────────────────────────────────────────────

  /** Altura del terreno en un punto compartido por varios hexágonos (la más alta de tierra). */
  private groundAt(hexes: string[]): number {
    let y = 0.02;
    for (const k of hexes) {
      const t = this.map!.tiles[k];
      if (t.terrain !== 'mar') y = Math.max(y, BASE_Y + TERRAIN_HEIGHT[t.terrain]);
    }
    return y;
  }

  private pieceVisible(owner: number, hexes: string[]): boolean {
    return this.showAll || owner === this.viewer || hexes.some((k) => this.isVisible(this.map!.tiles[k]));
  }

  /** Redibuja poblados, ciudades, caminos y barcos según el estado. */
  setPieces(state: GameState) {
    this.lastState = state;
    if (!this.board || !this.map) return;
    const b = this.board;
    this.piecesGroup.clear();
    const colorOf = (owner: number) => state.players[owner].color;
    const first = this.seenPieces === null;
    const seen = new Set<string>();
    const now = this.clock.getElapsedTime();
    const track = (key: string, obj: THREE.Object3D) => {
      seen.add(key);
      const pop = this.pops.get(key);
      if (pop) {
        pop.obj = obj;
        pop.base = obj.scale.clone();
      } else if (!first && !this.seenPieces!.has(key)) {
        this.pops.set(key, { obj, base: obj.scale.clone(), start: now });
      }
      if (this.pops.has(key)) obj.scale.setScalar(0.001);
    };

    for (const [eid, owner] of Object.entries(state.roads)) {
      const e = b.edges[eid];
      if (!this.pieceVisible(owner, e.hexes)) continue;
      const m = new THREE.Mesh(GEO.box, playerMat(colorOf(owner)));
      m.scale.set(0.62, 0.07, 0.1);
      m.position.set(e.x, this.groundAt(e.hexes) + 0.035, e.z);
      m.rotation.y = -e.angle;
      m.castShadow = true;
      this.piecesGroup.add(m);
      track(`r${eid}`, m);
    }

    for (const [eid, owner] of Object.entries(state.ships)) {
      const e = b.edges[eid];
      if (!this.pieceVisible(owner, e.hexes)) continue;
      const ship = buildShip(colorOf(owner));
      // Se desplaza un poco hacia el hexágono de mar para que flote en el agua.
      const sea = e.hexes.find((k) => this.map!.tiles[k].terrain === 'mar');
      let { x, z } = e;
      if (sea && e.hexes.length === 2) {
        const c = hexToWorld(this.map!.tiles[sea]);
        x += (c.x - x) * 0.22;
        z += (c.z - z) * 0.22;
      }
      ship.position.set(x, 0.04, z);
      ship.rotation.y = -e.angle;
      this.piecesGroup.add(ship);
      track(`s${eid}`, ship);
    }

    for (const gl of Object.values(state.galleons ?? {})) {
      const e = b.edges[gl.pos];
      if (!this.pieceVisible(gl.owner, e.hexes)) continue;
      const ship = buildGalleon(colorOf(gl.owner), gl.owner === state.current && (gl.fresh || (gl.acted && gl.moves === 0)));
      ship.position.set(e.x, 0.04, e.z);
      ship.rotation.y = -e.angle;
      this.piecesGroup.add(ship);
      track(`g${gl.id}`, ship);
    }

    for (const [vid, bl] of Object.entries(state.buildings)) {
      const v = b.vertices[vid];
      if (!this.pieceVisible(bl.owner, v.hexes)) continue;
      const g = bl.kind === 'ciudad' ? buildCity(colorOf(bl.owner)) : buildSettlement(colorOf(bl.owner));
      g.position.set(v.x, this.groundAt(v.hexes), v.z);
      g.rotation.y = (vid.charCodeAt(vid.length - 1) % 6) * 0.5; // variedad
      this.piecesGroup.add(g);
      track(`b${vid}${bl.kind}`, g);
    }

    // Barras de vida y escudos de protección sobre las construcciones.
    for (const [vid, bl] of Object.entries(state.buildings)) {
      const v = b.vertices[vid];
      if (!this.pieceVisible(bl.owner, v.hexes)) continue;
      const hp = hpOf(state, vid);
      const max = maxHp(state, vid);
      const shield = isShielded(state, vid) ? bl.shieldUntil! - state.turn : 0;
      const bastion = state.players[bl.owner].bastion;
      if (hp >= max && !shield && !bastion) continue;
      const sp = new THREE.Sprite(hpBarMaterial(hp, max, shield, bastion));
      sp.scale.set(0.62, 0.155, 1);
      sp.position.set(v.x, this.groundAt(v.hexes) + (bl.kind === 'ciudad' ? 0.72 : 0.48), v.z);
      sp.renderOrder = 5;
      this.piecesGroup.add(sp);
    }

    // Unidades: hasta 3 figuras por posición, con un disco del color del reino.
    const byPos = new Map<string, { owner: number; kind: UnitKind; spent: boolean }[]>();
    for (const u of Object.values(state.units)) {
      const list = byPos.get(u.pos) ?? [];
      list.push({ owner: u.owner, kind: u.kind, spent: u.owner === state.current && (u.fresh || (u.acted && u.moves === 0)) });
      byPos.set(u.pos, list);
    }
    for (const [pos, list] of byPos) {
      const vert = isVertex(pos);
      const hexes = vert ? b.vertices[pos].hexes : b.edges[pos].hexes;
      if (!this.pieceVisible(list[0].owner, hexes)) continue;
      const c = vert ? b.vertices[pos] : b.edges[pos];
      const y = this.groundAt(hexes);
      // En un vértice con edificio, las tropas forman delante (hacia la cámara).
      const camp = vert && state.buildings[pos];
      const ox = camp ? 0.16 : 0;
      const oz = camp ? 0.26 : 0;
      list.forEach((u, i) => {
        const fig = buildUnit(u.kind, state.players[u.owner].color, u.spent);
        const a = (i / list.length) * Math.PI * 2 + 0.6;
        const r = list.length > 1 ? 0.13 : 0;
        fig.position.set(c.x + ox + Math.cos(a) * r, y, c.z + oz + Math.sin(a) * r);
        fig.rotation.y = Math.PI + (i - 1) * 0.3;
        this.piecesGroup.add(fig);
        track(`u${pos}${u.owner}${u.kind}${i}`, fig);
      });
    }

    // El Forajido: figura encapuchada junto a la ficha de número (oculto bajo la niebla).
    const rt = this.map.tiles[state.robber];
    if (rt && this.isVisible(rt)) {
      const w = hexToWorld(rt);
      const robber = buildRobber();
      robber.position.set(w.x + 0.36, BASE_Y + TERRAIN_HEIGHT[rt.terrain], w.z - 0.12);
      robber.rotation.y = -0.6;
      this.piecesGroup.add(robber);
      track(`f${state.robber}`, robber);
    }
    // Lo que deja de verse se olvida (si reaparece, vuelve a rebotar).
    this.seenPieces = seen;
  }

  /** Marcadores de varios colores en vértices y aristas (ejército: mover, atacar…). */
  showMarkers(items: { id: string; color: string; size?: number }[]) {
    this.targetsGroup.clear();
    if (!this.board) return;
    for (const { id, color, size = 1.25 } of items) {
      const m = markerMat(color);
      let mesh: THREE.Mesh;
      if (isVertex(id)) {
        const v = this.board.vertices[id];
        mesh = new THREE.Mesh(TARGET_RING, m);
        mesh.rotation.x = -Math.PI / 2;
        mesh.scale.set(size, size, 1);
        mesh.position.set(v.x, this.groundAt(v.hexes) + 0.03, v.z);
      } else {
        const e = this.board.edges[id];
        if (size > 1.25) {
          // Barco o galeón seleccionable: dos rieles a los lados para no tapar la pieza.
          mesh = new THREE.Mesh(GEO.box, HIT_MAT);
          mesh.scale.set(0.5, 0.05, 0.3);
          for (const side of [-0.5, 0.5]) {
            const rail = new THREE.Mesh(GEO.box, m);
            rail.scale.set(1, 1, 0.16);
            rail.position.z = side;
            rail.renderOrder = 6;
            mesh.add(rail);
          }
        } else {
          mesh = new THREE.Mesh(GEO.box, m);
          mesh.scale.set(0.5, 0.05, 0.14);
        }
        mesh.position.set(e.x, this.groundAt(e.hexes) + 0.07, e.z);
        mesh.rotation.y = -e.angle;
      }
      mesh.renderOrder = 6;
      mesh.userData.target = id;
      this.targetsGroup.add(mesh);
    }
  }

  /** Muestra marcadores clicables en las posiciones válidas (vértices o aristas). */
  showTargets(kind: 'vertex' | 'edge' | 'hex' | null, ids: string[] = [], color = '#ffffff', picked: string[] = []) {
    this.targetsGroup.clear();
    if (!kind || !this.board) return;
    this.targetMat.color.set(color);
    this.targetDiscMat.color.set(color);
    this.targetRingMat.color.set(color);
    for (const id of [...ids, ...picked]) {
      let m: THREE.Mesh;
      if (kind === 'hex') {
        // Disco translúcido (fácil de pulsar) con un aro marcando la casilla; dorado si ya está elegida.
        const sel = picked.includes(id);
        const t = this.map!.tiles[id];
        const w = hexToWorld(t);
        m = new THREE.Mesh(TARGET_DISC, sel ? this.pickedDiscMat : this.targetDiscMat);
        m.rotation.x = -Math.PI / 2;
        m.position.set(w.x, BASE_Y + TERRAIN_HEIGHT[t.terrain] + 0.06, w.z);
        const ring = new THREE.Mesh(TARGET_HEX_RING, sel ? this.pickedRingMat : this.targetRingMat);
        ring.renderOrder = 10;
        m.add(ring);
      } else if (kind === 'vertex') {
        const v = this.board.vertices[id];
        // Anillo (como un hueco donde encajar la pieza).
        m = new THREE.Mesh(TARGET_RING, this.targetMat);
        m.rotation.x = -Math.PI / 2;
        m.position.set(v.x, this.groundAt(v.hexes) + 0.05, v.z);
      } else {
        const e = this.board.edges[id];
        m = new THREE.Mesh(GEO.box, this.targetMat);
        m.scale.set(0.55, 0.05, 0.12);
        m.position.set(e.x, this.groundAt(e.hexes) + 0.06, e.z);
        m.rotation.y = -e.angle;
      }
      m.userData.target = id;
      this.targetsGroup.add(m);
    }
  }

  private pickTarget(e: PointerEvent): string | null {
    if (this.targetsGroup.children.length === 0) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.targetsGroup.children, false)[0];
    if (hit) return hit.object.userData.target as string;
    // Tolerancia: el marcador más cercano al rayo (a menos de 0.35 unidades).
    let best: string | null = null;
    let bestD = 0.35;
    const p = new THREE.Vector3();
    for (const c of this.targetsGroup.children) {
      const d = this.raycaster.ray.distanceToPoint(c.getWorldPosition(p));
      if (d < bestD) { bestD = d; best = c.userData.target; }
    }
    return best;
  }

  /** ¿El jugador actual ve este hexágono? (descubierto por él, o modo "mostrar todo"). */
  isVisible(t: Tile): boolean {
    return this.showAll || isSeenBy(t, this.viewer);
  }

  refreshFog() {
    if (!this.map) return;
    this.fogGroup.clear();
    const hidden = Object.values(this.map.tiles).filter((t) => !this.isVisible(t));

    for (const [key, g] of this.tileGroups) g.visible = this.isVisible(this.map.tiles[key]);
    for (const p of this.portGroups) p.group.visible = this.isVisible(this.map.tiles[p.key]);
    if (this.lastState) this.setPieces(this.lastState);
    if (hidden.length === 0) return;

    const base = new THREE.InstancedMesh(GEO.fog, MATS.fog, hidden.length);
    const puffs = new THREE.InstancedMesh(GEO.ico, MATS.fogPuff, hidden.length * 3);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    hidden.forEach((t, i) => {
      const w = hexToWorld(t);
      m.compose(p.set(w.x, 0.05, w.z), q.identity(), s.set(1, 1, 1));
      base.setMatrixAt(i, m);
      const rng = new Rng(`fog:${t.q},${t.r}`);
      for (let j = 0; j < 3; j++) {
        const a = rng.range(0, Math.PI * 2);
        const r = rng.range(0, 0.55);
        const k = rng.range(0.35, 0.55);
        q.setFromEuler(new THREE.Euler(0, rng.range(0, 6), 0));
        m.compose(p.set(w.x + Math.cos(a) * r, 0.62 + rng.range(0, 0.1), w.z + Math.sin(a) * r), q, s.set(k, k * 0.55, k));
        puffs.setMatrixAt(i * 3 + j, m);
      }
    });
    base.receiveShadow = true;
    puffs.castShadow = true;
    this.fogGroup.add(base, puffs);
  }

  // ── Cámara, input y bucle ────────────────────────────────────────────────

  /** Encuadre inicial: isla central con un poco de mar alrededor. */
  frameCamera() {
    if (!this.map) return;
    this.controls.target.set(0, 0, 0.5);
    const r = Math.max(6, this.map.radius * 0.75);
    this.camera.position.set(0, r * 1.6, r * 1.25);
    this.controls.update();
  }

  /** Zoom normalizado: 0 = lo más lejos, 1 = lo más cerca. */
  getZoom(): number {
    const d = this.camera.position.distanceTo(this.controls.target);
    const { minDistance: min, maxDistance: max } = this.controls;
    return 1 - (d - min) / (max - min);
  }

  setZoom(z: number) {
    const { minDistance: min, maxDistance: max } = this.controls;
    const d = max - Math.min(1, Math.max(0, z)) * (max - min);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.camera.position.copy(this.controls.target).addScaledVector(dir, d);
    this.controls.update();
  }

  rotateBy(rad: number) {
    const off = this.camera.position.clone().sub(this.controls.target);
    off.applyAxisAngle(new THREE.Vector3(0, 1, 0), rad);
    this.camera.position.copy(this.controls.target).add(off);
    this.controls.update();
  }

  onCameraChange(cb: () => void) {
    this.controls.addEventListener('change', cb);
  }

  private bindInput() {
    const el = this.renderer.domElement;
    let downAt = { x: 0, y: 0 };
    el.addEventListener('pointermove', (e) => this.handleHover(e));
    el.addEventListener('pointerleave', () => {
      this.highlight.visible = false;
      this.onHover(null);
    });
    el.addEventListener('pointerdown', (e) => (downAt = { x: e.clientX, y: e.clientY }));
    el.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5) return; // fue un arrastre
      const target = this.pickTarget(e);
      if (target) {
        this.onClickTarget(target);
        return;
      }
      const tile = this.pick(e);
      if (tile) this.onClickTile(tile);
    });
  }

  private pick(e: PointerEvent): Tile | null {
    if (!this.map) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = new THREE.Vector3();
    // Primero a la altura de la niebla: si el rayo toca una nube, esa es la casilla.
    if (!this.showAll && this.raycaster.ray.intersectPlane(this.fogPlane, hit)) {
      const t = this.map.tiles[hexKey(worldToHex(hit.x, hit.z))];
      if (t && !this.isVisible(t)) return t;
    }
    if (!this.raycaster.ray.intersectPlane(this.groundPlane, hit)) return null;
    const t = this.map.tiles[hexKey(worldToHex(hit.x, hit.z))];
    return t && this.isVisible(t) ? t : null;
  }

  private handleHover(e: PointerEvent) {
    const tile = this.pick(e);
    if (!tile) {
      this.highlight.visible = false;
      this.onHover(null);
      return;
    }
    const w = hexToWorld(tile);
    const visible = this.isVisible(tile);
    const y = !visible ? 0.62 : tile.terrain === 'mar' ? 0.03 : BASE_Y + TERRAIN_HEIGHT[tile.terrain] + 0.01;
    this.highlight.position.set(w.x, y, w.z);
    this.highlight.visible = true;
    this.onHover({ tile, screen: { x: e.clientX, y: e.clientY } });
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private tick() {
    const t = this.clock.getElapsedTime();
    for (const [key, p] of this.pops) {
      const k = Math.min(1, (t - p.start) / 0.38);
      // Rebote (easeOutBack).
      const c = 1.9;
      const e = 1 + (c + 1) * (k - 1) ** 3 + c * (k - 1) ** 2;
      p.obj.scale.copy(p.base).multiplyScalar(Math.max(0.001, e));
      if (k >= 1) this.pops.delete(key);
    }
    if (this.ocean) {
      const pos = this.ocean.geometry.attributes.position as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        const x = this.oceanBase[i];
        const z = this.oceanBase[i + 2];
        arr[i + 1] = Math.sin(x * 0.55 + t * 1.1) * 0.035 + Math.cos(z * 0.45 + t * 0.8) * 0.035;
      }
      pos.needsUpdate = true;
      this.ocean.geometry.computeVertexNormals();
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

}

const playerMats = new Map<string, THREE.MeshStandardMaterial>();
function playerMat(color: string) {
  let m = playerMats.get(color);
  if (!m) playerMats.set(color, (m = mat(color, { roughness: 0.6 })));
  return m;
}

const ROOF = new THREE.ConeGeometry(1, 1, 4);
const TARGET_RING = new THREE.TorusGeometry(0.15, 0.028, 8, 28);
const TARGET_DISC = new THREE.CircleGeometry(0.62, 6);
const TARGET_HEX_RING = new THREE.RingGeometry(0.62, 0.74, 6);
TARGET_DISC.rotateZ(Math.PI / 6);
TARGET_HEX_RING.rotateZ(Math.PI / 6);

const ROBBER_CLOAK = mat('#2b2622', { roughness: 0.9 });
const ROBBER_SKIN = mat('#9a7458');
const ROBBER_EYE = new THREE.MeshBasicMaterial({ color: '#ffcf5a' });
function buildRobber(): THREE.Group {
  const g = new THREE.Group();
  const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.42, 7), ROBBER_CLOAK);
  cloak.position.y = 0.21;
  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.16, 7), ROBBER_CLOAK);
  hood.position.y = 0.5;
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.07, 0), ROBBER_CLOAK);
  head.position.y = 0.43;
  const face = new THREE.Mesh(new THREE.IcosahedronGeometry(0.045, 0), ROBBER_SKIN);
  face.position.set(0, 0.42, 0.04);
  const eyes = [-1, 1].map((sx) => {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.011, 6, 4), ROBBER_EYE);
    e.position.set(0.018 * sx, 0.43, 0.082);
    return e;
  });
  // Saco del botín y daga.
  const sack = new THREE.Mesh(new THREE.IcosahedronGeometry(0.07, 0), mat('#8a6a3a'));
  sack.position.set(-0.13, 0.12, -0.04);
  sack.scale.y = 1.2;
  const blade = new THREE.Mesh(GEO.box, MATS.snow);
  blade.scale.set(0.015, 0.14, 0.03);
  blade.position.set(0.14, 0.2, 0.05);
  blade.rotation.z = -0.4;
  g.add(cloak, hood, head, face, ...eyes, sack, blade);
  g.traverse((o) => (o.castShadow = true));
  g.scale.setScalar(1.25);
  return g;
}

const markerMats = new Map<string, THREE.MeshBasicMaterial>();
function markerMat(color: string) {
  let m = markerMats.get(color);
  if (!m) markerMats.set(color, (m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, depthTest: false })));
  return m;
}

const hpCache = new Map<string, THREE.SpriteMaterial>();
/** Barra de vida (y escudo con las rondas de protección restantes) como sprite. */
function hpBarMaterial(hp: number, max: number, shield: number, bastion: boolean): THREE.SpriteMaterial {
  const key = `${hp}/${max}/${shield}/${bastion}`;
  const cached = hpCache.get(key);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const x0 = shield || bastion ? 58 : 8;
  ctx.fillStyle = 'rgba(20,12,6,0.85)';
  roundRect(ctx, x0, 16, 248 - x0, 32, 10);
  ctx.fill();
  const k = Math.max(0, hp / max);
  ctx.fillStyle = k > 0.6 ? '#5fbf4a' : k > 0.3 ? '#e0b43a' : '#d2452f';
  roundRect(ctx, x0 + 4, 20, Math.max(8, (240 - x0) * k), 24, 7);
  ctx.fill();
  ctx.fillStyle = '#fff6e0';
  ctx.font = 'bold 22px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${hp}/${max}`, (x0 + 248) / 2, 33);
  if (shield || bastion) {
    // Escudo dorado (Bastión) o azul (protegido N rondas).
    ctx.beginPath();
    ctx.moveTo(8, 6); ctx.lineTo(50, 6); ctx.lineTo(50, 30); ctx.quadraticCurveTo(50, 50, 29, 60); ctx.quadraticCurveTo(8, 50, 8, 30);
    ctx.closePath();
    ctx.fillStyle = bastion ? '#d9a514' : '#3d7fd6';
    ctx.fill();
    ctx.strokeStyle = '#f6efe0';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 26px Georgia, serif';
    ctx.fillText(bastion ? '♜' : String(shield), 29, 32);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  hpCache.set(key, m);
  return m;
}

const UNIT_SKIN = mat('#e0b48c');
const UNIT_STEEL = mat('#c9ced6', { metalness: 0.5, roughness: 0.4 });
const UNIT_HORSE = mat('#6b4a2b');
const UNIT_SPENT = mat('#8a8a8a');
/** Figurita de unidad: Lanceros (pica), Arqueros (arco) o Caballería (jinete a caballo). */
function buildUnit(kind: UnitKind, color: string, spent: boolean): THREE.Group {
  const g = new THREE.Group();
  const body = spent ? UNIT_SPENT : playerMat(color);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.scale.set(sx, sy, sz);
    o.castShadow = true;
    g.add(o);
    return o;
  };
  // Peana con el color del reino.
  add(GEO.cyl, playerMat(color), 0, 0.012, 0, 0.075, 0.024, 0.075);
  const riderY = kind === 'caballeria' ? 0.1 : 0;
  if (kind === 'caballeria') {
    add(GEO.box, UNIT_HORSE, 0, 0.075, 0, 0.055, 0.06, 0.14);
    const neck = add(GEO.box, UNIT_HORSE, 0, 0.12, 0.07, 0.04, 0.08, 0.04);
    neck.rotation.x = 0.5;
    for (const [x, z] of [[-0.02, -0.05], [0.02, -0.05], [-0.02, 0.05], [0.02, 0.05]]) add(GEO.box, UNIT_HORSE, x, 0.025, z, 0.015, 0.05, 0.015);
  }
  add(GEO.cone, body, 0, riderY + 0.07, 0, 0.045, 0.11, 0.045); // cuerpo
  add(GEO.ico, UNIT_SKIN, 0, riderY + 0.14, 0, 0.025, 0.025, 0.025); // cabeza
  add(GEO.cone, UNIT_STEEL, 0, riderY + 0.165, 0, 0.028, 0.03, 0.028); // casco
  if (kind === 'lancero' || kind === 'caballeria') {
    const pike = add(GEO.cyl, mat('#6b4a2b'), 0.04, riderY + 0.12, 0.01, 0.006, kind === 'lancero' ? 0.26 : 0.2, 0.006);
    pike.rotation.x = kind === 'caballeria' ? 1.1 : 0;
    add(GEO.cone, UNIT_STEEL, 0.04, riderY + (kind === 'lancero' ? 0.26 : 0.14), kind === 'lancero' ? 0.01 : 0.1, 0.01, 0.03, 0.01)
      .rotation.x = kind === 'caballeria' ? 1.1 : 0;
  } else {
    const bow = add(new THREE.TorusGeometry(0.06, 0.006, 4, 12, Math.PI), mat('#6b4a2b'), 0.045, 0.1, 0, 1, 1, 1);
    bow.rotation.set(0, Math.PI / 2, Math.PI / 2);
  }
  g.scale.setScalar(1.75);
  return g;
}

function buildSettlement(color: string): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(GEO.box, playerMat(color));
  body.scale.set(0.2, 0.15, 0.2);
  body.position.y = 0.075;
  const roof = new THREE.Mesh(ROOF, playerMat(color));
  roof.scale.set(0.17, 0.13, 0.17);
  roof.position.y = 0.215;
  roof.rotation.y = Math.PI / 4;
  const trim = new THREE.Mesh(GEO.box, MATS.wood);
  trim.scale.set(0.06, 0.08, 0.01);
  trim.position.set(0, 0.04, 0.101);
  g.add(body, roof, trim);
  g.traverse((o) => (o.castShadow = true));
  return g;
}

function buildCity(color: string): THREE.Group {
  const g = new THREE.Group();
  const m = playerMat(color);
  const hall = new THREE.Mesh(GEO.box, m);
  hall.scale.set(0.34, 0.16, 0.22);
  hall.position.set(-0.04, 0.08, 0);
  const roof = new THREE.Mesh(ROOF, m);
  roof.scale.set(0.24, 0.11, 0.17);
  roof.position.set(-0.04, 0.215, 0);
  roof.rotation.y = Math.PI / 4;
  const tower = new THREE.Mesh(GEO.box, m);
  tower.scale.set(0.13, 0.36, 0.13);
  tower.position.set(0.13, 0.18, 0.02);
  const spire = new THREE.Mesh(ROOF, m);
  spire.scale.set(0.11, 0.14, 0.11);
  spire.position.set(0.13, 0.43, 0.02);
  spire.rotation.y = Math.PI / 4;
  const flag = new THREE.Mesh(GEO.box, MATS.snow);
  flag.scale.set(0.07, 0.04, 0.005);
  flag.position.set(0.17, 0.5, 0.02);
  g.add(hall, roof, tower, spire, flag);
  g.traverse((o) => (o.castShadow = true));
  return g;
}

function buildShip(color: string): THREE.Group {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(GEO.box, MATS.wood);
  hull.scale.set(0.42, 0.08, 0.14);
  hull.position.y = 0.04;
  const bow = new THREE.Mesh(GEO.cone, MATS.wood);
  bow.scale.set(0.07, 0.12, 0.07);
  bow.rotation.z = -Math.PI / 2;
  bow.position.set(0.27, 0.04, 0);
  const mast = new THREE.Mesh(GEO.cyl, MATS.trunk);
  mast.scale.set(0.012, 0.32, 0.012);
  mast.position.y = 0.24;
  const sail = new THREE.Mesh(GEO.box, playerMat(color));
  sail.scale.set(0.22, 0.2, 0.012);
  sail.position.set(0, 0.27, 0);
  sail.rotation.y = Math.PI / 2;
  g.add(hull, bow, mast, sail);
  g.traverse((o) => (o.castShadow = true));
  return g;
}

/** Galeón de guerra: casco alto, dos mástiles con velas del reino y portas de cañón. */
function buildGalleon(color: string, spent: boolean): THREE.Group {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(GEO.box, MATS.wood);
  hull.scale.set(0.56, 0.12, 0.19);
  hull.position.y = 0.06;
  const castle = new THREE.Mesh(GEO.box, MATS.wood);
  castle.scale.set(0.14, 0.09, 0.19);
  castle.position.set(-0.22, 0.16, 0);
  const bow = new THREE.Mesh(GEO.cone, MATS.wood);
  bow.scale.set(0.09, 0.16, 0.09);
  bow.rotation.z = -Math.PI / 2;
  bow.position.set(0.35, 0.07, 0);
  const band = new THREE.Mesh(GEO.box, playerMat(color));
  band.scale.set(0.5, 0.03, 0.2);
  band.position.y = 0.1;
  g.add(hull, castle, bow, band);
  for (const [x, h] of [[0.1, 0.5], [-0.1, 0.42]] as const) {
    const mast = new THREE.Mesh(GEO.cyl, MATS.trunk);
    mast.scale.set(0.014, h, 0.014);
    mast.position.set(x, 0.1 + h / 2, 0);
    const sail = new THREE.Mesh(GEO.box, spent ? MATS.wood : playerMat(color));
    sail.scale.set(0.2, h * 0.55, 0.012);
    sail.position.set(x, 0.12 + h * 0.55, 0);
    sail.rotation.y = Math.PI / 2;
    g.add(mast, sail);
  }
  g.traverse((o) => (o.castShadow = true));
  return g;
}

/** Material invisible para áreas de clic. */
const HIT_MAT = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });

function placeAt(obj: THREE.Object3D, h: Hex) {
  const w = hexToWorld(h);
  obj.position.set(w.x, 0, w.z);
}

const PORT_TEXT: Record<PortKind, string> = {
  generico: '3:1', madera: '2:1 Madera', lana: '2:1 Lana', trigo: '2:1 Trigo',
  arcilla: '2:1 Arcilla', hierro: '2:1 Hierro', esmeralda: '2:1 Esmeralda',
};

const portTexCache = new Map<PortKind, THREE.Texture>();
function portTexture(kind: PortKind): THREE.Texture {
  const cached = portTexCache.get(kind);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(30,24,18,0.85)';
  roundRect(ctx, 8, 24, 240, 80, 18);
  ctx.fill();
  ctx.fillStyle = PORT_COLOR[kind];
  ctx.beginPath();
  ctx.arc(46, 64, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f6efe0';
  ctx.font = 'bold 30px Georgia, serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(PORT_TEXT[kind], 80, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  portTexCache.set(kind, tex);
  return tex;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
