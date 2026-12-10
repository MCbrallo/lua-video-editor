// Lua · corrección de color de un clip. Básico, HSL por gama, curvas, ruedas y LUT en un solo
// sombreador, con la forma de los efectos (motor/efectos.ts), que pintar() pone después de la entrada de color de la
// cámara (S-Log3, motor/color.ts) y antes de los efectos del clip. Así sale igual en la vista previa y en el MP4.
// Los ajustes que se animan (básico, HSL, ruedas, intensidad del LUT) son parámetros con claves de
// motor/efectosParams.ts. Las curvas y el LUT elegido llevan sus propias claves (cabos): las curvas van de una
// clave a otra punto a punto, y el LUT cambia en cada clave con un fundido.
// La capa de ajuste es un clip sin medio en una pista de vídeo: copia lo que ya está pintado debajo y lo pasa por su
// color y sus efectos durante su tramo, con su opacidad y moviéndose con los efectos que mueven.
// La corrección puede ir limitada a una zona: sus propias máscaras (las de motor/mascaras.ts), y fuera se queda el color
// de antes.
import { CABECERA_EF } from './efectos';
import { cortarValores, valoresEn, type Param } from './efectosParams';
import type { Pintor } from './pintor';
import type { Clave, Curva, ValoresParam } from './tipos';
import { ease, valor } from './curvas';
import { GLSL_ALFA_MASCARAS, completarZonas, cortarCapa, type Mascara } from './mascaras';
import type { Movimiento2D } from './efectos';

export type Canal = 'm' | 'r' | 'g' | 'b';
export type Punto = [number, number];

/** Lo que se guarda en el clip. Todo opcional: lo que no está vale lo neutro */
export interface Correccion {
  /** básico, HSL, ruedas e intensidad del LUT, con claves desde el principio del clip */
  p?: ValoresParam;
  /** puntos de cada curva (x, y de 0 a 1), ordenados por x. Sin curva, la recta */
  curvas?: Partial<Record<Canal, Punto[]>>;
  /** `lua:<id>` para los nuestros, o la ruta del .cube */
  lut?: { id: string; nombre: string };
  /** cabos: claves de las curvas, las cuatro a la vez. Con alguna, mandan ellas sobre `curvas` */
  curvasClaves?: ClaveCurvas[];
  /** cabos: claves del LUT. Desde cada una se ve su LUT (null, ninguno), con un fundido desde el de antes */
  lutClaves?: { f: number; lut: { id: string; nombre: string } | null }[];
  /** cabos: lo que dura ese fundido, en segundos (0,5 si no está) */
  lutFundido?: number;
  /** cabos: la zona donde actúa la corrección. Sin ella, todo el clip */
  zona?: Mascara[];
}
export type Curvas = Partial<Record<Canal, Punto[]>>;
export interface ClaveCurvas { f: number; curvas: Curvas; c?: Curva }

/** Una capa de ajuste ya compilada (motor/tipos.ts la lleva en Secuencia.ajustes) */
export interface ClipAjuste { id: string; en: number; dur: number; z?: number; correccion?: Correccion; efectos?: { tipo: string; intensidad: number; p?: ValoresParam }[]; opacidad?: Clave[] }

// ---- Parámetros --------------------------------------------------------------------------------------------------

const desl = (id: string, nombre: string, explica: string, grupo?: string): Param =>
  ({ id, nombre, defecto: 0, min: -1, max: 1, paso: 0.01, escala: 100, explica, ...(grupo ? { grupo } : {}) });

export const P_BASICO: Param[] = [
  desl('exposicion', 'Exposición', 'Toda la imagen más clara o más oscura, como abrir o cerrar el diafragma', 'Luz'),
  desl('contraste', 'Contraste', 'Separa las zonas claras de las oscuras', 'Luz'),
  desl('luces', 'Luces', 'Solo lo más claro. Bajarlo recupera un cielo o una ventana', 'Luz'),
  desl('sombras', 'Sombras', 'Solo lo oscuro. Subirlo abre las caras a contraluz', 'Luz'),
  desl('blancos', 'Blancos', 'Dónde empieza el blanco puro', 'Luz'),
  desl('negros', 'Negros', 'Dónde empieza el negro puro. Subirlo los levanta y da un aire de película', 'Luz'),
  // temperatura y tinte llegan a ±2: con ±1 (ganancia del 22 %) no se corregía una luz de tungsteno
  { ...desl('temperatura', 'Temperatura', 'Más frío (azul) o más cálido (naranja)', 'Color'), min: -2, max: 2 },
  { ...desl('tinte', 'Tinte', 'Hacia el verde o hacia el magenta', 'Color'), min: -2, max: 2 },
  desl('saturacion', 'Saturación', 'Todos los colores más vivos o más apagados', 'Color'),
  desl('vibrancia', 'Intensidad', 'Aviva los colores apagados y apenas toca los que ya son vivos ni la piel', 'Color'),
];

/** Las ocho gamas del HSL, con el centro de su tono en grados */
export const GAMAS: [string, string, number][] = [
  ['rojo', 'Rojos', 0], ['naranja', 'Naranjas', 30], ['amarillo', 'Amarillos', 60], ['verde', 'Verdes', 120],
  ['aguamarina', 'Aguamarinas', 180], ['azul', 'Azules', 240], ['morado', 'Morados', 270], ['magenta', 'Magentas', 300],
];
export const P_HSL: Param[] = [
  ...GAMAS.flatMap(([g, n]) => [
    { ...desl(`h_${g}`, 'Tono', `Gira el tono de los ${n.toLowerCase()} hacia sus vecinos`), grupo: g },
    { ...desl(`s_${g}`, 'Saturación', `Los ${n.toLowerCase()} más vivos o más apagados`), grupo: g },
    { ...desl(`l_${g}`, 'Luminancia', `Los ${n.toLowerCase()} más claros o más oscuros`), grupo: g },
  ]),
  { id: 'hsl_suave', nombre: 'Suavidad', defecto: 0.5, min: 0, max: 1, paso: 0.01, escala: 100, unidad: '%', explica: 'Cuánto se mezcla cada gama con las de al lado. Más suave evita cortes en los degradados' },
];

