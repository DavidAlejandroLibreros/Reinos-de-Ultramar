// Mar (fase 6): galeones de guerra (bloqueo, hundir barcos, duelo naval) y
// barcos de ruta movibles. Puro y serializable, como game.ts.

import type { Board } from './board';
import { isSeenBy } from './mapgen';
import type { GameState } from './game';

export interface Galleon {
  id: string;
  owner: number;
  /** Arista de mar que ocupa. */
  pos: string;
  moves: number;
  acted: boolean;
  /** Recién botado: no navega ni ataca hasta el próximo turno de su dueño. */
  fresh: boolean;
}

export const GALLEON_MOVE = 3;
export const GALLEON_STRENGTH = 2;

export type FleetAction =
  | { type: 'sail'; galleon: string; to: string }
  /** Duelo contra el galeón enemigo en `target`; `dice` desempata. */
  | { type: 'naval'; galleon: string; target: string; dice?: [number, number] }
  /** Hundir un barco de ruta enemigo en el extremo abierto de su ruta. */
  | { type: 'sink'; galleon: string; target: string }
  /** Mover un barco de ruta propio del extremo abierto a otra arista válida (1 por turno). */
  | { type: 'moveShip'; from: string; to: string };

type FleetResult = { ok: true; events: string[] } | { ok: false; error: string };

/** Aristas de mar que comparten un vértice con `edge`. */
export function seaNeighbors(b: Board, edge: string): string[] {
  const e = b.edges[edge];
  const out = new Set<string>();
  for (const v of [e.a, e.b]) for (const x of b.vertices[v].edges) if (x !== edge && b.edges[x].sea) out.add(x);
  return [...out];
}

export const galleonAt = (s: GameState, edge: string) => Object.values(s.galleons).find((g) => g.pos === edge);
export const galleonsOf = (s: GameState, p: number) => Object.values(s.galleons).filter((g) => g.owner === p);

export function galleonStrength(s: GameState, g: Galleon): number {
  return GALLEON_STRENGTH + (s.players[g.owner].governor === 'isabel' ? 1 : 0);
}

/** Aristas donde `p` no puede construir barcos por el bloqueo de un galeón enemigo. */
export function blockadedEdges(s: GameState, b: Board, p: number): Set<string> {
  const out = new Set<string>();
  for (const g of Object.values(s.galleons)) {
    if (g.owner === p) continue;
    out.add(g.pos);
    for (const n of seaNeighbors(b, g.pos)) out.add(n);
  }
  return out;
}

/**
 * Un barco está en el extremo abierto de su ruta si en alguno de sus dos
 * extremos su dueño no tiene ni otro barco ni un poblado/ciudad.
 */
export function isOpenEndShip(s: GameState, b: Board, edge: string): boolean {
  const owner = s.ships[edge];
  if (owner === undefined) return false;
  const e = b.edges[edge];
  return [e.a, e.b].some((v) => s.buildings[v]?.owner !== owner
    && !b.vertices[v].edges.some((x) => x !== edge && s.ships[x] === owner));
}

/** Aristas a las que puede navegar el galeón → pasos. */
export function sailTargets(s: GameState, b: Board, id: string): Record<string, number> {
  const g = s.galleons[id];
  if (!g || g.owner !== s.current || g.fresh) return {};
  const out: Record<string, number> = {};
  const dist = new Map<string, number>([[g.pos, 0]]);
  const queue = [g.pos];
  while (queue.length) {
    const cur = queue.shift()!;
    const d = dist.get(cur)!;
    if (d >= g.moves) continue;
    for (const n of seaNeighbors(b, cur)) {
      if (dist.has(n) || galleonAt(s, n)) continue;
      const ship = s.ships[n];
      if (ship !== undefined && ship !== g.owner) continue; // los barcos enemigos cierran el paso
      if (!b.edges[n].hexes.some((k) => isSeenBy(s.map.tiles[k], g.owner))) continue;
      dist.set(n, d + 1);
      queue.push(n);
      if (ship === undefined) out[n] = d + 1; // se puede pasar junto a barcos propios, no detenerse encima
    }
  }
  return out;
}

