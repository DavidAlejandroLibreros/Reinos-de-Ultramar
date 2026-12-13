// Prototipo hot-seat: todos los jugadores en la misma pantalla. La niebla se
// muestra siempre desde el punto de vista del jugador en turno.

import { MapView, PORT_COLOR } from './mapView';
import { CROWN, EDICT_ICON, buildIcon, crest, resourceIcon, unitIcon } from './icons';
import { Lobby, LobbyResult } from './lobby';
import { GameMap, RESOURCE_LABEL, Resource, TERRAIN_LABEL, TERRAIN_RESOURCE, generateMap, isSeenBy, mapStats } from '../shared/mapgen';
import { Board, buildBoard } from '../shared/board';
import {
  Action, BuildKind, DEFAULT_OPTIONS, GameOptions, GameState, Hand, LIMITS, PlayerSetup, RESOURCES, applyAction, canAfford, costOf, countPieces, createGame,
  describeHand, emptyHand, handSize, legalRobberHexes, legalTargets, publicVictoryPoints, tradeRates, victoryPoints,
} from '../shared/game';
import { fleetTargets, galleonStrength, galleonsOf, isOpenEndShip, sailTargets } from '../shared/fleet';
import { EDICT_COST, EDICT_INFO, EdictKind, fogHexes, monumentsOf, playableEdicts } from '../shared/edicts';
import { TITLES, TITLE_IDS, TITLE_VP, TitleId } from '../shared/titles';
import { decreeBlocker, decreeTargets } from '../shared/decrees';
import { EVENT_INFO, INVADER_LABEL, THREAT_MAX, activeEvent, defenseOf, invaderStrength, nextInvader } from '../shared/modules';
import { governorById } from '../shared/governors';
import { aiStep, aiToAct } from '../shared/ai';
import { isMuted, play, setMuted } from './sfx';
import {
  UNIT_KINDS, UNIT_LABEL, UnitKind, attackTargets, commandLimit, hpOf, maxHp, moveTargets, previewCombat, recruitTargets,
  unitCost, unitStrength, unitsAt, unitsOf,
} from '../shared/army';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const ISLAND_KIND: Record<string, string> = { central: 'central', mediana: 'mediana', pequena: 'pequeña' };
const BUILD_LABEL: Record<BuildKind, string> = { camino: 'Camino', poblado: 'Poblado', ciudad: 'Ciudad', barco: 'Barco', muralla: 'Muralla', galeon: 'Galeón' };
const BUILD_ORDER: BuildKind[] = ['camino', 'poblado', 'ciudad', 'muralla', 'barco', 'galeon'];
const TITLE_ICON: Record<TitleId, string> = { ruta: '🛣', guardian: '🛡', ejercito: '⚔', flota: '⚓' };
const VERTEX_KINDS: BuildKind[] = ['poblado', 'ciudad', 'muralla'];
const COLORS = { own: '#ffd34a', ownDim: '#c9a45c', move: '#fff6dc', enemy: '#ff3b2f', building: '#ff9a3a', recruit: '#8fd8ff' };
const ROBBER_COLOR = '#ff6a2a';
const TRADE_ICON = `<svg viewBox="0 0 32 32"><g fill="none" stroke="#ecd08a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <path d="M16 5v21M9 26h14M6 10h20"/><path d="M6 10l-4 8h8zM26 10l-4 8h8z"/><path d="M2 18a4 2 0 0 0 8 0M22 18a4 2 0 0 0 8 0"/></g></svg>`;

const view = new MapView($('viewport'));
const seedInput = $<HTMLInputElement>('seed');
const tooltip = $('tooltip');
const toast = $('toast');

let map: GameMap;
let board: Board;
let game: GameState | null = null;
let setups: PlayerSetup[] = [];
let options: GameOptions = { ...DEFAULT_OPTIONS };
let mode: BuildKind | null = null;
/** Unidad que se va a reclutar (elige ciudad en el mapa). */
let recruitKind: UnitKind | null = null;
/** Posición del grupo de unidades propias seleccionado. */
let selected: string | null = null;
/** Objetivo de ataque pendiente de confirmar en la ventana. */
let armyTarget: string | null = null;
/** Galeón seleccionado (id). */
let fleetSel: string | null = null;
/** Mover barco: 'pick' = eligiendo cuál; si no, la arista de origen. */
let shipMove: string | null = null;
/** Edicto que pide elegir en el mapa (Leva: ciudad; Cartógrafo: hexágonos). */
let edictPick: { kind: 'leva' | 'cartografo'; hexes: string[] } | null = null;
/** Recursos elegidos para Cosecha / Gremio en la ventana de Edictos. */
let edictRes: Resource[] = ['madera', 'madera'];
/** Decreto que pide elegir en el mapa (Bolívar: construcción; Gengis: ciudad). */
let decreePick = false;
/** Líneas de la invasión que se anuncia. */
let announce: string[] = [];
/** Galeón enemigo elegido para el duelo naval. */
let navalTarget: string | null = null;
let showAll = false;
let prevHand: { player: number; hand: Hand } | null = null;
let diceAnim = false;
/** Reino cuya vista (niebla y mano) se muestra: el último humano en jugar. */
let humanView = 0;
let aiTimer = 0;

function randomSeed() {
  const words = ['corona', 'bruma', 'acero', 'marea', 'faro', 'cuervo', 'ambar', 'roble', 'halcon', 'reino'];
  return `${words[Math.floor(Math.random() * words.length)]}-${Math.floor(Math.random() * 9000 + 1000)}`;
}

const lobby = new Lobby(startGame, randomSeed);

// ── Ciclo principal ─────────────────────────────────────────────────────────

function startGame(r: LobbyResult) {
  setups = r.players;
  options = r.options;
  seedInput.value = r.seed;
  newGame();
}

function newGame() {
  const seed = seedInput.value.trim() || randomSeed();
  seedInput.value = seed;
  map = generateMap({ seed, players: setups.length });
  board = buildBoard(map);
  game = createGame(map, setups, options);
  window.clearTimeout(aiTimer);
  aiTimer = 0;
  humanView = Math.max(0, setups.findIndex((p) => !p.ai));
  clearModes();
  prevHand = null;
  closeModal(true);
  view.setViewer(humanView);
  view.setMap(map, board);
  $('archName').textContent = `Archipiélago de ${seed.split('-')[0].replace(/^./, (c) => c.toUpperCase())}`;
  refresh();
  syncZoom();
  const url = new URL(location.href);
  url.searchParams.set('seed', seed);
  history.replaceState(null, '', url);
}

/** Mapa de fondo detrás de la pantalla de inicio. */
function previewMap(seed: string) {
  map = generateMap({ seed, players: 4 });
  board = buildBoard(map);
  view.setViewer(0);
  view.setMap(map, board);
}

function clearModes() {
  mode = null;
  recruitKind = null;
  selected = null;
  armyTarget = null;
  fleetSel = null;
  shipMove = null;
  edictPick = null;
  navalTarget = null;
  decreePick = false;
}

/** Modo de construcción activo: en la colocación inicial y la refundación lo decide el motor. */
const activeMode = (g: GameState): BuildKind | null => {
  if (isAiTurn(g)) return null;
  if (g.phase === 'setup') return g.setupStep;
  if (g.refound?.player === g.current) return g.refound.step;
  return g.pending ? null : mode;
};

/** Le toca jugar a la IA (los controles se bloquean). */
const isAiTurn = (g: GameState) => g.phase !== 'over' && g.players[g.current].ai;
/** Primer reino humano de una lista (descartes y tributos los resuelve la IA sola). */
const firstHuman = (g: GameState, ids: number[]) => ids.find((i) => !g.players[i].ai);
const canPlay = (g: GameState) => g.phase === 'main' && g.rolled && !g.pending && !g.refound && !isAiTurn(g);
/** Los Edictos se abren también antes de tirar (el Capitán se juega en cualquier momento del turno). */
const canEdict = (g: GameState) => g.phase === 'main' && !g.pending && !g.refound && !isAiTurn(g);
const openEndShips = (g: GameState) => Object.keys(g.ships).filter((e) => g.ships[e] === g.current && isOpenEndShip(g, board, e));
/** Destinos de un barco de ruta: dónde podría construirse si no estuviera en `from`. */
function shipDestinations(g: GameState, from: string) {
  const owner = g.ships[from];
  if (owner === undefined) return [];
  delete g.ships[from];
  const out = legalTargets(g, board, 'barco').filter((e) => e !== from);
  g.ships[from] = owner;
  return out;
}
const cityTargets = (g: GameState) => recruitTargets(g, 'lancero').filter((v) => g.buildings[v]?.kind === 'ciudad');
/** Unidades del grupo seleccionado que aún pueden moverse / actuar. */
const movers = (g: GameState) => (selected ? unitsAt(g, selected).filter((u) => u.owner === g.current && !u.fresh && u.moves > 0) : []);
const actors = (g: GameState) => (selected ? unitsAt(g, selected).filter((u) => u.owner === g.current && !u.fresh && !u.acted) : []);

