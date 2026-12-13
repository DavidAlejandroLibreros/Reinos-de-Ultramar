import { describe, expect, it } from 'vitest';
import { buildBoard, Board } from './board';
import { applyAction, createGame, emptyHand, GameState, legalTargets, PlayerSetup, publicVictoryPoints, tradeRates } from './game';
import { generateMap } from './mapgen';
import { EventKind, THREAT_MAX, activeEvent, defenseOf, invaderStrength } from './modules';

const PLAYERS: PlayerSetup[] = [{ name: 'A', color: '#a00' }, { name: 'B', color: '#0a0' }, { name: 'C', color: '#00a' }];

function start(options: { events?: boolean; invasions?: boolean }, seed = 'mod-1') {
  const map = generateMap({ seed, players: PLAYERS.length });
  const board = buildBoard(map);
  const game = createGame(map, PLAYERS, options);
  while (game.phase === 'setup') {
    const t = legalTargets(game, board, game.setupStep)[0];
    applyAction(game, board, { type: 'build', kind: game.setupStep, target: t });
  }
  for (const t of Object.values(map.tiles)) t.seenBy = PLAYERS.map((_, i) => i);
  applyAction(game, board, { type: 'roll', dice: [2, 3] });
  return { board, game };
}

/** Termina la ronda: vuelve al jugador 0 (que tira). */
function nextRound(g: GameState, b: Board) {
  do {
    applyAction(g, b, { type: 'endTurn' });
    applyAction(g, b, { type: 'roll', dice: [2, 3] });
  } while (g.current !== 0);
}

/** Fuerza que el próximo evento sea `kind`. */
const stack = (g: GameState, kind: EventKind) => g.modules.eventDeck.push(kind);

describe('cartas de evento', () => {
  it('desactivadas no hacen nada', () => {
    const { game, board } = start({});
    nextRound(game, board);
    expect(game.modules.event).toBeNull();
    expect(game.modules.threat).toBe(0);
  });

  it('se revela una por ronda (también en la primera)', () => {
    const { game, board } = start({ events: true });
    expect(activeEvent(game)).not.toBeNull();
    const first = game.modules.event!.round;
    nextRound(game, board);
    expect(game.modules.event!.round).toBe(first + 1);
  });

  it('Cosecha dorada: +1 Trigo para todos', () => {
    const { game, board } = start({ events: true });
    while (game.current !== game.players.length - 1) {
      applyAction(game, board, { type: 'endTurn' });
      applyAction(game, board, { type: 'roll', dice: [2, 3] });
    }
    stack(game, 'cosecha_dorada');
    for (const p of game.players) p.hand.trigo = 0;
    applyAction(game, board, { type: 'endTurn' });
    expect(activeEvent(game)).toBe('cosecha_dorada');
    expect(game.players.map((p) => p.hand.trigo)).toEqual([1, 1, 1]);
  });

  it('Feria: banca 3:1 durante la ronda', () => {
    const { game, board } = start({ events: true });
    game.modules.event = { kind: 'feria', round: game.turn };
    expect(Math.max(...Object.values(tradeRates(game, board, 0)))).toBeLessThanOrEqual(3);
    game.modules.event = { kind: 'feria', round: game.turn - 1 };
    expect(Math.max(...Object.values(tradeRates(game, board, 0)))).toBe(4);
  });

  it('Tormenta y Paz del Rey bloquean acciones', () => {
    const { game, board } = start({ events: true });
    game.modules.event = { kind: 'tormenta', round: game.turn };
    expect(applyAction(game, board, { type: 'moveShip', from: 'x', to: 'y' })).toMatchObject({ ok: false, error: expect.stringContaining('Tormenta') });
    game.modules.event = { kind: 'paz', round: game.turn };
    expect(applyAction(game, board, { type: 'attack', units: [], target: 'v1' })).toMatchObject({ ok: false, error: expect.stringContaining('Paz') });
  });

  it('Peste: quien tiene más de 7 cartas pierde 2 del recurso que más acumula', () => {
    const { game, board } = start({ events: true });
    // Llega al último turno de la ronda; el siguiente endTurn abre la nueva.
    while (game.current !== game.players.length - 1) {
      applyAction(game, board, { type: 'endTurn' });
      applyAction(game, board, { type: 'roll', dice: [2, 3] });
    }
    stack(game, 'peste');
    game.players[1].hand = { ...emptyHand(), hierro: 6, lana: 3 };
    game.players[2].hand = { ...emptyHand(), hierro: 3 };
    applyAction(game, board, { type: 'endTurn' });
    expect(activeEvent(game)).toBe('peste');
    expect(game.players[1].hand).toMatchObject({ hierro: 4, lana: 3 });
    expect(game.players[2].hand.hierro).toBe(3);
  });
});

describe('invasiones', () => {
  it('la amenaza sube 1 por ronda y a la 7.ª llegan los piratas', () => {
    const { game, board } = start({ invasions: true });
    expect(game.modules.threat).toBe(1);
    for (let i = 0; i < THREAT_MAX - 2; i++) nextRound(game, board);
    expect(game.modules.threat).toBe(THREAT_MAX - 1);
    nextRound(game, board);
    expect(game.modules.threat).toBe(0);
    expect(game.modules.invasionCount).toBe(1);
  });

  it('sin ciudades no hay nada que atacar', () => {
    const { game, board } = start({ invasions: true });
    game.modules.threat = THREAT_MAX - 1;
    nextRound(game, board);
    expect(game.log.some((l) => l.includes('no encuentran ciudades'))).toBe(true);
  });

  it('derrota: el reino que menos defendió pierde una ciudad', () => {
    const { game, board } = start({ invasions: true });
    const mine = (p: number) => Object.entries(game.buildings).filter(([, b]) => b.owner === p).map(([v]) => v);
    game.buildings[mine(0)[0]].kind = 'ciudad';
    game.buildings[mine(1)[0]].kind = 'ciudad';
    game.buildings[mine(2)[0]].kind = 'ciudad';
    const v1 = mine(1)[0];
    game.units.d = { id: 'd', owner: 1, kind: 'lancero', pos: v1, moves: 0, acted: false, fresh: false };
    expect(invaderStrength(game)).toBe(3);
    expect(defenseOf(game, 1, 'piratas')).toBe(2);
    game.modules.threat = THREAT_MAX - 1;
    nextRound(game, board);
    // Empatan a 0 los reinos 0 y 2: ambos pierden su ciudad; el 1 la conserva.
    expect(game.buildings[mine(0)[0]].kind).toBe('poblado');
    expect(game.buildings[mine(2)[0]].kind).toBe('poblado');
    expect(game.buildings[v1].kind).toBe('ciudad');
  });

  it('victoria: el mayor defensor gana Defensor del Reino (+1 PV)', () => {
    const { game, board } = start({ invasions: true });
    const v = Object.entries(game.buildings).find(([, b]) => b.owner === 2)![0];
    game.buildings[v].kind = 'ciudad';
    for (const id of ['a', 'b']) game.units[id] = { id, owner: 2, kind: 'caballeria', pos: v, moves: 0, acted: false, fresh: false };
    const vp = publicVictoryPoints(game, 2);
    game.modules.threat = THREAT_MAX - 1;
    nextRound(game, board);
    expect(game.players[2].defenderVp).toBe(1);
    expect(publicVictoryPoints(game, 2)).toBe(vp + 1);
  });
});
