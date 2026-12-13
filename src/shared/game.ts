// Motor de reglas: colocación inicial, dados, producción, construcción,
// Forajido (7), comercio, ejércitos (army.ts), mar (fleet.ts), Edictos
// (edicts.ts), títulos (titles.ts) y pasivas de gobernantes. Puro: sin DOM ni Three.js,
// para que el servidor y la IA lo usen tal cual. El estado es serializable.

import { Board } from './board';
import { GovernorId } from './governors';
import { hexesInRange, hexKey, parseKey } from './hex';
import { GameMap, Resource, RESOURCE_LABEL, TERRAIN_RESOURCE, isSeenBy } from './mapgen';
import { ArmyAction, Unit, applyArmyAction, maxHp, refoundTargets, startTurnForUnits, updateBastions } from './army';
import { FleetAction, Galleon, GALLEON_MOVE, applyFleetAction, blockadedEdges, galleonAt, startTurnForFleet } from './fleet';
import { EdictAction, EdictCard, EdictKind, applyEdictAction, buildDeck, monumentsOf } from './edicts';
import { TITLE_IDS, TITLE_VP, TitleId, updateTitles } from './titles';
import { DecreeAction, DecreeBuild, applyDecreeAction, coastalSpots, decreeCost } from './decrees';
import { ModulesState, activeEvent, eventBlocks, newModulesState, startRound } from './modules';

export const RESOURCES: Resource[] = ['madera', 'lana', 'trigo', 'arcilla', 'hierro', 'esmeralda'];
export type Hand = Record<Resource, number>;
export type BuildKind = 'camino' | 'poblado' | 'ciudad' | 'barco' | 'muralla' | 'galeon';

export const COSTS: Record<BuildKind, Partial<Hand>> = {
  camino: { madera: 1, arcilla: 1 },
  poblado: { madera: 1, arcilla: 1, lana: 1, trigo: 1 },
  ciudad: { trigo: 2, hierro: 3 },
  barco: { madera: 1, lana: 1 },
  muralla: { arcilla: 2, esmeralda: 1 },
  galeon: { madera: 2, hierro: 1, esmeralda: 1 },
};

export const LIMITS: Record<BuildKind, number> = { camino: 15, barco: 15, poblado: 5, ciudad: 4, muralla: 4, galeon: 2 };
export const BANK_RATE = 4;
/** Con más de esta cantidad de cartas, un 7 obliga a descartar la mitad. */
export const DISCARD_LIMIT = 7;

export interface Player {
  id: number;
  name: string;
  color: string;
  governor: GovernorId | null;
  /** Número elegido por Carlomagno (+1 de cosecha). */
  favoredNumber: number | null;
  hand: Hand;
  /** Unidades reclutadas en total (título Mayor Ejército). */
  recruited: number;
  /** Su único edificio es el Último Bastión. */
  bastion: boolean;
  /** Ya cobró el recurso del Último Bastión este turno. */
  bastionGift: boolean;
  /** Cayó su Último Bastión: refunda el reino al empezar su turno. */
  exiled: boolean;
  /** PV que conserva tras el Exilio (los del Bastión caído). */
  honorVp: number;
  /** Edictos en mano (ocultos a los rivales). */
  edicts: EdictCard[];
  /** Capitanes de la Guardia jugados (título Guardián del Reino). */
  captains: number;
  /** Caminos o barcos gratis pendientes (Ingenieros Reales). */
  freeRoads: number;
  /** Tregua: nadie puede atacar sus construcciones hasta su próximo turno. */
  truce: boolean;
  /** Ya movió un barco de ruta este turno. */
  shipMoved: boolean;
  /** Barcos y galeones construidos en total (título Mayor Flota). */
  fleetBuilt: number;
  /** Ya usó el Decreto de su gobernante (1 vez por partida). */
  decreeUsed: boolean;
  /** Vale de construcción de un Decreto aún sin gastar. */
  decreeBuild: DecreeBuild | null;
  /** PV de Defensor del Reino (invasiones rechazadas). */
  defenderVp: number;
  /** Lo controla la IA. */
  ai: boolean;
}

export interface PlayerSetup {
  name: string;
  color: string;
  governor?: GovernorId | null;
  favoredNumber?: number | null;
  ai?: boolean;
}

export interface Building {
  owner: number;
  kind: 'poblado' | 'ciudad';
  /** Vida actual (poblado 5, ciudad 10, +4 con muralla, Bastión 20). */
  hp?: number;
  wall?: boolean;
  /** Protegido (no se puede atacar ni saquear) mientras la ronda sea menor que este valor. */
  shieldUntil?: number;
  /** Ronda del último daño recibido (para la regeneración). */
  lastHit?: number;
}