/** Marcadores del ejército: grupos propios, y si hay uno seleccionado, a dónde mover y qué atacar. */
function armyMarkers(g: GameState) {
  const items: { id: string; color: string; size?: number }[] = [];
  const stacks = new Set(unitsOf(g, g.current).filter((u) => !u.fresh && (u.moves > 0 || !u.acted)).map((u) => u.pos));
  if (selected && !unitsAt(g, selected).some((u) => u.owner === g.current)) selected = null;
  for (const pos of stacks) items.push({ id: pos, color: pos === selected ? COLORS.own : COLORS.ownDim, size: g.buildings[pos] ? 3.2 : 2.4 });
  let moves = 0;
  let attacks = 0;
  if (fleetSel && g.galleons[fleetSel]?.owner !== g.current) fleetSel = null;
  const fleet = galleonsOf(g, g.current).filter((x) => !x.fresh && (x.moves > 0 || !x.acted));
  for (const x of fleet) {
    items.push({ id: x.pos, color: x.id === fleetSel ? COLORS.own : COLORS.ownDim, size: 2.4 });
    stacks.add(x.pos);
  }
  if (fleetSel) {
    for (const pos of Object.keys(sailTargets(g, board, fleetSel))) { items.push({ id: pos, color: COLORS.move }); moves++; }
    const ft = fleetTargets(g, board, fleetSel);
    for (const pos of ft.galleons) { items.push({ id: pos, color: COLORS.enemy, size: 2 }); attacks++; }
    for (const pos of ft.ships) { items.push({ id: pos, color: COLORS.building, size: 2 }); attacks++; }
  }
  if (selected) {
    const mv = movers(g);
    if (mv.length) for (const pos of Object.keys(moveTargets(g, board, mv.map((u) => u.id)))) {
      if (!stacks.has(pos)) { items.push({ id: pos, color: COLORS.move }); moves++; }
    }
    const at = attackTargets(g, board, actors(g).map((u) => u.id));
    for (const pos of at.units) { items.push({ id: pos, color: COLORS.enemy }); attacks++; }
    for (const pos of at.buildings) { items.push({ id: pos, color: COLORS.building }); attacks++; }
  }
  return { items, moves, attacks, stacks: stacks.size };
}

function refresh() {
  if (!game) return;
  const g = game;
  if (!isAiTurn(g)) humanView = g.current;
  view.setViewer(humanView);
  view.setPieces(g);

  let count = 0;
  const note = $('placements');
  if (isAiTurn(g)) {
    view.showTargets(null);
    note.hidden = true;
  } else if (g.pending?.kind === 'moveRobber') {
    const hexes = legalRobberHexes(g);
    view.showTargets('hex', hexes, ROBBER_COLOR);
    count = hexes.length;
    note.hidden = false;
    note.textContent = 'Elige la guarida del Forajido';
  } else if (decreePick && canPlay(g)) {
    const targets = decreeTargets(g) ?? [];
    view.showTargets('vertex', targets, COLORS.own);
    count = targets.length;
    note.hidden = false;
    note.innerHTML = `📯 ${governorById(g.players[g.current].governor!).decree.name}: elige ${g.players[g.current].governor === 'gengis' ? 'la ciudad' : 'la construcción'} <button class="mini" data-army="cancel">✕</button>`;
  } else if (edictPick && canPlay(g)) {
    const hexMode = edictPick.kind === 'cartografo';
    const targets = hexMode ? fogHexes(g, g.current).filter((k) => !edictPick!.hexes.includes(k)) : cityTargets(g);
    view.showTargets(hexMode ? 'hex' : 'vertex', targets, COLORS.recruit, hexMode ? edictPick.hexes : []);
    count = targets.length;
    note.hidden = false;
    note.innerHTML = hexMode
      ? `📜 Cartógrafo: elige ${Math.min(3, fogHexes(g, g.current).length) - edictPick.hexes.length} hexágono(s) de niebla más <button class="mini" data-army="cancel">✕</button>`
      : `📜 Leva: elige la ciudad donde aparece el Lancero <button class="mini" data-army="cancel">✕</button>`;
  } else if (shipMove && canPlay(g)) {
    note.hidden = false;
    if (shipMove === 'pick') {
      view.showMarkers(openEndShips(g).map((id) => ({ id, color: COLORS.building, size: 2 })));
      note.innerHTML = '⛵ Elige el barco del extremo de tu ruta que quieres mover <button class="mini" data-army="cancel">✕</button>';
    } else {
      const targets = shipDestinations(g, shipMove);
      view.showMarkers([{ id: shipMove, color: COLORS.own, size: 2.4 }, ...targets.map((id) => ({ id, color: COLORS.move }))]);
      count = targets.length;
      note.innerHTML = `⛵ ${targets.length ? 'Elige su nuevo lugar' : 'No hay a dónde moverlo'} <button class="mini" data-army="cancel">✕</button>`;
    }
  } else if (recruitKind && canPlay(g)) {
    const targets = recruitTargets(g, recruitKind);
    view.showTargets('vertex', targets, COLORS.recruit);
    count = targets.length;
    note.hidden = false;
    note.textContent = targets.length ? `Recluta ${UNIT_LABEL[recruitKind]}: elige una ciudad` : `Sin sitio: límite de mando ${unitsOf(g, g.current).length}/${commandLimit(g, g.current)}`;
  } else if (activeMode(g)) {
    const m = activeMode(g)!;
    const targets = legalTargets(g, board, m);
    view.showTargets(VERTEX_KINDS.includes(m) ? 'vertex' : 'edge', targets, '#fff6dc');
    count = targets.length;
    note.hidden = false;
    note.textContent = `${targets.length} posiciones disponibles`;
  } else if (canPlay(g)) {
    const army = armyMarkers(g);
    view.showMarkers(army.items);
    renderArmyNote(g, army);
  } else {
    view.showTargets(null);
    note.hidden = true;
  }
  renderPlayers();
  renderTurnPanel(count);
  renderBottom();
  renderMapTab();
  syncModal();
  scheduleAi();
}

function act(action: Action) {
  if (!game) return false;
  const res = applyAction(game, board, action);
  if (!res.ok) {
    showToast(res.error);
    play('error');
    return false;
  }
  afterAction(action, res);
  return true;
}

/** Turnos de la IA: un paso cada poco, para que se pueda seguir lo que hace. */
function scheduleAi() {
  if (aiTimer || !game || aiToAct(game) === null) return;
  const g = game;
  const delay = g.phase === 'setup' ? 300 : g.rolled ? 420 : 650;
  aiTimer = window.setTimeout(() => {
    aiTimer = 0;
    if (game !== g || aiToAct(g) === null) return;
    const r = aiStep(g, board, Math.random);
    if (r) afterAction(r.action, { ok: true, events: r.events });
    else console.warn('La IA no encontró ninguna acción válida.');
  }, delay);
}

function afterAction(action: Action, res: { ok: true; events: string[] }) {
  if (!game) return;
  if (action.type === 'roll') diceAnim = true;
  const exploration = res.events.find((e) => e.startsWith('¡Exploración!'));
  const war = res.events.find((e) => /^[⚔🔥💰🏰⛵⚓🏆👑🕊📯🌾☠🐀⛈🎪🌬💎🛡]/u.test(e));
  const theft = res.events.find((e) => e.includes(' roba '));
  if (war) showToast(res.events.filter((e) => /^[⚔🔥💰🏰⛵⚓🏆👑🕊📯🌾☠🐀⛈🎪🌬💎🛡]/u.test(e)).join(' '));
  else if (exploration) showToast(exploration);
  else if (theft) showToast(theft);
  else if (action.type === 'roll') showToast(res.events.slice(0, 2).join(' · '));
  // Una invasión se anuncia en su propia ventana (el aviso se perdería con la tirada siguiente).
  const raid = res.events.findIndex((e) => e.startsWith('⚔ ¡Invasión'));
  if (raid >= 0) {
    announce = res.events.slice(raid).filter((e) => /^[⚔🔥🛡🏆🏰]|^Los /u.test(e));
    openModal('announce');
  }
  if (game.winner !== null) {
    clearModes();
    openModal('win');
  }
  playFor(action, res.events);
  refresh();
}

/** Sonido de cada acción (el más importante de lo ocurrido). */
function playFor(action: Action, events: string[]) {
  const g = game!;
  const has = (re: RegExp) => events.some((e) => re.test(e));
  if (g.winner !== null) return play('victory');
  if (has(/^⚔ ¡Invasión/u)) return play('horn');
  if (action.type === 'attack' || action.type === 'assault' || action.type === 'naval' || action.type === 'sink' || action.type === 'razeRoad') return play('clash');
  if (action.type === 'roll') {
    play('dice');
    if (action.dice[0] + action.dice[1] === 7) setTimeout(() => play('robber'), 320);
    return;
  }
  if (action.type === 'moveRobber' || action.type === 'steal') return play('robber');
  if (action.type === 'build') {
    if (action.kind === 'ciudad' || action.kind === 'muralla') return play('city');
    if (action.kind === 'camino' || action.kind === 'barco') return play('road');
    return play('build');
  }
  if (action.type === 'bankTrade' || action.type === 'acceptTrade' || action.type === 'tribute' || action.type === 'discard') return play('coins');
  if (action.type === 'buyEdict' || action.type === 'playEdict' || action.type === 'decree') return play('paper');
  if (action.type === 'recruit' || action.type === 'move' || action.type === 'sail' || action.type === 'moveShip') return play('click');
  if (action.type === 'endTurn' && !g.players[g.current].ai) return play('turn');
}

