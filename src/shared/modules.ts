// Módulos opcionales: cartas de evento (1 por ronda) e invasiones (barra de
// amenaza; se alternan piratas por mar y bárbaros por tierra).

import type { Board } from './board';
import { Rng } from './rng';
import { RESOURCE_LABEL } from './mapgen';
import type { GameState } from './game';
import { RESOURCES, handSize, publicVictoryPoints } from './game';
import { galleonStrength, galleonsOf } from './fleet';
import { maxHp, unitStrength, unitsAt } from './army';

export type EventKind =
  | 'cosecha_dorada' | 'peste' | 'tormenta' | 'feria' | 'rebelion' | 'vientos' | 'vetas' | 'paz';

export const EVENT_INFO: Record<EventKind, { name: string; icon: string; text: string; count: number }> = {
  cosecha_dorada: { name: 'Cosecha dorada', icon: '🌾', text: 'Todos los reinos reciben 1 Trigo.', count: 2 },
  peste: { name: 'Peste', icon: '🐀', text: 'Quien tenga más de 7 cartas pierde 2 del recurso que más acumula.', count: 2 },
  tormenta: { name: 'Tormenta', icon: '⛈', text: 'Esta ronda los galeones no navegan y los barcos no se mueven.', count: 2 },
  feria: { name: 'Feria del Reino', icon: '🎪', text: 'Esta ronda todos comercian con la banca a 3:1 (o mejor).', count: 2 },
  rebelion: { name: 'Rebelión', icon: '🔥', text: 'El reino con más PV pierde 1 de vida en cada construcción.', count: 2 },
  vientos: { name: 'Vientos favorables', icon: '🌬', text: 'Esta ronda los galeones tienen +1 de movimiento.', count: 2 },
  vetas: { name: 'Hallazgo de vetas', icon: '💎', text: 'Cada ciudad junto a una mina da 1 Esmeralda a su dueño.', count: 2 },
  paz: { name: 'Paz del Rey', icon: '🕊', text: 'Esta ronda nadie puede atacar (ni en tierra ni en el mar).', count: 2 },
};
export const EVENT_KINDS = Object.keys(EVENT_INFO) as EventKind[];

export const THREAT_MAX = 7;
export type InvaderKind = 'piratas' | 'barbaros';
export const INVADER_LABEL: Record<InvaderKind, string> = { piratas: 'Piratas', barbaros: 'Bárbaros' };

/** Estado de los módulos dentro de GameState. */
export interface ModulesState {
  /** Evento vigente durante la ronda `round`. */
  event: { kind: EventKind; round: number } | null;
  eventDeck: EventKind[];
  /** Mazos de evento barajados hasta ahora (semilla del siguiente). */
  eventShuffles: number;
  threat: number;
  /** Invasiones ya ocurridas (decide quién viene: piratas las impares, bárbaros las pares). */
  invasionCount: number;
}

export const newModulesState = (): ModulesState => ({ event: null, eventDeck: [], eventShuffles: 0, threat: 0, invasionCount: 0 });

/** Evento activo en esta ronda (o null). */
export const activeEvent = (s: GameState): EventKind | null =>
  s.modules.event && s.modules.event.round === s.turn ? s.modules.event.kind : null;

export const nextInvader = (s: GameState): InvaderKind => (s.modules.invasionCount % 2 === 0 ? 'piratas' : 'barbaros');

/** Acciones prohibidas por el evento de la ronda (devuelve el motivo). */
export function eventBlocks(s: GameState, type: string): string | null {
  const ev = activeEvent(s);
  if (ev === 'tormenta' && (type === 'sail' || type === 'moveShip')) return '⛈ Tormenta: el mar no se puede navegar esta ronda.';
  if (ev === 'paz' && ['attack', 'assault', 'razeRoad', 'naval', 'sink'].includes(type)) return '🕊 Paz del Rey: no hay ataques esta ronda.';
  return null;
}

/** Inicio de ronda: revela evento y avanza la amenaza (puede desatar una invasión). */
export function startRound(s: GameState, b: Board): string[] {
  const events: string[] = [];
  if (s.options.events) events.push(...revealEvent(s, b));
  if (s.options.invasions) {
    s.modules.threat++;
    if (s.modules.threat >= THREAT_MAX) {
      events.push(...invade(s));
      s.modules.threat = 0;
    } else {
      events.push(`☠ La amenaza crece: ${s.modules.threat}/${THREAT_MAX} (${INVADER_LABEL[nextInvader(s)]})`);
    }
  }
  return events;
}

