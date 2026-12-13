// Decretos de los gobernantes: habilidad única, una vez por partida, en tu
// turno tras tirar. Los de construcción dejan un "vale" (decreeBuild) que se
// gasta con la acción normal de construir.

import type { Board } from './board';
import type { GameState } from './game';
import { COSTS, LIMITS, countPieces, legalTargets } from './game';
import { STACK_LIMIT, commandLimit, maxHp, neighborsOf, passable, unitsAt, unitsOf } from './army';
import { governorById } from './governors';

export type DecreeBuildKind = 'camino' | 'galeon' | 'ciudad' | 'poblado';

/** Vale de construcción pendiente de un Decreto. */
export interface DecreeBuild {
  kind: DecreeBuildKind;
  left: number;
}

export type DecreeAction =
  /** `at`: construcción (Bolívar) o ciudad (Gengis). */
  | { type: 'decree'; at?: string }
  /** Tributo del Nilo: el rival `player` entrega `resource`. */
  | { type: 'tribute'; player: number; resource: import('./mapgen').Resource };

type DecreeResult = { ok: true; events: string[] } | { ok: false; error: string };

/** Posiciones que pide el Decreto del jugador en turno (o null si no pide ninguna). */
export function decreeTargets(s: GameState): string[] | null {
  const p = s.players[s.current];
  if (p.governor === 'bolivar') return Object.entries(s.buildings).filter(([, bl]) => bl.owner === p.id).map(([v]) => v);
  if (p.governor === 'gengis') {
    if (unitsOf(s, p.id).length + 2 > commandLimit(s, p.id)) return [];
    return Object.entries(s.buildings)
      .filter(([v, bl]) => bl.owner === p.id && bl.kind === 'ciudad' && unitsAt(s, v).length + 2 <= STACK_LIMIT)
      .map(([v]) => v);
  }
  return null;
}

/** Puntos de costa libres (Ventana al Mar): sin necesidad de camino conectado. */
export function coastalSpots(s: GameState, b: Board): string[] {
  const p = s.current;
  return Object.values(b.vertices).filter((v) => v.land && !s.buildings[v.id]
    && !v.neighbors.some((n) => s.buildings[n])
    && v.hexes.some((k) => s.map.tiles[k].terrain === 'mar')
    && v.hexes.some((k) => s.map.tiles[k].seenBy.includes(p))).map((v) => v.id);
}

/** Por qué no se puede usar el Decreto ahora (o null si se puede). */
export function decreeBlocker(s: GameState, b: Board): string | null {
  const p = s.players[s.current];
  if (!p.governor) return 'No tienes gobernante.';
  if (p.decreeUsed) return 'Ya usaste tu Decreto en esta partida.';
  const counts = countPieces(s, p.id);
  switch (p.governor) {
    case 'isabel':
      if (counts.galeon >= LIMITS.galeon) return 'Ya tienes el máximo de galeones.';
      if (!legalTargets(s, b, 'galeon').length) return 'No hay dónde botar un galeón.';
      return null;
    case 'carlomagno':
      if (counts.ciudad >= LIMITS.ciudad) return 'Ya tienes el máximo de ciudades.';
      if (!Object.values(s.buildings).some((bl) => bl.owner === p.id && bl.kind === 'poblado')) return 'No tienes poblados que coronar.';
      if (p.hand.hierro < 2) return 'Necesitas 2 Hierro.';
      return null;
    case 'pedro':
      if (counts.poblado >= LIMITS.poblado) return 'Ya tienes el máximo de poblados.';
      if (!coastalSpots(s, b).length) return 'No hay costa libre a la vista.';
      return null;
    case 'gengis':
      return decreeTargets(s)!.length ? null : 'Necesitas una ciudad con sitio y mando para 2 Arqueros.';
    case 'cleopatra':
      return s.players.some((o) => o.id !== p.id && Object.values(o.hand).some((n) => n > 0)) ? null : 'Ningún rival tiene recursos.';
    default:
      return null;
  }
}