view.onClickTarget = (id) => {
  if (!game || isAiTurn(game)) return;
  const g = game;
  if (g.pending?.kind === 'moveRobber') {
    act({ type: 'moveRobber', hex: id, pick: Math.random() });
    return;
  }
  if (decreePick && canPlay(g)) {
    if (act({ type: 'decree', at: id })) decreePick = false;
    refresh();
    return;
  }
  if (edictPick && canPlay(g)) {
    if (edictPick.kind === 'leva') {
      if (act({ type: 'playEdict', kind: 'leva', at: id })) edictPick = null;
    } else {
      // Pulsar una casilla ya elegida la desmarca.
      if (edictPick.hexes.includes(id)) {
        edictPick.hexes = edictPick.hexes.filter((k) => k !== id);
        refresh();
        return;
      }
      edictPick.hexes.push(id);
      const need = Math.min(3, fogHexes(g, g.current).length);
      if (edictPick.hexes.length >= need) {
        const hexes = edictPick.hexes;
        edictPick = null;
        act({ type: 'playEdict', kind: 'cartografo', hexes });
      }
    }
    refresh();
    return;
  }
  if (shipMove && canPlay(g)) {
    if (shipMove === 'pick') { if (openEndShips(g).includes(id)) shipMove = id; }
    else if (id === shipMove) shipMove = 'pick';
    else if (act({ type: 'moveShip', from: shipMove, to: id })) shipMove = null;
    refresh();
    return;
  }
  if (recruitKind && canPlay(g)) {
    const k = recruitKind;
    if (act({ type: 'recruit', kind: k, at: id })) {
      if (!canAfford(g.players[g.current].hand, unitCost(g, g.current, k)) || !recruitTargets(g, k).length) recruitKind = null;
      refresh();
    }
    return;
  }
  if (!activeMode(g) && canPlay(g)) {
    clickArmy(g, id);
    return;
  }
  const kind = activeMode(game);
  if (!kind) return;
  if (act({ type: 'build', kind, target: id }) && game.phase === 'main') {
    if (!canAfford(game.players[game.current].hand, costOf(game, game.current, kind))) mode = null;
    refresh();
  }
};

function clickArmy(g: GameState, id: string) {
  const own = galleonsOf(g, g.current).find((x) => x.pos === id);
  if (own) {
    fleetSel = fleetSel === own.id ? null : own.id;
    selected = null;
    refresh();
    return;
  }
  if (fleetSel) {
    if (sailTargets(g, board, fleetSel)[id]) act({ type: 'sail', galleon: fleetSel, to: id });
    else {
      const ft = fleetTargets(g, board, fleetSel);
      if (ft.galleons.includes(id)) {
        navalTarget = id;
        openModal('naval');
      } else if (ft.ships.includes(id)) act({ type: 'sink', galleon: fleetSel, target: id });
    }
    return;
  }
  const mine = unitsAt(g, id).some((u) => u.owner === g.current);
  if (mine) {
    selected = selected === id ? null : id;
    refresh();
    return;
  }
  if (!selected) return;
  const mv = movers(g);
  if (mv.length && moveTargets(g, board, mv.map((u) => u.id))[id]) {
    if (act({ type: 'move', units: mv.map((u) => u.id), to: id })) {
      selected = id;
      refresh();
    }
    return;
  }
  const at = attackTargets(g, board, actors(g).map((u) => u.id));
  if (at.units.includes(id) || at.buildings.includes(id)) {
    armyTarget = id;
    openModal(at.units.includes(id) ? 'combat' : 'assault');
  }
}

const describeUnits = (list: { kind: UnitKind }[]) =>
  UNIT_KINDS.map((k) => [k, list.filter((u) => u.kind === k).length] as const).filter(([, n]) => n)
    .map(([k, n]) => `${UNIT_LABEL[k]}${n > 1 ? ` ×${n}` : ''}`).join(', ');

function renderArmyNote(g: GameState, army: { moves: number; attacks: number; stacks: number }) {
  const note = $('placements');
  const shipBtn = !g.players[g.current].shipMoved && openEndShips(g).length
    ? ' <button class="mini" data-army="ship" title="Una vez por turno">⛵ Mover barco</button>' : '';
  if (fleetSel) {
    const x = g.galleons[fleetSel];
    note.hidden = false;
    note.innerHTML = `<b>Galeón</b> · fuerza ${galleonStrength(g, x)} · ${x.moves} paso(s)${x.acted ? ' · ya atacó' : ''}`
      + ` · <span class="soft">${army.moves ? 'blanco: navegar' : ''}${army.moves && army.attacks ? ' · ' : ''}${army.attacks ? 'rojo: duelo · naranja: hundir barco' : ''}</span>`
      + ' <button class="mini" data-army="cancel" title="Esc">✕</button>';
    return;
  }
  if (!selected) {
    note.hidden = army.stacks === 0 && !shipBtn;
    note.innerHTML = (army.stacks ? `⚔ ${army.stacks === 1 ? 'Tus tropas están listas' : `${army.stacks} grupos listos`}: pulsa un anillo dorado para darles órdenes` : '') + shipBtn;
    return;
  }
  const list = unitsAt(g, selected).filter((u) => u.owner === g.current);
  const str = list.reduce((sum, u) => sum + unitStrength(g, u), 0);
  const steps = Math.min(...list.filter((u) => !u.fresh).map((u) => u.moves), 99);
  const raze = attackTargets(g, board, actors(g).map((u) => u.id)).roads.length > 0;
  note.hidden = false;
  note.innerHTML = `<b>${describeUnits(list)}</b> · fuerza ${str} · ${steps === 99 ? 'sin mover' : `${steps} paso(s)`}`
    + ` · <span class="soft">${army.moves ? 'blanco: mover' : ''}${army.moves && army.attacks ? ' · ' : ''}${army.attacks ? 'rojo/naranja: atacar' : ''}</span>`
    + (raze ? ' <button class="mini" data-army="raze">Destruir camino</button>' : '')
    + ' <button class="mini" data-army="cancel" title="Esc">✕</button>';
}

$('placements').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-army]');
  if (!b || !game) return;
  if (b.dataset.army === 'cancel') clearModes();
  else if (b.dataset.army === 'ship') {
    clearModes();
    shipMove = 'pick';
  }
  else if (b.dataset.army === 'raze') {
    const u = actors(game).find((x) => game!.roads[x.pos] !== undefined);
    if (u) act({ type: 'razeRoad', unit: u.id });
  }
  refresh();
});

// ── Render: reinos ──────────────────────────────────────────────────────────

const portraitOf = (id: number, color: string, letter: string) => {
  const src = lobby.portraits.get(id);
  return src ? `<img class="portrait" src="${src}" alt="" style="--c:${color}" />` : crest(color, letter);
};
const govShort = (id: number) => {
  const gv = game?.players[id].governor;
  return gv ? governorById(gv).name.split(' ')[0] : '';
};

function renderPlayers() {
  const g = game!;
  $('playersList').innerHTML = g.players.map((p) => {
    const cards = handSize(p.hand);
    const cur = p.id === g.current;
    const gv = p.governor ? governorById(p.governor) : null;
    // Los Monumentos son secretos: solo el reino en turno ve los suyos.
    const vp = p.id === humanView && !p.ai ? victoryPoints(g, p.id) : publicVictoryPoints(g, p.id);
    const titles = TITLE_IDS.filter((t) => g.titles[t] === p.id)
      .map((t) => `<span class="title-badge" title="${TITLES[t].name} (+${TITLE_VP} PV)">${TITLE_ICON[t]}</span>`).join('');
    return `<div class="player ${cur ? 'current' : ''} ${g.winner === p.id ? 'winner' : ''}" title="${esc(p.name)}${gv ? ` · ${gv.name}` : ''}: ${vp} PV · ${cards} cartas · ${p.edicts.length} Edictos">
      <div class="crest">${portraitOf(p.id, p.color, p.name[0])}</div>
      <div class="pname">${p.id === g.host ? `<span title="Anfitrión de la sala">${CROWN}</span>` : ''}${esc(p.name)}${p.ai ? ' <span title="Controlado por la IA">🤖</span>' : ''}</div>
      <div class="vp">${vp}<small style="opacity:.6;font-size:.75em">/${g.options.vpToWin}</small></div>
      <div class="meta"><span class="gov">${govShort(p.id)}</span> · ${cards} cartas · ⚔${unitsOf(g, p.id).length}/${commandLimit(g, p.id)}${p.edicts.length ? ` · 📜${p.edicts.length}` : ''}${p.bastion ? ' · 🏰 Bastión' : ''}${p.exiled ? ' · ⛵ Exilio' : ''}${p.truce ? ' · 🕊 Tregua' : ''}${p.defenderVp ? ` · <span title="Defensor del Reino">🛡${p.defenderVp}</span>` : ''}${titles ? ` · ${titles}` : ''}</div>
    </div>`;
  }).join('');
}

// ── Render: panel de turno ──────────────────────────────────────────────────