export type Pending =
  | { kind: 'discard'; remaining: Record<number, number> }
  | { kind: 'moveRobber' }
  | { kind: 'steal'; candidates: number[] }
  /** Tributo del Nilo: rivales que aún deben entregar 1 recurso a `to`. */
  | { kind: 'tribute'; to: number; remaining: number[] };

export interface TradeOffer {
  from: number;
  /** null = abierta a todos los rivales. */
  to: number | null;
  give: Partial<Hand>;
  get: Partial<Hand>;
}

/** Reglas de la sala elegidas en el lobby. */
export interface GameOptions {
  /** Puntos de victoria para ganar (15–25). */
  vpToWin: number;
  /** Segundos por turno (0 = sin límite). Lo aplicará el servidor. */
  turnTimer: number;
  /** Cartas de evento: plagas, cosechas, tormentas, revueltas… (fase 9). */
  events: boolean;
  /** Invasiones bárbaras por tierra y piratas por mar (fase 9). */
  invasions: boolean;
}

export const DEFAULT_OPTIONS: GameOptions = { vpToWin: 15, turnTimer: 120, events: false, invasions: false };

export type Phase = 'setup' | 'main' | 'over';

export interface GameState {
  map: GameMap;
  options: GameOptions;
  /** Índice del anfitrión de la sala (el dueño, con corona). */
  host: number;
  players: Player[];
  buildings: Record<string, Building>; // vertexId →
  roads: Record<string, number>; // edgeId → owner
  ships: Record<string, number>; // edgeId → owner
  /** Hexágono donde está el Forajido. */
  robber: string;
  phase: Phase;
  /** Orden serpiente de la colocación inicial (1→N, N→1). */
  setupOrder: number[];
  setupIndex: number;
  setupStep: 'poblado' | 'camino';
  lastSetupVertex: string | null;
  current: number;
  rolled: boolean;
  lastRoll: [number, number] | null;
  /** Algo que hay que resolver antes de seguir (descartes, mover al Forajido, robar). */
  pending: Pending | null;
  offer: TradeOffer | null;
  /** Unidades en el mapa (id → unidad). */
  units: Record<string, Unit>;
  nextUnit: number;
  galleons: Record<string, Galleon>;
  /** Mazo de Edictos (se roba del final). */
  deck: EdictKind[];
  /** Contador global de turnos (los Edictos se juegan desde el turno siguiente al de compra). */
  turnSeq: number;
  /** Dueño de cada título (o nadie). */
  titles: Record<TitleId, number | null>;
  winner: number | null;
  /** Cartas de evento e invasiones (módulos opcionales). */
  modules: ModulesState;
  /** Refundación tras el Exilio: el jugador coloca 1 ciudad y 2 caminos gratis. */
  refound: { player: number; step: 'ciudad' | 'camino'; roads: number; city: string | null } | null;
  turn: number;
  log: string[];
}

export type Action =
  | { type: 'build'; kind: BuildKind; target: string }
  | { type: 'roll'; dice: [number, number] }
  | { type: 'endTurn' }
  | { type: 'discard'; player: number; cards: Partial<Hand> }
  /** `pick` ∈ [0,1): azar provisto por quien llama (servidor), para que el motor siga siendo puro. */
  | { type: 'moveRobber'; hex: string; pick?: number }
  | { type: 'steal'; victim: number; pick: number }
  | { type: 'bankTrade'; give: Partial<Hand>; get: Partial<Hand> }
  | { type: 'offerTrade'; to: number | null; give: Partial<Hand>; get: Partial<Hand> }
  | { type: 'acceptTrade'; player: number }
  | { type: 'cancelTrade' }
  | { type: 'debugResources' }
  | ArmyAction
  | FleetAction
  | EdictAction
  | DecreeAction;

export type Result = { ok: true; events: string[] } | { ok: false; error: string };

export const emptyHand = (): Hand => ({ madera: 0, lana: 0, trigo: 0, arcilla: 0, hierro: 0, esmeralda: 0 });
export const handSize = (h: Partial<Hand>) => RESOURCES.reduce((s, r) => s + (h[r] ?? 0), 0);
const entries = (h: Partial<Hand>) => (Object.entries(h) as [Resource, number][]).filter(([, n]) => n > 0);
export const describeHand = (h: Partial<Hand>) => entries(h).map(([r, n]) => `${n} ${RESOURCE_LABEL[r]}`).join(', ');

