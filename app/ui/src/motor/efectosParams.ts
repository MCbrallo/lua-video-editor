// Lua · parámetros con nombre de los efectos y las transiciones (cambio M1 del catálogo). Cada parámetro es un
// uniforme del sombreador con el mismo nombre y se guarda en el clip como claves ([f, valor, curva]), igual que la
// transformación: una sola clave es un valor fijo y varias lo animan. Lo que no está guardado vale su defecto, así un
// proyecto viejo (que solo tiene la intensidad) se ve igual que antes.
import type { Clave, ValoresParam } from './tipos';
import { valor } from './curvas';

export interface Param {
  /** nombre del uniforme en el sombreador y clave en el proyecto */
  id: string;
  nombre: string;
  defecto: number;
  min?: number;
  max?: number;
  paso?: number;
  /** se enseña el valor por esto (100 para porcentajes) */
  escala?: number;
  unidad?: string;
  /** desplegable: el valor guardado (un número) y su nombre */
  opciones?: [number, string][];
  /** con opciones, el vector que recibe el sombreador por cada una (la dirección de un barrido) */
  vectores?: Record<number, number[]>;
  /** un color guardado como 0xRRGGBB, que el sombreador recibe en vec3 */
  color?: boolean;
  /** int o bool para el sombreador. Por defecto float */
  entero?: boolean;
  explica?: string;
  /** grupo del inspector: con muchos parámetros se enseñan por grupos con un desplegable, para que quepan */
  grupo?: string;
  /** lo calcula Lua (el encaje de la cara del corte suave): no sale en el inspector */
  interno?: boolean;
}

/** Colores para elegir en los parámetros de color, en desplegable (nada de paletas sueltas) */
export const COLORES: [number, string][] = [
  [0x000000, 'Negro'], [0xffffff, 'Blanco'], [0x14243a, 'Azul marino'], [0x1f5fa8, 'Azul Atlántico'], [0x2f6b4f, 'Verde Galicia'],
  [0xe9dcc4, 'Arena'], [0xb8462e, 'Teja'], [0xf2c230, 'Amarillo'], [0x2a3035, 'Grafito'],
];

export const animable = (p: Param) => !p.opciones && !p.color && !p.interno;

/** El valor de un parámetro en el fotograma rel (desde el principio del clip o de la transición) */
export function valorParam(p: Param, v: ValoresParam | undefined, rel: number): number {
  const cl = v?.[p.id];
  if (!cl || !cl.length) return p.defecto;
  // las listas y los colores no se interpolan: valen lo de la última clave pasada
  if (!animable(p)) { let x = cl[0][1]; for (const k of cl) if (k[0] <= rel) x = k[1]; return x; }
  return valor(cl, rel, p.defecto);
}

/** Todos los valores en rel, por nombre, en las unidades del sombreador */
export function valoresEn(params: Param[] | undefined, v: ValoresParam | undefined, rel: number): Record<string, number> {
  const o: Record<string, number> = {};
  for (const p of params ?? []) o[p.id] = valorParam(p, v, rel);
  return o;
}

/** Lo que recibe el sombreador: números, vectores de las opciones y colores en vec3 de 0 a 1 */
export function uniformesDe(params: Param[] | undefined, x: Record<string, number>): Record<string, number | number[]> {
  const o: Record<string, number | number[]> = {};
  for (const p of params ?? []) {
    const n = x[p.id] ?? p.defecto;
    if (p.color) o[p.id] = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    else if (p.vectores) o[p.id] = p.vectores[n] ?? p.vectores[p.defecto];
    else o[p.id] = n;
  }
  return o;
}

/** La declaración GLSL de los uniformes de una lista de parámetros */
export function declarar(params: Param[] | undefined): string {
  return (params ?? []).map((p) => `uniform ${p.color ? 'vec3' : p.vectores ? `vec${Object.values(p.vectores)[0].length}` : p.entero ? 'int' : 'float'} ${p.id};`).join('\n');
}

/** Color guardado (0xRRGGBB) a #rrggbb */
export const hexDe = (n: number) => `#${(n & 0xffffff).toString(16).padStart(6, '0')}`;

/** Pone el valor de un parámetro en rel: con claves cambia o añade la del cabezal, sin claves cambia el valor fijo.
 *  Si el valor es el de por defecto y no hay claves, se quita (el proyecto queda como estaba) */
export function ponerParam(v: ValoresParam | undefined, p: Param, rel: number, x: number): ValoresParam | undefined {
  const o: ValoresParam = { ...(v ?? {}) };
  const cl = o[p.id];
  if (cl && cl.length > 1) {
    const i = cl.findIndex((k) => k[0] === rel), n = cl.map((k) => [...k] as Clave);
    if (i >= 0) n[i][1] = x; else n.push([rel, x]);
    o[p.id] = n.sort((a, b) => a[0] - b[0]);
  } else if (Math.abs(x - p.defecto) < 1e-9) delete o[p.id];
  else o[p.id] = [[0, x]];
  return Object.keys(o).length ? o : undefined;
}

/** Las claves de los parámetros de la mitad derecha de un clip cortado en d: empiezan donde se cortó */
export function cortarValores(v: ValoresParam | undefined, d: number): ValoresParam | undefined {
  if (!v) return v;
  const o: ValoresParam = {};
  for (const [k, cl] of Object.entries(v)) {
    o[k] = cl.length < 2 ? cl : [[0, valor(cl, d, cl[0][1])] as Clave, ...cl.filter((x) => x[0] > d).map((x) => [x[0] - d, ...x.slice(1)] as Clave)];
  }
  return o;
}