/** Las cuatro ruedas: color (x, y dentro del círculo) y luminancia */
export const RUEDAS: [string, string, string][] = [
  ['lift', 'Sombras', 'Lo oscuro de la imagen'], ['gamma', 'Medios', 'Los tonos medios, la piel'],
  ['gain', 'Luces', 'Lo claro de la imagen'], ['offset', 'Global', 'Todo por igual'],
];
export const P_RUEDAS: Param[] = RUEDAS.flatMap(([r, n]) => [
  { ...desl(`${r}_x`, `${n}, color`, ''), interno: true }, { ...desl(`${r}_y`, `${n}, color`, ''), interno: true },
  desl(`${r}_l`, n, `Más claro o más oscuro en ${n.toLowerCase()}`),
]);

export const P_LUT: Param[] = [
  { id: 'lut_i', nombre: 'Intensidad', defecto: 1, min: 0, max: 1, paso: 0.01, escala: 100, unidad: '%', explica: 'Cuánto se aplica el LUT' },
  { id: 'lut_pos', nombre: 'Dónde va', defecto: 0, opciones: [[0, 'Al final, como look'], [1, 'Al principio, para pasar de log']],
    explica: 'Un LUT de look va al final. Uno que pasa de log a Rec. 709 va antes de la corrección' },
];

export const PARAMS_COLOR: Param[] = [...P_BASICO, ...P_HSL, ...P_RUEDAS, ...P_LUT];
const IDS_BASICO = new Set(P_BASICO.map((p) => p.id));
const IDS_HSL = new Set(P_HSL.filter((p) => p.id !== 'hsl_suave').map((p) => p.id));
const IDS_RUEDAS = new Set(P_RUEDAS.map((p) => p.id));

// ---- Curvas ------------------------------------------------------------------------------------------------------

export const MAX_PUNTOS = 8;
export const RECTA: Punto[] = [[0, 0], [1, 1]];

/** Una curva es la recta si solo tiene sus dos puntos en las esquinas */
export const esRecta = (c?: Punto[]) => !c || c.length < 2 || (c.length === 2 && c[0][0] === 0 && c[0][1] === 0 && c[1][0] === 1 && c[1][1] === 1);

/** Pendientes de la cúbica monótona de Fritsch y Carlson: pasa por todos los puntos y nunca se pasa de largo (una
 *  curva de color que oscila hace bandas) */
export function pendientes(pt: Punto[]): number[] {
  const n = pt.length;
  if (n < 2) return pt.map(() => 0);
  const d = pt.slice(0, -1).map((p, i) => (pt[i + 1][1] - p[1]) / Math.max(1e-6, pt[i + 1][0] - p[0]));
  const m = pt.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2));
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b;
    if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return m;
}

