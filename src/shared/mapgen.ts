// Generador procedural del archipiélago.
// Puro y determinista: (semilla, nº jugadores) → GameMap. Sin dependencias de render.

import { Hex, HEX_DIRS, hexAdd, hexDistance, hexKey, hexNeighbors, hexesInRange, worldToHex } from './hex';
import { Rng } from './rng';

export type Resource = 'madera' | 'lana' | 'trigo' | 'arcilla' | 'hierro' | 'esmeralda';
export type Terrain = 'bosque' | 'pradera' | 'campos' | 'colinas' | 'montanas' | 'minas' | 'paramo' | 'mar';
export type LandTerrain = Exclude<Terrain, 'mar'>;
export type IslandKind = 'central' | 'mediana' | 'pequena';
export type PortKind = Resource | 'generico';

export const TERRAIN_RESOURCE: Record<Terrain, Resource | null> = {
  bosque: 'madera',
  pradera: 'lana',
  campos: 'trigo',
  colinas: 'arcilla',
  montanas: 'hierro',
  minas: 'esmeralda',
  paramo: null,
  mar: null,
};

export const TERRAIN_LABEL: Record<Terrain, string> = {
  bosque: 'Bosque',
  pradera: 'Pradera',
  campos: 'Campos',
  colinas: 'Colinas',
  montanas: 'Montañas',
  minas: 'Minas de cristal',
  paramo: 'Páramo',
  mar: 'Mar',
};

export const RESOURCE_LABEL: Record<Resource, string> = {
  madera: 'Madera',
  lana: 'Lana',
  trigo: 'Trigo',
  arcilla: 'Arcilla',
  hierro: 'Hierro',
  esmeralda: 'Esmeralda',
};

export interface Tile {
  q: number;
  r: number;
  terrain: Terrain;
  /** Número de producción (2–12, nunca 7). null para mar y páramo. */
  number: number | null;
  /** -1 para mar. */
  islandId: number;
  /** Índices de los jugadores que ya descubrieron este hexágono (niebla individual). */
  seenBy: number[];
}

export const isSeenBy = (t: Tile, player: number) => t.seenBy.includes(player);

/** Tamaño mínimo de cualquier isla satélite. */
export const MIN_ISLAND = 2;

export interface Island {
  id: number;
  name: string;
  kind: IslandKind;
  center: Hex;
  hexes: string[];
}

export interface Port {
  /** Hexágono de tierra en el que está el muelle. */
  land: Hex;
  /** Índice en HEX_DIRS hacia el mar. */
  dir: number;
  kind: PortKind;
  islandId: number;
}

export interface GameMap {
  seed: string;
  players: number;
  radius: number;
  tiles: Record<string, Tile>;
  islands: Island[];
  ports: Port[];
}

// Pesos 4/4/4/3/3/3 (la esmeralda es del grupo escaso). La central lleva poca
// esmeralda; las islas exteriores llevan más, para que valga la pena explorar.
const CENTRAL_WEIGHTS: Record<Exclude<LandTerrain, 'paramo'>, number> = {
  bosque: 4, pradera: 4, campos: 4, colinas: 3, montanas: 3, minas: 1,
};
const SATELLITE_WEIGHTS: Record<Exclude<LandTerrain, 'paramo'>, number> = {
  bosque: 4, pradera: 4, campos: 4, colinas: 3, montanas: 3, minas: 5,
};
const BASE_TERRAINS: LandTerrain[] = ['bosque', 'pradera', 'campos', 'colinas', 'montanas'];

const NUMBER_CYCLE = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
const isRed = (n: number | null) => n === 6 || n === 8;

const SATELLITE_NAMES = [
  'Bruma Alta', 'Roca del Cuervo', 'Islote Ámbar', 'Costa Ceniza', 'Isla del Faro',
  'Peñón del Lobo', 'Arrecife Verde', 'Isla Corona', 'Atalaya Sur', 'Cala Serena',
];

export interface MapOptions {
  seed: string;
  players: number; // 3–6
}

