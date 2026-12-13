import { describe, expect, it } from 'vitest';
import { aiStep, aiToAct } from './ai';
import { buildBoard } from './board';
import { createGame, GameOptions, victoryPoints } from './game';
import { generateMap } from './mapgen';
import { Rng } from './rng';

function aiGame(seed: string, n: number, options: Partial<GameOptions> = {}) {
  const map = generateMap({ seed, players: n });
  const board = buildBoard(map);
  const players = Array.from({ length: n }, (_, i) => ({ name: `IA${i}`, color: `#${i}${i}${i}`, ai: true }));
  return { game: createGame(map, players, options), board };
}

/** Juega solo con IAs hasta que alguien gana o se agota el límite de pasos. */
function play(seed: string, n: number, options: Partial<GameOptions> = {}, maxSteps = 20000) {
  const { game, board } = aiGame(seed, n, options);
  const rng = new Rng(`${seed}#test`);
  const rand = () => rng.next();
  let steps = 0;
  while (game.phase !== 'over' && steps < maxSteps) {
    const r = aiStep(game, board, rand);
    if (!r) break;
    steps++;
  }
  return { game, steps };
}

describe('IA sencilla', () => {
  it('completa la colocación inicial', () => {
    const { game, board } = aiGame('ia-setup', 4);
    const rng = new Rng('x');
    while (game.phase === 'setup') expect(aiStep(game, board, () => rng.next())).not.toBeNull();
    expect(Object.keys(game.buildings)).toHaveLength(8);
    expect(Object.keys(game.roads)).toHaveLength(8);
  });

  it('no actúa por un jugador humano', () => {
    const map = generateMap({ seed: 'ia-human', players: 3 });
    const game = createGame(map, [{ name: 'H', color: '#a00' }, { name: 'B', color: '#0a0', ai: true }, { name: 'C', color: '#00a', ai: true }]);
    expect(aiToAct(game)).toBeNull();
  });

  for (const [seed, n, opts] of [
    ['ia-1', 3, {}], ['ia-2', 4, {}], ['ia-3', 6, {}], ['ia-4', 4, { events: true, invasions: true }],
  ] as const) {
    it(`una partida entre ${n} IAs termina con un ganador (${seed})`, () => {
      const { game } = play(seed, n, opts);
      expect(game.phase).toBe('over');
      expect(victoryPoints(game, game.winner!)).toBeGreaterThanOrEqual(game.options.vpToWin);
    });
  }
});