/** El valor de la curva en x (la misma cuenta que el sombreador, para dibujarla en el panel) */
export function enCurva(pt: Punto[], x: number): number {
  if (pt.length < 2) return x;
  const m = pendientes(pt);
  if (x <= pt[0][0]) return pt[0][1];
  for (let i = 0; i < pt.length - 1; i++) {
    if (x > pt[i + 1][0]) continue;
    const h = pt[i + 1][0] - pt[i][0], t = (x - pt[i][0]) / Math.max(h, 1e-6), t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * pt[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * pt[i + 1][1] + (t3 - t2) * h * m[i + 1];
  }
  return pt[pt.length - 1][1];
}

/** Una curva entre a y b (u de 0 a 1). Con los mismos puntos, cada punto va del suyo al suyo. Si no, se toman las x de
 *  las dos (como mucho MAX_PUNTOS, repartidas) y la y va de una curva a la otra en cada una */
function mezclaCurva(a: Punto[] | undefined, b: Punto[] | undefined, u: number): Punto[] {
  const A = a && a.length >= 2 ? a : RECTA, B = b && b.length >= 2 ? b : RECTA;
  if (A.length === B.length) return A.map((p, i) => [p[0] + (B[i][0] - p[0]) * u, p[1] + (B[i][1] - p[1]) * u]);
  let xs = [...new Set([...A, ...B].map((p) => p[0]))].sort((x, y) => x - y);
  if (xs.length > MAX_PUNTOS) xs = Array.from({ length: MAX_PUNTOS }, (_, i) => xs[Math.round((i * (xs.length - 1)) / (MAX_PUNTOS - 1))]);
  return xs.map((x) => [x, enCurva(A, x) + (enCurva(B, x) - enCurva(A, x)) * u]);
}
/** Las curvas en rel: las fijas, o las de sus claves */
export function curvasEn(c: Correccion | undefined, rel: number): Curvas {
  const k = c?.curvasClaves;
  if (!k?.length) return c?.curvas ?? {};
  if (k.length === 1 || rel <= k[0].f) return k[0].curvas;
  for (let i = 0; i < k.length - 1; i++) {
    const a = k[i], b = k[i + 1];
    if (rel > b.f) continue;
    const u = ease(b.c, (rel - a.f) / Math.max(1e-9, b.f - a.f)), o: Curvas = {};
    for (const ch of ['m', 'r', 'g', 'b'] as Canal[]) if (!esRecta(a.curvas[ch]) || !esRecta(b.curvas[ch])) o[ch] = mezclaCurva(a.curvas[ch], b.curvas[ch], u);
    return o;
  }
  return k[k.length - 1].curvas;
}
/** Cambia una curva en rel: sin claves, la fija; con claves, la del cabezal (la pone si no hay) */
export function ponerCurva(c: Correccion, rel: number, canal: Canal, pt: Punto[]) {
  if (!c.curvasClaves?.length) { c.curvas = { ...(c.curvas ?? {}), [canal]: pt }; return; }
  const ks = c.curvasClaves.map((k) => ({ ...k, curvas: { ...k.curvas } }));
  let k = ks.find((x) => x.f === rel);
  if (!k) { k = { f: rel, curvas: structuredClone(curvasEn(c, rel)) }; ks.push(k); ks.sort((a, b) => a.f - b.f); }
  k.curvas[canal] = pt;
  c.curvasClaves = ks;
}
/** Pone o quita la clave de las curvas en rel */
export function alternarCurvas(c: Correccion, rel: number) {
  const ks = c.curvasClaves ?? [];
  if (ks.some((k) => k.f === rel)) {
    const quedan = ks.filter((k) => k.f !== rel);
    // lo que se veía se queda como fijo
    if (!quedan.length) { c.curvas = structuredClone(curvasEn(c, rel)); delete c.curvasClaves; } else c.curvasClaves = quedan;
  } else c.curvasClaves = [...ks, { f: rel, curvas: structuredClone(curvasEn(c, rel)) }].sort((a, b) => a.f - b.f);
}

/** El LUT que se ve en rel (sin el fundido): el de la última clave pasada, o el fijo */
export function lutEn(c: Correccion | undefined, rel: number): { id: string; nombre: string } | null {
  const k = c?.lutClaves;
  if (!k?.length) return c?.lut ?? null;
  let x = k[0].lut;
  for (const y of k) if (y.f <= rel) x = y.lut;
  return x;
}
/** Los dos LUT que se mezclan en rel y cuánto del segundo: [antes, ahora, u]. Sin claves, solo el fijo */
function lutsEn(c: Correccion, rel: number, fps: number): [string | null, string | null, number] {
  const k = c.lutClaves;
  if (!k?.length) return [c.lut?.id ?? null, null, 0];
  let i = 0;
  for (let j = 0; j < k.length; j++) if (k[j].f <= rel) i = j;
  const ahora = k[i].lut?.id ?? null, antes = i > 0 ? k[i - 1].lut?.id ?? null : ahora;
  const dur = Math.max(1, (c.lutFundido ?? 0.5) * fps), u = (rel - k[i].f) / dur;
  if (i === 0 || antes === ahora || u >= 1 || rel < k[i].f) return [ahora, null, 0];
  return [antes, ahora, u * u * (3 - 2 * u)];
}
/** Pone el LUT en rel: sin claves, el fijo; con claves, el de la clave del cabezal (la pone si no hay) */
export function ponerLut(c: Correccion, rel: number, lut: { id: string; nombre: string } | null) {
  if (!c.lutClaves?.length) { if (lut) c.lut = lut; else delete c.lut; return; }
  const ks = c.lutClaves.filter((k) => k.f !== rel);
  c.lutClaves = [...ks, { f: rel, lut }].sort((a, b) => a.f - b.f);
  sincronizarLut(c);
}
/** Pone o quita la clave del LUT en rel */
export function alternarLut(c: Correccion, rel: number) {
  const ks = c.lutClaves ?? [];
  if (ks.some((k) => k.f === rel)) {
    const quedan = ks.filter((k) => k.f !== rel);
    if (!quedan.length) { const l = lutEn(c, rel); if (l) c.lut = l; else delete c.lut; delete c.lutClaves; } else c.lutClaves = quedan;
  } else c.lutClaves = [...ks, { f: rel, lut: lutEn(c, rel) }].sort((a, b) => a.f - b.f);
  sincronizarLut(c);
}
// con claves, `lut` es el primero que tenga alguna, así lo que mira si hay LUT (la intensidad, el inspector) sigue igual
function sincronizarLut(c: Correccion) {
  if (!c.lutClaves?.length) return;
  const l = c.lutClaves.find((k) => k.lut)?.lut;
  if (l) c.lut = l; else delete c.lut;
}

/** Al cortar un clip, la mitad derecha lleva sus claves de color corridas (las de los parámetros, curvas, LUT y zona) */
export function cortarCorreccion(c: Correccion | undefined, d: number): Correccion | undefined {
  if (!c) return c;
  const o: Correccion = { ...c };
  if (c.p) o.p = cortarValores(c.p, d);
  if (c.curvasClaves?.length) o.curvasClaves = [{ f: 0, curvas: structuredClone(curvasEn(c, d)) }, ...c.curvasClaves.filter((k) => k.f > d).map((k) => ({ ...k, f: k.f - d }))];
  if (c.lutClaves?.length) o.lutClaves = [{ f: 0, lut: lutEn(c, d) }, ...c.lutClaves.filter((k) => k.f > d).map((k) => ({ ...k, f: k.f - d }))];
  if (c.zona) { const x = { mascaras: c.zona }; cortarCapa(x, d); o.zona = x.mascaras; }
  return o;
}

function uniformesCurva(k: Canal, pt: Punto[], u: Record<string, number | number[]>) {
  const m = pendientes(pt), x = pt.map((p) => p[0]), y = pt.map((p) => p[1]);
  const v4 = (a: number[], i: number) => [0, 1, 2, 3].map((j) => a[i * 4 + j] ?? 0);
  u[`cx_${k}0`] = v4(x, 0); u[`cx_${k}1`] = v4(x, 1); u[`cy_${k}0`] = v4(y, 0); u[`cy_${k}1`] = v4(y, 1);
  u[`cm_${k}0`] = v4(m, 0); u[`cm_${k}1`] = v4(m, 1); u[`cn_${k}`] = pt.length;
}

// ---- Ruedas ------------------------------------------------------------------------------------------------------

/** El color que añade una rueda desde su punto (x a la derecha, y hacia arriba): el plano Cb y Cr de Rec. 709, el del
 *  vectorscopio, así el rojo queda arriba a la izquierda como en los monitores. No cambia la luminancia */
export const deRueda = (x: number, y: number): [number, number, number] => [1.5748 * y, -0.1873 * x - 0.4681 * y, 1.8556 * x];
/** Cuánto mueve cada rueda: [color, luminancia] */
const FUERZA: Record<string, [number, number]> = { lift: [0.12, 0.12], gamma: [0.3, 0.5], gain: [0.25, 0.5], offset: [0.08, 0.12] };

// ---- LUT ---------------------------------------------------------------------------------------------------------

export interface DatosLut { n: number; datos: Float32Array; min: [number, number, number]; max: [number, number, number] }

/** Lee un .cube (Adobe y Resolve): 3D o 1D, con su dominio. El 1D se pasa a 3D para ir por el mismo camino */
export function leerCube(texto: string): DatosLut {
  let n3 = 0, n1 = 0;
  let min: [number, number, number] = [0, 0, 0], max: [number, number, number] = [1, 1, 1];
  const v: number[] = [];
  for (const linea of texto.split(/\r?\n/)) {
    const l = linea.trim();
    if (!l || l[0] === '#') continue;
    const p = l.split(/\s+/);
    const k = p[0].toUpperCase();
    if (k === 'LUT_3D_SIZE') n3 = parseInt(p[1]);
    else if (k === 'LUT_1D_SIZE') n1 = parseInt(p[1]);
    else if (k === 'DOMAIN_MIN') min = [+p[1], +p[2], +p[3]];
    else if (k === 'DOMAIN_MAX') max = [+p[1], +p[2], +p[3]];
    else if (k === 'LUT_3D_INPUT_RANGE' || k === 'LUT_1D_INPUT_RANGE') { min = [+p[1], +p[1], +p[1]]; max = [+p[2], +p[2], +p[2]]; }
    else if (/^[-+.\deE]/.test(p[0]) && p.length >= 3) v.push(+p[0], +p[1], +p[2]);
  }
  if (n3 >= 2 && v.length >= n3 ** 3 * 3) return { n: n3, datos: new Float32Array(v.slice(0, n3 ** 3 * 3)), min, max };
  if (n1 >= 2 && v.length >= n1 * 3) {
    const n = 33, d = new Float32Array(n ** 3 * 3);
    const c1 = (x: number, ch: number) => { const t = x * (n1 - 1), i = Math.min(n1 - 2, Math.floor(t)), f = t - i; return v[i * 3 + ch] * (1 - f) + v[(i + 1) * 3 + ch] * f; };
    for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
      const o = ((b * n + g) * n + r) * 3; d[o] = c1(r / (n - 1), 0); d[o + 1] = c1(g / (n - 1), 1); d[o + 2] = c1(b / (n - 1), 2);
    }
    return { n, datos: d, min, max };
  }
  throw new Error('Este archivo no parece un LUT .cube');
}

