// IA sencilla (fase 8): reglas fijas y codiciosas, sin búsqueda ni simulación.
// Devuelve una lista de acciones candidatas en orden de preferencia; quien la
// llama prueba cada una con applyAction hasta que una sale bien (la última
// siempre es terminar el turno). Así la IA no tiene que validar nada a fondo.

import type { Board } from './board';
import { recruitTargets } from './army';
import { decreeTargets } from './decrees';
import { EDICT_COST, fogHexes, playableEdicts } from './edicts';
import {
  Action, BuildKind, GameState, Hand, LIMITS, RESOURCES, applyAction, canAfford, costOf, countPieces, handSize,
  legalRobberHexes, legalTargets, publicVictoryPoints, tradeRates,
} from './game';
import type { Resource } from './mapgen';
import { TERRAIN_RESOURCE } from './mapgen';
import { defenseOf, invaderStrength, nextInvader, THREAT_MAX } from './modules';

/** Probabilidad relativa de cada número (6 y 8 → 5 puntos). */
const pips = (n: number | null) => (n ? 6 - Math.abs(7 - n) : 0);

function vertexScore(s: GameState, b: Board, v: string): number {
  let score = 0;
  const kinds = new Set<Resource>();
  for (const k of b.vertices[v].hexes) {
    const t = s.map.tiles[k];
    const r = TERRAIN_RESOURCE[t.terrain];
    if (!r || k === s.robber) continue;
    score += pips(t.number);
    kinds.add(r);
  }
  return score + kinds.size;
}

const freeSpot = (s: GameState, b: Board, v: string) =>
  b.vertices[v].land && !s.buildings[v] && !b.vertices[v].neighbors.some((n) => s.buildings[n]);

/** Valor de un camino/barco: los buenos sitios libres que deja a su alcance. */
function edgeScore(s: GameState, b: Board, e: string): number {
  let best = 0;
  const edge = b.edges[e];
  for (const end of [edge.a, edge.b]) {
    if (freeSpot(s, b, end)) best = Math.max(best, vertexScore(s, b, end));
    for (const n of b.vertices[end].neighbors) if (freeSpot(s, b, n)) best = Math.max(best, vertexScore(s, b, n) * 0.5);
  }
  return best;
}

function bestBy<T>(items: T[], score: (x: T) => number, rand: () => number): T | undefined {
  let best: T | undefined;
  let top = -Infinity;
  for (const x of items) {
    const v = score(x) + rand() * 0.01; // desempate al azar
    if (v > top) { top = v; best = x; }
  }
  return best;
}

const most = (h: Hand) => RESOURCES.reduce((a, r) => (h[r] > h[a] ? r : a), RESOURCES[0]);

function pickDiscard(hand: Hand, n: number): Partial<Hand> {
  const h = { ...hand };
  const out: Partial<Hand> = {};
  for (let i = 0; i < n; i++) {
    const r = most(h);
    h[r]--;
    out[r] = (out[r] ?? 0) + 1;
  }
  return out;
}

/** Qué jugador IA debe actuar ahora (o null si le toca a una persona o no hay nada). */
export function aiToAct(s: GameState): number | null {
  if (s.phase === 'over') return null;
  const ai = (i: number) => s.players[i].ai;
  const pend = s.pending;
  if (pend?.kind === 'discard') return Object.keys(pend.remaining).map(Number).find(ai) ?? null;
  if (pend?.kind === 'tribute') return pend.remaining.find(ai) ?? null;
  return ai(s.current) ? s.current : null;
}

/** Recursos que faltan para pagar `cost`. */
function missing(hand: Hand, cost: Partial<Hand>): Resource[] {
  const out: Resource[] = [];
  for (const r of RESOURCES) for (let i = hand[r]; i < (cost[r] ?? 0); i++) out.push(r);
  return out;
}

/** Siguiente meta de construcción (para comerciar y elegir Edictos). */
function goal(s: GameState, b: Board, p: number): BuildKind | null {
  const c = countPieces(s, p);
  if (c.poblado > 0 && c.ciudad < LIMITS.ciudad) return 'ciudad';
  if (c.poblado < LIMITS.poblado && legalTargets(s, b, 'poblado').length) return 'poblado';
  if (c.camino < LIMITS.camino && legalTargets(s, b, 'camino').length) return 'camino';
  if (c.barco < LIMITS.barco && legalTargets(s, b, 'barco').length) return 'barco';
  return null;
}