export function createGame(map: GameMap, players: PlayerSetup[], options: Partial<GameOptions> = {}): GameState {
  const n = players.length;
  const order = [...Array(n).keys()];
  // El Forajido empieza en el páramo de la isla central (o en su primer hexágono si no hay).
  const central = map.islands[0].hexes;
  const robber = central.find((k) => map.tiles[k].terrain === 'paramo') ?? central[0];
  return {
    map,
    options: { ...DEFAULT_OPTIONS, ...options },
    host: 0,
    players: players.map((p, id) => ({
      id, name: p.name, color: p.color, governor: p.governor ?? null, favoredNumber: p.favoredNumber ?? null, hand: emptyHand(),
      recruited: 0, bastion: false, bastionGift: false, exiled: false, honorVp: 0,
      edicts: [], captains: 0, freeRoads: 0, truce: false, shipMoved: false, fleetBuilt: 0, decreeUsed: false, decreeBuild: null, defenderVp: 0, ai: !!p.ai,
    })),
    buildings: {},
    roads: {},
    ships: {},
    robber,
    phase: 'setup',
    setupOrder: [...order, ...order.reverse()],
    setupIndex: 0,
    setupStep: 'poblado',
    lastSetupVertex: null,
    current: 0,
    rolled: false,
    lastRoll: null,
    pending: null,
    offer: null,
    units: {},
    nextUnit: 1,
    galleons: {},
    deck: buildDeck(map.seed),
    turnSeq: 1,
    titles: { ruta: null, guardian: null, ejercito: null, flota: null },
    winner: null,
    modules: newModulesState(),
    refound: null,
    turn: 1,
    log: ['Comienza la colocación inicial: cada reino coloca 2 poblados y 2 caminos.'],
  };
}

// ════════════════════════════════════════════════════════════════════════
// Consultas
// ════════════════════════════════════════════════════════════════════════

/** PV visibles para todos: edificios, títulos y los PV conservados del Exilio. */
export const publicVictoryPoints = (s: GameState, p: number) =>
  s.players[p].honorVp + s.players[p].defenderVp
  + Object.values(s.buildings).reduce((sum, b) => sum + (b.owner === p ? (b.kind === 'ciudad' ? 2 : 1) : 0), 0)
  + TITLE_IDS.filter((t) => s.titles[t] === p).length * TITLE_VP;

/** PV totales, incluidos los Monumentos ocultos. */
export const victoryPoints = (s: GameState, p: number) => publicVictoryPoints(s, p) + monumentsOf(s, p);

export const countPieces = (s: GameState, p: number) => ({
  poblado: Object.values(s.buildings).filter((b) => b.owner === p && b.kind === 'poblado').length,
  ciudad: Object.values(s.buildings).filter((b) => b.owner === p && b.kind === 'ciudad').length,
  camino: Object.values(s.roads).filter((o) => o === p).length,
  barco: Object.values(s.ships).filter((o) => o === p).length,
  muralla: Object.values(s.buildings).filter((b) => b.owner === p && b.wall).length,
  galeon: Object.values(s.galleons).filter((g) => g.owner === p).length,
});

export const canAfford = (hand: Hand, cost: Partial<Hand>) => entries(cost).every(([r, n]) => hand[r] >= n);

/** Costo de una pieza para un jugador concreto (aplica pasivas de gobernante). */
export function costOf(s: GameState, p: number, kind: BuildKind): Partial<Hand> {
  const voucher = decreeCost(s, p, kind);
  if (voucher) return voucher;
  if ((kind === 'camino' || kind === 'barco') && s.players[p].freeRoads > 0) return {};
  if (kind === 'barco' && s.players[p].governor === 'isabel') return { madera: 1 };
  return COSTS[kind];
}

/** Tasa de cambio con la banca por recurso: 4:1 base, puertos y pasivas. */
export function tradeRates(s: GameState, b: Board, p: number): Hand {
  const rates: Hand = { madera: BANK_RATE, lana: BANK_RATE, trigo: BANK_RATE, arcilla: BANK_RATE, hierro: BANK_RATE, esmeralda: BANK_RATE };
  const lower = (r: Resource, n: number) => (rates[r] = Math.min(rates[r], n));
  for (const [v, bl] of Object.entries(s.buildings)) {
    if (bl.owner !== p) continue;
    const port = b.portVertices[v];
    if (port === 'generico') RESOURCES.forEach((r) => lower(r, 3));
    else if (port) lower(port, 2);
  }
  const gov = s.players[p].governor;
  if (gov === 'cleopatra') { lower('trigo', 2); lower('esmeralda', 3); }
  if (gov === 'pedro') { lower('madera', 3); lower('arcilla', 3); }
  if (activeEvent(s) === 'feria') RESOURCES.forEach((r) => lower(r, 3));
  return rates;
}

/** ¿El jugador ve al menos uno de estos hexágonos? */
const seesAny = (s: GameState, p: number, hexes: string[]) => hexes.some((k) => isSeenBy(s.map.tiles[k], p));

