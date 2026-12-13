// Figuras low-poly de los gobernantes, hechas con primitivas de Three.js,
// con animación de reposo (respiración, capa al viento) y un saludo.

import * as THREE from 'three';
import type { GovernorId } from '../shared/governors';

const m = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.75, ...extra });

const GOLD = m('#d4a640', { metalness: 0.6, roughness: 0.35 });
const SILVER = m('#cfd5dc', { metalness: 0.7, roughness: 0.3 });
const BLACK = m('#1c1a1a');
const WHITE = m('#efe9dc');
const BOOT = m('#2a1d14');

interface Look {
  skin: string;
  coat: string;
  legs: string;
  /** Túnica/vestido en lugar de piernas visibles. */
  robe?: { color: string; width: number };
  hair: string;
  height?: number;
}

const LOOKS: Record<GovernorId, Look> = {
  napoleon: { skin: '#e8bf9a', coat: '#1f2d63', legs: '#ece6d6', hair: '#3a2a1c' },
  bolivar: { skin: '#d9a87e', coat: '#1a2f52', legs: '#ece6d6', hair: '#2a1c12' },
  augusto: { skin: '#e2b48a', coat: '#efe8d8', legs: '#efe8d8', robe: { color: '#efe8d8', width: 0.46 }, hair: '#5a3c22' },
  isabel: { skin: '#f0cfb4', coat: '#6e1620', legs: '#6e1620', robe: { color: '#6e1620', width: 0.7 }, hair: '#b5541c' },
  gengis: { skin: '#c99567', coat: '#6b4a2b', legs: '#4a3420', robe: { color: '#6b4a2b', width: 0.5 }, hair: '#1a1410' },
  cleopatra: { skin: '#c68e5e', coat: '#f2ecdc', legs: '#f2ecdc', robe: { color: '#f2ecdc', width: 0.38 }, hair: '#141010' },
  carlomagno: { skin: '#e6bb94', coat: '#8b1a1a', legs: '#8b1a1a', robe: { color: '#8b1a1a', width: 0.55 }, hair: '#dcdcd6' },
  pedro: { skin: '#e6bb94', coat: '#1f4a2a', legs: '#2a2a2a', hair: '#2a1c12', height: 1.08 },
};

export interface GovernorFigure {
  group: THREE.Group;
  update(t: number, dt: number): void;
  salute(): void;
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
  const o = new THREE.Mesh(geo, mat);
  o.position.set(x, y, z);
  o.scale.set(sx, sy, sz);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
const SPHERE = new THREE.IcosahedronGeometry(1, 1);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 10);
const CONE = new THREE.ConeGeometry(1, 1, 10);