function renderTurnPanel(targetCount: number) {
  const g = game!;
  const p = g.players[g.current];
  const tc = $('turnCrest');
  tc.innerHTML = portraitOf(p.id, p.color, p.name[0]);
  tc.classList.toggle('has-portrait', lobby.portraits.has(p.id));
  $('turnTitle').textContent = p.name;
  const gv = p.governor ? governorById(p.governor).name : '';
  $('turnSub').textContent = g.phase === 'setup'
    ? `Colocación · ${Math.min(g.setupIndex + 1, g.setupOrder.length)} de ${g.setupOrder.length}`
    : `${gv ? `${gv} · ` : ''}ronda ${g.turn}`;

  let text: string;
  if (g.phase === 'over') text = `👑 ${g.players[g.winner!].name} ha ganado la partida.`;
  else if (isAiTurn(g)) text = `🤖 ${g.players[g.current].name} está jugando…`;
  else if (g.phase === 'setup') {
    const round = g.setupIndex < g.players.length ? 'primer' : 'segundo';
    text = g.setupStep === 'poblado'
      ? `Coloca tu ${round} poblado en la Isla Mayor.`
      : 'Coloca un camino junto a tu nuevo poblado.';
  } else if (g.pending?.kind === 'discard') text = '¡Un 7! Los reinos con más de 7 cartas descartan la mitad.';
  else if (g.pending?.kind === 'moveRobber') text = 'Mueve al Forajido: bloqueará esa tierra y robarás a un vecino.';
  else if (g.pending?.kind === 'steal') text = 'Elige a qué reino robarle una carta.';
  else if (g.pending?.kind === 'tribute') text = 'Tributo del Nilo: cada rival entrega 1 recurso de su elección.';
  else if (g.refound?.player === g.current) {
    text = g.refound.step === 'ciudad'
      ? 'Vuelves del Exilio: funda tu nueva ciudad en cualquier lugar libre del mapa.'
      : `Coloca ${g.refound.roads} camino(s) gratis junto a tu ciudad.`;
  } else if (!g.rolled) text = 'Tira los dados para que tus tierras produzcan.';
  else if (decreePick) text = 'Decreto: elige dónde aplicarlo en el mapa.';
  else if (edictPick) text = edictPick.kind === 'leva' ? 'Leva: elige una ciudad tuya con sitio.' : 'Cartógrafo: elige hexágonos de niebla para revelarlos.';
  else if (shipMove) text = 'Mueve un barco del extremo abierto de tu ruta (1 por turno).';
  else if (fleetSel) text = 'Galeón: navega hasta 3 tramos, reta a un galeón enemigo o hunde un barco en el extremo de su ruta.';
  else if (recruitKind) text = `Elige la ciudad donde reclutar ${UNIT_LABEL[recruitKind]}. (Esc cancela)`;
  else if (mode) text = targetCount ? `Elige dónde construir: ${BUILD_LABEL[mode].toLowerCase()}. (Esc cancela)` : 'No hay posiciones válidas.';
  else text = 'Construye, comercia o termina tu turno.';
  $('instruction').textContent = text;
  if (p.bastion && !p.bastionGift && canPlay(g)) {
    $('instruction').insertAdjacentHTML('beforeend', ' <button class="mini" data-gift="1">🏰 Tributo del Bastión</button>');
  }

  const dice = g.lastRoll;
  const sum = dice ? dice[0] + dice[1] : 0;
  $('dice').innerHTML = dice
    ? dice.map((d) => `<span class="die ${diceAnim ? 'rolled' : ''}">${d}</span>`).join('')
      + `<span class="die-sum ${sum === 6 || sum === 8 || sum === 7 ? 'hot' : ''}">= ${sum}</span>`
    : '<span class="die empty">?</span><span class="die empty">?</span>';
  diceAnim = false;

  const btn = $<HTMLButtonElement>('primaryAction');
  btn.disabled = true;
  if (g.phase === 'over') btn.textContent = 'Partida terminada';
  else if (isAiTurn(g)) btn.textContent = 'Turno de la IA…';
  else if (g.phase === 'setup') btn.textContent = g.setupStep === 'poblado' ? 'Coloca un poblado' : 'Coloca un camino';
  else if (g.refound) btn.textContent = 'Refundando el reino…';
  else if (g.pending?.kind === 'moveRobber') btn.textContent = 'Mueve al Forajido';
  else if (g.pending?.kind === 'tribute') btn.textContent = 'Esperando tributos…';
  else if (g.pending) btn.textContent = 'Resolviendo el 7…';
  else {
    btn.textContent = g.rolled ? 'Terminar turno' : 'Tirar dados';
    btn.disabled = false;
  }

  renderModules(g);
  $('log').innerHTML = g.log.slice(-40).reverse().map((l) => `<li><span class="dot"></span><span>${esc(l)}</span></li>`).join('');
}

/** Evento de la ronda y barra de amenaza (si los módulos están activos). */
function renderModules(g: GameState) {
  const bar = $('modulesBar');
  const parts: string[] = [];
  const ev = activeEvent(g);
  if (g.options.events && ev) {
    const info = EVENT_INFO[ev];
    parts.push(`<span class="event-chip" title="${esc(info.text)}">${info.icon} ${esc(info.name)}</span>`);
  }
  if (g.options.invasions) {
    const kind = nextInvader(g);
    const def = g.players.reduce((sum, p) => sum + defenseOf(g, p.id, kind), 0);
    const force = invaderStrength(g);
    const pct = (g.modules.threat / THREAT_MAX) * 100;
    parts.push(`<span class="threat" title="${INVADER_LABEL[kind]}: llegan cuando la barra se llena. Fuerza ${force} (ciudades en juego) contra defensa ${def} (tropas en ciudades${kind === 'piratas' ? ' y galeones' : ' y murallas'}).">`
      + `<span class="threat-label">☠ ${INVADER_LABEL[kind]} ${g.modules.threat}/${THREAT_MAX}</span>`
      + `<span class="threat-track"><span style="width:${pct}%"></span></span>`
      + `<span class="threat-odds ${def >= force ? 'ok' : 'bad'}">${def}/${force}</span></span>`);
  }
  bar.hidden = !parts.length;
  bar.innerHTML = parts.join('');
}

// ── Render: barra inferior ──────────────────────────────────────────────────

const costIcons = (cost: Partial<Hand>) =>
  (Object.entries(cost) as [Resource, number][]).flatMap(([r, n]) => Array.from({ length: n }, () => resourceIcon(r))).join('');