export function generateMap({ seed, players }: MapOptions): GameMap {
  players = Math.min(6, Math.max(3, Math.round(players)));
  const rng = new Rng(`${seed}#${players}`);

  const land = new Map<string, number>(); // hexKey → islandId
  const islands: Island[] = [];

  // ── 1. Isla central ─────────────────────────────────────────────────────
  const centralTarget = 12 + players * 3; // 3j → 21, 6j → 30
  const central = growIsland({ q: 0, r: 0 }, centralTarget, rng, () => false);
  central.forEach((k) => land.set(k, 0));
  islands.push({ id: 0, name: 'Isla Mayor', kind: 'central', center: { q: 0, r: 0 }, hexes: central });
  // ── 2. Islas satélite (pegadas a la central: 2 hexágonos de mar de separación) ──
  // Cantidad y tamaño escalan con los jugadores para mantener ~9–11 hex de tierra
  // por jugador: 3j → 3 islas (medianas 4–5), 6j → 6 islas (medianas 4–8).
  const satCount = players;
  const mediumMax = 2 + players;
  const names = rng.shuffle([...SATELLITE_NAMES]);
  const angle0 = rng.range(0, Math.PI * 2);

  // Una celda es válida si deja ≥2 hexágonos de mar con la central y ≥1 con las demás.
  const blocked = (h: Hex) => {
    for (const [k, other] of land) {
      const d = hexDistance(h, parse(k));
      if (other === 0 && d < 3) return true;
      if (other !== 0 && d < 2) return true;
    }
    return false;
  };

  for (let i = 0; i < satCount; i++) {
    const kind: IslandKind = i % 2 === 0 ? 'mediana' : 'pequena';
    const target = kind === 'mediana' ? rng.int(4, mediumMax) : rng.int(MIN_ISLAND, 3);
    const baseAngle = angle0 + (i / satCount) * Math.PI * 2 + rng.range(-0.25, 0.25);
    const id = islands.length;

    // Se avanza desde el centro en esa dirección hasta la primera posición válida
    // (así la distancia se adapta a la forma real de la costa) y se intenta crecer.
    // Si otra isla tapa ese rumbo, se prueban ángulos vecinos antes que alejarse.
    const centralHexes = central.map(parse);
    const seaGap = (c: Hex) => Math.min(...centralHexes.map((h) => hexDistance(h, c))) - 1;
    let placed: { center: Hex; hexes: string[] } | null = null;
    for (const angle of [baseAngle, baseAngle + 0.35, baseAngle - 0.35, baseAngle + 0.7, baseAngle - 0.7]) {
      for (let d = 2; d < 20 && !placed; d += 0.5) {
        const c = worldToHex(Math.cos(angle) * d * Math.sqrt(3), Math.sin(angle) * d * Math.sqrt(3));
        if (blocked(c)) continue;
        if (seaGap(c) > 3) break; // demasiado lejos de la central por este rumbo
        const hexes = growIsland(c, target, rng, blocked);
        if (hexes.length >= MIN_ISLAND) placed = { center: c, hexes };
      }
      if (placed) break;
    }
    if (!placed) continue;

    placed.hexes.forEach((k) => land.set(k, id));
    islands.push({ id, name: names[(id - 1) % names.length], kind, center: placed.center, hexes: placed.hexes });
  }

  // ── 3. Rejilla completa (mar alrededor) ─────────────────────────────────
  let maxLand = 0;
  for (const k of land.keys()) maxLand = Math.max(maxLand, hexDistance(parse(k), { q: 0, r: 0 }));
  const radius = maxLand + 2;

  const tiles: Record<string, Tile> = {};
  for (const h of hexesInRange({ q: 0, r: 0 }, radius)) {
    const k = hexKey(h);
    tiles[k] = { q: h.q, r: h.r, terrain: 'mar', number: null, islandId: land.get(k) ?? -1, seenBy: [] };
  }

  // ── 4 y 5. Terrenos + números, con varios intentos para equilibrar ──────
  // Se queda el reparto en el que la producción media por hexágono de cada
  // recurso se parece más a la media global (ningún recurso "maldito").
  const landTiles = Object.values(tiles).filter((t) => land.has(hexKey(t)));
  let best: { terrain: Terrain; number: number | null }[] | null = null;
  let bestScore = Infinity;
  for (let attempt = 0; attempt < 16; attempt++) {
    assignCentralTerrain(islands[0], tiles, players, rng);
    assignSatelliteTerrain(islands.slice(1), tiles, rng);
    assignNumbers(tiles, rng);
    const score = balanceScore(landTiles);
    if (score < bestScore) {
      bestScore = score;
      best = landTiles.map((t) => ({ terrain: t.terrain, number: t.number }));
    }
  }
  landTiles.forEach((t, i) => Object.assign(t, best![i]));

  // ── 6. Puertos ──────────────────────────────────────────────────────────
  const ports = placePorts(islands, tiles, rng);

  // ── 7. Niebla individual: al inicio todos ven solo la isla central y su mar inmediato ──
  const everyone = Array.from({ length: players }, (_, i) => i);
  for (const k of islands[0].hexes) {
    for (const n of hexesInRange(parse(k), 1)) {
      const t = tiles[hexKey(n)];
      if (t && t.seenBy.length === 0) t.seenBy = [...everyone];
    }
  }

  return { seed, players, radius, tiles, islands, ports };
}

