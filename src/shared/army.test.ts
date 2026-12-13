import { describe, expect, it } from 'vitest';
import { buildBoard } from './board';
import { applyAction, createGame, emptyHand, GameState, handSize, legalTargets, PlayerSetup, victoryPoints } from './game';
import { generateMap } from './mapgen';
import { Unit, UnitKind, attackTargets, moveTargets, recruitTargets, unitsOf } from './army';

const PLAYERS: PlayerSetup[] = [{ name: 'A', color: '#a00' }, { name: 'B', color: '#0a0' }, { name: 'C', color: '#00a' }];

function start(players = PLAYERS, seed = 'army-1') {
  const map = generateMap({ seed, players: players.length });
  const board = buildBoard(map);
  const game = createGame(map, players);
  while (game.phase === 'setup') {
    const t = legalTargets(game, board, game.setupStep)[0];
    applyAction(game, board, { type: 'build', kind: game.setupStep, target: t });
  }
  // Todos ven todo: así las pruebas no dependen de la niebla.
  for (const t of Object.values(map.tiles)) t.seenBy = players.map((_, i) => i);
  applyAction(game, board, { type: 'roll', dice: [2, 3] });
  return { map, board, game };
}

let uid = 1000;
function put(g: GameState, owner: number, kind: UnitKind, pos: string, extra: Partial<Unit> = {}): string {
  const id = `t${uid++}`;
  g.units[id] = { id, owner, kind, pos, moves: 4, acted: false, fresh: false, ...extra };
  return id;
}

const buildingsOf = (g: GameState, p: number) => Object.entries(g.buildings).filter(([, b]) => b.owner === p).map(([v]) => v);

/** Arista de tierra libre cuyos dos extremos no tienen edificios. */
function freeEdge(g: GameState, b: ReturnType<typeof buildBoard>) {
  return Object.values(b.edges).find((e) => e.land && !g.roads[e.id] && !g.buildings[e.a] && !g.buildings[e.b]
    && b.vertices[e.a].land && b.vertices[e.b].land
    && b.vertices[e.a].edges.filter((x) => b.edges[x].land).length >= 2)!;
}

describe('reclutamiento', () => {
  it('solo en ciudades y con límite de mando (2 por ciudad + 1 por poblado)', () => {
    const { game, board } = start();
    expect(recruitTargets(game, 'lancero')).toEqual([]); // sin ciudades
    const [v1] = buildingsOf(game, 0);
    game.buildings[v1].kind = 'ciudad';
    expect(recruitTargets(game, 'lancero')).toEqual([v1]);
    // 1 ciudad + 1 poblado = 3 unidades
    for (let i = 0; i < 3; i++) {
      game.players[0].hand = { ...emptyHand(), trigo: 1, hierro: 1, lana: 1 };
      expect(applyAction(game, board, { type: 'recruit', kind: 'lancero', at: v1 }).ok).toBe(true);
    }
    game.players[0].hand = { ...emptyHand(), trigo: 1, hierro: 1, lana: 1 };
    const r = applyAction(game, board, { type: 'recruit', kind: 'lancero', at: v1 });
    expect(r.ok).toBe(false);
    expect(game.players[0].recruited).toBe(3);
  });

  it('Bolívar recluta Lanceros también en poblados', () => {
    const { game } = start([{ name: 'Simón', color: '#a00', governor: 'bolivar' }, PLAYERS[1], PLAYERS[2]]);
    expect(recruitTargets(game, 'lancero').length).toBe(2);
    expect(recruitTargets(game, 'arquero').length).toBe(0);
  });

  it('una unidad recién reclutada no se mueve hasta su siguiente turno', () => {
    const { game, board } = start();
    const [v1] = buildingsOf(game, 0);
    game.buildings[v1].kind = 'ciudad';
    game.players[0].hand = { ...emptyHand(), trigo: 1, hierro: 1, lana: 1 };
    applyAction(game, board, { type: 'recruit', kind: 'lancero', at: v1 });
    const [u] = unitsOf(game, 0);
    expect(Object.keys(moveTargets(game, board, [u.id]))).toHaveLength(0);
    for (let i = 0; i < 3; i++) {
      applyAction(game, board, { type: 'endTurn' });
      applyAction(game, board, { type: 'roll', dice: [2, 3] });
    }
    const reach = moveTargets(game, board, [u.id]);
    expect(Math.max(...Object.values(reach))).toBe(2);
  });
});

