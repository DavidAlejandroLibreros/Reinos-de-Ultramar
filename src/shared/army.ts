// Ejército terrestre (fase 5): reclutar, mover, combatir, atacar y saquear
// construcciones, Último Bastión y Exilio. Puro y serializable, como game.ts.
//
// Posiciones: las unidades ocupan vértices ("v12") o aristas ("e3_7") de tierra.
// Un paso va de un vértice a una arista que lo toca, o de una arista a uno de
// sus dos extremos.

import type { Board } from './board';
import type { Resource } from './mapgen';
import { isSeenBy } from './mapgen';
import {
  GameState, Hand, RESOURCES, canAfford, countPieces, handSize, reveal, steal,
} from './game';

export type UnitKind = 'lancero' | 'arquero' | 'caballeria';

export interface Unit {
  id: string;
  owner: number;
  kind: UnitKind;
  /** Vértice o arista que ocupa. */
  pos: string;
  /** Pasos que le quedan este turno. */
  moves: number;
  /** Ya atacó, saqueó o destruyó un camino este turno. */
  acted: boolean;
  /** Recién reclutada: no se mueve ni ataca hasta el próximo turno de su dueño. */
  fresh: boolean;
}

export const UNIT_KINDS: UnitKind[] = ['lancero', 'arquero', 'caballeria'];
export const UNIT_LABEL: Record<UnitKind, string> = { lancero: 'Lanceros', arquero: 'Arqueros', caballeria: 'Caballería' };
export const UNIT_STATS: Record<UnitKind, { strength: number; move: number; beats: UnitKind }> = {
  lancero: { strength: 2, move: 2, beats: 'caballeria' },
  arquero: { strength: 2, move: 2, beats: 'lancero' },
  caballeria: { strength: 3, move: 4, beats: 'arquero' },
};
export const UNIT_COSTS: Record<UnitKind, Partial<Hand>> = {
  lancero: { trigo: 1, hierro: 1, lana: 1 },
  arquero: { madera: 1, trigo: 1, hierro: 1 },
  caballeria: { trigo: 1, hierro: 1, lana: 1, esmeralda: 1 },
};
/** Unidades propias que caben en una misma posición. */
export const STACK_LIMIT = 3;
/** Rondas de protección tras un saqueo, una degradación o una refundación. */
export const SHIELD_ROUNDS = 2;
const TYPE_BONUS = 2;
const BASTION_HP = 20;

export type ArmyAction =
  | { type: 'recruit'; kind: UnitKind; at: string }
  | { type: 'move'; units: string[]; to: string }
  /** Combate contra las unidades enemigas en `target`. `dice` desempata (1–6 cada bando). */
  | { type: 'attack'; units: string[]; target: string; dice?: [number, number] }
  /** Ataque a un poblado o ciudad sin defensa: hacer daño o saquear. `pick` ∈ [0,1) elige las cartas robadas. */
  | { type: 'assault'; units: string[]; target: string; mode: 'damage' | 'sack'; pick?: number }
  | { type: 'razeRoad'; unit: string }
  /** Último Bastión: 1 recurso a elección por turno. */
  | { type: 'bastionGift'; resource: Resource };

type ArmyResult = { ok: true; events: string[] } | { ok: false; error: string };

// ── Consultas ───────────────────────────────────────────────────────────────

export const isVertex = (pos: string) => pos.startsWith('v');

export function neighborsOf(b: Board, pos: string): string[] {
  if (isVertex(pos)) return b.vertices[pos].edges;
  const e = b.edges[pos];
  return [e.a, e.b];
}

const hexesOf = (b: Board, pos: string) => (isVertex(pos) ? b.vertices[pos].hexes : b.edges[pos].hexes);

export const unitsAt = (s: GameState, pos: string) => Object.values(s.units).filter((u) => u.pos === pos);
export const unitsOf = (s: GameState, p: number) => Object.values(s.units).filter((u) => u.owner === p);

export function unitCost(s: GameState, p: number, kind: UnitKind): Partial<Hand> {
  const cost = { ...UNIT_COSTS[kind] };
  const gov = s.players[p].governor;
  // Napoleón: Caballería sin Lana. Augusto: Lanceros sin Lana.
  if ((gov === 'napoleon' && kind === 'caballeria') || (gov === 'augusto' && kind === 'lancero')) delete cost.lana;
  return cost;
}