// ════════════════════════════════════════════════════════════════════════
// Helpers
// ════════════════════════════════════════════════════════════════════════

const parse = (k: string): Hex => {
  const [q, r] = k.split(',').map(Number);
  return { q, r };
};

/**
 * Crecimiento por inundación ponderada: se prefieren celdas con muchos vecinos
 * ya incluidos (formas compactas) pero con azar (costas irregulares).
 */
function growIsland(center: Hex, target: number, rng: Rng, blocked: (h: Hex) => boolean): string[] {
  const salt = rng.int(0, 1e9);
  const set = new Set<string>([hexKey(center)]);
  while (set.size < target) {
    const candidates = new Map<string, number>();
    for (const k of set) {
      for (const n of hexNeighbors(parse(k))) {
        const nk = hexKey(n);
        if (set.has(nk) || candidates.has(nk) || blocked(n)) continue;
        const adj = hexNeighbors(n).filter((x) => set.has(hexKey(x))).length;
        const d = hexDistance(n, center);
        // Ruido estable por celda (bahías y penínsulas) + azar por paso.
        const bias = cellNoise(n, salt);
        candidates.set(nk, Math.pow(adj, 1.1) * (1 / (1 + d * 0.3)) * (0.25 + bias * 1.6) * rng.range(0.6, 1.4));
      }
    }
    if (candidates.size === 0) break;
    let best = '';
    let bestScore = -1;
    for (const [k, s] of candidates) if (s > bestScore) { bestScore = s; best = k; }
    set.add(best);
  }
  return [...set];
}

/** Ruido de valor suave en [0,1] (interpolado entre una rejilla gruesa). */
function cellNoise(h: Hex, salt: number): number {
  const x = (h.q + h.r / 2) / 2.2;
  const y = (h.r * 0.866) / 2.2;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const v = (i: number, j: number) => new Rng(`${salt}:${i}:${j}`).next();
  const a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * sx;
  const b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * sx;
  return a + (b - a) * sy;
}

/** Reparto proporcional exacto (método del mayor resto). */
function buildDeck<K extends string>(weights: Record<K, number>, n: number, rng: Rng): K[] {
  const entries = Object.entries(weights) as [K, number][];
  const total = entries.reduce((s, [, w]) => s + w, 0);
  const deck: K[] = [];
  const rema: [K, number][] = [];
  for (const [k, w] of entries) {
    const exact = (w / total) * n;
    const floor = Math.floor(exact);
    for (let i = 0; i < floor; i++) deck.push(k);
    rema.push([k, exact - floor + rng.range(0, 0.15)]);
  }
  rema.sort((a, b) => b[1] - a[1]);
  for (let i = 0; deck.length < n; i++) deck.push(rema[i % rema.length][0]);
  return rng.shuffle(deck);
}

/** Penaliza grupos del mismo terreno pegados (busca un reparto variado). */
function clumpScore(keys: string[], assign: Map<string, LandTerrain>): number {
  let s = 0;
  for (const k of keys) {
    const t = assign.get(k)!;
    for (const n of hexNeighbors(parse(k))) if (assign.get(hexKey(n)) === t) s++;
  }
  return s;
}

