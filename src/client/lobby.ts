// Pantalla de inicio: número de jugadores, y para cada reino su nombre, color y
// gobernante, con la figura del gobernante animada en un pedestal.

import { GovernorStage } from './governorModel';
import { CROWN, crest } from './icons';
import { GOVERNORS, GovernorId, KINGDOM_COLORS, governorById } from '../shared/governors';
import { DEFAULT_OPTIONS, GameOptions, PlayerSetup } from '../shared/game';

export interface LobbyResult {
  seed: string;
  players: PlayerSetup[];
  options: GameOptions;
}

interface ChatMsg {
  /** Índice del reino que escribe, o null para avisos de la sala. */
  from: number | null;
  text: string;
  time: string;
}

interface Slot {
  name: string;
  /** El nombre se generó solo (se actualiza al cambiar de color). */
  autoName: boolean;
  color: string;
  governor: GovernorId;
  favoredNumber: number;
  /** Lo controla la IA. */
  ai: boolean;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const colorName = (hex: string) => KINGDOM_COLORS.find((c) => c.hex === hex)?.name ?? '';
const FAVORED = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12];

export class Lobby {
  private stage: GovernorStage;
  private slots: Slot[] = [];
  private active = 0;
  private count = 4;
  private thumbs = new Map<string, string>();
  private options: GameOptions = { ...DEFAULT_OPTIONS };
  private chat: ChatMsg[] = [];
  /** Retratos de cada gobernante con el color de su reino (para la partida). */
  portraits = new Map<number, string>();

  constructor(private onStart: (r: LobbyResult) => void, private randomSeed: () => string) {
    this.stage = new GovernorStage($('govStage'));
    for (let i = 0; i < 6; i++) {
      const c = KINGDOM_COLORS[i];
      this.slots.push({ name: `Reino ${c.name}`, autoName: true, color: c.hex, governor: GOVERNORS[i].id, favoredNumber: 6, ai: i > 0 });
    }
    this.bind();
  }

  open(prev?: { seed: string; players: PlayerSetup[]; options?: GameOptions }) {
    if (prev?.options) this.options = { ...prev.options };
    if (prev) {
      this.count = prev.players.length;
      prev.players.forEach((p, i) => {
        const s = this.slots[i];
        s.name = p.name;
        s.autoName = p.name === `Reino ${colorName(p.color)}`;
        s.color = p.color;
        if (p.governor) s.governor = p.governor;
        if (p.favoredNumber) s.favoredNumber = p.favoredNumber;
        s.ai = !!p.ai;
      });
      $<HTMLInputElement>('lobbySeed').value = prev.seed;
    } else if (!$<HTMLInputElement>('lobbySeed').value) {
      $<HTMLInputElement>('lobbySeed').value = this.randomSeed();
    }
    $('lobby').hidden = false;
    document.body.classList.add('in-lobby');
    this.stage.setRunning(true);
    this.active = Math.min(this.active, this.count - 1);
    this.renderOptions();
    this.render(true);
    if (!this.chat.length) this.say(null, `Se abrió la sala. ${this.slots[0].name} es el anfitrión.`);
    this.renderChat();
  }

  close() {
    $('lobby').hidden = true;
    document.body.classList.remove('in-lobby');
    this.stage.setRunning(false);
  }

  private get slot() {
    return this.slots[this.active];
  }