function renderBottom() {
  const g = game!;
  const p = g.players[isAiTurn(g) ? humanView : g.current];
  const gained = new Set<Resource>();
  if (prevHand && prevHand.player === p.id) for (const r of RESOURCES) if (p.hand[r] > prevHand.hand[r]) gained.add(r);
  prevHand = { player: p.id, hand: { ...p.hand } };

  $('hand').innerHTML = RESOURCES.map((r) => `<div class="rcard ${p.hand[r] ? '' : 'zero'} ${gained.has(r) ? 'bump' : ''}" title="${RESOURCE_LABEL[r]}">
      <span class="rname">${RESOURCE_LABEL[r]}</span>
      <span class="ricon">${resourceIcon(r)}</span>
      <span class="rcount">${p.hand[r]}</span>
    </div>`).join('');

  const counts = countPieces(g, p.id);
  const buildEl = $('build');
  buildEl.innerHTML = '';
  for (const kind of BUILD_ORDER) {
    const cost = costOf(g, p.id, kind);
    const btn = document.createElement('button');
    btn.className = 'bcard';
    btn.innerHTML = `<span class="bicon">${buildIcon(kind)}</span><span class="bname">${BUILD_LABEL[kind]}</span>`
      + `<span class="bcost">${costIcons(cost)}</span><span class="bleft">quedan ${LIMITS[kind] - counts[kind]}</span>`;
    const usable = canPlay(g) && canAfford(p.hand, cost) && counts[kind] < LIMITS[kind]
      && (kind !== 'muralla' || legalTargets(g, board, 'muralla').length > 0);
    btn.disabled = !usable;
    if (usable) btn.classList.add('ready');
    if (activeMode(g) === kind) btn.classList.add('active');
    btn.title = `${BUILD_LABEL[kind]}: ${(Object.entries(cost) as [Resource, number][]).map(([r, n]) => `${n} ${RESOURCE_LABEL[r]}`).join(', ')}`;
    btn.addEventListener('click', () => {
      const next = mode === kind ? null : kind;
      clearModes();
      mode = next;
      refresh();
    });
    buildEl.appendChild(btn);
  }

  // Ejército: reclutar (solo en ciudades, con límite de mando).
  const armyEl = $('army');
  armyEl.innerHTML = '';
  const used = unitsOf(g, p.id).length;
  const limit = commandLimit(g, p.id);
  for (const kind of UNIT_KINDS) {
    const cost = unitCost(g, p.id, kind);
    const btn = document.createElement('button');
    btn.className = 'bcard unit';
    btn.innerHTML = `<span class="bicon">${unitIcon(kind)}</span><span class="bname">${UNIT_LABEL[kind]}</span>`
      + `<span class="bcost">${costIcons(cost)}</span><span class="bleft">mando ${used}/${limit}</span>`;
    const usable = canPlay(g) && canAfford(p.hand, cost) && recruitTargets(g, kind).length > 0;
    btn.disabled = !usable;
    if (usable) btn.classList.add('ready');
    if (recruitKind === kind) btn.classList.add('active');
    btn.title = `${UNIT_LABEL[kind]}: fuerza ${unitStrength(g, { id: '', owner: p.id, kind, pos: '', moves: 0, acted: false, fresh: false })}. `
      + 'Solo se recluta en ciudades; no se mueve el turno en que llega.';
    btn.addEventListener('click', () => {
      const next = recruitKind === kind ? null : kind;
      clearModes();
      recruitKind = next;
      refresh();
    });
    armyEl.appendChild(btn);
  }

  const rates = tradeRates(g, board, p.id);
  const best = Math.min(...RESOURCES.map((r) => rates[r]));
  const bestRes = RESOURCES.filter((r) => rates[r] === best);
  $('tradeNote').textContent = best === 4 ? 'Banca 4:1'
    : bestRes.length === RESOURCES.length ? `Banca ${best}:1` : `${best}:1 ${bestRes.map((r) => RESOURCE_LABEL[r]).join('/')}`;
  const tb = document.createElement('button');
  tb.className = 'bcard trade';
  tb.innerHTML = `<span class="bicon">${TRADE_ICON}</span><span class="bname">Comercio</span>`
    + `<span class="bcost">${best}:1</span><span class="bleft">${g.offer ? 'oferta abierta' : 'banca y reinos'}</span>`;
  tb.disabled = !canPlay(g);
  if (!tb.disabled) tb.classList.add('ready');
  tb.classList.toggle('pulse', !!g.offer);
  tb.title = 'Comerciar con la banca o con otros reinos';
  tb.addEventListener('click', () => {
    clearModes();
    openModal('trade');
    refresh();
  });
  buildEl.appendChild(tb);

  const eb = document.createElement('button');
  eb.className = 'bcard edict';
  const mine = p.edicts.length;
  const ready = playableEdicts(g, p.id).length;
  eb.innerHTML = `<span class="bicon">${EDICT_ICON}</span><span class="bname">Edictos${mine ? ` (${mine})` : ''}</span>`
    + `<span class="bcost">${costIcons(EDICT_COST)}</span><span class="bleft">mazo ${g.deck.length}${ready ? ` · ${ready} listo(s)` : ''}</span>`;
  eb.disabled = !canEdict(g);
  if (!eb.disabled && (ready || (g.rolled && canAfford(p.hand, EDICT_COST) && g.deck.length))) eb.classList.add('ready');
  eb.title = 'Comprar y jugar Edictos Reales (1 Lana, 1 Trigo, 1 Esmeralda)';
  eb.addEventListener('click', () => {
    clearModes();
    openModal('edicts');
    refresh();
  });
  buildEl.appendChild(eb);

  if (p.governor) {
    const gov = governorById(p.governor);
    const db = document.createElement('button');
    db.className = 'bcard decree';
    const voucher = p.decreeBuild ? `vale: ${p.decreeBuild.left > 1 ? `${p.decreeBuild.left} ` : ''}${BUILD_LABEL[p.decreeBuild.kind].toLowerCase()}` : '';
    db.innerHTML = `<span class="bicon">${portraitOf(p.id, p.color, p.name[0])}</span><span class="bname">Decreto</span>`
      + `<span class="bcost">${esc(gov.decree.name)}</span><span class="bleft">${p.decreeUsed ? voucher || 'usado' : '1 vez'}</span>`;
    db.disabled = p.decreeUsed || !canPlay(g);
    if (!db.disabled && !decreeBlocker(g, board)) db.classList.add('ready');
    db.title = `${gov.decree.name}: ${gov.decree.text} (1 vez por partida)`;
    db.addEventListener('click', () => {
      clearModes();
      openModal('decree');
      refresh();
    });
    buildEl.appendChild(db);
  }

  const left = g.options.vpToWin - victoryPoints(g, p.id);
  $('vpNote').textContent = `Faltan ${left} PV`;
}

// ── Render: pestaña Mapa ────────────────────────────────────────────────────

function renderMapTab() {
  const viewer = humanView;
  $('islands').innerHTML = map.islands.map((isl) => {
    const known = showAll || isl.hexes.some((k) => isSeenBy(map.tiles[k], viewer));
    return known
      ? `<li><span>${isl.name}</span><span class="tag">${ISLAND_KIND[isl.kind]} · ${isl.hexes.length} hex</span></li>`
      : `<li><span>???</span><span class="tag">sin descubrir</span></li>`;
  }).join('');

  const { pips, pipsPerPlayer, landCount } = mapStats(map);
  const max = Math.max(1, ...RESOURCES.map((r) => pipsPerPlayer[r] ?? 0));
  $('stats').innerHTML = RESOURCES.map((r) => {
    const v = pipsPerPlayer[r] ?? 0;
    return `<li><span style="width:88px"><i class="swatch" style="background:${PORT_COLOR[r]}"></i>${RESOURCE_LABEL[r]}</span>`
      + `<span class="bar"><span style="width:${(v / max) * 100}%;background:${PORT_COLOR[r]}"></span></span>`
      + `<span class="tag" style="width:28px;text-align:right">${v}</span></li>`;
  }).join('');
  const total = RESOURCES.reduce((s, r) => s + (pips[r] ?? 0), 0);
  $('statsTotal').textContent = `${landCount} hexágonos de tierra · ${total} pips · ${(landCount / map.players).toFixed(1)} por jugador`;
}

// ── Ventanas: comercio, descartes y robo ───────────────────────────────────

type ModalKind = 'trade' | 'discard' | 'steal' | 'combat' | 'assault' | 'gift' | 'edicts' | 'naval' | 'win' | 'decree' | 'tribute' | 'announce' | null;
let modalKind: ModalKind = null;
const trade = { give: emptyHand(), get: emptyHand(), to: 'all' };
const discard = { player: -1, cards: emptyHand() };

function openModal(kind: Exclude<ModalKind, null>) {
  modalKind = kind;
  $('modal').hidden = false;
  syncModal();
}

function closeModal(force = false) {
  // Los descartes y el robo no se pueden saltar.
  if (!force && (modalKind === 'discard' || modalKind === 'steal' || modalKind === 'tribute')) return;
  modalKind = null;
  $('modal').hidden = true;
}

/** Abre / cierra las ventanas obligatorias según el estado y repinta la abierta. */
function syncModal() {
  const g = game;
  if (!g) return;
  const pend = g.pending;
  const humanDiscard = pend?.kind === 'discard' ? firstHuman(g, Object.keys(pend.remaining).map(Number)) : undefined;
  const humanTribute = pend?.kind === 'tribute' ? firstHuman(g, pend.remaining) : undefined;
  if (pend?.kind === 'discard' && humanDiscard !== undefined) {
    const next = humanDiscard;
    if (discard.player !== next) discard.cards = emptyHand();
    discard.player = next;
    modalKind = 'discard';
    $('modal').hidden = false;
  } else if (pend?.kind === 'steal' && !isAiTurn(g)) {
    modalKind = 'steal';
    $('modal').hidden = false;
  } else if (pend?.kind === 'tribute' && humanTribute !== undefined) {
    modalKind = 'tribute';
    $('modal').hidden = false;
  } else if (modalKind === 'discard' || modalKind === 'steal' || modalKind === 'tribute') {
    discard.player = -1;
    closeModal(true);
  }
  if ((modalKind === 'trade' || modalKind === 'combat' || modalKind === 'assault' || modalKind === 'gift' || modalKind === 'naval' || modalKind === 'decree') && !canPlay(g)) closeModal(true);
  if (modalKind === 'edicts' && !canEdict(g)) closeModal(true);
  if (!modalKind) return;
  $('modalClose').hidden = modalKind === 'discard' || modalKind === 'steal' || modalKind === 'tribute';
  if (modalKind === 'trade') renderTrade(g);
  else if (modalKind === 'combat') renderCombat(g);
  else if (modalKind === 'assault') renderAssault(g);
  else if (modalKind === 'gift') renderGift();
  else if (modalKind === 'edicts') renderEdicts(g);
  else if (modalKind === 'naval') renderNaval(g);
  else if (modalKind === 'win') renderWin(g);
  else if (modalKind === 'decree') renderDecree(g);
  else if (modalKind === 'announce') renderAnnounce();
  else if (modalKind === 'tribute') renderTribute(g);
  else if (modalKind === 'discard') renderDiscard(g);
  else renderSteal(g);
}

const stepper = (r: Resource, n: number, opts: { have?: number; rate?: number; max: number; side: string }) => `
  <div class="stepper ${n ? 'set' : ''}">
    <span class="ricon">${resourceIcon(r)}</span>
    <span class="n">${n}</span>
    ${opts.have !== undefined ? `<span class="have">tienes ${opts.have}</span>` : ''}
    ${opts.rate !== undefined ? `<span class="rate">${opts.rate}:1</span>` : ''}
    <span class="btns">
      <button data-side="${opts.side}" data-r="${r}" data-d="-1" ${n <= 0 ? 'disabled' : ''}>−</button>
      <button data-side="${opts.side}" data-r="${r}" data-d="1" ${n >= opts.max ? 'disabled' : ''}>+</button>
    </span>
  </div>`;