function assignCentralTerrain(island: Island, tiles: Record<string, Tile>, players: number, rng: Rng) {
  const keys = island.hexes;
  const deserts = players >= 5 ? 2 : 1;
  const n = keys.length - deserts;

  let deck = buildDeck(CENTRAL_WEIGHTS, n, rng) as LandTerrain[];
  // Garantía: al menos un hexágono de cada recurso base en la isla central.
  for (const t of BASE_TERRAINS) {
    if (!deck.includes(t)) {
      const counts = countBy(deck);
      const most = (Object.keys(counts) as LandTerrain[]).sort((a, b) => counts[b] - counts[a])[0];
      deck[deck.indexOf(most)] = t;
    }
  }
  for (let i = 0; i < deserts; i++) deck.push('paramo');

  let best: Map<string, LandTerrain> | null = null;
  let bestScore = Infinity;
  for (let attempt = 0; attempt < 60; attempt++) {
    const shuffled = rng.shuffle([...deck]);
    const m = new Map<string, LandTerrain>();
    keys.forEach((k, i) => m.set(k, shuffled[i]));
    const s = clumpScore(keys, m);
    if (s < bestScore) { bestScore = s; best = m; }
  }
  for (const [k, t] of best!) tiles[k].terrain = t;
}

function assignSatelliteTerrain(sats: Island[], tiles: Record<string, Tile>, rng: Rng) {
  const allKeys = sats.flatMap((s) => s.hexes);
  if (allKeys.length === 0) return;
  const deck = buildDeck(SATELLITE_WEIGHTS, allKeys.length, rng) as LandTerrain[];
  allKeys.forEach((k, i) => (tiles[k].terrain = deck[i]));

  // Cada isla con ≥2 hexágonos debe tener al menos 2 tipos de recurso.
  for (const s of sats) {
    if (s.hexes.length < 2) continue;
    const types = new Set(s.hexes.map((k) => tiles[k].terrain));
    if (types.size >= 2) continue;
    const mine = s.hexes[0];
    const swap = allKeys.find((k) => !s.hexes.includes(k) && tiles[k].terrain !== tiles[mine].terrain);
    if (swap) [tiles[mine].terrain, tiles[swap].terrain] = [tiles[swap].terrain, tiles[mine].terrain];
  }
}

function assignNumbers(tiles: Record<string, Tile>, rng: Rng) {
  for (const t of Object.values(tiles)) t.number = null;
  const producing = Object.values(tiles).filter((t) => t.terrain !== 'mar' && t.terrain !== 'paramo');
  const pool: number[] = [];
  while (pool.length + NUMBER_CYCLE.length <= producing.length) pool.push(...NUMBER_CYCLE);
  pool.push(...rng.shuffle([...NUMBER_CYCLE]).slice(0, producing.length - pool.length));
  rng.shuffle(pool);
  producing.forEach((t, i) => (t.number = pool[i]));

  const at = (h: Hex) => tiles[hexKey(h)];
  const conflict = (t: Tile, n: number | null) => {
    if (!isRed(n)) return false;
    if (t.terrain === 'minas') return true; // la esmeralda nunca en 6/8
    return hexNeighbors(t).some((h) => {
      const o = at(h);
      return o && o !== t && isRed(o.number);
    });
  };

  // Reparación: intercambiar números rojos conflictivos con no-rojos seguros.
  for (let pass = 0; pass < 200; pass++) {
    const bad = producing.find((t) => conflict(t, t.number));
    if (!bad) break;
    const options = rng.shuffle(producing.filter((o) => !isRed(o.number) && o !== bad));
    const target = options.find((o) => {
      const tmp = o.number;
      o.number = null; // evita que o cuente como su propio vecino rojo
      const ok = !conflict(o, bad.number);
      o.number = tmp;
      return ok;
    });
    if (!target) break;
    [bad.number, target.number] = [target.number, bad.number];
  }
}