export function unitStrength(s: GameState, u: Unit): number {
  const gov = s.players[u.owner].governor;
  return UNIT_STATS[u.kind].strength + (gov === 'augusto' && u.kind === 'lancero' ? 1 : 0);
}

export function unitMove(s: GameState, u: Unit): number {
  const gov = s.players[u.owner].governor;
  return UNIT_STATS[u.kind].move + (gov === 'gengis' && u.kind === 'arquero' ? 1 : 0);
}

/** Límite de mando: 2 unidades por ciudad + 1 por poblado. */
export function commandLimit(s: GameState, p: number): number {
  const c = countPieces(s, p);
  return c.ciudad * 2 + c.poblado;
}

export function maxHp(s: GameState, v: string): number {
  const bl = s.buildings[v];
  if (!bl) return 0;
  if (s.players[bl.owner].bastion) return BASTION_HP;
  return (bl.kind === 'ciudad' ? 10 : 5) + (bl.wall ? 4 : 0);
}

export const hpOf = (s: GameState, v: string) => s.buildings[v]?.hp ?? maxHp(s, v);
export const isShielded = (s: GameState, v: string) => (s.buildings[v]?.shieldUntil ?? 0) > s.turn;

const canAct = (u: Unit) => !u.fresh && !u.acted;

/** Vértices donde el jugador actual puede reclutar `kind`. */
export function recruitTargets(s: GameState, kind: UnitKind): string[] {
  const p = s.current;
  if (unitsOf(s, p).length >= commandLimit(s, p)) return [];
  const bolivar = s.players[p].governor === 'bolivar' && kind === 'lancero';
  return Object.entries(s.buildings)
    .filter(([v, bl]) => bl.owner === p && (bl.kind === 'ciudad' || bolivar) && unitsAt(s, v).length < STACK_LIMIT)
    .map(([v]) => v);
}

/** ¿Puede una unidad del jugador `p` entrar o pasar por esta posición? */
export function passable(s: GameState, b: Board, p: number, pos: string): boolean {
  if (isVertex(pos)) {
    const v = b.vertices[pos];
    if (!v.land) return false;
    const bl = s.buildings[pos];
    if (bl && bl.owner !== p) return false; // un edificio enemigo se ataca, no se pisa
  } else if (!b.edges[pos].land) return false;
  if (Object.values(s.units).some((u) => u.pos === pos && u.owner !== p)) return false;
  return hexesOf(b, pos).some((k) => isSeenBy(s.map.tiles[k], p));
}

/** Posiciones alcanzables por el grupo de unidades (todas en la misma casilla) → pasos. */
export function moveTargets(s: GameState, b: Board, ids: string[]): Record<string, number> {
  const units = ids.map((id) => s.units[id]);
  if (!units.length || units.some((u) => !u || u.owner !== s.current || u.fresh || u.pos !== units[0].pos)) return {};
  const budget = Math.min(...units.map((u) => u.moves));
  const out: Record<string, number> = {};
  const dist = new Map<string, number>([[units[0].pos, 0]]);
  const queue = [units[0].pos];
  while (queue.length) {
    const cur = queue.shift()!;
    const d = dist.get(cur)!;
    if (d >= budget) continue;
    for (const n of neighborsOf(b, cur)) {
      if (dist.has(n) || !passable(s, b, s.current, n)) continue;
      dist.set(n, d + 1);
      queue.push(n);
      const own = unitsAt(s, n).length;
      if (own + units.length <= STACK_LIMIT) out[n] = d + 1;
    }
  }
  return out;
}

