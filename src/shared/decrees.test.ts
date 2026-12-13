import { describe, expect, it } from 'vitest';
import { buildBoard } from './board';
import { applyAction, createGame, emptyHand, legalTargets, PlayerSetup } from './game';
import { generateMap } from './mapgen';
import { GovernorId } from './governors';
import { unitsAt, unitsOf } from './army';
import { coastalSpots, decreeTargets } from './decrees';

function start(gov: GovernorId, seed = 'decree-1') {
  const players: PlayerSetup[] = [
    { name: 'A', color: '#a00', governor: gov }, { name: 'B', color: '#0a0' }, { name: 'C', color: '#00a' },
  ];
  const map = generateMap({ seed, players: players.length });
  const board = buildBoard(map);
  const game = createGame(map, players);
  while (game.phase === 'setup') {
    const t = legalTargets(game, board, game.setupStep)[0];
    applyAction(game, board, { type: 'build', kind: game.setupStep, target: t });
  }
  for (const t of Object.values(map.tiles)) t.seenBy = players.map((_, i) => i);
  applyAction(game, board, { type: 'roll', dice: [2, 3] });
  return { board, game };
}
const own = (g: ReturnType<typeof start>['game'], p = 0) => Object.entries(g.buildings).filter(([, b]) => b.owner === p).map(([v]) => v);

describe('Decretos', () => {
  it('solo una vez por partida y tras tirar', () => {
    const { game, board } = start('napoleon');
    expect(applyAction(game, board, { type: 'decree' }).ok).toBe(true);
    expect(game.players[0].decreeUsed).toBe(true);
    expect(applyAction(game, board, { type: 'decree' }).ok).toBe(false);
  });

  it('Grande Armée: +2 de movimiento a las tropas listas', () => {
    const { game, board } = start('napoleon');
    const [v] = own(game);
    game.units.x = { id: 'x', owner: 0, kind: 'lancero', pos: v, moves: 2, acted: false, fresh: false };
    game.units.y = { id: 'y', owner: 0, kind: 'lancero', pos: v, moves: 0, acted: false, fresh: true };
    applyAction(game, board, { type: 'decree' });
    expect(game.units.x.moves).toBe(4);
    expect(game.units.y.moves).toBe(0);
  });

  it('Libertador: cura la construcción y hace retroceder a los enemigos adyacentes', () => {
    const { game, board } = start('bolivar');
    const [v] = own(game);
    game.buildings[v].hp = 1;
    const e = board.vertices[v].edges.find((x) => board.edges[x].land && !game.roads[x])
      ?? board.vertices[v].edges.find((x) => board.edges[x].land)!;
    game.units.z = { id: 'z', owner: 1, kind: 'arquero', pos: e, moves: 0, acted: false, fresh: false };
    expect(applyAction(game, board, { type: 'decree', at: v }).ok).toBe(true);
    expect(game.buildings[v].hp).toBe(5);
    const back = board.edges[e].a === v ? board.edges[e].b : board.edges[e].a;
    expect(game.units.z.pos).toBe(game.buildings[back] ? e : back);
  });

  it('Calzadas de Roma: 3 caminos gratis', () => {
    const { game, board } = start('augusto');
    applyAction(game, board, { type: 'decree' });
    game.players[0].hand = emptyHand();
    for (let i = 0; i < 3; i++) {
      expect(applyAction(game, board, { type: 'build', kind: 'camino', target: legalTargets(game, board, 'camino')[0] }).ok).toBe(true);
    }
    expect(game.players[0].decreeBuild).toBeNull();
    expect(applyAction(game, board, { type: 'build', kind: 'camino', target: legalTargets(game, board, 'camino')[0] }).ok).toBe(false);
  });

  it('Armada Real: un galeón gratis', () => {
    const { game, board } = start('isabel');
    applyAction(game, board, { type: 'decree' });
    game.players[0].hand = emptyHand();
    expect(applyAction(game, board, { type: 'build', kind: 'galeon', target: legalTargets(game, board, 'galeon')[0] }).ok).toBe(true);
    expect(Object.keys(game.galleons)).toHaveLength(1);
  });

  it('Horda: 2 Arqueros gratis en una ciudad (respeta el mando)', () => {
    const { game, board } = start('gengis');
    const [v] = own(game);
    expect(applyAction(game, board, { type: 'decree', at: v }).ok).toBe(false); // aún no hay ciudad
    game.buildings[v].kind = 'ciudad';
    expect(decreeTargets(game)).toEqual([v]);
    expect(applyAction(game, board, { type: 'decree', at: v }).ok).toBe(true);
    expect(unitsAt(game, v).map((u) => u.kind)).toEqual(['arquero', 'arquero']);
    expect(game.players[0].recruited).toBe(2);
  });

  it('Tributo del Nilo: cada rival con cartas elige 1 recurso', () => {
    const { game, board } = start('cleopatra');
    game.players[0].hand = emptyHand();
    game.players[1].hand = { ...emptyHand(), hierro: 2 };
    game.players[2].hand = emptyHand();
    applyAction(game, board, { type: 'decree' });
    expect(game.pending).toEqual({ kind: 'tribute', to: 0, remaining: [1] });
    expect(applyAction(game, board, { type: 'endTurn' }).ok).toBe(false);
    expect(applyAction(game, board, { type: 'tribute', player: 1, resource: 'lana' }).ok).toBe(false);
    expect(applyAction(game, board, { type: 'tribute', player: 1, resource: 'hierro' }).ok).toBe(true);
    expect(game.players[0].hand.hierro).toBe(1);
    expect(game.pending).toBeNull();
  });

  it('Coronación: la próxima ciudad cuesta solo 2 Hierro', () => {
    const { game, board } = start('carlomagno');
    game.players[0].hand = { ...emptyHand(), hierro: 2 };
    applyAction(game, board, { type: 'decree' });
    expect(applyAction(game, board, { type: 'build', kind: 'ciudad', target: own(game)[0] }).ok).toBe(true);
    expect(game.players[0].hand.hierro).toBe(0);
  });

  it('Ventana al Mar: poblado costero sin camino, pagando su costo', () => {
    const { game, board } = start('pedro');
    applyAction(game, board, { type: 'decree' });
    const normal = new Set(legalTargets({ ...game, players: game.players.map((p) => ({ ...p, decreeBuild: null })) }, board, 'poblado'));
    const spot = coastalSpots(game, board).find((v) => !normal.has(v))!;
    expect(legalTargets(game, board, 'poblado')).toContain(spot);
    game.players[0].hand = { ...emptyHand(), madera: 1, arcilla: 1, trigo: 1, lana: 1 };
    expect(applyAction(game, board, { type: 'build', kind: 'poblado', target: spot }).ok).toBe(true);
    expect(game.players[0].decreeBuild).toBeNull();
    expect(unitsOf(game, 0)).toHaveLength(0);
  });
});