function placePorts(islands: Island[], tiles: Record<string, Tile>, rng: Rng): Port[] {
  const ports: Port[] = [];
  const specific: Resource[] = rng.shuffle(['madera', 'lana', 'trigo', 'arcilla', 'hierro']);

  const coastalSlots = (island: Island) => {
    const slots: { land: Hex; dir: number; angle: number }[] = [];
    for (const k of island.hexes) {
      const h = parse(k);
      if (tiles[k].terrain === 'paramo') continue;
      HEX_DIRS.forEach((d, dir) => {
        const n = tiles[hexKey(hexAdd(h, d))];
        if (n && n.terrain === 'mar') {
          slots.push({ land: h, dir, angle: Math.atan2(h.r - island.center.r + d.r * 0.5, h.q - island.center.q + d.q * 0.5) });
        }
      });
    }
    return slots.sort((a, b) => a.angle - b.angle);
  };

  const placeOn = (island: Island, kinds: PortKind[]) => {
    const slots = coastalSlots(island);
    if (slots.length === 0) return;
    const used = new Set<string>();
    const offset = rng.int(0, slots.length - 1);
    kinds.forEach((kind, i) => {
      let idx = (offset + Math.floor((i * slots.length) / kinds.length)) % slots.length;
      for (let tries = 0; tries < slots.length; tries++, idx = (idx + 1) % slots.length) {
        const s = slots[idx];
        const k = hexKey(s.land);
        const near = [...used].some((u) => hexDistance(parse(u), s.land) < 2);
        if (!near) {
          used.add(k);
          ports.push({ land: s.land, dir: s.dir, kind, islandId: island.id });
          break;
        }
      }
    });
  };

  // Central: 5 especializados (recursos base) + 2 genéricos.
  placeOn(islands[0], rng.shuffle<PortKind>([...specific, 'generico', 'generico']));
  // Satélites medianas: la primera tiene el puerto de esmeralda; el resto, genéricos.
  islands
    .filter((i) => i.kind === 'mediana')
    .forEach((isl, i) => placeOn(isl, [i === 0 ? 'esmeralda' : 'generico']));

  return ports;
}

function countBy<T extends string>(arr: T[]): Record<T, number> {
  const out = {} as Record<T, number>;
  for (const x of arr) out[x] = (out[x] ?? 0) + 1;
  return out;
}

const pipsOf = (n: number | null) => (n ? 6 - Math.abs(7 - n) : 0);

/** Desviación de la producción media por hexágono de cada recurso frente a la media global. */
function balanceScore(landTiles: Tile[]): number {
  const sum: Partial<Record<Resource, number>> = {};
  const count: Partial<Record<Resource, number>> = {};
  let total = 0;
  let n = 0;
  for (const t of landTiles) {
    const r = TERRAIN_RESOURCE[t.terrain];
    if (!r || r === 'esmeralda') continue; // la esmeralda es escasa a propósito
    sum[r] = (sum[r] ?? 0) + pipsOf(t.number);
    count[r] = (count[r] ?? 0) + 1;
    total += pipsOf(t.number);
    n++;
  }
  const mean = total / Math.max(1, n);
  let score = 0;
  for (const r of Object.keys(sum) as Resource[]) score += Math.abs(sum[r]! / count[r]! - mean) * count[r]!;
  return score;
}

/** Estadísticas útiles para balance/debug. */
export function mapStats(map: GameMap) {
  const byTerrain: Partial<Record<Terrain, number>> = {};
  const pips: Partial<Record<Resource, number>> = {};
  for (const t of Object.values(map.tiles)) {
    if (t.terrain === 'mar') continue;
    byTerrain[t.terrain] = (byTerrain[t.terrain] ?? 0) + 1;
    const res = TERRAIN_RESOURCE[t.terrain];
    if (res && t.number) pips[res] = (pips[res] ?? 0) + pipsOf(t.number);
  }
  const pipsPerPlayer: Partial<Record<Resource, number>> = {};
  for (const r of Object.keys(pips) as Resource[]) pipsPerPlayer[r] = Math.round((pips[r]! / map.players) * 10) / 10;
  return { byTerrain, pips, pipsPerPlayer, landCount: Object.values(map.tiles).filter((t) => t.terrain !== 'mar').length };
}