// Los LUTs de Lua: sobrios, para dar un aire, no para disfrazar la imagen. Se generan aquí con una cuenta propia
// (balance en lineal, tono partido, curva en S, negros y blancos, saturación) y van por el mismo camino que un .cube.
interface Look { exp?: number; temp?: number; tinte?: number; contraste?: number; sat?: number; alzar?: number; bajar?: number; sombras?: [number, number, number]; luces?: [number, number, number]; bn?: boolean }
const LOOKS: [string, string, string, Look][] = [
  ['neutro_calido', 'Neutro cálido', 'Un punto más cálido y algo de cuerpo. Para casi todo', { temp: 0.1, contraste: 1.08, sat: 1.02 }],
  ['neutro_frio', 'Neutro frío', 'Un punto más frío y algo de cuerpo', { temp: -0.1, contraste: 1.08 }],
  ['dia_frio', 'Día frío', 'Mañana limpia, luces algo frías', { temp: -0.18, tinte: -0.02, contraste: 1.1, sat: 0.96, luces: [-0.01, 0, 0.015] }],
  ['tarde', 'Tarde dorada', 'Luz de última hora, cálida y suave', { temp: 0.22, contraste: 1.05, sat: 1.04, luces: [0.025, 0.012, -0.02], sombras: [0.008, 0.002, -0.006] }],
  ['interior', 'Interior', 'Quita el naranja de la bombilla y da contraste', { temp: -0.16, contraste: 1.1, sat: 0.95, alzar: 0.01 }],
  ['noche', 'Noche', 'Más oscuro, frío y apagado', { exp: -0.3, temp: -0.28, contraste: 1.15, sat: 0.8, sombras: [-0.008, 0, 0.018] }],
  ['pelicula_suave', 'Película suave', 'Negros levantados, luces que caen despacio y algo menos de color', { contraste: 1.05, sat: 0.9, alzar: 0.04, bajar: 0.03, sombras: [-0.004, 0.004, 0.014], luces: [0.018, 0.008, -0.01] }],
  ['documental', 'Documental', 'Natural, con un poco más de contraste y color', { temp: 0.03, contraste: 1.12, sat: 1.05 }],
  ['luz_suave', 'Luz suave', 'Más claro y con menos contraste, aire limpio', { exp: 0.12, temp: 0.04, contraste: 0.88, sat: 0.93, alzar: 0.025 }],
  ['cielo_gris', 'Cielo gris', 'Para días nublados: calienta la piel y da algo de vida', { temp: 0.14, contraste: 1.14, sat: 1.07, luces: [0.01, 0.005, -0.008] }],
  // Tonos de película (sin grano ni halación, que van en los efectos de look)
  ['pelicula_calida', 'Película cálida', 'Sombras algo verdes y luces doradas, como un negativo de 35 mm', { temp: 0.12, contraste: 1.1, sat: 0.95, alzar: 0.03, sombras: [-0.006, 0.004, 0.012], luces: [0.025, 0.012, -0.01] }],
  ['pelicula_fria', 'Película fría', 'Verdes de película y piel limpia, algo apagada', { temp: -0.05, tinte: -0.04, contraste: 1.06, sat: 0.92, sombras: [-0.004, 0.008, 0.01], luces: [0.006, 0.012, 0] }],
  ['naranja_azul', 'Naranja y azul', 'Sombras azules y piel cálida, el tono del cine de ahora', { temp: 0.04, contraste: 1.15, sat: 1.02, sombras: [-0.01, 0.002, 0.02], luces: [0.03, 0.012, -0.02] }],
  ['sin_blanqueo', 'Sin blanqueo', 'Mucho contraste y poco color', { contraste: 1.25, sat: 0.55, alzar: 0.01 }],
  ['instantanea', 'Instantánea', 'Clara, cálida y desvaída, como una foto instantánea', { exp: 0.05, temp: 0.08, contraste: 0.92, sat: 0.85, alzar: 0.06, bajar: 0.05, luces: [0.01, 0.012, -0.005] }],
  ['bn_suave', 'Blanco y negro suave', 'Gris con negros levantados', { bn: true, contraste: 1.02, alzar: 0.03 }],
  ['bn_contraste', 'Blanco y negro contrastado', 'Gris con negros profundos', { bn: true, contraste: 1.3 }],
];
export const LUTS_LUA = LOOKS.map(([id, nombre, explica]) => ({ id: `lua:${id}`, nombre, explica }));

const aLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const aSrgb = (c: number) => { c = Math.max(0, c); return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055; };
const LW = [0.2126, 0.7152, 0.0722];
const ese = (x: number, g: number, p = 0.45) => (x < p ? p * (Math.max(0, x) / p) ** g : 1 - (1 - p) * (Math.max(0, 1 - x) / (1 - p)) ** g);

function generar(L: Look, n = 33): DatosLut {
  const d = new Float32Array(n ** 3 * 3);
  const t = L.temp ?? 0, ti = L.tinte ?? 0;
  const ga = [1 + 0.22 * t, 1 - 0.18 * ti, 1 - 0.22 * t], gy = ga[0] * LW[0] + ga[1] * LW[1] + ga[2] * LW[2];
  const k = 2 ** (L.exp ?? 0);
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    let c = [r, g, b].map((x, i) => aSrgb(aLin(x / (n - 1)) * k * ga[i] / gy));
    const y0 = c[0] * LW[0] + c[1] * LW[1] + c[2] * LW[2];
    // tono partido: un poco de color en lo oscuro y en lo claro
    if (L.sombras) c = c.map((x, i) => x + L.sombras![i] * (1 - y0) ** 2 * 2);
    if (L.luces) c = c.map((x, i) => x + L.luces![i] * y0 * y0 * 2);
    if (L.contraste && L.contraste !== 1) c = c.map((x) => ese(Math.min(1, Math.max(0, x)), L.contraste!));
    const y = c[0] * LW[0] + c[1] * LW[1] + c[2] * LW[2];
    if (L.bn) c = [y, y, y];
    else if (L.sat !== undefined) c = c.map((x) => y + (x - y) * L.sat!);
    const al = L.alzar ?? 0, ba = L.bajar ?? 0;
    const o = ((b * n + g) * n + r) * 3;
    for (let i = 0; i < 3; i++) d[o + i] = Math.min(1, Math.max(0, al + c[i] * (1 - al - ba)));
  }
  return { n, datos: d, min: [0, 0, 0], max: [1, 1, 1] };
}

// Los datos de cada LUT, por id (una vez por sesión) y sus texturas 3D, por contexto de WebGL (la vista previa, la
// calidad completa y la exportación tienen cada una el suyo)
const datosLut = new Map<string, DatosLut | 'error'>();
const cargando = new Map<string, Promise<void>>();
const texturas = new WeakMap<WebGL2RenderingContext, Map<string, WebGLTexture>>();
/** Qué falló al cargar un LUT, para decirlo en el inspector */
export const errorLut = new Map<string, string>();

/** El texto de un .cube del disco. Lo pone el editor (editor/ColorLut.ts) para no atar el motor al servidor */
let leerArchivo: ((ruta: string) => Promise<string>) | null = null;
export function lectorLuts(f: (ruta: string) => Promise<string>) { leerArchivo = f; }

function cargarLut(id: string): Promise<void> | null {
  if (datosLut.has(id)) return null;
  if (id.startsWith('lua:')) {
    const L = LOOKS.find((x) => `lua:${x[0]}` === id);
    datosLut.set(id, L ? generar(L[3]) : 'error');
    return null;
  }
  let pr = cargando.get(id);
  if (!pr) {
    pr = (leerArchivo ? leerArchivo(id) : Promise.reject(new Error('Sin lector de LUTs')))
      .then((t) => { datosLut.set(id, leerCube(t)); errorLut.delete(id); })
      .catch((e) => { datosLut.set(id, 'error'); errorLut.set(id, e instanceof Error ? e.message : String(e)); })
      .finally(() => cargando.delete(id));
    cargando.set(id, pr);
  }
  return pr;
}
/** Vuelve a leer un LUT del disco (si se cambió o se arregló la ruta) */
export function olvidarLut(id: string) { datosLut.delete(id); errorLut.delete(id); }

/** Si algún LUT de la secuencia falta por cargar, la promesa que lo espera. pintar() la espera antes de pintar, así la
 *  exportación nunca saca un fotograma sin su LUT */
export function lutsPendientes(sec: { video: { correccion?: Correccion }[]; imagenes?: { correccion?: Correccion }[]; ajustes?: ClipAjuste[] }): Promise<unknown> | null {
  const ps: Promise<void>[] = [];
  for (const c of [...sec.video, ...(sec.imagenes ?? []), ...(sec.ajustes ?? [])]) {
    const ids = [c.correccion?.lut?.id, ...(c.correccion?.lutClaves ?? []).map((k) => k.lut?.id)];
    for (const id of new Set(ids)) if (id) { const p = cargarLut(id); if (p) ps.push(p); }
  }
  return ps.length ? Promise.all(ps) : null;
}

/** Liga la textura 3D del LUT en la unidad 5 (nadie más la usa) y devuelve su tamaño y dominio, o null si no está. El
 *  segundo LUT de un fundido va en la 6 */
const UNIDAD_LUT = 5, UNIDAD_LUT2 = 6;
function ligarLut(gl: WebGL2RenderingContext, id: string, unidad = UNIDAD_LUT): DatosLut | null {
  const d = datosLut.get(id);
  if (!d || d === 'error') return null;
  let m = texturas.get(gl); if (!m) { m = new Map(); texturas.set(gl, m); }
  let tex = m.get(id);
  gl.activeTexture(gl.TEXTURE0 + unidad);
  if (!tex) {
    tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D, tex);
    // 16 bits en coma flotante: se filtra en WebGL2 sin extensiones y no hace bandas como 8 bits
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, d.n, d.n, d.n, 0, gl.RGB, gl.FLOAT, d.datos);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
    m.set(id, tex);
  } else gl.bindTexture(gl.TEXTURE_3D, tex);
  gl.activeTexture(gl.TEXTURE0);
  return d;
}