/** Objetivos que puede atacar el grupo: posiciones con unidades enemigas y edificios enemigos sin defensa. */
export function attackTargets(s: GameState, b: Board, ids: string[]) {
  const units = ids.map((id) => s.units[id]).filter((u) => u && u.owner === s.current && canAct(u));
  const enemyUnits = new Set<string>();
  const buildings = new Set<string>();
  const roads = new Set<string>();
  if (!units.length) return { units: [], buildings: [], roads: [] };
  const adjacentToAll = (pos: string) => units.every((u) => neighborsOf(b, u.pos).includes(pos));
  for (const n of neighborsOf(b, units[0].pos)) {
    if (!adjacentToAll(n)) continue;
    const occ = unitsAt(s, n);
    if (occ.length && occ[0].owner !== s.current) enemyUnits.add(n);
    const bl = s.buildings[n];
    if (bl && bl.owner !== s.current && !occ.length && !isShielded(s, n) && !s.players[bl.owner].truce) buildings.add(n);
  }
  // Camino enemigo bajo los pies (la unidad está sobre la arista).
  for (const u of units) {
    if (!isVertex(u.pos) && s.roads[u.pos] !== undefined && s.roads[u.pos] !== s.current) roads.add(u.pos);
  }
  return { units: [...enemyUnits], buildings: [...buildings], roads: [...roads] };
}

/** Fuerza de un bando con la ventaja de tipo contra el otro. */
function sideStrength(s: GameState, side: Unit[], other: Unit[]): number {
  const kinds = new Set(other.map((u) => u.kind));
  return side.reduce((sum, u) => sum + unitStrength(s, u) + (kinds.has(UNIT_STATS[u.kind].beats) ? TYPE_BONUS : 0), 0);
}

/** Bonificación del defensor en su posición (guarnición, muralla, Bolívar, Último Bastión). */
export function garrisonBonus(s: GameState, pos: string, defenders: Unit[]): number {
  const bl = s.buildings[pos];
  if (!bl || !defenders.length || bl.owner !== defenders[0].owner) return 0;
  const owner = s.players[bl.owner];
  let bonus = defenders.length; // +1 por unidad en guarnición
  if (bl.wall) bonus += 1;
  if (owner.governor === 'bolivar') bonus += defenders.length;
  if (owner.bastion) bonus += 3;
  return bonus;
}

/** Vista previa de un combate (sin dados). */
export function previewCombat(s: GameState, ids: string[], target: string) {
  const atk = ids.map((id) => s.units[id]);
  const def = unitsAt(s, target);
  return { attack: sideStrength(s, atk, def), defense: sideStrength(s, def, atk) + garrisonBonus(s, target, def) };
}

// ── Acciones ────────────────────────────────────────────────────────────────

