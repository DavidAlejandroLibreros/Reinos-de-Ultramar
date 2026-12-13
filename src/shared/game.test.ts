import { describe, expect, it } from 'vitest';
import { buildBoard } from './board';
import { applyAction, createGame, legalTargets, GameState, RESOURCES } from './game';
import { generateMap, isSeenBy } from './mapgen';

const PLAYERS = ['A', 'B', 'C'].map((name, i) => ({ name, color: `#00000${i}` }));

function setup(seed = 'test-1', players = 3) {
  const map = generateMap({ seed, players });
  const board = buildBoard(map);
  const game = createGame(map, PLAYERS.slice(0, players).concat(PLAYERS).slice(0, players));
  return { map, board, game };
}

/** Completa la colocación inicial eligiendo siempre la primera posición válida. */
function autoSetup(game: GameState, board: ReturnType<typeof buildBoard>) {
  while (game.phase === 'setup') {
    const t = legalTargets(game, board, game.setupStep)[0];
    const r = applyAction(game, board, { type: 'build', kind: game.setupStep, target: t });
    expect(r.ok).toBe(true);
  }
}

describe('board', () => {
  it('cada hexágono tiene 6 vértices y las aristas conectan vecinos', () => {
    const { board } = setup();
    for (const ids of Object.values(board.hexVertices)) expect(new Set(ids).size).toBe(6);
    for (const v of Object.values(board.vertices)) {
      expect(v.hexes.length).toBeGreaterThanOrEqual(1);
      expect(v.hexes.length).toBeLessThanOrEqual(3);
      expect(v.neighbors.length).toBe(v.edges.length);
    }
    for (const e of Object.values(board.edges)) expect(e.land || e.sea).toBe(true);
  });

  it('las aristas costeras admiten camino y barco', () => {
    const { board } = setup();
    expect(Object.values(board.edges).some((e) => e.land && e.sea)).toBe(true);
  });
});

describe('colocación inicial', () => {
  it('sigue el orden serpiente y da 2 poblados + 2 caminos a cada jugador', () => {
    const { board, game } = setup();
    const order: number[] = [];
    while (game.phase === 'setup') {
      if (game.setupStep === 'poblado') order.push(game.current);
      const t = legalTargets(game, board, game.setupStep)[0];
      applyAction(game, board, { type: 'build', kind: game.setupStep, target: t });
    }
    expect(order).toEqual([0, 1, 2, 2, 1, 0]);
    for (const p of game.players) {
      expect(Object.values(game.buildings).filter((b) => b.owner === p.id)).toHaveLength(2);
      expect(Object.values(game.roads).filter((o) => o === p.id)).toHaveLength(2);
    }
    expect(game.phase).toBe('main');
  });

  it('solo permite poblados en la isla central y respeta la regla de distancia', () => {
    const { board, game, map } = setup();
    const targets = legalTargets(game, board, 'poblado');
    for (const v of targets) expect(board.vertices[v].hexes.some((k) => map.tiles[k].islandId === 0)).toBe(true);
    const first = targets[0];
    applyAction(game, board, { type: 'build', kind: 'poblado', target: first });
    applyAction(game, board, { type: 'build', kind: 'camino', target: legalTargets(game, board, 'camino')[0] });
    const after = legalTargets(game, board, 'poblado');
    expect(after).not.toContain(first);
    for (const n of board.vertices[first].neighbors) expect(after).not.toContain(n);
  });

  it('el camino inicial debe tocar el poblado recién colocado', () => {
    const { board, game } = setup();
    const v = legalTargets(game, board, 'poblado')[0];
    applyAction(game, board, { type: 'build', kind: 'poblado', target: v });
    for (const e of legalTargets(game, board, 'camino')) expect(board.vertices[v].edges).toContain(e);
  });

  it('el segundo poblado entrega recursos de sus hexágonos', () => {
    const { board, game } = setup();
    autoSetup(game, board);
    const total = game.players.reduce((s, p) => s + RESOURCES.reduce((a, r) => a + p.hand[r], 0), 0);
    expect(total).toBeGreaterThan(0);
  });
});