// ---- Sombreador --------------------------------------------------------------------------------------------------

const GLSL_BASICO = `
uniform float exposicion, contraste, luces, sombras, blancos, negros, temperatura, tinte, saturacion, vibrancia;
vec3 m_ese(vec3 x, float g) { float p = 0.45;
  vec3 a = p * pow(clamp(x / p, 0.0, 1.0), vec3(g)), b = 1.0 - (1.0 - p) * pow(clamp((1.0 - x) / (1.0 - p), 0.0, 1.0), vec3(g));
  return mix(a, b, step(p, x)); }
vec3 m_basico(vec3 c) {
  // exposición y balance de blancos en luz lineal, que es donde actúan la luz y el filtro
  vec3 l = aLin(clamp(c, 0.0, 1.0)) * exp2(exposicion * 2.0);
  vec3 g = vec3(1.0 + 0.22 * temperatura, 1.0 - 0.18 * tinte, 1.0 - 0.22 * temperatura);
  c = aSrgb(l * g / dot(g, vec3(0.2126, 0.7152, 0.0722)));
  float b = -0.08 * negros, w = 1.0 - 0.18 * blancos;
  c = (c - b) / (w - b);
  // luces y sombras sobre la luminancia, conservando el color
  float y = luma(clamp(c, 0.0, 1.0));
  float ws = 1.0 - smoothstep(0.0, 0.6, y), wh = smoothstep(0.35, 1.0, y);
  float dy = 0.3 * sombras * ws * ws + 0.3 * luces * wh * wh;
  c += dy * mix(vec3(1.0), c / max(y, 1e-3), clamp(y * 4.0, 0.0, 1.0));
  c = m_ese(clamp(c, 0.0, 1.0), exp(contraste * 0.85));
  float y2 = luma(c), sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  // la intensidad pesa menos en lo que ya está saturado
  c = y2 + (c - y2) * (1.0 + saturacion) * (1.0 + vibrancia * (1.0 - sat) * (1.0 - sat));
  return clamp(c, 0.0, 1.0);
}`;

const GLSL_RUEDAS = `
uniform vec3 r_lift, r_gamma, r_gain, r_offset;
vec3 m_ruedas(vec3 c) {
  c += r_offset;
  c += r_lift * (1.0 - c);
  c *= 1.0 + r_gain;
  c = pow(max(c, 0.0), 1.0 / max(1.0 + r_gamma, vec3(0.05)));
  return clamp(c, 0.0, 1.0);
}`;

const glslCurva = (k: Canal) => `uniform vec4 cx_${k}0, cx_${k}1, cy_${k}0, cy_${k}1, cm_${k}0, cm_${k}1; uniform float cn_${k};`;
const GLSL_CURVA = `
float m_curva(float x, vec4 x0, vec4 x1, vec4 y0, vec4 y1, vec4 m0, vec4 m1, float n) {
  float X[8] = float[8](x0.x, x0.y, x0.z, x0.w, x1.x, x1.y, x1.z, x1.w);
  float Y[8] = float[8](y0.x, y0.y, y0.z, y0.w, y1.x, y1.y, y1.z, y1.w);
  float M[8] = float[8](m0.x, m0.y, m0.z, m0.w, m1.x, m1.y, m1.z, m1.w);
  int N = int(n);
  if (x <= X[0]) return Y[0];
  for (int i = 0; i < 7; i++) {
    if (i >= N - 1) break;
    if (x <= X[i + 1]) {
      float h = X[i + 1] - X[i], t = (x - X[i]) / max(h, 1e-6), t2 = t * t, t3 = t2 * t;
      return (2.0 * t3 - 3.0 * t2 + 1.0) * Y[i] + (t3 - 2.0 * t2 + t) * h * M[i] + (-2.0 * t3 + 3.0 * t2) * Y[i + 1] + (t3 - t2) * h * M[i + 1];
    }
  }
  return Y[N - 1];
}`;
const usarCurva = (k: Canal, x: string) => `m_curva(${x}, cx_${k}0, cx_${k}1, cy_${k}0, cy_${k}1, cm_${k}0, cm_${k}1, cn_${k})`;

const GLSL_HSL = `
uniform vec4 hh0, hh1, hs0, hs1, hl0, hl1; uniform float hsl_suave;
vec3 m_hsl(vec3 c) {
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), cr = mx - mn;
  if (cr < 1e-4) return c;
  float h = (mx == c.r ? mod((c.g - c.b) / cr, 6.0) : mx == c.g ? (c.b - c.r) / cr + 2.0 : (c.r - c.g) / cr + 4.0) * 60.0;
  float C[8] = float[8](${GAMAS.map((g) => `${g[2]}.0`).join(', ')});
  float H[8] = float[8](hh0.x, hh0.y, hh0.z, hh0.w, hh1.x, hh1.y, hh1.z, hh1.w);
  float S[8] = float[8](hs0.x, hs0.y, hs0.z, hs0.w, hs1.x, hs1.y, hs1.z, hs1.w);
  float L[8] = float[8](hl0.x, hl0.y, hl0.z, hl0.w, hl1.x, hl1.y, hl1.z, hl1.w);
  float dh = 0.0, ds = 0.0, dl = 0.0, k = 0.5 + hsl_suave;
  // cada gama pesa del todo en su centro y cae con un coseno hasta el centro de la vecina: con la suavidad del medio
  // los pesos suman uno y el paso de una gama a otra es continuo
  for (int i = 0; i < 8; i++) {
    float wl = mod(C[i] - C[(i + 7) % 8] + 360.0, 360.0), wr = mod(C[(i + 1) % 8] - C[i] + 360.0, 360.0);
    float d = mod(h - C[i] + 540.0, 360.0) - 180.0;
    float t = abs(d) / ((d >= 0.0 ? wr : wl) * k);
    float w = t < 1.0 ? 0.5 + 0.5 * cos(3.14159265 * t) : 0.0;
    dh += w * H[i]; ds += w * S[i]; dl += w * L[i];
  }
  // los grises no tienen gama: se protegen
  float pr = smoothstep(0.02, 0.15, cr);
  float l = (mx + mn) * 0.5, s = cr / max(1.0 - abs(2.0 * l - 1.0), 1e-4);
  h = mod(h + dh * 30.0 * pr, 360.0);
  s = clamp(s * (1.0 + ds * pr), 0.0, 1.0);
  l = clamp(l + dl * 0.2 * pr, 0.0, 1.0);
  vec3 q = mod(vec3(0.0, 8.0, 4.0) + h / 30.0, 12.0);
  return l - s * min(l, 1.0 - l) * clamp(min(q - 3.0, 9.0 - q), -1.0, 1.0);
}`;