export function buildGovernor(id: GovernorId, kingdomColor: string): GovernorFigure {
  const look = LOOKS[id];
  const root = new THREE.Group();
  const body = new THREE.Group(); // todo menos el pedestal (para el saltito)
  root.add(body);

  const skin = m(look.skin);
  const coat = m(look.coat);
  const legsMat = m(look.legs);
  const hair = m(look.hair);
  const banner = m(kingdomColor, { roughness: 0.6 });

  // ── Pedestal ───────────────────────────────────────────────────────────
  const ped = mesh(new THREE.CylinderGeometry(0.85, 0.95, 0.24, 8), m('#4a4540'), 0, 0.12, 0);
  const rim = mesh(new THREE.TorusGeometry(0.86, 0.03, 6, 32), GOLD, 0, 0.245, 0);
  rim.rotation.x = Math.PI / 2;
  const cloth = mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.02, 8), banner, 0, 0.255, 0);
  root.add(ped, rim, cloth);

  // ── Piernas o túnica ──────────────────────────────────────────────────
  const base = 0.26;
  if (look.robe) {
    const w = look.robe.width;
    body.add(mesh(new THREE.CylinderGeometry(0.27, w, 1.0, 10), m(look.robe.color), 0, base + 0.5, 0));
  } else {
    for (const x of [-0.12, 0.12]) {
      body.add(mesh(BOX, legsMat, x, base + 0.45, 0, 0.17, 0.62, 0.19));
      body.add(mesh(BOX, BOOT, x, base + 0.14, 0.02, 0.19, 0.3, 0.24));
    }
  }

  // ── Torso ──────────────────────────────────────────────────────────────
  const torso = new THREE.Group();
  torso.position.y = base + 1.0;
  body.add(torso);
  torso.add(mesh(BOX, coat, 0, 0.3, 0, 0.56, 0.62, 0.3));
  torso.add(mesh(BOX, m('#3a2616'), 0, 0.03, 0.001, 0.58, 0.07, 0.31)); // cinturón
  torso.add(mesh(CYL, skin, 0, 0.66, 0, 0.08, 0.1, 0.08)); // cuello

  // ── Brazos (pivotan en el hombro) ─────────────────────────────────────
  const arm = (side: 1 | -1) => {
    const pivot = new THREE.Group();
    pivot.position.set(0.36 * side, 0.55, 0);
    pivot.add(mesh(BOX, coat, 0, -0.27, 0, 0.15, 0.56, 0.17));
    pivot.add(mesh(SPHERE, skin, 0, -0.6, 0, 0.075, 0.075, 0.075));
    torso.add(pivot);
    return pivot;
  };
  const armR = arm(1);
  const armL = arm(-1);
  armR.rotation.z = 0.12;
  armL.rotation.z = -0.12;

  // ── Cabeza ─────────────────────────────────────────────────────────────
  const head = new THREE.Group();
  head.position.y = 0.88;
  torso.add(head);
  head.add(mesh(SPHERE, skin, 0, 0, 0, 0.19, 0.22, 0.2));
  head.add(mesh(SPHERE, hair, 0, 0.08, -0.06, 0.2, 0.17, 0.19)); // pelo
  head.add(mesh(SPHERE, BLACK, -0.065, 0.02, 0.18, 0.022, 0.025, 0.02)); // ojos
  head.add(mesh(SPHERE, BLACK, 0.065, 0.02, 0.18, 0.022, 0.025, 0.02));

  // ── Capa con el color del reino ───────────────────────────────────────
  const cape = new THREE.Group();
  cape.position.set(0, 0.6, -0.16);
  cape.add(mesh(BOX, banner, 0, -0.55, 0, 0.62, 1.1, 0.04));
  torso.add(cape);

  const epaulettes = () => {
    for (const s of [-1, 1]) torso.add(mesh(CYL, GOLD, 0.3 * s, 0.6, 0, 0.11, 0.04, 0.12));
  };

  // ── Rasgos de cada gobernante ─────────────────────────────────────────
  switch (id) {
    case 'napoleon': {
      epaulettes();
      // Bicornio: media luna negra de lado a lado con escarapela.
      const hatGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.12, 16, 1, false, 0, Math.PI);
      hatGeo.rotateX(Math.PI / 2).rotateZ(Math.PI / 2); // media luna de frente, de oreja a oreja
      const hat = mesh(hatGeo, BLACK, 0, 0.1, 0, 1, 0.62, 1);
      head.add(hat);
      head.add(mesh(CYL, m('#c0392b'), 0.12, 0.22, 0.07, 0.045, 0.02, 0.045));
      head.children.at(-1)!.rotation.x = Math.PI / 2;
      // Mano en el chaleco.
      armL.rotation.set(-0.9, 0, 0.9);
      torso.add(mesh(BOX, WHITE, 0, 0.3, 0.155, 0.16, 0.5, 0.01)); // chaleco
      break;
    }
    case 'bolivar': {
      epaulettes();
      torso.add(mesh(BOX, m('#a8262c'), 0, 0.6, 0.12, 0.3, 0.08, 0.1)); // cuello rojo
      // Patillas.
      for (const s of [-1, 1]) head.add(mesh(BOX, hair, 0.17 * s, -0.04, 0.05, 0.04, 0.14, 0.08));
      // Sable en la mano derecha.
      const sword = new THREE.Group();
      sword.position.set(0, -0.62, 0.05);
      sword.add(mesh(BOX, SILVER, 0, 0.42, 0, 0.035, 0.8, 0.012));
      sword.add(mesh(BOX, GOLD, 0, 0.02, 0, 0.18, 0.035, 0.04));
      armR.add(sword);
      armR.rotation.x = -0.35;
      break;
    }
    case 'augusto': {
      const sash = mesh(BOX, m('#6a1f6e'), 0, 0.33, 0.16, 0.14, 0.75, 0.02);
      sash.rotation.z = 0.6;
      torso.add(sash);
      const laurel = mesh(new THREE.TorusGeometry(0.2, 0.035, 6, 18), m('#4f8a2e'), 0, 0.1, 0);
      laurel.rotation.x = Math.PI / 2 - 0.15;
      head.add(laurel);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const leaf = mesh(SPHERE, m('#5fa03a'), Math.cos(a) * 0.2, 0.12, Math.sin(a) * 0.2, 0.05, 0.02, 0.025);
        leaf.rotation.y = -a;
        head.add(leaf);
      }
      break;
    }
    case 'isabel': {
      const ruff = mesh(new THREE.TorusGeometry(0.17, 0.07, 6, 20), WHITE, 0, 0.66, 0);
      ruff.rotation.x = Math.PI / 2;
      ruff.scale.z = 0.5;
      torso.add(ruff);
      torso.add(mesh(BOX, GOLD, 0, 0.3, 0.155, 0.12, 0.55, 0.01)); // bordado
      for (let i = 0; i < 6; i++) body.add(mesh(SPHERE, m('#f5f0e6'), Math.cos(i) * 0.45, base + 0.25 + i * 0.12, 0.3 + (i % 2) * 0.05, 0.03, 0.03, 0.03)); // perlas
      const crown = mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.07, 8), GOLD, 0, 0.21, 0);
      head.add(crown);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        head.add(mesh(CONE, GOLD, Math.cos(a) * 0.1, 0.27, Math.sin(a) * 0.1, 0.025, 0.06, 0.025));
      }
      break;
    }
    case 'gengis': {
      body.add(mesh(new THREE.TorusGeometry(0.5, 0.06, 6, 20), m('#d8c8a8'), 0, base + 0.03, 0));
      body.children.at(-1)!.rotation.x = Math.PI / 2;
      head.add(mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.2, 10), m('#7a3b1e'), 0, 0.2, 0));
      const brim = mesh(new THREE.TorusGeometry(0.2, 0.06, 6, 16), m('#d8c8a8'), 0, 0.12, 0);
      brim.rotation.x = Math.PI / 2;
      head.add(brim);
      head.add(mesh(CONE, BLACK, 0, -0.2, 0.12, 0.05, 0.14, 0.04)); // barba
      head.children.at(-1)!.rotation.x = Math.PI;
      for (const s of [-1, 1]) head.add(mesh(BOX, BLACK, 0.07 * s, -0.08, 0.18, 0.08, 0.02, 0.02)); // bigote
      // Arco a la espalda.
      const bow = mesh(new THREE.TorusGeometry(0.42, 0.022, 6, 20, Math.PI), m('#5a3a1a'), 0, 0.3, -0.2);
      bow.rotation.z = Math.PI / 2 + 0.3;
      torso.add(bow);
      break;
    }
    case 'cleopatra': {
      const collar = mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.04, 16), GOLD, 0, 0.62, 0);
      torso.add(collar);
      torso.add(mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.045, 16), m('#1f4fa0'), 0, 0.62, 0));
      // Nemes: tocado a rayas con dos caídas.
      head.add(mesh(SPHERE, GOLD, 0, 0.06, -0.01, 0.215, 0.19, 0.215));
      for (const s of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          head.add(mesh(BOX, i % 2 ? GOLD : m('#1f4fa0'), 0.17 * s, -0.04 - i * 0.07, 0.04, 0.07, 0.07, 0.12));
        }
      }
      head.add(mesh(CONE, GOLD, 0, 0.24, 0.17, 0.025, 0.08, 0.025)); // ureo
      break;
    }
    case 'carlomagno': {
      const ermine = mesh(new THREE.TorusGeometry(0.28, 0.08, 6, 18), WHITE, 0, 0.6, -0.02);
      ermine.rotation.x = Math.PI / 2;
      torso.add(ermine);
      head.add(mesh(CONE, hair, 0, -0.26, 0.1, 0.16, 0.34, 0.1)); // barba larga
      head.children.at(-1)!.rotation.x = Math.PI;
      const crown = mesh(new THREE.CylinderGeometry(0.17, 0.16, 0.14, 8), GOLD, 0, 0.24, 0);
      head.add(crown);
      head.add(mesh(new THREE.OctahedronGeometry(0.035), m('#b3261e', { metalness: 0.3 }), 0, 0.25, 0.17));
      head.add(mesh(BOX, GOLD, 0, 0.36, 0, 0.03, 0.12, 0.03)); // cruz
      head.add(mesh(BOX, GOLD, 0, 0.38, 0, 0.09, 0.03, 0.03));
      // Orbe y cetro.
      armL.add(mesh(SPHERE, GOLD, 0, -0.72, 0.06, 0.09, 0.09, 0.09));
      armL.rotation.x = -0.5;
      const scepter = mesh(CYL, GOLD, 0, -0.45, 0.05, 0.02, 0.7, 0.02);
      armR.add(scepter);
      armR.add(mesh(SPHERE, GOLD, 0, -0.1, 0.05, 0.05, 0.05, 0.05));
      armR.rotation.x = -0.3;
      break;
    }
    case 'pedro': {
      for (const s of [-1, 1]) torso.add(mesh(BOX, m('#a8262c'), 0.36 * s, 0.05, 0, 0.17, 0.1, 0.19)); // puños
      const tricorn = mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.12, 3), BLACK, 0, 0.18, 0);
      tricorn.rotation.y = Math.PI;
      head.add(tricorn);
      head.add(mesh(new THREE.TorusGeometry(0.29, 0.015, 4, 3), GOLD, 0, 0.18, 0));
      head.children.at(-1)!.rotation.x = Math.PI / 2;
      for (const s of [-1, 1]) head.add(mesh(BOX, BLACK, 0.05 * s, -0.08, 0.185, 0.06, 0.018, 0.02)); // bigote
      break;
    }
  }

  body.scale.setScalar(look.height ?? 1);

  // ── Animación ──────────────────────────────────────────────────────────
  const baseArmR = armR.rotation.clone();
  let saluteT = -1;

  return {
    group: root,
    salute() {
      saluteT = 0;
    },
    update(t, dt) {
      torso.scale.y = 1 + Math.sin(t * 2.2) * 0.012;
      head.rotation.y = Math.sin(t * 0.7) * 0.25;
      head.rotation.x = Math.sin(t * 1.1) * 0.04;
      cape.rotation.x = 0.1 + Math.sin(t * 1.8) * 0.07 + Math.sin(t * 3.1) * 0.03;
      armL.rotation.z = Math.min(armL.rotation.z, -0.08) + Math.sin(t * 2.2) * 0.002;
      if (saluteT >= 0) {
        saluteT += dt;
        const d = 1.6;
        const k = Math.min(1, saluteT / d);
        // Sube el brazo, lo sostiene y lo baja (con un pequeño salto al principio).
        const lift = k < 0.25 ? k / 0.25 : k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
        const e = lift * lift * (3 - 2 * lift);
        armR.rotation.x = baseArmR.x + (-2.7 - baseArmR.x) * e;
        armR.rotation.z = baseArmR.z + 0.25 * e;
        body.position.y = Math.sin(Math.min(1, saluteT / 0.35) * Math.PI) * 0.08;
        if (k >= 1) {
          saluteT = -1;
          armR.rotation.copy(baseArmR);
          body.position.y = 0;
        }
      }
    },
  };
}