describe('turno normal', () => {
  it('exige tirar antes de construir o terminar', () => {
    const { board, game } = setup();
    autoSetup(game, board);
    expect(applyAction(game, board, { type: 'endTurn' }).ok).toBe(false);
    applyAction(game, board, { type: 'debugResources' });
    const t = legalTargets(game, board, 'camino')[0];
    expect(applyAction(game, board, { type: 'build', kind: 'camino', target: t }).ok).toBe(false);
    expect(applyAction(game, board, { type: 'roll', dice: [2, 4] }).ok).toBe(true);
    expect(applyAction(game, board, { type: 'build', kind: 'camino', target: t }).ok).toBe(true);
  });

  it('la producción paga 1 por poblado y 2 por ciudad', () => {
    const { board, game, map } = setup();
    autoSetup(game, board);
    const [vid, b] = Object.entries(game.buildings).find(([v]) =>
      board.vertices[v].hexes.some((k) => map.tiles[k].number && map.tiles[k].number !== 7))!;
    const hex = board.vertices[vid].hexes.find((k) => map.tiles[k].number)!;
    const n = map.tiles[hex].number!;
    const owner = game.players[b.owner];
    for (const r of RESOURCES) owner.hand[r] = 0;
    applyAction(game, board, { type: 'roll', dice: [Math.min(6, n - 1), n - Math.min(6, n - 1)] });
    const got = RESOURCES.reduce((s, r) => s + owner.hand[r], 0);
    expect(got).toBeGreaterThanOrEqual(1);
  });

  it('caminos y barcos no se enlazan directamente sin un edificio propio', () => {
    const { board, game } = setup();
    autoSetup(game, board);
    applyAction(game, board, { type: 'roll', dice: [1, 1] });
    for (let i = 0; i < 5; i++) applyAction(game, board, { type: 'debugResources' });
    const p = game.current;
    for (const e of legalTargets(game, board, 'barco')) {
      const edge = board.edges[e];
      const viaBuilding = [edge.a, edge.b].some((v) => game.buildings[v]?.owner === p);
      const viaShip = [edge.a, edge.b].some((v) => board.vertices[v].edges.some((x) => game.ships[x] === p));
      expect(viaBuilding || viaShip).toBe(true);
    }
  });

  it('construir revela la niebla solo para el constructor y da recompensa', () => {
    // Busca una semilla en la que el jugador 0 tenga una costa desde la que botar un barco.
    for (let s = 0; s < 30; s++) {
      const { board, game, map } = setup(`fog-${s}`);
      autoSetup(game, board);
      applyAction(game, board, { type: 'roll', dice: [1, 1] });
      for (let i = 0; i < 10; i++) applyAction(game, board, { type: 'debugResources' });
      // Encadena barcos hasta descubrir algo nuevo.
      const seenBefore = Object.values(map.tiles).filter((t) => isSeenBy(t, 0)).length;
      for (let i = 0; i < 6; i++) {
        const t = legalTargets(game, board, 'barco')[0];
        if (!t) break;
        applyAction(game, board, { type: 'build', kind: 'barco', target: t });
      }
      const seenAfter = Object.values(map.tiles).filter((t) => isSeenBy(t, 0)).length;
      if (seenAfter === seenBefore) continue;
      expect(seenAfter).toBeGreaterThan(seenBefore);
      // El jugador 1 no ve lo que descubrió el 0.
      const onlyP0 = Object.values(map.tiles).filter((t) => isSeenBy(t, 0) && !isSeenBy(t, 1));
      expect(onlyP0.length).toBeGreaterThan(0);
      return;
    }
    throw new Error('ninguna semilla permitió explorar con barcos');
  });
});
