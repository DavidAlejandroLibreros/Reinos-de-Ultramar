// Gobernantes y colores de reino (datos compartidos por el motor y la interfaz).

export type GovernorId =
  | 'napoleon' | 'bolivar' | 'augusto' | 'isabel' | 'gengis' | 'cleopatra' | 'carlomagno' | 'pedro';

export interface Governor {
  id: GovernorId;
  name: string;
  title: string;
  /** Cita corta de ambientación (escrita para el juego). */
  motto: string;
  passive: string;
  decree: { name: string; text: string };
  /** ¿La pasiva ya tiene efecto en el motor actual? (las de unidades llegan en la fase 5). */
  passiveActive: boolean;
}

export const GOVERNORS: Governor[] = [
  {
    id: 'napoleon', name: 'Napoleón Bonaparte', title: 'El Pequeño Cabo',
    motto: 'La victoria pertenece al más perseverante.',
    passive: 'La Caballería cuesta 1 Lana menos.',
    decree: { name: 'Grande Armée', text: 'Este turno todas tus unidades tienen +2 de movimiento.' },
    passiveActive: true,
  },
  {
    id: 'bolivar', name: 'Simón Bolívar', title: 'El Libertador',
    motto: 'Ningún reino es libre si no lo defiende su pueblo.',
    passive: 'Recluta Lanceros también en poblados y su guarnición tiene +1 de defensa.',
    decree: { name: 'Libertador', text: 'Una construcción tuya recupera toda su vida y las unidades enemigas adyacentes retroceden.' },
    passiveActive: true,
  },
  {
    id: 'augusto', name: 'César Augusto', title: 'Primer Emperador',
    motto: 'Encontré un reino de barro y lo dejaré de mármol.',
    passive: 'Los Lanceros cuestan 1 Lana menos y tienen +1 de fuerza.',
    decree: { name: 'Calzadas de Roma', text: 'Construye 3 caminos gratis.' },
    passiveActive: true,
  },
  {
    id: 'isabel', name: 'Isabel I', title: 'La Reina Virgen',
    motto: 'El mar es el camino de mi corona.',
    passive: 'Los barcos de ruta cuestan solo Madera y los galeones tienen +1 de fuerza.',
    decree: { name: 'Armada Real', text: 'Construye un galeón gratis.' },
    passiveActive: true,
  },
  {
    id: 'gengis', name: 'Gengis Kan', title: 'Señor de las Estepas',
    motto: 'Donde pisa mi caballo, no vuelve a crecer la duda.',
    passive: 'Los Arqueros tienen +1 de movimiento y sus saqueos roban +1 recurso.',
    decree: { name: 'Horda', text: 'Recluta 2 Arqueros gratis en una ciudad.' },
    passiveActive: true,
  },
  {
    id: 'cleopatra', name: 'Cleopatra', title: 'Reina del Nilo',
    motto: 'Quien controla el grano controla los reinos.',
    passive: 'Comercia Trigo 2:1 y Esmeralda 3:1 con la banca desde el inicio.',
    decree: { name: 'Tributo del Nilo', text: 'Cada rival te entrega 1 recurso de su elección.' },
    passiveActive: true,
  },
  {
    id: 'carlomagno', name: 'Carlomagno', title: 'Padre de Europa',
    motto: 'Una corona se sostiene sobre cosechas llenas.',
    passive: 'Elige un número (no el 7): cuando sale en los dados, cada construcción tuya cosecha 1 más.',
    decree: { name: 'Coronación', text: 'Mejora un poblado a ciudad pagando solo 2 Hierro.' },
    passiveActive: true,
  },
  {
    id: 'pedro', name: 'Pedro el Grande', title: 'Zar de Todas las Rusias',
    motto: 'Abriré una ventana al mar aunque tenga que tallarla.',
    passive: 'Comercia Madera y Arcilla 3:1 con la banca desde el inicio.',
    decree: { name: 'Ventana al Mar', text: 'Funda un poblado costero sin camino conectado (pagando su costo).' },
    passiveActive: true,
  },
];

export const governorById = (id: GovernorId) => GOVERNORS.find((g) => g.id === id)!;

export interface KingdomColor {
  id: string;
  name: string;
  hex: string;
}

export const KINGDOM_COLORS: KingdomColor[] = [
  { id: 'carmesi', name: 'Carmesí', hex: '#b8302a' },
  { id: 'azul', name: 'Azul Real', hex: '#2c56c4' },
  { id: 'verde', name: 'Verde Bosque', hex: '#2d7f3b' },
  { id: 'oro', name: 'Oro', hex: '#d9a514' },
  { id: 'purpura', name: 'Púrpura', hex: '#7d3fa8' },
  { id: 'naranja', name: 'Naranja', hex: '#df7419' },
  { id: 'marfil', name: 'Marfil', hex: '#e8e0c8' },
  { id: 'obsidiana', name: 'Obsidiana', hex: '#2b2b33' },
  { id: 'turquesa', name: 'Turquesa', hex: '#1fa3a3' },
  { id: 'granate', name: 'Granate', hex: '#6e1a2e' },
];