// dos LUT para el fundido de uno a otro (lut_u, cuánto del segundo). Sin uno de los dos (de nada a un LUT), su lado es
// el color sin tocar
const GLSL_LUT = `
uniform highp sampler3D lut, lut2; uniform float lut_n, lut_i, lut2_n, lut_u, lut_hay, lut2_hay; uniform vec3 lut_min, lut_max, lut2_min, lut2_max;
vec3 m_cubo(highp sampler3D t, vec3 c, float n, vec3 a, vec3 b) {
  vec3 u = clamp((c - a) / (b - a), 0.0, 1.0);
  return clamp(texture(t, u * (n - 1.0) / n + 0.5 / n).rgb, 0.0, 1.0);
}
vec3 m_lut(vec3 c) {
  vec3 o1 = lut_hay > 0.5 ? m_cubo(lut, c, lut_n, lut_min, lut_max) : c;
  vec3 o2 = lut2_hay > 0.5 ? m_cubo(lut2, c, lut2_n, lut2_min, lut2_max) : c;
  return mix(c, mix(o1, o2, lut_u), lut_i);
}`;

interface Partes { b: boolean; w: boolean; h: boolean; c: Canal[]; l: 0 | 1 | 2; z?: boolean }   // l: sin LUT, al final, al principio. z: con zona
function fuente(x: Partes): string {
  const pasos: string[] = [];
  if (x.l === 2) pasos.push('c = m_lut(c);');
  if (x.b) pasos.push('c = m_basico(c);');
  if (x.w) pasos.push('c = m_ruedas(c);');
  if (x.c.includes('m')) pasos.push(`c = vec3(${usarCurva('m', 'c.r')}, ${usarCurva('m', 'c.g')}, ${usarCurva('m', 'c.b')});`);
  for (const k of ['r', 'g', 'b'] as const) if (x.c.includes(k)) pasos.push(`c.${k} = ${usarCurva(k, `c.${k}`)};`);
  if (x.h) pasos.push('c = m_hsl(c);');
  if (x.l === 1) pasos.push('c = m_lut(c);');
  return `${CABECERA_EF}
${x.b ? GLSL_BASICO : ''}${x.w ? GLSL_RUEDAS : ''}${x.c.length ? GLSL_CURVA + '\n' + x.c.map(glslCurva).join('\n') : ''}${x.h ? GLSL_HSL : ''}${x.l ? GLSL_LUT : ''}${x.z ? GLSL_ALFA_MASCARAS : ''}
vec4 efecto(vec2 uv) { vec4 c0 = leer(uv); vec3 c = clamp(recto(c0), 0.0, 1.0);${x.z ? ' vec3 c_antes = c;' : ''}
  ${pasos.join('\n  ')}
  ${x.z ? 'c = mix(c_antes, c, mn < 0.5 ? 1.0 : alfaMascaras(enCapaPx(uv)));' : ''}
  return pre(c, c0.a); }
void main() { lua_color = efecto(v_uv); }`;
}
const fuentes = new Map<string, string>();

/** Qué partes de la corrección hacen algo (lo que está a su valor neutro y sin claves no está guardado) */
export function partesDe(c: Correccion | undefined): Omit<Partes, 'l'> & { lut: boolean } {
  const k = Object.keys(c?.p ?? {});
  // con claves, la curva que esté tocada en alguna
  const todas = [c?.curvas ?? {}, ...(c?.curvasClaves ?? []).map((x) => x.curvas)];
  return { b: k.some((x) => IDS_BASICO.has(x)), w: k.some((x) => IDS_RUEDAS.has(x)), h: k.some((x) => IDS_HSL.has(x)),
    c: (['m', 'r', 'g', 'b'] as Canal[]).filter((x) => todas.some((t) => !esRecta(t[x]))), lut: !!c?.lut || !!c?.lutClaves?.some((x) => x.lut) };
}
export const hayCorreccion = (c: Correccion | undefined) => { const x = partesDe(c); return x.b || x.w || x.h || x.c.length > 0 || x.lut; };

/** Lo que pide pintar() para la corrección de un clip en rel, con la forma de los efectos de sombreador
 *  (pintor.conEfectos). Vacío si no hay nada que corregir. Si lleva LUT, deja ligada su textura: se llama justo antes
 *  de pintar ese clip */