/**
 * Escenario 3D para mostrar un gobernante sobre su pedestal con luz de foco y
 * motas doradas. Cambia de figura con una pequeña transición (giro + escala).
 */
export class GovernorStage {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
  private clock = new THREE.Clock();
  private figure: GovernorFigure | null = null;
  private incoming = 0; // 0→1 animación de entrada
  private motes: THREE.Points;
  private spin = 0;

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.appendChild(this.renderer.domElement);

    this.camera.position.set(0, 1.55, 6.3);
    this.camera.lookAt(0, 1.2, 0);

    this.scene.add(new THREE.HemisphereLight('#ffe9c4', '#2a1c11', 0.9));
    const key = new THREE.SpotLight('#fff1d6', 40, 14, 0.5, 0.6);
    key.position.set(1.8, 5, 3.5);
    key.target.position.set(0, 1, 0);
    key.castShadow = true;
    this.scene.add(key, key.target);
    const rim = new THREE.DirectionalLight('#8fb8ff', 1.4);
    rim.position.set(-3, 2.5, -3);
    this.scene.add(rim);

    const floor = new THREE.Mesh(new THREE.CircleGeometry(3, 32), new THREE.ShadowMaterial({ opacity: 0.45 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Motas doradas que suben lentamente.
    const n = 60;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 2.6;
      pos[i * 3 + 1] = Math.random() * 2.8;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 1.6;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.motes = new THREE.Points(g, new THREE.PointsMaterial({ color: '#ecd08a', size: 0.035, transparent: true, opacity: 0.8 }));
    this.scene.add(this.motes);

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    this.renderer.setAnimationLoop(() => this.tick());
  }

  show(id: GovernorId, color: string, salute = true) {
    if (this.figure) this.scene.remove(this.figure.group);
    this.figure = buildGovernor(id, color);
    this.scene.add(this.figure.group);
    this.incoming = 0;
    if (salute) setTimeout(() => this.figure?.salute(), 450);
  }

  salute() {
    this.figure?.salute();
  }

  /** Detiene / reanuda el bucle de render (cuando el lobby se oculta). */
  setRunning(on: boolean) {
    this.renderer.setAnimationLoop(on ? () => this.tick() : null);
    if (on) this.clock.getDelta();
  }

  /** Gira la figura con el ratón (arrastre horizontal). */
  addSpin(d: number) {
    this.spin += d;
  }

  /** Captura una miniatura del gobernante (para el carrusel). */
  snapshot(id: GovernorId, color: string, size = 160): string {
    const prev = this.figure;
    const fig = buildGovernor(id, color);
    if (prev) prev.group.visible = false;
    this.motes.visible = false;
    this.scene.add(fig.group);
    fig.update(0.6, 0);
    const old = new THREE.Vector2();
    this.renderer.getSize(old);
    const oldCam = this.camera.position.clone();
    this.renderer.setSize(size, size, false);
    this.camera.aspect = 1;
    this.camera.position.set(0, 1.85, 3.2);
    this.camera.lookAt(0, 1.75, 0);
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
    const url = this.renderer.domElement.toDataURL('image/png');
    this.scene.remove(fig.group);
    if (prev) prev.group.visible = true;
    this.motes.visible = true;
    this.camera.position.copy(oldCam);
    this.camera.lookAt(0, 1.2, 0);
    this.resize();
    return url;
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private tick() {
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    if (this.figure) {
      this.incoming = Math.min(1, this.incoming + dt * 2.2);
      const e = 1 - Math.pow(1 - this.incoming, 3);
      const g = this.figure.group;
      g.scale.setScalar(0.6 + 0.4 * e);
      g.rotation.y = (1 - e) * Math.PI * 1.2 + Math.sin(t * 0.45) * 0.35 + this.spin;
      this.figure.update(t, dt);
    }
    const p = this.motes.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      let y = p.getY(i) + dt * 0.18;
      if (y > 2.9) y = 0;
      p.setY(i, y);
    }
    p.needsUpdate = true;
    this.renderer.render(this.scene, this.camera);
  }
}