function settlementSpotFree(s: GameState, b: Board, v: string): boolean {
  const vert = b.vertices[v];
  if (!vert.land || s.buildings[v]) return false;
  // Regla de distancia: ningún poblado en una esquina vecina.
  return !vert.neighbors.some((n) => s.buildings[n]);
}

/** Posiciones válidas para `kind` del jugador actual (ids de vértice o arista). */
export function legalTargets(s: GameState, b: Board, kind: BuildKind): string[] {
  const p = s.current;
  const out: string[] = [];

  if (s.phase === 'setup') {
    if (kind === 'poblado' && s.setupStep === 'poblado') {
      for (const v of Object.values(b.vertices)) {
        const onCentral = v.hexes.some((k) => s.map.tiles[k].islandId === 0);
        if (onCentral && settlementSpotFree(s, b, v.id)) out.push(v.id);
      }
    }
    if (kind === 'camino' && s.setupStep === 'camino' && s.lastSetupVertex) {
      for (const e of b.vertices[s.lastSetupVertex].edges) {
        if (b.edges[e].land && !s.roads[e] && !s.ships[e]) out.push(e);
      }
    }
    return out;
  }

  if (s.refound?.player === p) return refoundTargets(s, b, kind);

  const enemyBuildingAt = (v: string) => s.buildings[v] && s.buildings[v].owner !== p;
  const ownBuildingAt = (v: string) => s.buildings[v]?.owner === p;

  switch (kind) {
    case 'poblado':
      for (const v of Object.values(b.vertices)) {
        if (!settlementSpotFree(s, b, v.id) || !seesAny(s, p, v.hexes)) continue;
        if (v.edges.some((e) => s.roads[e] === p || s.ships[e] === p)) out.push(v.id);
      }
      // Ventana al Mar (Pedro): cualquier costa libre, sin camino.
      if (s.players[p].decreeBuild?.kind === 'poblado') for (const v of coastalSpots(s, b)) if (!out.includes(v)) out.push(v);
      break;
    case 'ciudad':
      for (const [v, bl] of Object.entries(s.buildings)) if (bl.owner === p && bl.kind === 'poblado') out.push(v);
      break;
    case 'muralla':
      for (const [v, bl] of Object.entries(s.buildings)) if (bl.owner === p && bl.kind === 'ciudad' && !bl.wall) out.push(v);
      break;
    case 'camino':
    case 'barco':
    case 'galeon': {
      const net = kind === 'camino' ? s.roads : s.ships;
      const blockade = kind === 'camino' ? null : blockadedEdges(s, b, p);
      for (const e of Object.values(b.edges)) {
        if (s.roads[e.id] !== undefined || s.ships[e.id] !== undefined) continue;
        if (kind === 'camino' ? !e.land : !e.sea) continue;
        if (blockade && (blockade.has(e.id) || galleonAt(s, e.id))) continue;
        if (!seesAny(s, p, e.hexes)) continue;
        // Conecta con un edificio propio, o con una pieza del mismo tipo propia a
        // través de una esquina sin edificio enemigo (caminos y barcos solo se
        // enlazan entre sí a través de un poblado o ciudad propios).
        const connects = [e.a, e.b].some(
          (v) => ownBuildingAt(v) || (!enemyBuildingAt(v) && b.vertices[v].edges.some((x) => x !== e.id && net[x] === p)),
        );
        if (connects) out.push(e.id);
      }
      break;
    }
  }
  return out;
}

/** Hexágonos a los que el jugador actual puede mover al Forajido. */
export function legalRobberHexes(s: GameState): string[] {
  return Object.entries(s.map.tiles)
    .filter(([k, t]) => t.terrain !== 'mar' && k !== s.robber && isSeenBy(t, s.current))
    .map(([k]) => k);
}

/** Rivales con cartas que tienen edificios junto a un hexágono. */
export function stealCandidates(s: GameState, b: Board, hex: string): number[] {
  const owners = new Set<number>();
  for (const v of b.hexVertices[hex]) {
    const bl = s.buildings[v];
    if (bl && bl.owner !== s.current && handSize(s.players[bl.owner].hand) > 0) owners.add(bl.owner);
  }
  return [...owners];
}

// ════════════════════════════════════════════════════════════════════════
// Acciones
// ════════════════════════════════════════════════════════════════════════

