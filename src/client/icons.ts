// Iconos SVG en línea: recursos, escudos de reino y piezas de construcción.

import type { Resource } from '../shared/mapgen';
import type { BuildKind } from '../shared/game';
import type { UnitKind } from '../shared/army';

const svg = (body: string, vb = '0 0 64 64') => `<svg viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;

const RESOURCE_SVG: Record<Resource, string> = {
  madera: svg(`
    <g stroke="#3b2210" stroke-width="1.5">
      <rect x="8" y="34" width="44" height="13" rx="6.5" fill="#8a5a2c"/>
      <rect x="14" y="21" width="40" height="13" rx="6.5" fill="#9b6733"/>
      <rect x="6" y="46" width="46" height="13" rx="6.5" fill="#7c4f25"/>
      <circle cx="52" cy="40.5" r="6.5" fill="#e3b97a"/><circle cx="52" cy="40.5" r="3" fill="none" stroke="#a87b45"/>
      <circle cx="54" cy="27.5" r="6.5" fill="#e8c088"/><circle cx="54" cy="27.5" r="3" fill="none" stroke="#a87b45"/>
      <circle cx="52" cy="52.5" r="6.5" fill="#dcb072"/><circle cx="52" cy="52.5" r="3" fill="none" stroke="#a87b45"/>
    </g>
    <path d="M22 21 l-2 -8 l5 6" fill="#4f7a2e" stroke="#2c4a17" stroke-width="1.2"/>`),
  arcilla: svg(`
    <g stroke="#5a1d10" stroke-width="1.5">
      <path d="M6 44 l14 -6 l20 6 l-14 6z" fill="#d2603d"/><path d="M6 44 v9 l20 6 v-9z" fill="#a8432a"/><path d="M26 50 v9 l14 -6 v-9z" fill="#8c3420"/>
      <path d="M24 38 l14 -6 l20 6 l-14 6z" fill="#dd6b45"/><path d="M24 38 v9 l20 6 v-9z" fill="#b14a2f"/><path d="M44 44 v9 l14 -6 v-9z" fill="#933823"/>
      <path d="M14 27 l14 -6 l20 6 l-14 6z" fill="#e57650"/><path d="M14 27 v9 l20 6 v-9z" fill="#b9502f"/><path d="M34 33 v9 l14 -6 v-9z" fill="#9a3c25"/>
    </g>`),
  lana: svg(`
    <circle cx="32" cy="34" r="22" fill="#f1ece0" stroke="#8d846f" stroke-width="1.8"/>
    <g fill="none" stroke="#c5bca6" stroke-width="2">
      <path d="M14 26 q18 10 36 -2"/><path d="M12 36 q20 12 40 0"/><path d="M16 46 q16 8 32 -2"/>
      <path d="M24 13 q-8 20 4 42"/><path d="M38 12 q10 22 -2 43"/>
    </g>
    <path d="M50 46 q8 6 6 14" fill="none" stroke="#c5bca6" stroke-width="2.2"/>`),
  trigo: svg(`
    <g stroke="#7a5a14" stroke-width="1.2">
      <path d="M32 60 V22" stroke-width="2.4" fill="none"/><path d="M24 60 L29 26" stroke-width="2" fill="none"/><path d="M40 60 L35 26" stroke-width="2" fill="none"/>
      ${[0, 1, 2, 3].map((i) => `<ellipse cx="28" cy="${18 + i * 7}" rx="3.2" ry="5.5" transform="rotate(-25 28 ${18 + i * 7})" fill="#e8bd3f"/>
        <ellipse cx="36" cy="${18 + i * 7}" rx="3.2" ry="5.5" transform="rotate(25 36 ${18 + i * 7})" fill="#e1b232"/>`).join('')}
      <ellipse cx="32" cy="12" rx="3.2" ry="6" fill="#f0c84a"/>
      <path d="M24 52 q8 -4 16 0" stroke="#a8322a" stroke-width="3" fill="none"/>
    </g>`),
  hierro: svg(`
    <g stroke="#2c2f35" stroke-width="1.5">
      <path d="M8 50 l8 -16 l12 -4 l8 10 l-4 14 l-16 2z" fill="#6c717b"/>
      <path d="M26 30 l10 -14 l14 2 l6 14 l-8 10 l-14 -2z" fill="#858b96"/>
      <path d="M34 56 l4 -14 l14 -2 l6 10 l-8 8z" fill="#5c616a"/>
      <path d="M16 34 l12 -4 l-6 12z" fill="#9aa0aa"/><path d="M36 16 l14 2 l-10 6z" fill="#b4b9c2"/>
    </g>
    <path d="M44 22 l2 3 l3 -1" stroke="#e9eef5" stroke-width="1.5" fill="none"/>`),
  esmeralda: svg(`
    <g stroke="#0d4b33" stroke-width="1.5" stroke-linejoin="round">
      <path d="M18 14 h28 l10 14 l-24 30 l-24 -30z" fill="#1fae74"/>
      <path d="M18 14 l6 14 h16 l6 -14" fill="#45d59a"/>
      <path d="M8 28 h48" fill="none"/>
      <path d="M24 28 l8 30 l8 -30" fill="#16935f"/>
    </g>
    <path d="M24 18 l4 6" stroke="#d9fff0" stroke-width="2" stroke-linecap="round"/>`),
};

export const resourceIcon = (r: Resource) => RESOURCE_SVG[r];

/** Escudo heráldico con el color del reino y su inicial. */
export function crest(color: string, letter: string) {
  return svg(`
    <defs>
      <linearGradient id="g${letter}${color.slice(1)}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#fff" stop-opacity="0.35"/><stop offset="0.5" stop-color="#fff" stop-opacity="0"/>
        <stop offset="1" stop-color="#000" stop-opacity="0.3"/>
      </linearGradient>
    </defs>
    <path d="M6 6 h52 v22 c0 18 -12 28 -26 34 c-14 -6 -26 -16 -26 -34z" fill="#c9a45c" stroke="#5a3e18" stroke-width="2"/>
    <path d="M11 11 h42 v17 c0 14 -9 22 -21 27 c-12 -5 -21 -13 -21 -27z" fill="${color}"/>
    <path d="M11 11 h42 v17 c0 14 -9 22 -21 27 c-12 -5 -21 -13 -21 -27z" fill="url(#g${letter}${color.slice(1)})"/>
    <path d="M11 24 h42" stroke="#ecd08a" stroke-width="1.5" opacity="0.6"/>
    <text x="32" y="42" text-anchor="middle" font-family="Cinzel, Georgia, serif" font-size="20" font-weight="700" fill="#f6ecd6" stroke="#2a1a0a" stroke-width="0.8">${letter}</text>`,
  '0 0 64 70');
}

const BUILD_SVG: Record<BuildKind, string> = {
  camino: svg(`<g fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round">
    <path d="M14 58 L28 8"/><path d="M50 58 L36 8"/><path d="M32 52 v-6 M32 36 v-6 M32 20 v-5" stroke-width="2.5"/></g>`),
  poblado: svg(`<g fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round">
    <path d="M12 30 L32 12 L52 30"/><path d="M17 26 V54 H47 V26"/><path d="M27 54 V40 H37 V54"/></g>`),
  ciudad: svg(`<g fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round">
    <path d="M8 56 V30 L20 20 L32 30 V56"/><path d="M32 56 V14 h16 V56"/><path d="M32 14 l8 -8 l8 8"/><path d="M48 56 V32 h8 V56"/>
    <path d="M4 56 H60"/><path d="M38 24 h4 M38 34 h4"/></g>`),
  barco: svg(`<g fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round">
    <path d="M8 42 H56 L48 54 H16 Z"/><path d="M32 42 V8"/><path d="M32 10 L50 34 H32"/><path d="M30 14 L16 34 H30"/>
    <path d="M6 60 q6 -4 12 0 q6 4 12 0 q6 -4 12 0 q6 4 12 0" stroke-width="2"/></g>`),
  muralla: svg(`<g fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round">
    <path d="M6 56 V22 h8 v6 h8 v-6 h8 v6 h8 v-6 h8 v6 h8 v-6 h8 V56 Z"/><path d="M6 40 H58 M22 28 V40 M42 28 V40 M14 40 V56 M32 40 V56 M50 40 V56" stroke-width="2"/></g>`),
  galeon: svg(`<g fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round">
    <path d="M4 40 H60 L52 54 H12 Z"/><path d="M48 40 V30 H58"/><path d="M22 40 V6 M40 40 V10"/>
    <path d="M22 8 C30 14 30 26 22 32 C14 26 14 14 22 8Z"/><path d="M40 12 C47 17 47 27 40 32 C33 27 33 17 40 12Z"/>
    <path d="M22 6 l8 3 l-8 3" fill="currentColor" stroke-width="1.5"/><path d="M14 47 h4 M26 47 h4 M38 47 h4" stroke-width="2.5"/></g>`),
};

/** Pergamino con sello: los Edictos Reales. */
export const EDICT_ICON = svg(`<g fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">
  <path d="M14 10 H48 C52 10 54 14 54 18 V46"/><path d="M14 10 C10 10 8 13 8 16 C8 19 10 22 14 22 V52 C14 56 17 58 20 58 H50"/>
  <path d="M50 58 C54 58 56 55 56 52 C56 49 54 46 50 46 H24 C20 46 20 52 20 52"/><path d="M22 22 H44 M22 30 H44 M22 38 H36"/></g>
  <circle cx="44" cy="40" r="6" fill="#a8322a" stroke="#5a1a12" stroke-width="2"/>`);

const UNIT_SVG: Record<UnitKind, string> = {
  lancero: svg(`<g fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">
    <path d="M44 6 L20 58"/><path d="M44 6 l-2 10 l6 -4 z" fill="currentColor"/><path d="M14 24 h20 v14 c0 10 -6 16 -10 18 c-4 -2 -10 -8 -10 -18 z"/></g>`),
  arquero: svg(`<g fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">
    <path d="M18 6 C 44 18 44 46 18 58"/><path d="M18 6 V58" stroke-width="1.5"/><path d="M10 32 H52"/><path d="M52 32 l-8 -5 M52 32 l-8 5"/></g>`),
  caballeria: svg(`<g fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">
    <path d="M16 58 V44 C12 36 14 24 24 18 L30 8 L34 16 C44 18 50 26 50 34 L44 36 L40 30 C36 34 36 40 40 46 V58"/><circle cx="34" cy="22" r="1.5" fill="currentColor"/></g>`),
};
export const unitIcon = (k: UnitKind) => UNIT_SVG[k];

export const buildIcon = (k: BuildKind) => BUILD_SVG[k];

/** Coronita del anfitrión de la sala. */
export const CROWN = `<svg class="crown" viewBox="0 0 24 18" aria-label="Anfitrión"><path d="M2 15 L1 4 L7 9 L12 2 L17 9 L23 4 L22 15 Z" fill="#e9c35a" stroke="#7a5a2b" stroke-width="1.2" stroke-linejoin="round"/><rect x="2" y="14.5" width="20" height="2.6" rx="1" fill="#c9a03c" stroke="#7a5a2b" stroke-width="1"/><circle cx="12" cy="9.5" r="1.6" fill="#b3261e"/><circle cx="1.2" cy="4" r="1.2" fill="#f3e2a0"/><circle cx="12" cy="2" r="1.2" fill="#f3e2a0"/><circle cx="22.8" cy="4" r="1.2" fill="#f3e2a0"/></svg>`;