export function applyArmyAction(s: GameState, b: Board, a: ArmyAction): ArmyResult {
  const p = s.players[s.current];
  const fail = (error: string): ArmyResult => ({ ok: false, error });
  const events: string[] = [];
  const own = (ids: string[]) => {
    const us = ids.map((id) => s.units[id]);
    if (!us.length || us.some((u) => !u || u.owner !== p.id)) return null;
    if (new Set(ids).size !== ids.length) return null;
    return us;
  };

  switch (a.type) {
    case 'recruit': {
      if (!recruitTargets(s, a.kind).includes(a.at)) {
        return fail(unitsOf(s, p.id).length >= commandLimit(s, p.id)
          ? `Límite de mando alcanzado (${commandLimit(s, p.id)}): 2 por ciudad y 1 por poblado.`
          : 'Solo puedes reclutar en tus ciudades (y sin pasar de 3 unidades por casilla).');
      }
      const cost = unitCost(s, p.id, a.kind);
      if (!canAfford(p.hand, cost)) return fail('No tienes recursos suficientes.');
      for (const [r, n] of Object.entries(cost) as [Resource, number][]) p.hand[r] -= n;
      const id = `u${s.nextUnit++}`;
      s.units[id] = { id, owner: p.id, kind: a.kind, pos: a.at, moves: 0, acted: false, fresh: true };
      p.recruited++;
      events.push(`${p.name} recluta ${UNIT_LABEL[a.kind]}`);
      break;
    }

    case 'move': {
      const us = own(a.units);
      if (!us) return fail('Esas unidades no son tuyas.');
      if (us.some((u) => u.fresh)) return fail('Las unidades recién reclutadas no se mueven este turno.');
      const steps = moveTargets(s, b, a.units)[a.to];
      if (!steps) return fail('No pueden llegar ahí.');
      for (const u of us) {
        u.pos = a.to;
        u.moves -= steps;
      }
      events.push(`${p.name} mueve ${us.length > 1 ? `${us.length} unidades` : UNIT_LABEL[us[0].kind]}`);
      events.push(...reveal(s, p.id, hexesOf(b, a.to)));
      break;
    }

    case 'attack': {
      const us = own(a.units);
      if (!us) return fail('Esas unidades no son tuyas.');
      if (!attackTargets(s, b, a.units).units.includes(a.target)) return fail('No hay enemigos que atacar ahí.');
      const def = unitsAt(s, a.target);
      const victim = s.players[def[0].owner];
      const { attack, defense } = previewCombat(s, a.units, a.target);
      let atkTotal = attack;
      let defTotal = defense;
      let tie = '';
      if (attack === defense) {
        const [da, dd] = a.dice ?? [1, 1];
        atkTotal += da;
        defTotal += dd;
        tie = ` · empate, dados ${da} contra ${dd}`;
      }
      const attackerWins = atkTotal > defTotal;
      const winners = attackerWins ? us : def;
      const losers = attackerWins ? def : us;
      for (const u of losers) delete s.units[u.id];
      // Victoria ajustada (diferencia de 1): el ganador también pierde su unidad más débil.
      let extra = '';
      if (Math.abs(atkTotal - defTotal) === 1 && winners.length) {
        const weakest = [...winners].sort((x, y) => unitStrength(s, x) - unitStrength(s, y))[0];
        delete s.units[weakest.id];
        extra = `, aunque pierde unos ${UNIT_LABEL[weakest.kind]}`;
      }
      for (const u of us) if (s.units[u.id]) u.acted = true;
      events.push(`⚔ ${p.name} (${attack}) ataca a ${victim.name} (${defense})${tie}: `
        + `${attackerWins ? `gana ${p.name}` : `resiste ${victim.name}`}${extra}.`);
      break;
    }

    case 'assault': {
      const us = own(a.units);
      if (!us) return fail('Esas unidades no son tuyas.');
      if (!attackTargets(s, b, a.units).buildings.includes(a.target)) {
        if (s.buildings[a.target] && s.players[s.buildings[a.target].owner].truce) return fail('Ese reino está en Tregua.');
        return isShielded(s, a.target) ? fail('Esa construcción está protegida.') : fail('No puedes atacar esa construcción.');
      }
      const bl = s.buildings[a.target];
      const victim = s.players[bl.owner];
      const pick = a.pick ?? 0;
      for (const u of us) u.acted = true;

      if (a.mode === 'sack') {
        if (victim.bastion) return fail('El Último Bastión no se puede saquear.');
        let n = bl.kind === 'ciudad' ? 2 : 1;
        if (p.governor === 'gengis') n++;
        let got = 0;
        for (let i = 0; i < n && handSize(victim.hand) > 0; i++) {
          steal(s, victim.id, (pick + i * 0.381966) % 1);
          got++;
        }
        bl.shieldUntil = s.turn + SHIELD_ROUNDS;
        events.push(`💰 ${p.name} saquea ${bl.kind === 'ciudad' ? 'una ciudad' : 'un poblado'} de ${victim.name} y roba ${got} carta(s).`);
        break;
      }

      const dmg = us.reduce((sum, u) => sum + unitStrength(s, u), 0);
      bl.hp = hpOf(s, a.target) - dmg;
      bl.lastHit = s.turn;
      if (bl.hp > 0) {
        events.push(`🔥 ${p.name} golpea ${bl.kind === 'ciudad' ? 'la ciudad' : 'el poblado'} de ${victim.name}: −${dmg} (queda ${bl.hp}).`);
        break;
      }
      if (victim.bastion) {
        // Cae el Último Bastión → Exilio.
        delete s.buildings[a.target];
        events.push(`🏰 ¡Cae el Último Bastión de ${victim.name}!`);
        events.push(...exile(s, victim.id, 2));
      } else if (bl.kind === 'poblado') {
        delete s.buildings[a.target];
        events.push(`🔥 ${p.name} arrasa un poblado de ${victim.name}.`);
      } else {
        bl.kind = 'poblado';
        bl.wall = false;
        bl.hp = 5;
        bl.shieldUntil = s.turn + SHIELD_ROUNDS;
        events.push(`🔥 La ciudad de ${victim.name} cae a poblado. ${steal(s, victim.id, pick)}.`);
      }
      updateBastions(s, events);
      break;
    }

    case 'razeRoad': {
      const u = s.units[a.unit];
      if (!u || u.owner !== p.id) return fail('Esa unidad no es tuya.');
      if (!canAct(u)) return fail('Esa unidad ya actuó este turno.');
      const owner = s.roads[u.pos];
      if (isVertex(u.pos) || owner === undefined || owner === p.id) return fail('No hay un camino enemigo bajo esa unidad.');
      delete s.roads[u.pos];
      u.acted = true;
      events.push(`${p.name} destruye un camino de ${s.players[owner].name}.`);
      break;
    }

    case 'bastionGift': {
      if (!p.bastion) return fail('Solo el Último Bastión recibe este tributo.');
      if (p.bastionGift) return fail('Ya recibiste tu recurso este turno.');
      if (!RESOURCES.includes(a.resource)) return fail('Recurso no válido.');
      p.hand[a.resource]++;
      p.bastionGift = true;
      events.push(`${p.name} recibe 1 recurso de su Último Bastión.`);
      break;
    }
  }
  return { ok: true, events };
}

