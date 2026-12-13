// Grafo de vértices (esquinas) y aristas (lados) del mapa hexagonal.
// Los poblados/ciudades van en vértices; caminos, barcos y (más adelante) unidades
// en aristas y vértices.

import { HEX_DIRS, hexAdd, hexKey, hexToWorld } from './hex';
import { GameMap, PortKind } from './mapgen';

export interface Vertex {
  id: string;
  x: number;
  z: number;
  /** Claves de los 1–3 hexágonos que tocan esta esquina. */
  hexes: string[];
  edges: string[];
  neighbors: string[];
  /** Toca al menos un hexágono de tierra (se puede construir). */
  land: boolean;
  /** Toca tierra y mar a la vez. */
  coastal: boolean;
}

export interface Edge {
  id: string;
  a: string;
  b: string;
  /** Claves de los 1–2 hexágonos a los lados. */
  hexes: string[];
  /** Admite camino (toca tierra). */
  land: boolean;
  /** Admite barco (toca mar o el borde del mapa). */
  sea: boolean;
  x: number;
  z: number;
  /** Ángulo de la arista en el plano XZ (radianes). */
  angle: number;
}

export interface Board {
  vertices: Record<string, Vertex>;
  edges: Record<string, Edge>;
  /** hexKey → ids de sus 6 vértices. */
  hexVertices: Record<string, string[]>;
  /** vertexId → puerto al que da acceso un edificio en esa esquina. */
  portVertices: Record<string, PortKind>;
}

const posKey = (x: number, z: number) => `${Math.round(x * 1000)},${Math.round(z * 1000)}`;

/** Esquina i (0–5) de un hexágono "pointy-top" de tamaño 1, relativa al centro. */
export const cornerOffset = (i: number) => {
  const a = (Math.PI / 3) * i - Math.PI / 6;
  return { x: Math.cos(a), z: Math.sin(a) };
};

export function buildBoard(map: GameMap): Board {
  const vertices: Record<string, Vertex> = {};
  const edges: Record<string, Edge> = {};
  const hexVertices: Record<string, string[]> = {};
  const byPos = new Map<string, string>();
  let vCount = 0;

  // 1. Vértices (deduplicados por posición)
  for (const tile of Object.values(map.tiles)) {
    const key = hexKey(tile);
    const c = hexToWorld(tile);
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) {
      const o = cornerOffset(i);
      const x = c.x + o.x;
      const z = c.z + o.z;
      const pk = posKey(x, z);
      let id = byPos.get(pk);
      if (!id) {
        id = `v${vCount++}`;
        byPos.set(pk, id);
        vertices[id] = { id, x, z, hexes: [], edges: [], neighbors: [], land: false, coastal: false };
      }
      vertices[id].hexes.push(key);
      ids.push(id);
    }
    hexVertices[key] = ids;
  }

  // 2. Aristas (cada par de esquinas consecutivas de un hexágono)
  for (const [key, ids] of Object.entries(hexVertices)) {
    for (let i = 0; i < 6; i++) {
      const [a, b] = [ids[i], ids[(i + 1) % 6]].sort();
      const id = `e${a.slice(1)}_${b.slice(1)}`;
      let e = edges[id];
      if (!e) {
        const va = vertices[a];
        const vb = vertices[b];
        e = edges[id] = {
          id, a, b, hexes: [], land: false, sea: false,
          x: (va.x + vb.x) / 2, z: (va.z + vb.z) / 2, angle: Math.atan2(vb.z - va.z, vb.x - va.x),
        };
        va.edges.push(id);
        vb.edges.push(id);
        va.neighbors.push(b);
        vb.neighbors.push(a);
      }
      e.hexes.push(key);
    }
  }

  // 3. Clasificación tierra / mar
  const isLand = (k: string) => map.tiles[k]?.terrain !== 'mar';
  for (const v of Object.values(vertices)) {
    const land = v.hexes.filter(isLand).length;
    v.land = land > 0;
    // Una esquina en el borde del mapa cuenta como mar abierto.
    v.coastal = v.land && (land < v.hexes.length || v.hexes.length < 3);
  }
  for (const e of Object.values(edges)) {
    e.land = e.hexes.some(isLand);
    e.sea = e.hexes.some((k) => !isLand(k)) || e.hexes.length < 2;
  }

  // 4. Puertos: las dos esquinas del lado costero del muelle dan acceso al puerto.
  const portVertices: Record<string, PortKind> = {};
  for (const port of map.ports) {
    const landKey = hexKey(port.land);
    const seaKey = hexKey(hexAdd(port.land, HEX_DIRS[port.dir]));
    const seaIds = hexVertices[seaKey] ?? [];
    for (const v of hexVertices[landKey]) if (seaIds.includes(v)) portVertices[v] = port.kind;
  }

  return { vertices, edges, hexVertices, portVertices };
}