export function applyAction(s: GameState, b: Board, a: Action): Result {
  const p = s.players[s.current];
  const events: string[] = [];
  const fail = (error: string): Result => ({ ok: false, error });
  if (s.phase === 'over') return fail('La partida ha terminado.');
  const blocked = () => {
    if (s.phase !== 'main') return 'Aún estamos en la colocación inicial.';
    if (s.pending?.kind === 'discard') return 'Hay reinos que deben descartar cartas.';
    if (s.pending?.kind === 'moveRobber') return 'Primero mueve al Forajido.';
    if (s.pending?.kind === 'steal') return 'Primero elige a quién robar.';
    if (s.pending?.kind === 'tribute') return 'Los rivales deben entregar su tributo.';
    if (s.refound) return `${s.players[s.refound.player].name} debe refundar su reino.`;
    return null;
  };

  switch (a.type) {
    case 'debugResources':
      for (const r of RESOURCES) p.hand[r] += 3;
      return { ok: true, events: ['(Prueba) +3 de cada recurso'] };

    case 'roll': {
      if (s.phase !== 'main') return fail('Aún estamos en la colocación inicial.');
      if (s.refound) return fail('Primero refunda tu reino: coloca tu ciudad y tus 2 caminos.');
      if (s.rolled) return fail('Ya tiraste los dados este turno.');
      if (s.pending) return fail('Primero resuelve lo pendiente.');
      s.rolled = true;
      s.lastRoll = a.dice;
      const sum = a.dice[0] + a.dice[1];
      events.push(`${p.name} saca ${sum} (${a.dice[0]}+${a.dice[1]})`);
      if (sum === 7) events.push(...triggerRobber(s));
      else events.push(...produce(s, b, sum));
      break;
    }

    case 'discard': {
      if (s.pending?.kind !== 'discard') return fail('No hay descartes pendientes.');
      const need = s.pending.remaining[a.player];
      if (!need) return fail('Este reino no tiene que descartar.');
      const pl = s.players[a.player];
      if (handSize(a.cards) !== need) return fail(`Debe descartar exactamente ${need} cartas.`);
      if (!canAfford(pl.hand, a.cards)) return fail('No tiene esas cartas.');
      for (const [r, n] of entries(a.cards)) pl.hand[r] -= n;
      delete s.pending.remaining[a.player];
      events.push(`${pl.name} descarta ${need} cartas`);
      if (Object.keys(s.pending.remaining).length === 0) {
        s.pending = { kind: 'moveRobber' };
        events.push(`${p.name}: mueve al Forajido`);
      }
      break;
    }

    case 'moveRobber': {
      if (s.pending?.kind !== 'moveRobber') return fail('Ahora no se puede mover al Forajido.');
      if (!legalRobberHexes(s).includes(a.hex)) return fail('El Forajido no puede ir ahí.');
      s.robber = a.hex;
      events.push(`${p.name} mueve al Forajido`);
      const cands = stealCandidates(s, b, a.hex);
      if (cands.length === 0) {
        s.pending = null;
        events.push('No hay a quién robar.');
      } else if (cands.length === 1) {
        s.pending = null;
        events.push(steal(s, cands[0], a.pick ?? 0));
      } else {
        s.pending = { kind: 'steal', candidates: cands };
      }
      break;
    }

    case 'steal': {
      if (s.pending?.kind !== 'steal') return fail('No hay robo pendiente.');
      if (!s.pending.candidates.includes(a.victim)) return fail('No puedes robar a ese reino.');
      s.pending = null;
      events.push(steal(s, a.victim, a.pick));
      break;
    }

    case 'bankTrade': {
      const err = blocked() ?? (!s.rolled ? 'Tira los dados antes de comerciar.' : null);
      if (err) return fail(err);
      const rates = tradeRates(s, b, s.current);
      const give = entries(a.give);
      const get = entries(a.get);
      if (!give.length || !get.length) return fail('Elige qué das y qué recibes.');
      if (give.some(([r]) => (a.get[r] ?? 0) > 0)) return fail('No puedes dar y recibir el mismo recurso.');
      if (!canAfford(p.hand, a.give)) return fail('No tienes esas cartas.');
      if (give.some(([r, n]) => n % rates[r] !== 0)) return fail('Cada recurso que das debe ir en múltiplos de su tasa.');
      const credits = give.reduce((sum, [r, n]) => sum + n / rates[r], 0);
      if (handSize(a.get) !== credits) return fail(`Con eso puedes recibir exactamente ${credits} carta(s).`);
      for (const [r, n] of give) p.hand[r] -= n;
      for (const [r, n] of get) p.hand[r] += n;
      events.push(`${p.name} comercia con la banca: da ${describeHand(a.give)} y recibe ${describeHand(a.get)}`);
      break;
    }

    case 'offerTrade': {
      const err = blocked() ?? (!s.rolled ? 'Tira los dados antes de comerciar.' : null);
      if (err) return fail(err);
      if (!handSize(a.give) || !handSize(a.get)) return fail('La oferta debe dar y pedir algo.');
      if (entries(a.give).some(([r]) => (a.get[r] ?? 0) > 0)) return fail('No puedes dar y pedir el mismo recurso.');
      if (!canAfford(p.hand, a.give)) return fail('No tienes lo que ofreces.');
      if (a.to !== null && (a.to === s.current || !s.players[a.to])) return fail('Destinatario no válido.');
      s.offer = { from: s.current, to: a.to, give: { ...a.give }, get: { ...a.get } };
      events.push(`${p.name} ofrece ${describeHand(a.give)} a cambio de ${describeHand(a.get)}`
        + (a.to === null ? ' (a todos)' : ` a ${s.players[a.to].name}`));
      break;
    }

    case 'acceptTrade': {
      const o = s.offer;
      if (!o) return fail('No hay ninguna oferta abierta.');
      if (a.player === o.from) return fail('No puedes aceptar tu propia oferta.');
      if (o.to !== null && o.to !== a.player) return fail('Esta oferta no es para ese reino.');
      const from = s.players[o.from];
      const to = s.players[a.player];
      if (!canAfford(to.hand, o.get)) return fail(`${to.name} no tiene lo que se pide.`);
      if (!canAfford(from.hand, o.give)) return fail(`${from.name} ya no tiene lo que ofrecía.`);
      for (const [r, n] of entries(o.give)) { from.hand[r] -= n; to.hand[r] += n; }
      for (const [r, n] of entries(o.get)) { to.hand[r] -= n; from.hand[r] += n; }
      s.offer = null;
      events.push(`${to.name} acepta el trato de ${from.name}`);
      break;
    }

    case 'cancelTrade':
      if (!s.offer) return fail('No hay ninguna oferta abierta.');
      s.offer = null;
      events.push(`${p.name} retira su oferta`);
      break;

    case 'endTurn': {
      if (s.phase !== 'main') return fail('Termina primero la colocación inicial.');
      if (!s.rolled) return fail('Debes tirar los dados antes de terminar el turno.');
      const err = blocked();
      if (err) return fail(err);
      s.offer = null;
      p.bastionGift = false;
      s.turnSeq++;
      s.current = (s.current + 1) % s.players.length;
      s.rolled = false;
      s.lastRoll = null;
      if (s.current === 0) {
        s.turn++;
        // Regeneración: +2 de vida si no recibió daño en toda la ronda anterior.
        for (const [v, bl] of Object.entries(s.buildings)) {
          const max = maxHp(s, v);
          if ((bl.lastHit ?? -1) < s.turn - 1 && (bl.hp ?? max) < max) bl.hp = Math.min(max, (bl.hp ?? max) + 2);
        }
        events.push(...startRound(s, b));
      }
      startTurnForUnits(s, s.current);
      startTurnForFleet(s, s.current);
      if (activeEvent(s) === 'vientos') for (const g of Object.values(s.galleons)) if (g.owner === s.current) g.moves++;
      const np = s.players[s.current];
      np.truce = false;
      events.push(`Turno de ${np.name}`);
      if (np.exiled) {
        s.refound = { player: np.id, step: 'ciudad', roads: 2, city: null };
        events.push(`${np.name} vuelve del Exilio: coloca 1 ciudad y 2 caminos donde quiera.`);
      }
      break;
    }

    case 'build': {
      const { kind, target } = a;
      const refounding = s.refound?.player === s.current;
      if (s.phase === 'main' && !refounding) {
        const err = blocked();
        if (err) return fail(err);
      }
      if (refounding && kind !== s.refound!.step) return fail(s.refound!.step === 'ciudad' ? 'Primero coloca tu ciudad.' : 'Ahora coloca tus caminos.');
      if (!legalTargets(s, b, kind).includes(target)) return fail('No puedes construir ahí.');

      if (s.phase === 'main' && !refounding) {
        if (!s.rolled) return fail('Tira los dados antes de construir.');
        const counts = countPieces(s, s.current);
        if (counts[kind] >= LIMITS[kind]) return fail(`Ya tienes el máximo de ${kind}s (${LIMITS[kind]}).`);
        const cost = costOf(s, s.current, kind);
        if (!canAfford(p.hand, cost)) return fail('No tienes recursos suficientes.');
        for (const [r, n] of entries(cost)) p.hand[r] -= n;
        const v = p.decreeBuild;
        // El vale de Pedro solo se gasta si el poblado no estaba ya conectado.
        const voucherUsed = v?.kind === kind && !(kind === 'poblado' && b.vertices[target].edges.some((e) => s.roads[e] === p.id || s.ships[e] === p.id));
        if (voucherUsed) {
          if (--v!.left <= 0) p.decreeBuild = null;
        } else if ((kind === 'camino' || kind === 'barco') && p.freeRoads > 0) p.freeRoads--;
      }

      if (refounding && kind === 'ciudad') {
        s.buildings[target] = { owner: p.id, kind: 'ciudad', hp: 10, shieldUntil: s.turn + 2 };
        s.refound!.city = target;
        s.refound!.step = 'camino';
        p.exiled = false;
        events.push(`${p.name} refunda su reino con una ciudad protegida durante 2 rondas`);
      } else if (kind === 'poblado') {
        // Primer poblado propio en una isla satélite: +1 Esmeralda.
        const island = b.vertices[target].hexes.map((k) => s.map.tiles[k]).find((t) => t.terrain !== 'mar')?.islandId ?? 0;
        const already = island !== 0 && Object.entries(s.buildings).some(([v, bl]) => bl.owner === p.id
          && b.vertices[v].hexes.some((k) => s.map.tiles[k].islandId === island && s.map.tiles[k].terrain !== 'mar'));
        s.buildings[target] = { owner: p.id, kind: 'poblado', hp: 5 };
        if (island !== 0 && !already && s.phase === 'main') {
          p.hand.esmeralda++;
          events.push(`${p.name} funda su primer poblado en ${s.map.islands[island].name}: +1 Esmeralda`);
        }
      }
      else if (kind === 'ciudad') {
        const bl = s.buildings[target];
        bl.kind = 'ciudad';
        bl.hp = (bl.hp ?? 5) + 5;
      } else if (kind === 'muralla') {
        const bl = s.buildings[target];
        bl.wall = true;
        bl.hp = (bl.hp ?? maxHp(s, target) - 4) + 4;
      } else if (kind === 'camino') s.roads[target] = p.id;
      else if (kind === 'galeon') {
        const id = `g${s.nextUnit++}`;
        s.galleons[id] = { id, owner: p.id, pos: target, moves: GALLEON_MOVE, acted: false, fresh: true };
        p.fleetBuilt++;
      } else {
        s.ships[target] = p.id;
        p.fleetBuilt++;
      }
      if (!(refounding && kind === 'ciudad')) {
        events.push(`${p.name} construye ${kind === 'ciudad' ? 'una ciudad' : kind === 'muralla' ? 'una muralla' : kind === 'galeon' ? 'un galeón' : `un ${kind}`}`);
      }
      if (refounding && kind === 'camino' && --s.refound!.roads <= 0) {
        s.refound = null;
        events.push(`${p.name} termina la refundación: tira los dados.`);
      }
      if (s.phase === 'main') updateBastions(s, events);

      // Las piezas propias disipan la niebla alrededor (radio 1).
      const hexes = kind === 'camino' || kind === 'barco' || kind === 'galeon' ? b.edges[target].hexes : b.vertices[target].hexes;
      events.push(...reveal(s, p.id, hexes));
      if (s.phase === 'setup') events.push(...advanceSetup(s, b, kind, target));
      break;
    }

    default: {
      // El Capitán de la Guardia se puede jugar antes de tirar, como el caballero clásico.
      const ev = eventBlocks(s, a.type);
      if (ev) return fail(ev);
      const early = a.type === 'playEdict' && a.kind === 'capitan';
      const err = blocked() ?? (!s.rolled && !early ? 'Tira los dados primero.' : null);
      if (err && a.type !== 'bastionGift' && a.type !== 'tribute') return fail(err);
      const r = a.type === 'decree' || a.type === 'tribute'
        ? applyDecreeAction(s, b, a)
        : a.type === 'sail' || a.type === 'naval' || a.type === 'sink' || a.type === 'moveShip'
        ? applyFleetAction(s, b, a, () => legalTargets(s, b, 'barco'))
        : a.type === 'buyEdict' || a.type === 'playEdict'
          ? applyEdictAction(s, b, a)
          : applyArmyAction(s, b, a);
      if (!r.ok) return r;
      events.push(...r.events);
      if (a.type === 'sail') events.push(...reveal(s, p.id, b.edges[a.to].hexes));
      break;
    }
  }

  if (s.phase !== 'setup') {
    events.push(...updateTitles(s, b));
    // Se gana al alcanzar la meta durante el propio turno.
    if (s.phase === 'main' && victoryPoints(s, s.current) >= s.options.vpToWin) {
      s.winner = s.current;
      s.phase = 'over';
      events.push(`👑 ¡${p.name} alcanza ${victoryPoints(s, s.current)} PV y gana la partida!`);
    }
  }
  s.log.push(...events);
  if (s.log.length > 80) s.log.splice(0, s.log.length - 80);
  return { ok: true, events };
}