/** Al empezar el turno de un jugador, sus unidades recuperan el movimiento. */
export function startTurnForUnits(s: GameState, player: number) {
  for (const u of unitsOf(s, player)) {
    u.moves = unitMove(s, u);
    u.acted = false;
    u.fresh = false;
  }
}

/** Activa o termina el Último Bastión según cuántas construcciones tiene cada jugador. */
export function updateBastions(s: GameState, events: string[]) {
  for (const pl of s.players) {
    const mine = Object.entries(s.buildings).filter(([, bl]) => bl.owner === pl.id);
    if (mine.length === 1 && !pl.bastion && !pl.exiled) {
      const bl = mine[0][1];
      pl.bastion = true;
      bl.kind = 'ciudad';
      bl.wall = true;
      bl.hp = BASTION_HP;
      events.push(`🏰 ${pl.name} resiste en su Último Bastión: ciudad amurallada con ${BASTION_HP} de vida.`);
    } else if (mine.length >= 2 && pl.bastion) {
      pl.bastion = false;
      for (const [v, bl] of mine) bl.hp = Math.min(bl.hp ?? maxHp(s, v), maxHp(s, v));
      events.push(`${pl.name} sale del Último Bastión.`);
    }
  }
}

/** Exilio: pierde mano, unidades y barcos; conserva sus PV y refunda en su próximo turno. */
function exile(s: GameState, player: number, keptVp: number): string[] {
  const pl = s.players[player];
  pl.hand = { madera: 0, lana: 0, trigo: 0, arcilla: 0, hierro: 0, esmeralda: 0 };
  pl.freeRoads = 0;
  for (const u of unitsOf(s, player)) delete s.units[u.id];
  for (const [e, o] of Object.entries(s.ships)) if (o === player) delete s.ships[e];
  for (const g of Object.values(s.galleons)) if (g.owner === player) delete s.galleons[g.id];
  pl.bastion = false;
  pl.exiled = true;
  pl.honorVp += keptVp;
  return [`⛵ ${pl.name} parte al Exilio: pierde recursos, unidades y barcos, pero conserva sus PV. Refundará su reino en su próximo turno.`];
}

/** Posiciones para la refundación tras el Exilio (ignora la niebla). */
export function refoundTargets(s: GameState, b: Board, kind: string): string[] {
  const rf = s.refound!;
  if (kind === 'ciudad' && rf.step === 'ciudad') {
    return Object.values(b.vertices)
      .filter((v) => v.land && !s.buildings[v.id] && !v.neighbors.some((n) => s.buildings[n])
        && !Object.values(s.units).some((u) => u.pos === v.id))
      .map((v) => v.id);
  }
  if (kind === 'camino' && rf.step === 'camino') {
    const p = rf.player;
    return Object.values(b.edges)
      .filter((e) => e.land && s.roads[e.id] === undefined && s.ships[e.id] === undefined
        && [e.a, e.b].some((v) => s.buildings[v]?.owner === p || b.vertices[v].edges.some((x) => s.roads[x] === p)))
      .map((e) => e.id);
  }
  return [];
}