export function applyDecreeAction(s: GameState, b: Board, a: DecreeAction): DecreeResult {
  const p = s.players[s.current];
  const fail = (error: string): DecreeResult => ({ ok: false, error });
  const events: string[] = [];

  if (a.type === 'tribute') {
    if (s.pending?.kind !== 'tribute') return fail('No hay tributo pendiente.');
    if (!s.pending.remaining.includes(a.player)) return fail('Ese reino no debe tributo.');
    const giver = s.players[a.player];
    if (giver.hand[a.resource] < 1) return fail('No tienes ese recurso.');
    giver.hand[a.resource]--;
    s.players[s.pending.to].hand[a.resource]++;
    s.pending.remaining = s.pending.remaining.filter((x) => x !== a.player);
    events.push(`${giver.name} entrega su tributo al Nilo`);
    if (!s.pending.remaining.length) s.pending = null;
    return { ok: true, events };
  }

  const err = decreeBlocker(s, b);
  if (err) return fail(err);
  const name = governorById(p.governor!).decree.name;

  switch (p.governor!) {
    case 'napoleon':
      for (const u of unitsOf(s, p.id)) if (!u.fresh) u.moves += 2;
      events.push(`📯 ${p.name} decreta ${name}: +2 de movimiento a todas sus tropas este turno`);
      break;
    case 'bolivar': {
      const at = a.at;
      if (!at || s.buildings[at]?.owner !== p.id) return fail('Elige una construcción tuya.');
      const bl = s.buildings[at];
      bl.hp = maxHp(s, at);
      // Las unidades enemigas pegadas a la construcción retroceden 1 paso (si pueden).
      let pushed = 0;
      for (const e of neighborsOf(b, at)) {
        const group = unitsAt(s, e).filter((u) => u.owner !== p.id);
        if (!group.length) continue;
        const edge = b.edges[e];
        const back = edge.a === at ? edge.b : edge.a;
        const owner = group[0].owner;
        if (!passable(s, b, owner, back) || unitsAt(s, back).length + group.length > STACK_LIMIT) continue;
        for (const u of group) u.pos = back;
        pushed += group.length;
      }
      events.push(`📯 ${p.name} decreta ${name}: su ${bl.kind} recupera toda su vida`
        + (pushed ? ` y ${pushed} unidad(es) enemiga(s) retroceden` : ''));
      break;
    }
    case 'augusto':
      p.decreeBuild = { kind: 'camino', left: 3 };
      events.push(`📯 ${p.name} decreta ${name}: 3 caminos gratis`);
      break;
    case 'isabel':
      p.decreeBuild = { kind: 'galeon', left: 1 };
      events.push(`📯 ${p.name} decreta ${name}: un galeón gratis`);
      break;
    case 'gengis': {
      const at = a.at;
      if (!at || !decreeTargets(s)!.includes(at)) return fail('Elige una ciudad tuya con sitio para 2 Arqueros.');
      for (let i = 0; i < 2; i++) {
        const id = `u${s.nextUnit++}`;
        s.units[id] = { id, owner: p.id, kind: 'arquero', pos: at, moves: 0, acted: false, fresh: true };
      }
      p.recruited += 2;
      events.push(`📯 ${p.name} decreta ${name}: 2 Arqueros gratis`);
      break;
    }
    case 'cleopatra': {
      const remaining = s.players.filter((o) => o.id !== p.id && Object.values(o.hand).some((n) => n > 0)).map((o) => o.id);
      s.pending = { kind: 'tribute', to: p.id, remaining };
      events.push(`📯 ${p.name} decreta ${name}: cada rival le entrega 1 recurso`);
      break;
    }
    case 'carlomagno':
      p.decreeBuild = { kind: 'ciudad', left: 1 };
      events.push(`📯 ${p.name} decreta ${name}: su próxima ciudad cuesta solo 2 Hierro`);
      break;
    case 'pedro':
      p.decreeBuild = { kind: 'poblado', left: 1 };
      events.push(`📯 ${p.name} decreta ${name}: puede fundar un poblado en cualquier costa libre`);
      break;
  }
  p.decreeUsed = true;
  return { ok: true, events };
}

/** Costo con el vale del Decreto aplicado (o null si no hay vale para esa pieza). */
export function decreeCost(s: GameState, p: number, kind: string) {
  const v = s.players[p].decreeBuild;
  if (!v || v.kind !== kind) return null;
  if (kind === 'ciudad') return { hierro: 2 };
  if (kind === 'poblado') return COSTS.poblado;
  return {};
}
