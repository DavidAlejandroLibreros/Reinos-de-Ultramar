// Títulos que dan PV y cambian de dueño (como la Ruta más larga): Ruta
// Comercial, Guardián del Reino, Mayor Ejército y Mayor Flota.

import type { Board } from './board';
import type { GameState } from './game';

export type TitleId = 'ruta' | 'guardian' | 'ejercito' | 'flota';

export const TITLES: Record<TitleId, { name: string; min: number; what: string }> = {
  ruta: { name: 'Ruta Comercial más larga', min: 5, what: 'tramos de caminos y barcos seguidos' },
  guardian: { name: 'Guardián del Reino', min: 3, what: 'Capitanes de la Guardia jugados' },
  ejercito: { name: 'Mayor Ejército', min: 5, what: 'unidades reclutadas' },
  flota: { name: 'Mayor Flota', min: 5, what: 'barcos y galeones construidos' },
};
export const TITLE_IDS = Object.keys(TITLES) as TitleId[];
export const TITLE_VP = 2;

/**
 * Ruta más larga de un jugador: tramo continuo de caminos y barcos propios sin
 * repetir aristas. No atraviesa esquinas con edificios enemigos, y caminos y
 * barcos solo se enlazan a través de un poblado o ciudad propios.
 */
export function longestRoute(s: GameState, b: Board, p: number): number {
  const kindOf = (e: string) => (s.roads[e] === p ? 'r' : s.ships[e] === p ? 's' : null);
  const mine = Object.keys(b.edges).filter((e) => kindOf(e));
  let best = 0;
  const used = new Set<string>();
  const walk = (vertex: string, from: string, len: number) => {
    best = Math.max(best, len);
    const bl = s.buildings[vertex];
    if (bl && bl.owner !== p) return; // un edificio enemigo corta la ruta
    for (const next of b.vertices[vertex].edges) {
      if (used.has(next) || !kindOf(next)) continue;
      if (kindOf(next) !== kindOf(from) && bl?.owner !== p) continue;
      const e = b.edges[next];
      used.add(next);
      walk(e.a === vertex ? e.b : e.a, next, len + 1);
      used.delete(next);
    }
  };
  for (const e of mine) {
    const edge = b.edges[e];
    for (const end of [edge.a, edge.b]) {
      used.add(e);
      walk(end, e, 1);
      used.delete(e);
    }
  }
  return best;
}

export function titleScore(s: GameState, b: Board, t: TitleId, p: number): number {
  const pl = s.players[p];
  switch (t) {
    case 'ruta': return longestRoute(s, b, p);
    case 'guardian': return pl.captains;
    case 'ejercito': return pl.recruited;
    case 'flota': return pl.fleetBuilt;
  }
}

/** Reasigna los títulos: hace falta el mínimo y superar estrictamente al dueño actual. */
export function updateTitles(s: GameState, b: Board): string[] {
  const events: string[] = [];
  for (const t of TITLE_IDS) {
    const scores = s.players.map((pl) => titleScore(s, b, t, pl.id));
    const holder = s.titles[t];
    // El dueño puede perder el título si baja del mínimo (p. ej. le cortan la ruta).
    if (holder !== null && scores[holder] < TITLES[t].min) s.titles[t] = null;
    const cur = s.titles[t];
    const top = Math.max(...scores);
    if (top < TITLES[t].min) continue;
    const leaders = scores.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0);
    if (cur !== null && scores[cur] === top) continue; // empate: lo conserva quien lo tenía
    if (cur === null && leaders.length > 1) continue; // empate sin dueño: nadie lo gana todavía
    const winner = leaders[0];
    if (winner !== cur) {
      s.titles[t] = winner;
      events.push(`🏆 ${s.players[winner].name} gana el título ${TITLES[t].name} (+${TITLE_VP} PV)`);
    }
  }
  return events;
}
