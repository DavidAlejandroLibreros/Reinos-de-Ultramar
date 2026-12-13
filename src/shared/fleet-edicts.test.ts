import { describe, expect, it } from 'vitest';
import { buildBoard, Board } from './board';
import { applyAction, createGame, emptyHand, GameState, legalTargets, PlayerSetup, publicVictoryPoints, victoryPoints } from './game';
import { generateMap } from './mapgen';
import { Galleon, sailTargets, seaNeighbors } from './fleet';
import { EdictKind } from './edicts';
import { longestRoute, updateTitles } from './titles';

const PLAYERS: PlayerSetup[] = [{ name: 'A', color: '#a00' }, { name: 'B', color: '#0a0' }, { name: 'C', color: '#00a' }];

function start(seed = 'fleet-1') {
  const map = generateMap({ seed, players: PLAYERS.length });
  const board = buildBoard(map);
  const game = createGame(map, PLAYERS);
  while (game.phase === 'setup') {
    const t = legalTargets(game, board, game.setupStep)[0];
    applyAction(game, board, { type: 'build', kind: game.setupStep, target: t });
  }
  for (const t of Object.values(map.tiles)) t.seenBy = PLAYERS.map((_, i) => i);
  applyAction(game, board, { type: 'roll', dice: [2, 3] });
  return { map, board, game };
}

/** Termina turnos hasta que vuelve a jugar `p` (y tira). */
function cycleTo(g: GameState, b: Board, p: number) {
  do {
    applyAction(g, b, { type: 'endTurn' });
    if (g.current !== p) applyAction(g, b, { type: 'roll', dice: [2, 3] });
  } while (g.current !== p);
  applyAction(g, b, { type: 'roll', dice: [2, 3] });
}

const give = (g: GameState, kind: EdictKind, p = 0) => g.players[p].edicts.push({ kind, bought: 0 });

let gid = 500;
function galleon(g: GameState, owner: number, pos: string, extra: Partial<Galleon> = {}) {
  const id = `tg${gid++}`;
  g.galleons[id] = { id, owner, pos, moves: 3, acted: false, fresh: false, ...extra };
  return id;
}

/** Arista de mar lejos de cualquier barco o galeón, con vecinas de mar. */
const openSea = (g: GameState, b: Board) => Object.values(b.edges).find((e) => e.sea
  && seaNeighbors(b, e.id).length >= 3 && g.ships[e.id] === undefined
  && seaNeighbors(b, e.id).every((n) => g.ships[n] === undefined))!.id;