function renderTrade(g: GameState) {
  const p = g.players[g.current];
  const rates = tradeRates(g, board, p.id);
  $('modalTitle').textContent = 'Comercio';
  const body = $('modalBody');

  // Validación local del cambio con la banca (el motor vuelve a comprobarlo).
  const giveN = handSize(trade.give);
  const getN = handSize(trade.get);
  const overlap = RESOURCES.some((r) => trade.give[r] && trade.get[r]);
  const badMultiple = RESOURCES.filter((r) => trade.give[r] % rates[r] !== 0);
  const credits = RESOURCES.reduce((s, r) => s + trade.give[r] / rates[r], 0);
  let bankHint = '';
  if (!giveN || !getN) bankHint = 'Elige qué das y qué recibes.';
  else if (overlap) bankHint = 'No puedes dar y recibir el mismo recurso.';
  else if (badMultiple.length) bankHint = `${RESOURCE_LABEL[badMultiple[0]]} va de ${rates[badMultiple[0]]} en ${rates[badMultiple[0]]} con la banca.`;
  else if (credits !== getN) bankHint = `Con eso la banca te da ${credits} carta(s); pides ${getN}.`;
  const bankOk = !bankHint;

  const rivals = g.players.filter((x) => x.id !== p.id);
  const o = g.offer;
  let offerHtml = '';
  if (o) {
    const from = g.players[o.from];
    const eligible = rivals.filter((x) => o.to === null || o.to === x.id);
    offerHtml = `<div class="offer-box">
      <b>${esc(from.name)}</b> ofrece <b>${describeHand(o.give)}</b> a cambio de <b>${describeHand(o.get)}</b>
      ${o.to === null ? ' a todos los reinos' : ` a ${esc(g.players[o.to].name)}`}.
      <div class="responders">
        ${eligible.map((x) => `<button class="mini" data-accept="${x.id}" style="--c:${x.color}" ${canAfford(x.hand, o.get) ? '' : 'disabled title="No tiene esas cartas"'}>
          <i></i>Acepta ${esc(x.name)}</button>`).join('')}
        <button class="mini" data-cancel="1">Retirar oferta</button>
      </div>
    </div>`;
  }

  body.innerHTML = `
    <p>Cambia con la banca según tus tasas (puertos y gobernante) u ofrece un trato a los demás reinos.</p>
    <div class="trade-label">Das <small>${describeHand(trade.give) || 'nada'}</small></div>
    <div class="trade-row">${RESOURCES.map((r) => stepper(r, trade.give[r], { have: p.hand[r], rate: rates[r], max: p.hand[r], side: 'give' })).join('')}</div>
    <div class="trade-label">Recibes <small>${describeHand(trade.get) || 'nada'}</small></div>
    <div class="trade-row">${RESOURCES.map((r) => stepper(r, trade.get[r], { max: 9, side: 'get' })).join('')}</div>
    <div class="hint">${giveN && getN ? (bankOk ? `La banca acepta: ${giveN} → ${getN}.` : bankHint) : bankHint}</div>
    <div class="modal-actions">
      <button class="btn-royal" data-do="bank" ${bankOk ? '' : 'disabled'}>Cambiar con la banca</button>
      <span class="grow"></span>
      <select data-to>
        <option value="all" ${trade.to === 'all' ? 'selected' : ''}>A todos</option>
        ${rivals.map((x) => `<option value="${x.id}" ${trade.to === String(x.id) ? 'selected' : ''}>A ${esc(x.name)}</option>`).join('')}
      </select>
      <button class="btn-royal" data-do="offer" ${giveN && getN && !overlap ? '' : 'disabled'}>Proponer trato</button>
    </div>
    ${offerHtml}`;
}

function renderDiscard(g: GameState) {
  if (g.pending?.kind !== 'discard') return;
  const pl = g.players[discard.player];
  const need = g.pending.remaining[discard.player];
  const chosen = handSize(discard.cards);
  $('modalTitle').textContent = 'Descarte por el 7';
  $('modalBody').innerHTML = `
    <div class="who"><span class="c">${crest(pl.color, pl.name[0])}</span>${esc(pl.name)}</div>
    <p>Pasa el dispositivo a <b>${esc(pl.name)}</b>: tiene ${handSize(pl.hand)} cartas y debe descartar <b>${need}</b>.</p>
    <div class="trade-row">${RESOURCES.map((r) => stepper(r, discard.cards[r], { have: pl.hand[r], max: Math.min(pl.hand[r], need - chosen + discard.cards[r]), side: 'discard' })).join('')}</div>
    <div class="modal-actions">
      <span class="hint">${chosen} de ${need} elegidas</span><span class="grow"></span>
      <button class="btn-royal" data-do="discard" ${chosen === need ? '' : 'disabled'}>Descartar</button>
    </div>`;
}

function renderCombat(g: GameState) {
  if (!armyTarget) return closeModal(true);
  const atk = actors(g);
  const def = unitsAt(g, armyTarget);
  if (!atk.length || !def.length) return closeModal(true);
  const enemy = g.players[def[0].owner];
  const { attack, defense } = previewCombat(g, atk.map((u) => u.id), armyTarget);
  const verdict = attack > defense ? (attack - defense === 1 ? 'Victoria ajustada: perderías tu unidad más débil.' : 'Tienes ventaja.')
    : attack === defense ? 'Empate: lo deciden los dados (si vuelve a empatar, gana el defensor).' : 'Llevas las de perder.';
  $('modalTitle').textContent = 'Combate';
  $('modalBody').innerHTML = `
    <div class="versus">
      <div><b>${esc(g.players[g.current].name)}</b><span>${describeUnits(atk)}</span><strong>${attack}</strong></div>
      <em>contra</em>
      <div><b>${esc(enemy.name)}</b><span>${describeUnits(def)}</span><strong>${defense}</strong></div>
    </div>
    <p>${verdict} La fuerza incluye la ventaja de tipo (+2) y, al defensor, su guarnición.</p>
    <div class="modal-actions"><span class="grow"></span>
      <button class="mini" data-do="closeArmy">Cancelar</button>
      <button class="btn-royal" data-do="attack">⚔ Atacar</button>
    </div>`;
}

function renderAssault(g: GameState) {
  const v = armyTarget;
  const bl = v ? g.buildings[v] : null;
  const atk = actors(g);
  if (!v || !bl || !atk.length) return closeModal(true);
  const enemy = g.players[bl.owner];
  const dmg = atk.reduce((sum, u) => sum + unitStrength(g, u), 0);
  const hp = hpOf(g, v);
  const loot = (bl.kind === 'ciudad' ? 2 : 1) + (g.players[g.current].governor === 'gengis' ? 1 : 0);
  const falls = hp - dmg <= 0;
  const outcome = !falls ? `quedaría con ${hp - dmg} de vida`
    : enemy.bastion ? '¡caería el Último Bastión y su reino partiría al Exilio!'
    : bl.kind === 'ciudad' ? 'bajaría a poblado y le robarías 1 recurso' : 'quedaría arrasado';
  $('modalTitle').textContent = `Asedio a ${bl.kind === 'ciudad' ? 'una ciudad' : 'un poblado'} de ${enemy.name}`;
  $('modalBody').innerHTML = `
    <p>Vida <b>${hp}/${maxHp(g, v)}</b>${bl.wall ? ' · con muralla' : ''}${enemy.bastion ? ' · <b>Último Bastión</b>' : ''}. Tus tropas: ${describeUnits(atk)}.</p>
    <div class="assault-opts">
      <button class="btn-royal" data-do="damage">🔥 Atacar (−${dmg})<small>${outcome}</small></button>
      <button class="btn-royal" data-do="sack" ${enemy.bastion ? 'disabled' : ''}>💰 Saquear<small>${enemy.bastion ? 'el Bastión no se saquea' : `roba ${loot} carta(s); queda protegido 2 rondas`}</small></button>
    </div>`;
}

const resSelect = (i: number) => `<select data-er="${i}">${RESOURCES.map((r) =>
  `<option value="${r}" ${edictRes[i] === r ? 'selected' : ''}>${RESOURCE_LABEL[r]}</option>`).join('')}</select>`;

function renderEdicts(g: GameState) {
  const p = g.players[g.current];
  const kinds = [...new Set(p.edicts.map((c) => c.kind))] as EdictKind[];
  const canBuy = g.rolled && canAfford(p.hand, EDICT_COST) && g.deck.length > 0;
  const fog = fogHexes(g, p.id).length;
  const why = (k: EdictKind): string | null => {
    if (k === 'monumento') return null;
    if (!playableEdicts(g, p.id).some((c) => c.kind === k)) return 'desde tu próximo turno';
    if (k !== 'capitan' && !g.rolled) return 'tira los dados primero';
    if (k === 'leva' && !cityTargets(g).length) return 'sin ciudad con sitio';
    if (k === 'cartografo' && !fog) return 'no queda niebla';
    return '';
  };
  $('modalTitle').textContent = 'Edictos Reales';
  $('modalBody').innerHTML = `
    <p class="soft">Puedes comprar y jugar varios por turno. Una carta comprada se juega desde tu próximo turno; los Monumentos cuentan al instante (en secreto).</p>
    <div class="edict-list">${kinds.length ? kinds.map((k) => {
      const n = p.edicts.filter((c) => c.kind === k).length;
      const w = why(k);
      const extra = k === 'cosecha' && w === '' ? `${resSelect(0)} ${resSelect(1)}` : k === 'gremio' && w === '' ? resSelect(0) : '';
      return `<div class="edict ${w === '' ? 'ok' : ''}">
        <div><b>${EDICT_INFO[k].name}</b>${n > 1 ? ` <span class="soft">×${n}</span>` : ''}<br><small>${EDICT_INFO[k].text}</small></div>
        <div class="edict-act">${extra}${k === 'monumento' ? '<span class="soft">+1 PV oculto</span>'
          : w ? `<span class="soft">${w}</span>` : `<button class="btn-royal" data-play="${k}">Jugar</button>`}</div>
      </div>`;
    }).join('') : '<p class="soft">Aún no tienes Edictos.</p>'}</div>
    <div class="modal-actions">
      <span class="hint">Mazo: ${g.deck.length} · Monumentos: ${monumentsOf(g, p.id)}</span><span class="grow"></span>
      <button class="btn-royal" data-do="buyEdict" ${canBuy ? '' : 'disabled'}>Comprar Edicto ${costIcons(EDICT_COST)}</button>
    </div>`;
}