  private bind() {
    $('lobbyCount').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-n]');
      if (!b) return;
      this.count = Number(b.dataset.n);
      this.active = Math.min(this.active, this.count - 1);
      this.fixDuplicates();
      this.render(false);
    });
    $('lobbySlots').addEventListener('click', (e) => {
      const tog = (e.target as HTMLElement).closest<HTMLElement>('[data-ai]');
      if (tog) {
        const s = this.slots[Number(tog.dataset.ai)];
        s.ai = !s.ai;
        this.say(null, `${s.name} ${s.ai ? 'lo juega la IA' : 'lo juega una persona'}.`);
        this.render(false);
        return;
      }
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-slot]');
      if (el) this.select(Number(el.dataset.slot), (e.target as HTMLElement).tagName === 'INPUT');
    });
    $('lobbySlots').addEventListener('input', (e) => {
      const input = e.target as HTMLInputElement;
      const i = Number(input.closest<HTMLElement>('[data-slot]')!.dataset.slot);
      this.slots[i].name = input.value.slice(0, 22);
      this.slots[i].autoName = false;
    });
    $('lobbyColors').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-color]');
      if (!b || b.disabled) return;
      const s = this.slot;
      s.color = b.dataset.color!;
      if (s.autoName) s.name = `Reino ${colorName(s.color)}`;
      this.thumbs.clear();
      this.render(true);
    });
    $('lobbyGovs').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-gov]');
      if (!b || b.disabled) return;
      this.slot.governor = b.dataset.gov as GovernorId;
      this.render(true);
    });
    $('govPrev').addEventListener('click', () => this.cycleGovernor(-1));
    $('govNext').addEventListener('click', () => this.cycleGovernor(1));
    $('lobbyFavored').addEventListener('change', (e) => {
      this.slot.favoredNumber = Number((e.target as HTMLSelectElement).value);
    });
    $('lobbyReseed').addEventListener('click', () => ($<HTMLInputElement>('lobbySeed').value = this.randomSeed()));
    $('lobbyStart').addEventListener('click', () => this.start());

    // Reglas de la sala.
    $<HTMLSelectElement>('optVp').innerHTML = Array.from({ length: 11 }, (_, i) => 15 + i)
      .map((n) => `<option value="${n}">${n} PV</option>`).join('');
    $('optVp').addEventListener('change', (e) => (this.options.vpToWin = Number((e.target as HTMLSelectElement).value)));
    $('optTimer').addEventListener('change', (e) => (this.options.turnTimer = Number((e.target as HTMLSelectElement).value)));
    $('optEvents').addEventListener('change', (e) => this.toggleOption('events', (e.target as HTMLInputElement).checked));
    $('optInvasions').addEventListener('change', (e) => this.toggleOption('invasions', (e.target as HTMLInputElement).checked));

    // Chat: en el prototipo local escribe el reino seleccionado.
    $('chatForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $<HTMLInputElement>('chatInput');
      const text = input.value.trim();
      if (!text) return;
      this.say(this.active, text);
      input.value = '';
    });

    // Arrastrar sobre el escenario gira la figura; clic = saludo.
    const stageEl = $('govStage');
    let drag: { x: number; moved: boolean } | null = null;
    stageEl.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, moved: false };
      stageEl.setPointerCapture(e.pointerId);
    });
    stageEl.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (Math.abs(dx) > 2) drag.moved = true;
      this.stage.addSpin(dx * 0.012);
      drag.x = e.clientX;
    });
    stageEl.addEventListener('pointerup', () => {
      if (drag && !drag.moved) this.stage.salute();
      drag = null;
    });

    window.addEventListener('keydown', (e) => {
      if ($('lobby').hidden || e.target instanceof HTMLInputElement) return;
      if (e.key === 'ArrowLeft') this.cycleGovernor(-1);
      if (e.key === 'ArrowRight') this.cycleGovernor(1);
      if (e.key === 'Enter') this.start();
    });
  }

  private select(i: number, focusName: boolean) {
    if (i === this.active) return;
    this.active = i;
    this.thumbs.clear();
    this.render(true);
    if (focusName) $('lobbySlots').querySelector<HTMLInputElement>(`[data-slot="${i}"] input`)?.focus();
  }

  private cycleGovernor(dir: 1 | -1) {
    const taken = this.takenGovernors();
    let idx = GOVERNORS.findIndex((g) => g.id === this.slot.governor);
    for (let k = 0; k < GOVERNORS.length; k++) {
      idx = (idx + dir + GOVERNORS.length) % GOVERNORS.length;
      if (!taken.has(GOVERNORS[idx].id)) break;
    }
    this.slot.governor = GOVERNORS[idx].id;
    this.render(true);
  }

  private takenGovernors(except = this.active) {
    return new Set(this.slots.slice(0, this.count).filter((_, i) => i !== except).map((s) => s.governor));
  }

  private takenColors(except = this.active) {
    return new Set(this.slots.slice(0, this.count).filter((_, i) => i !== except).map((s) => s.color));
  }

  /** Al subir el número de jugadores, los nuevos reinos no repiten color ni gobernante. */
  private fixDuplicates() {
    for (let i = 0; i < this.count; i++) {
      const s = this.slots[i];
      const colors = this.takenColors(i);
      if (colors.has(s.color)) {
        s.color = KINGDOM_COLORS.find((c) => !colors.has(c.hex))!.hex;
        if (s.autoName) s.name = `Reino ${colorName(s.color)}`;
      }
      const govs = this.takenGovernors(i);
      if (govs.has(s.governor)) s.governor = GOVERNORS.find((g) => !govs.has(g.id))!.id;
    }
  }

  private toggleOption(key: 'events' | 'invasions', on: boolean) {
    this.options[key] = on;
    const label = key === 'events' ? 'las cartas de evento' : 'las invasiones bárbaras y piratas';
    this.say(null, `${this.slots[0].name} ${on ? 'activa' : 'desactiva'} ${label}.`);
  }

  private renderOptions() {
    $<HTMLSelectElement>('optVp').value = String(this.options.vpToWin);
    $<HTMLSelectElement>('optTimer').value = String(this.options.turnTimer);
    $<HTMLInputElement>('optEvents').checked = this.options.events;
    $<HTMLInputElement>('optInvasions').checked = this.options.invasions;
  }

  private say(from: number | null, text: string) {
    const d = new Date();
    this.chat.push({ from, text, time: `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` });
    if (this.chat.length > 100) this.chat.shift();
    this.renderChat();
  }

  private renderChat() {
    const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    const log = $('chatLog');
    log.innerHTML = this.chat.map((m) => {
      if (m.from === null) return `<li class="sys"><span class="t">${m.time}</span>${esc(m.text)}</li>`;
      const sl = this.slots[m.from];
      return `<li><span class="t">${m.time}</span><b style="color:${sl.color}">${m.from === 0 ? CROWN : ''}${esc(sl.name)}:</b> ${esc(m.text)}</li>`;
    }).join('');
    log.scrollTop = log.scrollHeight;
    const s = this.slot;
    $('chatAs').innerHTML = `${this.active === 0 ? CROWN : ''}<i style="background:${s.color}"></i>${esc(s.name)}`;
  }

  private render(newFigure: boolean) {
    const s = this.slot;
    const gov = governorById(s.governor);

    $('lobbyCount').querySelectorAll<HTMLButtonElement>('[data-n]').forEach((b) =>
      b.classList.toggle('on', Number(b.dataset.n) === this.count));

    $('lobbySlots').innerHTML = this.slots.slice(0, this.count).map((sl, i) => `
      <div class="slot ${i === this.active ? 'on' : ''}" data-slot="${i}" style="--c:${sl.color}">
        <span class="slot-crest">${crest(sl.color, (sl.name.replace(/^Reino\s+/, '')[0] ?? '?').toUpperCase())}</span>
        <span class="slot-body">
          <input value="${sl.name.replace(/"/g, '&quot;')}" maxlength="22" spellcheck="false" aria-label="Nombre del reino ${i + 1}" />
          <small>${governorById(sl.governor).name}</small>
          <button class="slot-ai ${sl.ai ? 'on' : ''}" data-ai="${i}" title="Cambiar entre persona e IA">${sl.ai ? '🤖 IA' : '👤 Persona'}</button>
        </span>
        <span class="slot-n">${i === 0 ? `<span title="Anfitrión de la sala">${CROWN}</span>` : i + 1}</span>
      </div>`).join('');

    const takenC = this.takenColors();
    $('lobbyColors').innerHTML = KINGDOM_COLORS.map((c) => `
      <button class="swatch-btn ${c.hex === s.color ? 'on' : ''}" data-color="${c.hex}" style="--c:${c.hex}"
        title="${c.name}${takenC.has(c.hex) ? ' (ocupado)' : ''}" ${takenC.has(c.hex) ? 'disabled' : ''}></button>`).join('');

    const takenG = this.takenGovernors();
    if (!this.thumbs.size) for (const g of GOVERNORS) this.thumbs.set(g.id, this.stage.snapshot(g.id, s.color, 128));
    $('lobbyGovs').innerHTML = GOVERNORS.map((g) => `
      <button class="gov-thumb ${g.id === s.governor ? 'on' : ''}" data-gov="${g.id}" ${takenG.has(g.id) ? 'disabled' : ''}
        title="${g.name}${takenG.has(g.id) ? ' (elegido por otro reino)' : ''}">
        <img src="${this.thumbs.get(g.id)}" alt="" /><span>${g.name.split(' ')[0]}</span>
      </button>`).join('');

    $('govName').textContent = gov.name;
    $('govTitle').textContent = gov.title;
    $('govMotto').textContent = `«${gov.motto}»`;
    $('govPassive').innerHTML = gov.passive + (gov.passiveActive ? '' : ' <em class="soon">próximamente</em>');
    $('govDecreeName').textContent = gov.decree.name;
    $('govDecree').textContent = `${gov.decree.text} (1 vez por partida)`;
    $('lobbyRealm').textContent = s.name;
    $('lobbyRealm').style.setProperty('--c', s.color);

    const fav = $('lobbyFavoredRow');
    fav.hidden = s.governor !== 'carlomagno';
    $<HTMLSelectElement>('lobbyFavored').innerHTML = FAVORED.map((n) =>
      `<option value="${n}" ${n === s.favoredNumber ? 'selected' : ''}>${n}</option>`).join('');

    if (newFigure) this.stage.show(s.governor, s.color);
    if (this.chat.length) this.renderChat();
  }

  private start() {
    const players = this.slots.slice(0, this.count).map((s) => ({
      name: s.name.trim() || `Reino ${colorName(s.color)}`,
      color: s.color,
      governor: s.governor,
      favoredNumber: s.governor === 'carlomagno' ? s.favoredNumber : null,
      ai: s.ai,
    }));
    this.portraits.clear();
    players.forEach((p, i) => this.portraits.set(i, this.stage.snapshot(p.governor, p.color, 96)));
    const seed = $<HTMLInputElement>('lobbySeed').value.trim() || this.randomSeed();
    this.close();
    this.onStart({ seed, players, options: { ...this.options } });
  }
}