describe('Edictos', () => {
  it('se compran pagando y se juegan desde el turno siguiente', () => {
    const { game, board } = start();
    game.deck.push('cosecha');
    const before = game.deck.length;
    game.players[0].hand = { ...emptyHand(), lana: 1, trigo: 1, esmeralda: 1 };
    expect(applyAction(game, board, { type: 'buyEdict' }).ok).toBe(true);
    expect(game.deck.length).toBe(before - 1);
    expect(game.players[0].edicts.map((c) => c.kind)).toEqual(['cosecha']);
    const now = applyAction(game, board, { type: 'playEdict', kind: 'cosecha', resources: ['hierro', 'hierro'] });
    expect(now.ok).toBe(false);
    cycleTo(game, board, 0);
    expect(applyAction(game, board, { type: 'playEdict', kind: 'cosecha', resources: ['hierro', 'hierro'] }).ok).toBe(true);
    expect(game.players[0].hand.hierro).toBeGreaterThanOrEqual(2);
    expect(game.players[0].edicts).toHaveLength(0);
  });

  it('se pueden jugar varios en el mismo turno (Cosecha + Gremio)', () => {
    const { game, board } = start();
    give(game, 'cosecha');
    give(game, 'gremio');
    game.players[0].hand = emptyHand();
    game.players[1].hand = { ...emptyHand(), lana: 3 };
    game.players[2].hand = { ...emptyHand(), lana: 2 };
    expect(applyAction(game, board, { type: 'playEdict', kind: 'cosecha', resources: ['lana', 'trigo'] }).ok).toBe(true);
    expect(applyAction(game, board, { type: 'playEdict', kind: 'gremio', resources: ['lana'] }).ok).toBe(true);
    expect(game.players[0].hand.lana).toBe(6);
    expect(game.players[1].hand.lana + game.players[2].hand.lana).toBe(0);
  });

  it('el Capitán se juega antes de tirar, mueve al Forajido y bloquea la tirada', () => {
    const { game, board } = start();
    applyAction(game, board, { type: 'endTurn' });
    give(game, 'capitan', 1);
    expect(applyAction(game, board, { type: 'playEdict', kind: 'capitan' }).ok).toBe(true);
    expect(game.pending?.kind).toBe('moveRobber');
    expect(game.players[1].captains).toBe(1);
    expect(applyAction(game, board, { type: 'roll', dice: [2, 3] }).ok).toBe(false);
  });

  it('Monumento: PV oculto que cuenta desde la compra', () => {
    const { game, board } = start();
    game.deck.push('monumento');
    game.players[0].hand = { ...emptyHand(), lana: 1, trigo: 1, esmeralda: 1 };
    const vp = victoryPoints(game, 0);
    applyAction(game, board, { type: 'buyEdict' });
    expect(victoryPoints(game, 0)).toBe(vp + 1);
    expect(publicVictoryPoints(game, 0)).toBe(vp);
  });

  it('Ingenieros: 2 caminos gratis', () => {
    const { game, board } = start();
    give(game, 'ingenieros');
    applyAction(game, board, { type: 'playEdict', kind: 'ingenieros' });
    game.players[0].hand = emptyHand();
    for (let i = 0; i < 2; i++) {
      const t = legalTargets(game, board, 'camino')[0];
      expect(applyAction(game, board, { type: 'build', kind: 'camino', target: t }).ok).toBe(true);
    }
    expect(applyAction(game, board, { type: 'build', kind: 'camino', target: legalTargets(game, board, 'camino')[0] }).ok).toBe(false);
  });

  it('Tregua: protege hasta el siguiente turno de quien la juega', () => {
    const { game, board } = start();
    give(game, 'tregua');
    applyAction(game, board, { type: 'playEdict', kind: 'tregua' });
    expect(game.players[0].truce).toBe(true);
    applyAction(game, board, { type: 'endTurn' });
    expect(game.players[0].truce).toBe(true);
    cycleTo(game, board, 0);
    expect(game.players[0].truce).toBe(false);
  });

  it('Cartógrafo revela exactamente 3 hexágonos de niebla', () => {
    const { game, board, map } = start();
    const fog = Object.keys(map.tiles).slice(0, 5);
    for (const k of fog) map.tiles[k].seenBy = [1, 2];
    give(game, 'cartografo');
    expect(applyAction(game, board, { type: 'playEdict', kind: 'cartografo', hexes: fog.slice(0, 2) }).ok).toBe(false);
    expect(applyAction(game, board, { type: 'playEdict', kind: 'cartografo', hexes: fog.slice(0, 3) }).ok).toBe(true);
    expect(fog.filter((k) => map.tiles[k].seenBy.includes(0))).toHaveLength(3);
  });
});

describe('galeones y barcos', () => {
  it('máximo 2 galeones por jugador', () => {
    const { game, board } = start();
    for (let i = 0; i < 3; i++) {
      game.players[0].hand = { ...emptyHand(), madera: 2, hierro: 1, esmeralda: 1 };
      const t = legalTargets(game, board, 'galeon')[0];
      const r = applyAction(game, board, { type: 'build', kind: 'galeon', target: t });
      expect(r.ok).toBe(i < 2);
    }
    expect(game.players[0].fleetBuilt).toBe(2);
  });

  it('un galeón enemigo bloquea la construcción de barcos a su alrededor', () => {
    const { game, board } = start();
    const targets = legalTargets(game, board, 'barco');
    expect(targets.length).toBeGreaterThan(0);
    galleon(game, 1, targets[0]);
    const after = legalTargets(game, board, 'barco');
    expect(after).not.toContain(targets[0]);
    for (const n of seaNeighbors(board, targets[0])) expect(after).not.toContain(n);
  });

  it('navega hasta 3 aristas y no se mueve recién botado', () => {
    const { game, board } = start();
    const pos = openSea(game, board);
    const fresh = galleon(game, 0, pos, { fresh: true });
    expect(Object.keys(sailTargets(game, board, fresh))).toHaveLength(0);
    delete game.galleons[fresh];
    const g = galleon(game, 0, pos);
    const reach = sailTargets(game, board, g);
    expect(Math.max(...Object.values(reach))).toBe(3);
    const [to, steps] = Object.entries(reach).find(([, d]) => d === 2)!;
    expect(applyAction(game, board, { type: 'sail', galleon: g, to }).ok).toBe(true);
    expect(game.galleons[g].moves).toBe(3 - steps);
  });

  it('duelo naval: en empate deciden los dados y se hunde el perdedor', () => {
    const { game, board } = start();
    const pos = openSea(game, board);
    const mine = galleon(game, 0, pos);
    const foe = galleon(game, 1, seaNeighbors(board, pos)[0]);
    expect(applyAction(game, board, { type: 'naval', galleon: mine, target: game.galleons[foe].pos, dice: [5, 2] }).ok).toBe(true);
    expect(game.galleons[foe]).toBeUndefined();
    expect(game.galleons[mine].acted).toBe(true);
  });

  it('hunde barcos enemigos solo en el extremo abierto', () => {
    const { game, board } = start();
    const pos = openSea(game, board);
    const g = galleon(game, 0, pos);
    const target = seaNeighbors(board, pos)[0];
    game.ships[target] = 1;
    expect(applyAction(game, board, { type: 'sink', galleon: g, target }).ok).toBe(true);
    expect(game.ships[target]).toBeUndefined();
  });

  it('un barco de ruta del extremo abierto se mueve 1 vez por turno', () => {
    const { game, board } = start();
    game.players[0].hand = { ...emptyHand(), madera: 4, lana: 4 };
    const first = legalTargets(game, board, 'barco')[0];
    applyAction(game, board, { type: 'build', kind: 'barco', target: first });
    const to = legalTargets(game, board, 'barco').find((e) => !board.edges[first].a.includes('x')
      && ![board.edges[first].a, board.edges[first].b].some((v) => board.edges[e].a === v || board.edges[e].b === v))
      ?? legalTargets(game, board, 'barco')[0];
    const r = applyAction(game, board, { type: 'moveShip', from: first, to });
    expect(r.ok).toBe(true);
    expect(game.ships[to]).toBe(0);
    expect(game.ships[first]).toBeUndefined();
    const again = legalTargets(game, board, 'barco')[0];
    expect(applyAction(game, board, { type: 'moveShip', from: to, to: again }).ok).toBe(false);
  });
});