function revealEvent(s: GameState, b: Board): string[] {
  const m = s.modules;
  if (!m.eventDeck.length) {
    const deck = EVENT_KINDS.flatMap((k) => Array.from({ length: EVENT_INFO[k].count }, () => k));
    m.eventDeck = new Rng(`${s.map.seed}#eventos#${m.eventShuffles++}`).shuffle(deck);
  }
  const kind = m.eventDeck.pop()!;
  m.event = { kind, round: s.turn };
  const info = EVENT_INFO[kind];
  const out = [`${info.icon} Evento: ${info.name}. ${info.text}`];

  switch (kind) {
    case 'cosecha_dorada':
      for (const p of s.players) if (!p.exiled) p.hand.trigo++;
      break;
    case 'peste':
      for (const p of s.players) {
        if (handSize(p.hand) <= 7) continue;
        const r = [...RESOURCES].sort((x, y) => p.hand[y] - p.hand[x])[0];
        const lost = Math.min(2, p.hand[r]);
        p.hand[r] -= lost;
        out.push(`🐀 ${p.name} pierde ${lost} de ${RESOURCE_LABEL[r]} por la Peste`);
      }
      break;
    case 'rebelion': {
      const vps = s.players.map((p) => publicVictoryPoints(s, p.id));
      const top = Math.max(...vps);
      const leaders = vps.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0);
      if (leaders.length === 1) {
        const who = leaders[0];
        for (const [v, bl] of Object.entries(s.buildings)) {
          if (bl.owner !== who) continue;
          bl.hp = Math.max(1, (bl.hp ?? maxHp(s, v)) - 1);
          bl.lastHit = s.turn;
        }
        out.push(`🔥 El pueblo de ${s.players[who].name} se rebela: −1 de vida en sus construcciones`);
      } else out.push('🔥 Ningún reino destaca: la rebelión se disuelve.');
      break;
    }
    case 'vetas':
      for (const [v, bl] of Object.entries(s.buildings)) {
        if (bl.kind !== 'ciudad') continue;
        if (b.vertices[v].hexes.some((k) => s.map.tiles[k].terrain === 'minas')) {
          s.players[bl.owner].hand.esmeralda++;
          out.push(`💎 ${s.players[bl.owner].name} encuentra una veta: +1 Esmeralda`);
        }
      }
      break;
    default:
      break; // tormenta, feria, vientos y paz duran la ronda
  }
  return out;
}

/** Fuerza con la que cada reino defiende ante el invasor. */
export function defenseOf(s: GameState, p: number, kind: InvaderKind): number {
  let sum = 0;
  for (const [v, bl] of Object.entries(s.buildings)) {
    if (bl.owner !== p || bl.kind !== 'ciudad') continue;
    for (const u of unitsAt(s, v)) if (u.owner === p) sum += unitStrength(s, u);
    if (kind === 'barbaros' && bl.wall) sum += 1; // las murallas frenan a los bárbaros
  }
  if (kind === 'piratas') for (const g of galleonsOf(s, p)) sum += galleonStrength(s, g);
  return sum;
}

export const invaderStrength = (s: GameState) => Object.values(s.buildings).filter((bl) => bl.kind === 'ciudad').length;

function invade(s: GameState): string[] {
  const kind = nextInvader(s);
  s.modules.invasionCount++;
  const label = INVADER_LABEL[kind];
  const force = invaderStrength(s);
  const contrib = s.players.map((p) => defenseOf(s, p.id, kind));
  const defense = contrib.reduce((a, c) => a + c, 0);
  const out = [`⚔ ¡Invasión de ${label}! Fuerza ${force} contra una defensa de ${defense}.`];

  if (force === 0) return [...out, `Los ${label.toLowerCase()} no encuentran ciudades y se marchan.`];
  if (defense >= force) {
    const top = Math.max(...contrib);
    const best = contrib.map((c, i) => (c === top ? i : -1)).filter((i) => i >= 0);
    out.push(`🛡 Los reinos rechazan a los ${label.toLowerCase()}.`);
    if (best.length === 1) {
      s.players[best[0]].defenderVp++;
      out.push(`🏆 ${s.players[best[0]].name} es Defensor del Reino (+1 PV)`);
    } else {
      for (const i of best) {
        const card = s.deck.pop();
        if (card) s.players[i].edicts.push({ kind: card, bought: s.turnSeq });
      }
      out.push(`🏆 Empate en la defensa: ${best.map((i) => s.players[i].name).join(', ')} reciben 1 Edicto`);
    }
    return out;
  }

  // Derrota: el reino con ciudades que menos aportó pierde una (salvo en el Último Bastión).
  const withCities = s.players.filter((p) => Object.values(s.buildings).some((bl) => bl.owner === p.id && bl.kind === 'ciudad'));
  const low = Math.min(...withCities.map((p) => contrib[p.id]));
  for (const p of withCities.filter((x) => contrib[x.id] === low)) {
    if (p.bastion) {
      out.push(`🏰 El Último Bastión de ${p.name} resiste a los ${label.toLowerCase()}.`);
      continue;
    }
    const city = Object.entries(s.buildings).filter(([, bl]) => bl.owner === p.id && bl.kind === 'ciudad')
      .sort(([va, a], [vb, c]) => (a.hp ?? maxHp(s, va)) - (c.hp ?? maxHp(s, vb)))[0];
    const [v, bl] = city;
    bl.kind = 'poblado';
    bl.wall = false;
    bl.hp = Math.min(bl.hp ?? 5, maxHp(s, v));
    out.push(`🔥 Los ${label.toLowerCase()} arrasan una ciudad de ${p.name}: queda en poblado.`);
  }
  return out;
}