function renderNaval(g: GameState) {
  const mine = fleetSel ? g.galleons[fleetSel] : null;
  const foe = navalTarget ? Object.values(g.galleons).find((x) => x.pos === navalTarget) : null;
  if (!mine || !foe) return closeModal(true);
  const a = galleonStrength(g, mine);
  const d = galleonStrength(g, foe);
  $('modalTitle').textContent = 'Duelo naval';
  $('modalBody').innerHTML = `
    <div class="versus">
      <div><b>${esc(g.players[g.current].name)}</b><span>Galeón</span><strong>${a}</strong></div>
      <em>contra</em>
      <div><b>${esc(g.players[foe.owner].name)}</b><span>Galeón</span><strong>${d}</strong></div>
    </div>
    <p>${a > d ? 'Tienes ventaja.' : a === d ? 'Fuerzas iguales: cada uno tira un dado y el mayor gana (empate: gana el defensor).' : 'Llevas las de perder.'} El galeón que pierde se hunde.</p>
    <div class="modal-actions"><span class="grow"></span>
      <button class="mini" data-do="closeArmy">Cancelar</button>
      <button class="btn-royal" data-do="naval">⚓ Abordar</button>
    </div>`;
}

function renderWin(g: GameState) {
  if (g.winner === null) return closeModal(true);
  const w = g.players[g.winner];
  const rows = [...g.players].sort((x, y) => victoryPoints(g, y.id) - victoryPoints(g, x.id)).map((p) =>
    `<li><span class="c">${crest(p.color, p.name[0])}</span>${esc(p.name)} <b>${victoryPoints(g, p.id)} PV</b>`
    + `${monumentsOf(g, p.id) ? ` <small class="soft">(${monumentsOf(g, p.id)} Monumento/s)</small>` : ''}</li>`).join('');
  $('modalTitle').textContent = '¡Victoria!';
  $('modalBody').innerHTML = `
    <div class="win">${portraitOf(w.id, w.color, w.name[0])}<h2>${CROWN} ${esc(w.name)}</h2><p>reina sobre los Reinos de Ultramar.</p></div>
    <ol class="win-list">${rows}</ol>
    <div class="modal-actions"><span class="grow"></span><button class="btn-royal" data-do="again">Nueva partida</button></div>`;
}

function renderAnnounce() {
  $('modalTitle').textContent = announce[0]?.includes('Bárbaros') ? 'Invasión bárbara' : 'Invasión pirata';
  $('modalBody').innerHTML = `<ul class="announce">${announce.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
    <div class="modal-actions"><span class="grow"></span><button class="btn-royal" data-do="closeArmy">Entendido</button></div>`;
}

function renderDecree(g: GameState) {
  const p = g.players[g.current];
  if (!p.governor) return closeModal(true);
  const gov = governorById(p.governor);
  const why = decreeBlocker(g, board);
  $('modalTitle').textContent = `Decreto · ${gov.decree.name}`;
  $('modalBody').innerHTML = `
    <div class="decree-card">${portraitOf(p.id, p.color, p.name[0])}
      <div><b>${esc(gov.name)}</b><p>${esc(gov.decree.text)}</p><small class="soft">Solo se puede decretar una vez por partida.</small></div>
    </div>
    <div class="modal-actions"><span class="hint">${why ? esc(why) : ''}</span><span class="grow"></span>
      <button class="mini" data-do="closeArmy">Ahora no</button>
      <button class="btn-royal" data-do="decree" ${why ? 'disabled' : ''}>📯 Decretar</button>
    </div>`;
}

function renderTribute(g: GameState) {
  if (g.pending?.kind !== 'tribute') return;
  const giver = g.players[firstHuman(g, g.pending.remaining) ?? g.pending.remaining[0]];
  const to = g.players[g.pending.to];
  $('modalTitle').textContent = 'Tributo del Nilo';
  $('modalBody').innerHTML = `
    <div class="who"><span class="c">${crest(giver.color, giver.name[0])}</span>${esc(giver.name)}</div>
    <p>Pasa el dispositivo a <b>${esc(giver.name)}</b>: elige 1 recurso para entregar a <b>${esc(to.name)}</b>.</p>
    <div class="victims">${RESOURCES.filter((r) => giver.hand[r] > 0).map((r) =>
      `<button data-tribute="${r}"><span class="c">${resourceIcon(r)}</span>${RESOURCE_LABEL[r]} <small>(tienes ${giver.hand[r]})</small></button>`).join('')}</div>`;
}

function renderGift() {
  $('modalTitle').textContent = 'Tributo del Último Bastión';
  $('modalBody').innerHTML = `<p>Tu pueblo resiste: elige 1 recurso.</p>
    <div class="victims">${RESOURCES.map((r) => `<button data-gift-r="${r}"><span class="c">${resourceIcon(r)}</span>${RESOURCE_LABEL[r]}</button>`).join('')}</div>`;
}

function renderSteal(g: GameState) {
  if (g.pending?.kind !== 'steal') return;
  $('modalTitle').textContent = 'El Forajido asalta';
  $('modalBody').innerHTML = `
    <p>Varios reinos tienen asentamientos junto a la guarida. ¿A quién le robas una carta al azar?</p>
    <div class="victims">${g.pending.candidates.map((id) => {
      const x = g.players[id];
      return `<button data-victim="${id}"><span class="c">${crest(x.color, x.name[0])}</span>${esc(x.name)} <small>(${handSize(x.hand)} cartas)</small></button>`;
    }).join('')}</div>`;
}

$('modalBody').addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('button');
  if (!t || !game || (t as HTMLButtonElement).disabled) return;
  const g = game;
  const d = t.dataset;
  if (d.side) {
    const r = d.r as Resource;
    const h = d.side === 'give' ? trade.give : d.side === 'get' ? trade.get : discard.cards;
    h[r] = Math.max(0, h[r] + Number(d.d));
    // Al pedir un recurso deja de ofrecerse (y viceversa).
    if (d.side === 'get' && h[r]) trade.give[r] = 0;
    if (d.side === 'give' && h[r]) trade.get[r] = 0;
    syncModal();
  } else if (d.do === 'bank') {
    if (act({ type: 'bankTrade', give: { ...trade.give }, get: { ...trade.get } })) {
      showToast(`Cambio con la banca: ${describeHand(trade.give)} → ${describeHand(trade.get)}`);
      trade.give = emptyHand();
      trade.get = emptyHand();
      syncModal();
    }
  } else if (d.do === 'offer') {
    act({ type: 'offerTrade', to: trade.to === 'all' ? null : Number(trade.to), give: { ...trade.give }, get: { ...trade.get } });
  } else if (d.accept) {
    const who = g.players[Number(d.accept)].name;
    if (act({ type: 'acceptTrade', player: Number(d.accept) })) {
      showToast(`${who} acepta el trato`);
      trade.give = emptyHand();
      trade.get = emptyHand();
      syncModal();
    }
  } else if (d.cancel) {
    act({ type: 'cancelTrade' });
  } else if (d.do === 'discard') {
    const cards = { ...discard.cards };
    discard.cards = emptyHand();
    act({ type: 'discard', player: discard.player, cards });
  } else if (d.do === 'attack' && armyTarget) {
    const ids = actors(g).map((u) => u.id);
    const target = armyTarget;
    closeModal(true);
    armyTarget = null;
    act({ type: 'attack', units: ids, target, dice: [d6(), d6()] });
  } else if ((d.do === 'damage' || d.do === 'sack') && armyTarget) {
    const ids = actors(g).map((u) => u.id);
    const target = armyTarget;
    closeModal(true);
    armyTarget = null;
    act({ type: 'assault', units: ids, target, mode: d.do, pick: Math.random() });
  } else if (d.do === 'closeArmy') {
    armyTarget = null;
    navalTarget = null;
    closeModal(true);
  } else if (d.do === 'naval' && fleetSel && navalTarget) {
    const target = navalTarget;
    navalTarget = null;
    closeModal(true);
    act({ type: 'naval', galleon: fleetSel, target, dice: [d6(), d6()] });
  } else if (d.do === 'decree') {
    const gov = g.players[g.current].governor;
    closeModal(true);
    if (gov === 'bolivar' || gov === 'gengis') {
      clearModes();
      decreePick = true;
      refresh();
    } else if (act({ type: 'decree' })) {
      // Los Decretos de construcción entran directamente en el modo de construir.
      const v = g.players[g.current].decreeBuild;
      if (v) {
        clearModes();
        mode = v.kind;
        refresh();
      }
    }
  } else if (d.tribute && g.pending?.kind === 'tribute') {
    act({ type: 'tribute', player: firstHuman(g, g.pending.remaining) ?? g.pending.remaining[0], resource: d.tribute as Resource });
  } else if (d.do === 'buyEdict') {
    if (act({ type: 'buyEdict' })) showToast('Compras un Edicto Real: podrás jugarlo desde tu próximo turno.');
  } else if (d.play) {
    const kind = d.play as Exclude<EdictKind, 'monumento'>;
    if (kind === 'leva' || kind === 'cartografo') {
      closeModal(true);
      clearModes();
      edictPick = { kind, hexes: [] };
      refresh();
    } else {
      if (kind === 'capitan' || kind === 'ingenieros' || kind === 'tregua') closeModal(true);
      const resources = kind === 'cosecha' ? [...edictRes] : kind === 'gremio' ? [edictRes[0]] : undefined;
      if (act({ type: 'playEdict', kind, resources }) && kind === 'ingenieros') {
        showToast('Ingenieros Reales: tus 2 próximos caminos o barcos son gratis.');
      }
    }
  } else if (d.do === 'again') {
    closeModal(true);
    lobby.open({ seed: randomSeed(), players: setups, options });
  } else if (d.giftR) {
    closeModal(true);
    act({ type: 'bastionGift', resource: d.giftR as Resource });
  } else if (d.victim) {
    act({ type: 'steal', victim: Number(d.victim), pick: Math.random() });
  }
});
$('modalBody').addEventListener('change', (e) => {
  const sel = e.target as HTMLSelectElement;
  if (sel.dataset.to !== undefined) trade.to = sel.value;
  if (sel.dataset.er !== undefined) edictRes[Number(sel.dataset.er)] = sel.value as Resource;
});
$('modalClose').addEventListener('click', () => closeModal());
$('modal').addEventListener('click', (e) => e.target === $('modal') && closeModal());