describe('movimiento', () => {
  it('las unidades enemigas bloquean el paso', () => {
    const { game, board } = start();
    const e = freeEdge(game, board);
    const me = put(game, 0, 'caballeria', e.a);
    expect(moveTargets(game, board, [me])[e.id]).toBe(1);
    put(game, 1, 'lancero', e.id);
    const reach = moveTargets(game, board, [me]);
    expect(reach[e.id]).toBeUndefined();
    expect(reach[e.b]).toBeUndefined();
  });
});

describe('combate', () => {
  it('piedra-papel-tijera: los Lanceros vencen a la Caballería pese a su fuerza', () => {
    const { game, board } = start();
    const e = freeEdge(game, board);
    const atk = put(game, 0, 'lancero', e.a);
    put(game, 1, 'caballeria', e.id);
    // 2 + 2 (ventaja) = 4 contra 3 → gana por 1 y pierde su unidad más débil.
    expect(applyAction(game, board, { type: 'attack', units: [atk], target: e.id }).ok).toBe(true);
    expect(unitsOf(game, 1)).toHaveLength(0);
    expect(unitsOf(game, 0)).toHaveLength(0);
  });

  it('un empate se decide con dados y, si persiste, gana el defensor', () => {
    const { game, board } = start();
    const e = freeEdge(game, board);
    const atk = put(game, 0, 'arquero', e.a);
    put(game, 1, 'arquero', e.id);
    applyAction(game, board, { type: 'attack', units: [atk], target: e.id, dice: [3, 3] });
    expect(unitsOf(game, 0)).toHaveLength(0);
    expect(unitsOf(game, 1)).toHaveLength(1);
  });

  it('cada unidad ataca una sola vez por turno', () => {
    const { game, board } = start();
    const e = freeEdge(game, board);
    const a1 = put(game, 0, 'caballeria', e.a);
    const a2 = put(game, 0, 'caballeria', e.a);
    put(game, 1, 'arquero', e.id);
    applyAction(game, board, { type: 'attack', units: [a1, a2], target: e.id });
    put(game, 1, 'arquero', e.id);
    expect(attackTargets(game, board, [a1, a2]).units).toEqual([]);
  });
});

describe('ataque a construcciones', () => {
  /** Coloca atacantes del jugador 0 en una arista junto a un edificio del jugador 1. */
  function siege(game: GameState, board: ReturnType<typeof buildBoard>, kinds: UnitKind[]) {
    const v = buildingsOf(game, 1)[0];
    const edge = board.vertices[v].edges.find((x) => board.edges[x].land)!;
    return { v, ids: kinds.map((k) => put(game, 0, k, edge)) };
  }

  it('un poblado sin defensa cae a 0 de vida y desaparece', () => {
    const { game, board } = start();
    const { v, ids } = siege(game, board, ['caballeria', 'lancero']);
    expect(applyAction(game, board, { type: 'assault', units: ids, target: v, mode: 'damage' }).ok).toBe(true);
    expect(game.buildings[v]).toBeUndefined();
  });

  it('una ciudad baja a poblado, se roba 1 recurso y queda protegida', () => {
    const { game, board } = start();
    const { v, ids } = siege(game, board, ['caballeria', 'caballeria', 'caballeria']);
    game.buildings[v].kind = 'ciudad';
    game.buildings[v].hp = 9;
    game.players[1].hand = { ...emptyHand(), hierro: 2 };
    const before = handSize(game.players[0].hand);
    applyAction(game, board, { type: 'assault', units: ids, target: v, mode: 'damage' });
    expect(game.buildings[v]).toMatchObject({ kind: 'poblado', hp: 5 });
    expect(handSize(game.players[0].hand)).toBe(before + 1);
    const more = put(game, 0, 'lancero', ids.map((id) => game.units[id].pos)[0]);
    expect(attackTargets(game, board, [more]).buildings).not.toContain(v);
  });

  it('un edificio con guarnición no se puede atacar directamente', () => {
    const { game, board } = start();
    const { v, ids } = siege(game, board, ['caballeria']);
    put(game, 1, 'lancero', v);
    expect(attackTargets(game, board, ids).buildings).toEqual([]);
    expect(attackTargets(game, board, ids).units).toEqual([v]);
  });

  it('saquear roba cartas sin dañar y protege 2 rondas', () => {
    const { game, board } = start();
    const { v, ids } = siege(game, board, ['arquero']);
    game.players[1].hand = { ...emptyHand(), madera: 3 };
    applyAction(game, board, { type: 'assault', units: ids, target: v, mode: 'sack', pick: 0.2 });
    expect(game.players[1].hand.madera).toBe(2);
    expect(game.buildings[v].shieldUntil).toBe(game.turn + 2);
  });

  it('la vida se regenera +2 tras una ronda completa sin daño', () => {
    const { game, board } = start();
    const v = buildingsOf(game, 1)[0];
    game.buildings[v].hp = 1;
    game.buildings[v].lastHit = game.turn;
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 3; i++) {
        applyAction(game, board, { type: 'endTurn' });
        applyAction(game, board, { type: 'roll', dice: [2, 3] });
      }
    }
    expect(game.buildings[v].hp).toBe(3);
  });

  it('una unidad sobre un camino enemigo puede destruirlo', () => {
    const { game, board } = start();
    const [road] = Object.entries(game.roads).find(([, o]) => o === 1)!;
    const u = put(game, 0, 'lancero', road);
    expect(applyAction(game, board, { type: 'razeRoad', unit: u }).ok).toBe(true);
    expect(game.roads[road]).toBeUndefined();
  });
});