export function listaColor(c: Correccion | undefined, rel: number, pintor: Pintor, fps = 30): { clave: string; fs: string; u: Record<string, number | number[]>; zona?: Mascara[] }[] {
  if (!c) return [];
  const x = partesDe(c);
  const v = valoresEn(PARAMS_COLOR, c.p, rel);
  // los dos LUT del fundido (o uno solo); sin datos todavía, ese lado va sin LUT
  const [ida, idb, lu] = x.lut && v.lut_i > 0 ? lutsEn(c, rel, fps) : [null, null, 0];
  const la = ida ? ligarLut(pintor.gl, ida) : null, lb = idb ? ligarLut(pintor.gl, idb, UNIDAD_LUT2) : null;
  const lut = la || lb;
  const zona = c.zona?.length ? c.zona : undefined;
  const P: Partes = { b: x.b, w: x.w, h: x.h, c: x.c, l: lut ? (v.lut_pos === 1 ? 2 : 1) : 0, z: !!zona };
  if (!P.b && !P.w && !P.h && !P.c.length && !P.l) return [];
  const u: Record<string, number | number[]> = { intensidad: 1 };
  if (P.b) for (const p of P_BASICO) u[p.id] = v[p.id];
  if (P.w) for (const [r] of RUEDAS) {
    const [fc, fl] = FUERZA[r], d = deRueda(v[`${r}_x`], v[`${r}_y`]), l = v[`${r}_l`];
    u[`r_${r}`] = d.map((y) => y * fc + l * fl);
  }
  if (P.h) {
    const par = (pre: string) => { const a = GAMAS.map(([g]) => v[`${pre}_${g}`]); return [a.slice(0, 4), a.slice(4)]; };
    [u.hh0, u.hh1] = par('h'); [u.hs0, u.hs1] = par('s'); [u.hl0, u.hl1] = par('l'); u.hsl_suave = v.hsl_suave;
  }
  const cv = curvasEn(c, rel);
  for (const k of P.c) uniformesCurva(k, (cv[k] && cv[k]!.length >= 2 ? cv[k]! : RECTA).slice(0, MAX_PUNTOS), u);
  if (lut) {
    // las dos unidades siempre, para que los dos muestreadores 3D no caigan en la unidad 0, que es 2D
    const a = la ?? lut, b = lb ?? lut;
    Object.assign(u, { lut: UNIDAD_LUT, lut2: UNIDAD_LUT2, lut_i: v.lut_i, lut_u: idb ? lu : 0, lut_hay: la ? 1 : 0, lut2_hay: lb ? 1 : 0,
      lut_n: a.n, lut_min: a.min, lut_max: a.max, lut2_n: b.n, lut2_min: b.min, lut2_max: b.max });
    if (!lb) ligarLut(pintor.gl, ida!, UNIDAD_LUT2);
    else if (!la) ligarLut(pintor.gl, idb!, UNIDAD_LUT);
  }
  const clave = `color_${P.b ? 'b' : ''}${P.w ? 'w' : ''}${P.h ? 'h' : ''}${P.c.join('')}${P.l}${P.z ? 'z' : ''}`;
  let fs = fuentes.get(clave); if (!fs) { fs = fuente(P); fuentes.set(clave, fs); }
  return [{ clave, fs, u, ...(zona ? { zona } : {}) }];
}

// ---- Capa de ajuste ----------------------------------------------------------------------------------------------

const copias = new WeakMap<WebGL2RenderingContext, { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number }>();
type Lista = { clave: string; fs: string; u: Record<string, number | number[]>; borrosa?: number; previo?: string }[];

/** Pasa lo ya pintado en el lienzo por una cadena de efectos: lo copia (blit) a una textura propia y lo vuelve a pintar
 *  por pintor.conEfectos, que escribe encima. Lo que sale es opaco, así que sustituye a lo de debajo */
function alLienzo(pintor: Pintor, lista: Lista, comun: Record<string, number | number[]>) {
  const gl = pintor.gl, W = pintor.ancho, H = pintor.alto;
  let k = copias.get(gl);
  if (!k || k.w !== W || k.h !== H) {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    k = { fb, tex, w: W, h: H }; copias.set(gl, k);
  }
  const kk = k;
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, kk.fb);
  gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  pintor.conEfectos(lista, comun, () => {
    const dest = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, kk.fb);
    gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dest);
  });
}

// cabos: las dos pasadas propias de la capa de ajuste. Mover lee lo copiado con la colocación inversa de los
// efectos que mueven (cámara en mano, zoom a una zona), como si fuera un clip que cubre el lienzo. Opacidad deja ver lo de
// debajo: la última pasada escribe encima de lo que había (premultiplicado), así que multiplicar por la opacidad mezcla
const FS_MOVER = `${CABECERA_EF}
uniform vec4 mov;
vec4 efecto(vec2 uv) { vec2 C = lienzo * 0.5, d = aPx(uv) - C - mov.xy; float c = cos(-mov.w), s = sin(-mov.w);
  return leer(dePx(C + vec2(c * d.x - s * d.y, s * d.x + c * d.y) / max(mov.z, 1e-4))); }
void main() { lua_color = efecto(v_uv); }`;
const FS_OPACIDAD = `${CABECERA_EF}
uniform float op;
void main() { lua_color = leer(v_uv) * op; }`;

/** Las capas de ajuste que hay en f, como capas de pintar() con su orden. efectos() es listaEfectos de pintar.ts y
 *  mover(), movimientoEfectos */
export function capasAjuste(sec: { ajustes?: ClipAjuste[]; fps: number }, f: number, pintor: Pintor, efectos: (e: ClipAjuste['efectos'], rel: number) => Lista,
  mover?: (e: ClipAjuste['efectos'], rel: number, fps: number, durF: number) => Movimiento2D): { z: number; pintar: () => void }[] {
  return (sec.ajustes ?? []).filter((a) => f >= a.en && f < a.en + a.dur).map((a) => ({ z: a.z ?? 0, pintar: () => {
    const rel = f - a.en, W = pintor.ancho, H = pintor.alto, capa = [W / 2, H / 2, W, H];
    const op = Math.max(0, Math.min(1, valor(a.opacidad, rel, 1)));
    if (op <= 0) return;
    const m = mover?.(a.efectos, rel, sec.fps, a.dur);
    const mueve = !!m && (Math.abs(m.dx) > 1e-5 || Math.abs(m.dy) > 1e-5 || Math.abs(m.k - 1) > 1e-5 || Math.abs(m.rot) > 1e-4);
    const lista: Lista = [
      ...(mueve ? [{ clave: 'ajuste_mover', fs: FS_MOVER, u: { mov: [m!.dx * W, m!.dy * H, m!.k, (m!.rot * Math.PI) / 180] } }] : []),
      ...completarZonas(listaColor(a.correccion, rel, pintor, sec.fps), rel, capa), ...efectos(a.efectos, rel),
      ...(op < 1 ? [{ clave: 'ajuste_op', fs: FS_OPACIDAD, u: { op } }] : []),
    ];
    if (lista.length) alLienzo(pintor, lista, { tiempo: rel / sec.fps, duracion: a.dur / sec.fps, capa, capa_giro: 0 });
  } }));
}
