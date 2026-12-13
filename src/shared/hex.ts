// Geometría de rejilla hexagonal (coordenadas axiales, hexágonos "pointy-top").
// Referencia: https://www.redblobgames.com/grids/hexagons/

export interface Hex {
  q: number;
  r: number;
}

export const HEX_DIRS: readonly Hex[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

export const hexKey = (h: Hex): string => `${h.q},${h.r}`;

export const parseKey = (k: string): Hex => {
  const [q, r] = k.split(',').map(Number);
  return { q, r };
};

export const hexAdd = (a: Hex, b: Hex): Hex => ({ q: a.q + b.q, r: a.r + b.r });

export const hexNeighbors = (h: Hex): Hex[] => HEX_DIRS.map((d) => hexAdd(h, d));

export const hexDistance = (a: Hex, b: Hex): number => {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
};

/** Todos los hexágonos a distancia <= radius del centro. */
export const hexesInRange = (center: Hex, radius: number): Hex[] => {
  const out: Hex[] = [];
  for (let q = -radius; q <= radius; q++) {
    const r1 = Math.max(-radius, -q - radius);
    const r2 = Math.min(radius, -q + radius);
    for (let r = r1; r <= r2; r++) out.push({ q: center.q + q, r: center.r + r });
  }
  return out;
};

/** Hexágono "pointy-top" de tamaño unidad → posición en el plano (x, z). */
export const hexToWorld = (h: Hex, size = 1): { x: number; z: number } => ({
  x: size * Math.sqrt(3) * (h.q + h.r / 2),
  z: size * 1.5 * h.r,
});

/** Conversión inversa (con redondeo cúbico) para picking. */
export const worldToHex = (x: number, z: number, size = 1): Hex => {
  const q = ((Math.sqrt(3) / 3) * x - (1 / 3) * z) / size;
  const r = ((2 / 3) * z) / size;
  return hexRound(q, r);
};

export const hexRound = (fq: number, fr: number): Hex => {
  const fs = -fq - fr;
  let q = Math.round(fq);
  let r = Math.round(fr);
  const s = Math.round(fs);
  const dq = Math.abs(q - fq);
  const dr = Math.abs(r - fr);
  const ds = Math.abs(s - fs);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return { q, r };
};
