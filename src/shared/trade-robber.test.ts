import { describe, expect, it } from 'vitest';
import { buildBoard } from './board';
import {
  applyAction, createGame, GameState, handSize, legalRobberHexes, legalTargets, PlayerSetup, RESOURCES, tradeRates, emptyHand,
} from './game';
import { generateMap } from './mapgen';

function start(players: PlayerSetup[] = [{ name: 'A', color: '#a00' }, { name: 'B', color: '#0a0' }, { name: 'C', color: '#00a' }], seed = 'trade-1') {
  const map = generateMap({ seed, players: players.length });
  const board = buildBoard(map);
  const game = createGame(map, players);
  while (game.phase === 'setup') {
    const t = legalTargets(game, board, game.setupStep)[0];
    applyAction(game, board, { type: 'build', kind: game.setupStep, target: t });
  }
  return { map, board, game };
}

const setHand = (g: GameState, p: number, h: Partial<Record<string, number>>) => {
  g.players[p].hand = { ...emptyHand(), ...h };
};

describe('Forajido', () => {
  it('empieza en el páramo de la isla central y bloquea su producción', () => {
    const { game, map } = start();
    expect(map.islands[0].hexes).toContain(game.robber);
  });

  it('un 7 obliga a descartar la mitad a quien tiene más de 7 cartas', () => {
    const { game, board } = start();
    setHand(game, 1, { madera: 5, lana: 4 }); // 9 cartas → descarta 4
    setHand(game, 2, { trigo: 7 }); // 7 cartas → no descarta
    applyAction(game, board, { type: 'roll', dice: [3, 4] });
    expect(game.pending).toEqual({ kind: 'discard', remaining: { 1: 4 } });
    expect(applyAction(game, board, { type: 'endTurn' }).ok).toBe(false);
    expect(applyAction(game, board, { type: 'discard', player: 1, cards: { madera: 3 } }).ok).toBe(false);
    expect(applyAction(game, board, { type: 'discard', player: 1, cards: { madera: 2, lana: 2 } }).ok).toBe(true);
    expect(handSize(game.players[1].hand)).toBe(5);
    expect(game.pending).toEqual({ kind: 'moveRobber' });
  });

  it('mover al Forajido roba 1 carta a un rival adyacente', () => {
    const { game, board } = start();
    applyAction(game, board, { type: 'roll', dice: [3, 4] });
    expect(game.pending?.kind).toBe('moveRobber');
    // Hexágono junto a un edificio del jugador 1.
    const [v] = Object.entries(game.buildings).find(([, b]) => b.owner === 1)!;
    const hex = board.vertices[v].hexes.find((k) => legalRobberHexes(game).includes(k))!;
    setHand(game, 1, { hierro: 2 });
    for (const [vv, b] of Object.entries(game.buildings)) if (b.owner === 2 && board.hexVertices[hex].includes(vv)) setHand(game, 2, {});
    const before = handSize(game.players[0].hand);
    expect(applyAction(game, board, { type: 'moveRobber', hex, pick: 0.5 }).ok).toBe(true);
    expect(game.robber).toBe(hex);
    expect(game.pending).toBeNull();
    expect(handSize(game.players[0].hand)).toBe(before + 1);
    expect(game.players[1].hand.hierro).toBe(1);
  });

  it('no puede quedarse en el mismo hexágono ni ir al mar', () => {
    const { game, map } = start();
    const legal = legalRobberHexes(game);
    expect(legal).not.toContain(game.robber);
    for (const k of legal) expect(map.tiles[k].terrain).not.toBe('mar');
  });
});