describe('Último Bastión y Exilio', () => {
  it('con una sola construcción se activa el Bastión; si cae, Exilio y refundación', () => {
    const { game, board } = start();
    const [v1, v2] = buildingsOf(game, 1);
    // Arrasa el primer poblado del jugador 1.
    const e1 = board.vertices[v1].edges.find((x) => board.edges[x].land)!;
    const ids = [put(game, 0, 'caballeria', e1), put(game, 0, 'caballeria', e1)];
    applyAction(game, board, { type: 'assault', units: ids, target: v1, mode: 'damage' });
    expect(game.players[1].bastion).toBe(true);
    expect(game.buildings[v2]).toMatchObject({ kind: 'ciudad', wall: true, hp: 20 });
    // El Bastión no se puede saquear.
    const e2 = board.vertices[v2].edges.find((x) => board.edges[x].land && !game.units[x])!;
    const sieg = [0, 1, 2].map(() => put(game, 0, 'caballeria', e2));
    expect(applyAction(game, board, { type: 'assault', units: [sieg[0]], target: v2, mode: 'sack' }).ok).toBe(false);
    // Cae el Bastión: 20 de vida.
    game.buildings[v2].hp = 3;
    game.players[1].hand = { ...emptyHand(), trigo: 4 };
    const vpBefore = victoryPoints(game, 1);
    applyAction(game, board, { type: 'assault', units: [sieg[1]], target: v2, mode: 'damage' });
    expect(game.players[1].exiled).toBe(true);
    expect(handSize(game.players[1].hand)).toBe(0);
    expect(victoryPoints(game, 1)).toBe(vpBefore);
    // Su turno empieza con la refundación: no puede tirar sin colocar ciudad y 2 caminos.
    applyAction(game, board, { type: 'endTurn' });
    expect(game.refound?.player).toBe(1);
    expect(applyAction(game, board, { type: 'roll', dice: [2, 3] }).ok).toBe(false);
    const city = legalTargets(game, board, 'ciudad')[0];
    expect(applyAction(game, board, { type: 'build', kind: 'ciudad', target: city }).ok).toBe(true);
    for (let i = 0; i < 2; i++) {
      const road = legalTargets(game, board, 'camino')[0];
      expect(applyAction(game, board, { type: 'build', kind: 'camino', target: road }).ok).toBe(true);
    }
    expect(game.refound).toBeNull();
    expect(game.buildings[city].shieldUntil).toBeGreaterThan(game.turn);
    expect(victoryPoints(game, 1)).toBe(vpBefore + 2);
    expect(applyAction(game, board, { type: 'roll', dice: [2, 3] }).ok).toBe(true);
  });
});