// ── Flotantes ───────────────────────────────────────────────────────────────

let toastTimer = 0;
function showToast(msg: string) {
  toast.textContent = msg;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.hidden = true), Math.min(9000, Math.max(3200, msg.length * 45)));
}

view.onHover = (info) => {
  if (!info || !game) {
    tooltip.hidden = true;
    return;
  }
  const { tile, screen } = info;
  const key = `${tile.q},${tile.r}`;
  if (!view.isVisible(tile)) {
    tooltip.innerHTML = '<b>Niebla</b><br><span class="soft">Explora con barcos o caminos</span>';
  } else if (tile.terrain === 'mar') {
    tooltip.innerHTML = '<b>Mar</b>';
  } else {
    const res = TERRAIN_RESOURCE[tile.terrain];
    tooltip.innerHTML = `<b>${TERRAIN_LABEL[tile.terrain]}</b>${res ? ` · ${RESOURCE_LABEL[res]}` : ''}<br>`
      + `${tile.number ? `Número ${tile.number}` : 'No produce'}`
      + `${game.robber === key ? '<br><b style="color:#a8322a">Bloqueado por el Forajido</b>' : ''}<br>`
      + `<span class="soft">${map.islands[tile.islandId]?.name ?? ''}</span>`;
  }
  tooltip.hidden = false;
  tooltip.style.left = `${screen.x + 14}px`;
  tooltip.style.top = `${screen.y + 14}px`;
};

// ── Controles ──────────────────────────────────────────────────────────────

const d6 = () => 1 + Math.floor(Math.random() * 6);

$('primaryAction').addEventListener('click', () => {
  if (!game || game.phase !== 'main' || game.pending || isAiTurn(game)) return;
  if (!game.rolled) act({ type: 'roll', dice: [d6(), d6()] });
  else {
    clearModes();
    trade.give = emptyHand();
    trade.get = emptyHand();
    closeModal(true);
    act({ type: 'endTurn' });
  }
});
const syncMute = () => {
  $('btnMute').textContent = isMuted() ? '🔇' : '🔊';
  $('btnMute').title = isMuted() ? 'Activar sonido' : 'Silenciar';
};
$('btnMute').addEventListener('click', () => {
  setMuted(!isMuted());
  syncMute();
  play('click');
});
syncMute();
$('debug').addEventListener('click', () => act({ type: 'debugResources' }));
$('generate').addEventListener('click', newGame);
$('btnNew').addEventListener('click', () => {
  closeModal(true);
  lobby.open({ seed: randomSeed(), players: setups, options });
});
$('random').addEventListener('click', () => {
  seedInput.value = randomSeed();
  newGame();
});
$('btnRules').addEventListener('click', () => showToast('Las reglas completas están en docs/GDD.md (pronto, dentro del juego).'));
seedInput.addEventListener('keydown', (e) => e.key === 'Enter' && newGame());

$('fogToggle').addEventListener('click', () => {
  showAll = !showAll;
  view.setShowAll(showAll);
  $('fogToggle').classList.toggle('on', showAll);
  $('fogToggle').title = showAll ? 'Volver a mostrar la niebla' : 'Quitar la niebla';
  if (game) renderMapTab();
});

// ── Paneles plegables (se recuerdan entre sesiones) ────────────────────────

const store = {
  get(k: string) {
    try { return localStorage.getItem(`rdu:${k}`); } catch { return null; }
  },
  set(k: string, v: string) {
    try { localStorage.setItem(`rdu:${k}`, v); } catch { /* sin almacenamiento: no pasa nada */ }
  },
};

function setFolded(panel: string, folded: boolean) {
  document.querySelector(`[data-panel="${panel}"]`)?.classList.toggle('folded', folded);
  store.set(`fold:${panel}`, folded ? '1' : '0');
}
document.querySelectorAll<HTMLButtonElement>('[data-fold]').forEach((b) => {
  const panel = b.dataset.fold!;
  if (store.get(`fold:${panel}`) === '1') setFolded(panel, true);
  b.addEventListener('click', () => {
    const el = document.querySelector(`[data-panel="${panel}"]`)!;
    setFolded(panel, !el.classList.contains('folded'));
  });
});

const drawer = $('drawer');
function setDrawer(open: boolean) {
  drawer.hidden = !open;
  $('drawerToggle').textContent = open ? 'Crónica y mapa ▴' : 'Crónica y mapa ▾';
  store.set('drawer', open ? '1' : '0');
}
setDrawer(store.get('drawer') === '1');
$('drawerToggle').addEventListener('click', () => setDrawer(!!drawer.hidden));

function setUiHidden(hidden: boolean) {
  document.body.classList.toggle('ui-hidden', hidden);
  $('showUi').hidden = !hidden;
  tooltip.hidden = true;
}
$('btnHide').addEventListener('click', () => setUiHidden(true));
$('showUi').addEventListener('click', () => setUiHidden(false));

function selectTab(name: string) {
  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll<HTMLElement>('.tab-body').forEach((el) => (el.hidden = el.id !== `tab-${name}`));
}
document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((b) => b.addEventListener('click', () => selectTab(b.dataset.tab!)));

// Cámara
const zoomSlider = $<HTMLInputElement>('zoomSlider');
function syncZoom() {
  const z = Math.round(view.getZoom() * 100);
  zoomSlider.value = String(z);
  zoomSlider.title = `Zoom ${z}%`;
}
view.onCameraChange(syncZoom);
zoomSlider.addEventListener('input', () => view.setZoom(Number(zoomSlider.value) / 100));
$('zoomIn').addEventListener('click', () => view.setZoom(view.getZoom() + 0.1));
$('zoomOut').addEventListener('click', () => view.setZoom(view.getZoom() - 0.1));
$('rotLeft').addEventListener('click', () => view.rotateBy(-Math.PI / 6));
$('rotRight').addEventListener('click', () => view.rotateBy(Math.PI / 6));
$('recenter').addEventListener('click', () => view.frameCamera());

window.addEventListener('keydown', (e) => {
  if (!game || !$('lobby').hidden) return;
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
  if (e.key === 'Escape' && modalKind === 'trade') closeModal();
  else if (e.key === 'Escape' && modalKind === 'edicts') closeModal();
  else if (e.key === 'Escape' && modalKind === 'decree') closeModal();
  else if (e.key === 'Escape' && (mode || recruitKind || selected || fleetSel || shipMove || edictPick || decreePick)) {
    clearModes();
    refresh();
  } else if (!typing && (e.key === 'h' || e.key === 'H')) {
    setUiHidden(!document.body.classList.contains('ui-hidden'));
  }
});

$('brandCrest').innerHTML = crest('#7a1f17', 'R');
$('lobbyCrest').innerHTML = crest('#7a1f17', 'R');

const params = new URLSearchParams(location.search);
const firstSeed = params.get('seed') ?? randomSeed();
$<HTMLInputElement>('lobbySeed').value = firstSeed;
// Espera a la tipografía para que las fichas de número se dibujen con ella.
document.fonts.load('700 100px Cinzel').finally(() => {
  previewMap(firstSeed);
  lobby.open();
});

// Acceso para depuración desde la consola.
Object.assign(window, {
  __debug: {
    state: () => ({ game, board }),
    targets: (k: BuildKind) => game && legalTargets(game, board, k),
    click: (id: string) => view.onClickTarget(id),
    view,
    act,
    lobby,
  },
});

$('instruction').addEventListener('click', (e) => {
  if ((e.target as HTMLElement).closest('[data-gift]')) openModal('gift');
});