function triggerRobber(s: GameState): string[] {
  const events = ['¡7! El Forajido entra en acción.'];
  const remaining: Record<number, number> = {};
  for (const pl of s.players) {
    const n = handSize(pl.hand);
    if (n > DISCARD_LIMIT) {
      remaining[pl.id] = Math.floor(n / 2);
      events.push(`${pl.name} debe descartar ${remaining[pl.id]} cartas`);
    }
  }
  s.pending = Object.keys(remaining).length ? { kind: 'discard', remaining } : { kind: 'moveRobber' };
  if (s.pending.kind === 'moveRobber') events.push(`${s.players[s.current].name}: mueve al Forajido`);
  return events;
}

export function steal(s: GameState, victim: number, pick: number): string {
  const v = s.players[victim];
  const thief = s.players[s.current];
  const deck = RESOURCES.flatMap((r) => Array.from({ length: v.hand[r] }, () => r));
  if (!deck.length) return `${v.name} no tiene cartas que robar.`;
  const r = deck[Math.min(deck.length - 1, Math.floor(pick * deck.length))];
  v.hand[r]--;
  thief.hand[r]++;
  return `${thief.name} roba 1 carta a ${v.name}`;
}

function advanceSetup(s: GameState, b: Board, kind: BuildKind, target: string): string[] {
  const events: string[] = [];
  const n = s.players.length;
  if (kind === 'poblado') {
    s.lastSetupVertex = target;
    s.setupStep = 'camino';
    // El segundo poblado entrega los recursos de sus hexágonos.
    if (s.setupIndex >= n) {
      const p = s.players[s.current];
      const got: Resource[] = [];
      for (const k of b.vertices[target].hexes) {
        const r = TERRAIN_RESOURCE[s.map.tiles[k].terrain];
        if (r) {
          p.hand[r]++;
          got.push(r);
        }
      }
      if (got.length) events.push(`${p.name} recibe ${got.map((r) => RESOURCE_LABEL[r]).join(', ')}`);
    }
    return events;
  }
  // Se colocó el camino: siguiente jugador del orden serpiente.
  s.setupIndex++;
  s.setupStep = 'poblado';
  s.lastSetupVertex = null;
  if (s.setupIndex >= s.setupOrder.length) {
    s.phase = 'main';
    s.current = 0;
    events.push(`¡Colocación terminada! Turno de ${s.players[0].name}: tira los dados.`);
    events.push(...startRound(s, b));
  } else {
    s.current = s.setupOrder[s.setupIndex];
    events.push(`${s.players[s.current].name}: coloca un poblado`);
  }
  return events;
}