export function aiActions(s: GameState, b: Board, p: number, rand: () => number): Action[] {
  const pl = s.players[p];
  const pend = s.pending;

  if (pend?.kind === 'discard' && pend.remaining[p]) return [{ type: 'discard', player: p, cards: pickDiscard(pl.hand, pend.remaining[p]) }];
  if (pend?.kind === 'tribute' && pend.remaining.includes(p)) return [{ type: 'tribute', player: p, resource: most(pl.hand) }];
  if (s.current !== p) return [];

  // Colocación inicial y refundación tras el Exilio.
  if (s.phase === 'setup' || s.refound?.player === p) {
    const kind: BuildKind = s.phase === 'setup' ? s.setupStep : s.refound!.step;
    const targets = legalTargets(s, b, kind);
    const vertexKind = kind === 'poblado' || kind === 'ciudad';
    const t = bestBy(targets, (x) => (vertexKind ? vertexScore(s, b, x) : edgeScore(s, b, x)), rand);
    return t ? [{ type: 'build', kind, target: t }] : [];
  }

  if (pend?.kind === 'moveRobber') {
    const leader = Math.max(...s.players.map((o) => (o.id === p ? 0 : publicVictoryPoints(s, o.id))));
    const hex = bestBy(legalRobberHexes(s), (k) => {
      let v = 0;
      for (const x of b.hexVertices[k]) {
        const bl = s.buildings[x];
        if (!bl) continue;
        const w = bl.kind === 'ciudad' ? 2 : 1;
        v += bl.owner === p ? -3 * w : w * (publicVictoryPoints(s, bl.owner) === leader ? 2 : 1);
      }
      return v * (1 + pips(s.map.tiles[k].number));
    }, rand);
    return hex ? [{ type: 'moveRobber', hex, pick: rand() }] : [];
  }
  if (pend?.kind === 'steal') {
    const victim = bestBy(pend.candidates, (o) => handSize(s.players[o].hand), rand)!;
    return [{ type: 'steal', victim, pick: rand() }];
  }
  if (pend) return [];

  const out: Action[] = [];
  const robberOnMe = () => b.hexVertices[s.robber].some((v) => s.buildings[v]?.owner === p);
  const playable = new Set(playableEdicts(s, p).map((c) => c.kind));
  if (playable.has('capitan') && robberOnMe()) out.push({ type: 'playEdict', kind: 'capitan' });

  if (!s.rolled) {
    out.push({ type: 'roll', dice: [1 + Math.floor(rand() * 6), 1 + Math.floor(rand() * 6)] });
    return out;
  }

  const g = goal(s, b, p);
  const need = g ? missing(pl.hand, costOf(s, p, g)) : [];

  // Edictos: se juegan en cuanto se puede.
  if (playable.has('ingenieros')) out.push({ type: 'playEdict', kind: 'ingenieros' });
  if (playable.has('cosecha')) out.push({ type: 'playEdict', kind: 'cosecha', resources: [need[0] ?? 'trigo', need[1] ?? 'hierro'] });
  if (playable.has('gremio')) out.push({ type: 'playEdict', kind: 'gremio', resources: [need[0] ?? 'trigo'] });
  if (playable.has('cartografo')) {
    const fog = fogHexes(s, p);
    out.push({ type: 'playEdict', kind: 'cartografo', hexes: fog.slice(0, Math.min(3, fog.length)) });
  }
  if (playable.has('leva')) {
    const at = recruitTargets(s, 'lancero').find((v) => s.buildings[v]?.kind === 'ciudad');
    if (at) out.push({ type: 'playEdict', kind: 'leva', at });
  }

  // Decreto: solo los sencillos (vales de construcción, tributo y arqueros).
  if (!pl.decreeUsed && s.turn >= 3) {
    const gov = pl.governor;
    const c = countPieces(s, p);
    if (gov === 'augusto' || gov === 'pedro' || gov === 'cleopatra'
      || (gov === 'isabel' && c.galeon < LIMITS.galeon)
      || (gov === 'carlomagno' && c.poblado > 0)) out.push({ type: 'decree' });
    if (gov === 'gengis') {
      const at = decreeTargets(s)?.[0];
      if (at) out.push({ type: 'decree', at });
    }
  }

  // Construir: ciudad > poblado > galeón con vale > camino o barco.
  const tryBuild = (kind: BuildKind, score: (x: string) => number) => {
    if (!canAfford(pl.hand, costOf(s, p, kind)) || countPieces(s, p)[kind] >= LIMITS[kind]) return;
    const t = bestBy(legalTargets(s, b, kind), score, rand);
    if (t) out.push({ type: 'build', kind, target: t });
  };
  tryBuild('ciudad', (v) => vertexScore(s, b, v));
  tryBuild('poblado', (v) => vertexScore(s, b, v));
  if (pl.decreeBuild?.kind === 'galeon') tryBuild('galeon', () => 0);
  if (!legalTargets(s, b, 'poblado').length || pl.freeRoads > 0 || pl.decreeBuild?.kind === 'camino') {
    tryBuild('camino', (e) => edgeScore(s, b, e));
    tryBuild('barco', (e) => edgeScore(s, b, e) - 1);
  }

  // Invasión cerca y defensa floja: un Lancero en una ciudad.
  if (s.options.invasions && s.modules.threat >= THREAT_MAX - 2
    && defenseOf(s, p, nextInvader(s)) < invaderStrength(s) / 2) {
    const at = recruitTargets(s, 'lancero')[0];
    if (at) out.push({ type: 'recruit', kind: 'lancero', at });
  }

  // Edicto si sobra con qué pagarlo.
  if (canAfford(pl.hand, EDICT_COST) && s.deck.length && (need.length > 1 || !g)) out.push({ type: 'buyEdict' });

  // Comercio con la banca: un excedente a cambio de lo que falta para la meta.
  if (g && need.length) {
    const rates = tradeRates(s, b, p);
    const cost = costOf(s, p, g);
    const spare = RESOURCES.find((r) => !need.includes(r) && pl.hand[r] - (cost[r] ?? 0) >= rates[r]);
    if (spare) out.push({ type: 'bankTrade', give: { [spare]: rates[spare] }, get: { [need[0]]: 1 } });
  }

  out.push({ type: 'endTurn' });
  return out;
}

/**
 * Un paso de la IA: prueba las candidatas en orden y aplica la primera válida.
 * Devuelve la acción aplicada y su resultado, o null si no hay nada que hacer.
 */
export function aiStep(s: GameState, b: Board, rand: () => number): { player: number; action: Action; events: string[] } | null {
  const p = aiToAct(s);
  if (p === null) return null;
  for (const action of aiActions(s, b, p, rand)) {
    const res = applyAction(s, b, action);
    if (res.ok) return { player: p, action, events: res.events };
  }
  return null;
}