describe('títulos y victoria', () => {
  /** Camino simple de `n` aristas de tierra. */
  function landPath(b: Board, n: number): string[] {
    const dfs = (v: string, path: string[], seen: Set<string>): string[] | null => {
      if (path.length === n) return path;
      for (const e of b.vertices[v].edges) {
        const edge = b.edges[e];
        const next = edge.a === v ? edge.b : edge.a;
        if (!edge.land || seen.has(next)) continue;
        const r = dfs(next, [...path, e], new Set([...seen, next]));
        if (r) return r;
      }
      return null;
    };
    for (const v of Object.keys(b.vertices)) {
      const r = dfs(v, [], new Set([v]));
      if (r) return r;
    }
    throw new Error('sin camino');
  }

  it('Ruta Comercial: se gana con 5 tramos y se pierde si la cortan', () => {
    const { game, board } = start();
    game.buildings = {};
    game.roads = {};
    game.ships = {};
    const path = landPath(board, 5);
    for (const e of path) game.roads[e] = 1;
    expect(longestRoute(game, board, 1)).toBe(5);
    updateTitles(game, board);
    expect(game.titles.ruta).toBe(1);
    const mid = board.edges[path[2]];
    const cut = [mid.a, mid.b].find((v) => board.edges[path[1]].a === v || board.edges[path[1]].b === v)!;
    game.buildings[cut] = { owner: 2, kind: 'poblado', hp: 5 };
    expect(longestRoute(game, board, 1)).toBeLessThan(5);
    updateTitles(game, board);
    expect(game.titles.ruta).toBeNull();
  });

  it('los títulos suman 2 PV; empatar no lo arrebata', () => {
    const { game, board } = start();
    game.players[1].recruited = 5;
    updateTitles(game, board);
    expect(game.titles.ejercito).toBe(1);
    expect(publicVictoryPoints(game, 1)).toBe(4);
    game.players[2].recruited = 5;
    updateTitles(game, board);
    expect(game.titles.ejercito).toBe(1);
    game.players[2].recruited = 6;
    updateTitles(game, board);
    expect(game.titles.ejercito).toBe(2);
  });

  it('gana quien alcanza la meta en su turno y la partida se cierra', () => {
    const { game, board } = start();
    game.options.vpToWin = victoryPoints(game, 0) + 1;
    game.deck.push('monumento');
    game.players[0].hand = { ...emptyHand(), lana: 1, trigo: 1, esmeralda: 1 };
    applyAction(game, board, { type: 'buyEdict' });
    expect(game.winner).toBe(0);
    expect(game.phase).toBe('over');
    expect(applyAction(game, board, { type: 'endTurn' }).ok).toBe(false);
  });
});