function produce(s: GameState, b: Board, sum: number): string[] {
  const gains = s.players.map(() => emptyHand());
  let blocked = false;
  for (const [key, tile] of Object.entries(s.map.tiles)) {
    if (tile.number !== sum) continue;
    const r = TERRAIN_RESOURCE[tile.terrain];
    if (!r) continue;
    if (key === s.robber) {
      blocked = true;
      continue;
    }
    for (const v of b.hexVertices[key]) {
      const bl = s.buildings[v];
      if (!bl) continue;
      let n = bl.kind === 'ciudad' ? 2 : 1;
      // Carlomagno: +1 recurso por construcción con su número elegido.
      const owner = s.players[bl.owner];
      if (owner.governor === 'carlomagno' && owner.favoredNumber === sum) n += 1;
      gains[bl.owner][r] += n;
    }
  }
  const events: string[] = [];
  if (blocked) events.push('El Forajido bloquea la producción de su hexágono.');
  gains.forEach((g, i) => {
    if (!handSize(g)) return;
    for (const r of RESOURCES) s.players[i].hand[r] += g[r];
    events.push(`${s.players[i].name} recibe ${describeHand(g)}`);
  });
  if (!events.some((e) => e.includes('recibe'))) events.push('Nadie produce.');
  return events;
}

/**
 * Revela para el jugador los hexágonos en radio 1 alrededor de `hexes`.
 * Recompensa de exploración: +1 del recurso de cada hexágono de tierra descubierto.
 */
export function reveal(s: GameState, player: number, hexes: string[]): string[] {
  const p = s.players[player];
  const found: Resource[] = [];
  for (const k of hexes) {
    for (const h of hexesInRange(parseKey(k), 1)) {
      const t = s.map.tiles[hexKey(h)];
      if (!t || isSeenBy(t, player)) continue;
      t.seenBy.push(player);
      const r = TERRAIN_RESOURCE[t.terrain];
      if (r) {
        p.hand[r]++;
        found.push(r);
      }
    }
  }
  return found.length ? [`¡Exploración! ${p.name} descubre tierra: +${found.map((r) => `1 ${RESOURCE_LABEL[r]}`).join(', +')}`] : [];
}
