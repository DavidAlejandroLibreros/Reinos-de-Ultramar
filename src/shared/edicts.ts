// Edictos Reales (cartas de desarrollo). Se compran y se juegan varios por
// turno; una carta comprada se juega desde el turno siguiente (los Monumentos
// cuentan desde que se compran).

import type { Board } from './board';
import { Rng } from './rng';
import { Resource, RESOURCE_LABEL, TERRAIN_RESOURCE, isSeenBy } from './mapgen';
import type { GameState, Hand } from './game';
import { RESOURCES, canAfford } from './game';
import { recruitTargets, UNIT_LABEL } from './army';

export type EdictKind = 'capitan' | 'monumento' | 'ingenieros' | 'cosecha' | 'gremio' | 'leva' | 'cartografo' | 'tregua';

export interface EdictCard {
  kind: EdictKind;
  /** Número de turno global en que se compró. */
  bought: number;
}

export const EDICT_INFO: Record<EdictKind, { name: string; count: number; text: string }> = {
  capitan: { name: 'Capitán de la Guardia', count: 16, text: 'Mueve al Forajido y roba 1 carta. Cuenta para el título Guardián del Reino.' },
  monumento: { name: 'Monumento', count: 6, text: '1 PV oculto. Cuenta desde que lo compras.' },
  ingenieros: { name: 'Ingenieros Reales', count: 3, text: '2 caminos o barcos gratis.' },
  cosecha: { name: 'Cosecha Abundante', count: 3, text: 'Toma 2 recursos cualesquiera de la banca.' },
  gremio: { name: 'Gremio Mercante', count: 3, text: 'Monopolio: todos te entregan el recurso que nombres.' },
  leva: { name: 'Leva', count: 3, text: '1 Lancero gratis en una ciudad propia (respeta el límite de mando).' },
  cartografo: { name: 'Cartógrafo', count: 2, text: 'Revela 3 hexágonos de niebla a tu elección.' },
  tregua: { name: 'Tregua', count: 2, text: 'Nadie puede atacar tus construcciones hasta tu siguiente turno.' },
};
export const EDICT_KINDS = Object.keys(EDICT_INFO) as EdictKind[];
export const EDICT_COST: Partial<Hand> = { lana: 1, trigo: 1, esmeralda: 1 };

export type EdictAction =
  | { type: 'buyEdict' }
  | {
      type: 'playEdict';
      kind: Exclude<EdictKind, 'monumento'>;
      /** Cosecha: 2 recursos. Gremio: 1 recurso. */
      resources?: Resource[];
      /** Leva: vértice de la ciudad. */
      at?: string;
      /** Cartógrafo: hasta 3 hexágonos bajo tu niebla. */
      hexes?: string[];
    };

type EdictResult = { ok: true; events: string[] } | { ok: false; error: string };

/** Mazo barajado de forma determinista con la semilla del mapa. */
export function buildDeck(seed: string): EdictKind[] {
  const deck = EDICT_KINDS.flatMap((k) => Array.from({ length: EDICT_INFO[k].count }, () => k));
  return new Rng(`${seed}#edictos`).shuffle(deck);
}

/** Cartas que el jugador puede jugar ahora (no compradas este turno). */
export const playableEdicts = (s: GameState, p: number) =>
  s.players[p].edicts.filter((c) => c.kind !== 'monumento' && c.bought < s.turnSeq);

export const monumentsOf = (s: GameState, p: number) => s.players[p].edicts.filter((c) => c.kind === 'monumento').length;

/** Hexágonos que el Cartógrafo puede revelar. */
export const fogHexes = (s: GameState, p: number) =>
  Object.entries(s.map.tiles).filter(([, t]) => !isSeenBy(t, p)).map(([k]) => k);