describe('comercio', () => {
  it('banca 4:1 por defecto', () => {
    const { game, board } = start();
    applyAction(game, board, { type: 'roll', dice: [2, 3] });
    setHand(game, 0, { madera: 4 });
    expect(applyAction(game, board, { type: 'bankTrade', give: { madera: 3 }, get: { hierro: 1 } }).ok).toBe(false);
    expect(applyAction(game, board, { type: 'bankTrade', give: { madera: 4 }, get: { hierro: 1 } }).ok).toBe(true);
    expect(game.players[0].hand.hierro).toBe(1);
    expect(game.players[0].hand.madera).toBe(0);
  });

  it('las pasivas de Cleopatra y Pedro mejoran las tasas', () => {
    const { game, board } = start([
      { name: 'Cleo', color: '#a00', governor: 'cleopatra' },
      { name: 'Pedro', color: '#0a0', governor: 'pedro' },
      { name: 'C', color: '#00a' },
    ]);
    const cleo = tradeRates(game, board, 0);
    const pedro = tradeRates(game, board, 1);
    expect(cleo.trigo).toBeLessThanOrEqual(2);
    expect(cleo.esmeralda).toBeLessThanOrEqual(3);
    expect(pedro.madera).toBeLessThanOrEqual(3);
    expect(pedro.arcilla).toBeLessThanOrEqual(3);
  });

  it('un edificio en un puerto da su tasa', () => {
    const { game, board } = start();
    const [v, kind] = Object.entries(board.portVertices)[0];
    game.buildings[v] = { owner: 0, kind: 'poblado' };
    const rates = tradeRates(game, board, 0);
    if (kind === 'generico') RESOURCES.forEach((r) => expect(rates[r]).toBeLessThanOrEqual(3));
    else expect(rates[kind]).toBe(2);
  });

  it('oferta entre jugadores: aceptar intercambia las cartas', () => {
    const { game, board } = start();
    applyAction(game, board, { type: 'roll', dice: [2, 3] });
    setHand(game, 0, { lana: 2 });
    setHand(game, 1, { hierro: 1 });
    setHand(game, 2, {});
    expect(applyAction(game, board, { type: 'offerTrade', to: null, give: { lana: 2 }, get: { hierro: 1 } }).ok).toBe(true);
    expect(applyAction(game, board, { type: 'acceptTrade', player: 2 }).ok).toBe(false); // C no tiene hierro
    expect(applyAction(game, board, { type: 'acceptTrade', player: 1 }).ok).toBe(true);
    expect(game.players[0].hand).toMatchObject({ lana: 0, hierro: 1 });
    expect(game.players[1].hand).toMatchObject({ lana: 2, hierro: 0 });
    expect(game.offer).toBeNull();
  });
});

describe('gobernantes', () => {
  it('Isabel I construye barcos solo con Madera', () => {
    const { game, board } = start([{ name: 'Isa', color: '#a00', governor: 'isabel' }, { name: 'B', color: '#0a0' }, { name: 'C', color: '#00a' }]);
    applyAction(game, board, { type: 'roll', dice: [2, 3] });
    const t = legalTargets(game, board, 'barco')[0];
    if (!t) return; // sin costa propia en esta semilla
    setHand(game, 0, { madera: 1 });
    expect(applyAction(game, board, { type: 'build', kind: 'barco', target: t }).ok).toBe(true);
  });

  it('Carlomagno cosecha el doble con su número', () => {
    const { game, board, map } = start([{ name: 'Carlos', color: '#a00', governor: 'carlomagno' }, { name: 'B', color: '#0a0' }, { name: 'C', color: '#00a' }]);
    const [v] = Object.entries(game.buildings).find(([, b]) => b.owner === 0)!;
    const hex = board.vertices[v].hexes.find((k) => map.tiles[k].number && k !== game.robber)!;
    const n = map.tiles[hex].number!;
    game.players[0].favoredNumber = n;
    // Aislamos: este hexágono es el único con ese número que toca al jugador 0.
    setHand(game, 0, {});
    applyAction(game, board, { type: 'roll', dice: [Math.min(6, n - 1), n - Math.min(6, n - 1)] });
    expect(handSize(game.players[0].hand)).toBeGreaterThanOrEqual(2);
  });
});