/** Objetivos del galeón: galeones enemigos y barcos enemigos hundibles adyacentes. */
export function fleetTargets(s: GameState, b: Board, id: string) {
  const g = s.galleons[id];
  if (!g || g.owner !== s.current || g.fresh || g.acted) return { galleons: [], ships: [] };
  const galleons: string[] = [];
  const ships: string[] = [];
  for (const n of [g.pos, ...seaNeighbors(b, g.pos)]) {
    const other = galleonAt(s, n);
    if (other && other.owner !== g.owner) galleons.push(n);
    const so = s.ships[n];
    if (so !== undefined && so !== g.owner && isOpenEndShip(s, b, n)) ships.push(n);
  }
  return { galleons, ships };
}

export function applyFleetAction(s: GameState, b: Board, a: FleetAction, shipTargets: () => string[]): FleetResult {
  const p = s.players[s.current];
  const fail = (error: string): FleetResult => ({ ok: false, error });
  const events: string[] = [];
  const mine = (id: string) => {
    const g = s.galleons[id];
    return g && g.owner === p.id ? g : null;
  };

  switch (a.type) {
    case 'sail': {
      const g = mine(a.galleon);
      if (!g) return fail('Ese galeón no es tuyo.');
      const steps = sailTargets(s, b, a.galleon)[a.to];
      if (!steps) return fail('El galeón no puede llegar ahí.');
      g.pos = a.to;
      g.moves -= steps;
      events.push(`${p.name} navega con su galeón`);
      break;
    }
    case 'naval': {
      const g = mine(a.galleon);
      if (!g) return fail('Ese galeón no es tuyo.');
      if (!fleetTargets(s, b, a.galleon).galleons.includes(a.target)) return fail('No hay un galeón enemigo a tiro.');
      const foe = galleonAt(s, a.target)!;
      const atk = galleonStrength(s, g);
      const def = galleonStrength(s, foe);
      let [ta, td] = [atk, def];
      if (atk === def) {
        const [da, dd] = a.dice ?? [1, 1];
        ta += da;
        td += dd;
      }
      const won = ta > td;
      const loser = won ? foe : g;
      delete s.galleons[loser.id];
      if (won) g.acted = true;
      events.push(`⚓ Duelo naval: ${p.name} (${atk}) contra ${s.players[foe.owner].name} (${def})`
        + `${atk === def ? ` · dados ${ta - atk} contra ${td - def}` : ''}: se hunde el galeón de ${s.players[loser.owner].name}.`);
      break;
    }
    case 'sink': {
      const g = mine(a.galleon);
      if (!g) return fail('Ese galeón no es tuyo.');
      if (!fleetTargets(s, b, a.galleon).ships.includes(a.target)) return fail('Solo se hunde un barco en el extremo abierto de su ruta.');
      const owner = s.ships[a.target];
      delete s.ships[a.target];
      g.acted = true;
      events.push(`⚓ ${p.name} hunde un barco de ${s.players[owner].name}.`);
      break;
    }
    case 'moveShip': {
      if (p.shipMoved) return fail('Ya moviste un barco este turno.');
      if (s.ships[a.from] !== p.id) return fail('Ese barco no es tuyo.');
      if (!isOpenEndShip(s, b, a.from)) return fail('Solo se mueve un barco del extremo abierto de su ruta.');
      delete s.ships[a.from];
      const ok = a.to !== a.from && shipTargets().includes(a.to);
      if (!ok) {
        s.ships[a.from] = p.id;
        return fail('El barco no puede ir ahí.');
      }
      s.ships[a.to] = p.id;
      p.shipMoved = true;
      events.push(`${p.name} mueve un barco`);
      break;
    }
  }
  return { ok: true, events };
}

/** Al empezar el turno, los galeones del jugador recuperan su movimiento. */
export function startTurnForFleet(s: GameState, player: number) {
  for (const g of galleonsOf(s, player)) {
    g.moves = GALLEON_MOVE;
    g.acted = false;
    g.fresh = false;
  }
  s.players[player].shipMoved = false;
}