export function applyEdictAction(s: GameState, b: Board, a: EdictAction): EdictResult {
  void b;
  const p = s.players[s.current];
  const fail = (error: string): EdictResult => ({ ok: false, error });
  const events: string[] = [];

  if (a.type === 'buyEdict') {
    if (!s.deck.length) return fail('No quedan Edictos en el mazo.');
    if (!canAfford(p.hand, EDICT_COST)) return fail('Un Edicto cuesta 1 Lana, 1 Trigo y 1 Esmeralda.');
    for (const [r, n] of Object.entries(EDICT_COST) as [Resource, number][]) p.hand[r] -= n;
    const kind = s.deck.pop()!;
    p.edicts.push({ kind, bought: s.turnSeq });
    events.push(`${p.name} compra un Edicto Real`);
    return { ok: true, events };
  }

  const idx = p.edicts.findIndex((c) => c.kind === a.kind && c.bought < s.turnSeq);
  if (idx < 0) {
    return p.edicts.some((c) => c.kind === a.kind)
      ? fail('Ese Edicto se compró este turno: podrás jugarlo desde el siguiente.')
      : fail('No tienes ese Edicto.');
  }
  const name = EDICT_INFO[a.kind].name;

  switch (a.kind) {
    case 'capitan':
      if (s.pending) return fail('Termina primero lo pendiente.');
      s.pending = { kind: 'moveRobber' };
      p.captains++;
      events.push(`${p.name} juega ${name}: mueve al Forajido`);
      break;
    case 'ingenieros':
      p.freeRoads += 2;
      events.push(`${p.name} juega ${name}: 2 caminos o barcos gratis`);
      break;
    case 'cosecha': {
      const rs = a.resources ?? [];
      if (rs.length !== 2 || rs.some((r) => !RESOURCES.includes(r))) return fail('Elige 2 recursos.');
      for (const r of rs) p.hand[r]++;
      events.push(`${p.name} juega ${name}: +${rs.map((r) => `1 ${RESOURCE_LABEL[r]}`).join(', +')}`);
      break;
    }
    case 'gremio': {
      const r = a.resources?.[0];
      if (!r || !RESOURCES.includes(r)) return fail('Nombra un recurso.');
      let total = 0;
      for (const o of s.players) {
        if (o.id === p.id) continue;
        total += o.hand[r];
        o.hand[r] = 0;
      }
      p.hand[r] += total;
      events.push(`${p.name} juega ${name}: se queda con ${total} de ${RESOURCE_LABEL[r]}`);
      break;
    }
    case 'leva': {
      const at = a.at;
      if (!at || s.buildings[at]?.kind !== 'ciudad' || !recruitTargets(s, 'lancero').includes(at)) {
        return fail('Elige una ciudad tuya con sitio (respeta el límite de mando).');
      }
      const id = `u${s.nextUnit++}`;
      s.units[id] = { id, owner: p.id, kind: 'lancero', pos: at, moves: 0, acted: false, fresh: true };
      p.recruited++;
      events.push(`${p.name} juega ${name}: ${UNIT_LABEL.lancero} gratis`);
      break;
    }
    case 'cartografo': {
      const fog = new Set(fogHexes(s, p.id));
      const hexes = [...new Set(a.hexes ?? [])];
      const max = Math.min(3, fog.size);
      if (hexes.length !== max || hexes.some((k) => !fog.has(k))) return fail(`Elige ${max} hexágono(s) bajo tu niebla.`);
      const found: Resource[] = [];
      for (const k of hexes) {
        const t = s.map.tiles[k];
        t.seenBy.push(p.id);
        const r = TERRAIN_RESOURCE[t.terrain];
        if (r) { p.hand[r]++; found.push(r); }
      }
      events.push(`${p.name} juega ${name}: revela ${hexes.length} hexágonos`
        + (found.length ? ` (+${found.map((r) => `1 ${RESOURCE_LABEL[r]}`).join(', +')})` : ''));
      break;
    }
    case 'tregua':
      p.truce = true;
      events.push(`🕊 ${p.name} juega ${name}: nadie puede atacar sus construcciones hasta su próximo turno`);
      break;
  }
  p.edicts.splice(idx, 1);
  return { ok: true, events };
}
