// Lua · gestión de color de la cámara. El S-Log3 de la Sony A6700 se pasa a Rec. 709 dentro de pintar(), como un
// efecto más del clip, así sale igual en la vista previa y en el MP4. La transformación es nuestra, escrita con las
// fórmulas públicas de Sony (S-Log3 a lineal de escena y las primarias de S-Gamut3.Cine y S-Gamut3), sin LUT de nadie.
//
// Pasos: código de 10 bits (el navegador entrega el rango de vídeo ya estirado a 0..1, así que el código es
// r·876 + 64) a lineal de escena, primarias de la cámara a las de Rec. 709 (matrices calculadas con el blanco D65),
// un hombro suave para que las luces no se quemen de golpe y la curva de Rec. 709. El gris del 18 % queda en un 41 %.

import { CABECERA_EF } from './efectos';

export type EntradaColor = 'slog3cine' | 'slog3';

export const ENTRADAS: [EntradaColor | 'normal', string, string][] = [
  ['normal', 'Normal', 'El vídeo ya está en Rec. 709, como el del móvil'],
  ['slog3cine', 'S-Log3 y S-Gamut3.Cine', 'Lo normal en la Sony A6700 con S-Log3. Se pasa a Rec. 709'],
  ['slog3', 'S-Log3 y S-Gamut3', 'S-Log3 con la gama más ancha de Sony. Se pasa a Rec. 709'],
];

/** De las primarias de la cámara a las de Rec. 709, en lineal. Filas de R, G y B de salida (suman 1: el blanco no cambia) */
export const MATRIZ: Record<EntradaColor, number[]> = {
  slog3cine: [1.6269474, -0.5401385, -0.0868089, -0.1785155, 1.4179409, -0.2394254, -0.0444361, -0.19592, 1.2403561],
  slog3: [1.8779151, -0.7941688, -0.0837464, -0.176807, 1.3509996, -0.1741926, -0.0262011, -0.1484223, 1.1746234],
};

/** Donde empieza el hombro, en lineal de escena. Por debajo la imagen no se toca, por encima las luces se comprimen
 *  hacia el blanco sin cortar */
const HOMBRO = 0.5;

/** S-Log3 (0..1 ya en rango completo) a lineal de escena. Fórmula de Sony con el código de 10 bits */
export function slog3Lineal(x: number): number {
  const cv = x * 876 + 64;
  return cv >= 171.2102946929 ? Math.pow(10, (cv - 420) / 261.5) * 0.19 - 0.01 : ((cv - 95) * 0.01125) / (171.2102946929 - 95);
}
export function hombro(x: number): number {
  x = Math.max(0, x);
  return x <= HOMBRO ? x : HOMBRO + (1 - HOMBRO) * (1 - Math.exp(-(x - HOMBRO) / (1 - HOMBRO)));
}
/** Curva de Rec. 709 (BT.709, de lineal a señal) */
export function oetf709(x: number): number {
  return x < 0.018 ? 4.5 * x : 1.099 * Math.pow(x, 0.45) - 0.099;
}

/** La misma cuenta que el sombreador, para las pruebas y para quien la quiera fuera de la GPU */
export function aRec709(rgb: [number, number, number], e: EntradaColor, intensidad = 1): [number, number, number] {
  const l = rgb.map(slog3Lineal), m = MATRIZ[e];
  const o = [0, 1, 2].map((i) => oetf709(hombro(m[i * 3] * l[0] + m[i * 3 + 1] * l[1] + m[i * 3 + 2] * l[2])));
  return [0, 1, 2].map((i) => rgb[i] + (o[i] - rgb[i]) * intensidad) as [number, number, number];
}

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
const mat = (e: EntradaColor) => { const m = MATRIZ[e]; return `mat3(${[0, 3, 6, 1, 4, 7, 2, 5, 8].map((i) => f(m[i])).join(', ')})`; };

/** El sombreador, con la forma de los efectos (motor/efectos.ts): vec4 efecto(vec2 uv) y la intensidad */
export function glslEntrada(e: EntradaColor): string {
  return `
float m_slog3(float x) { float cv = x * 876.0 + 64.0; return cv >= 171.2102946929 ? pow(10.0, (cv - 420.0) / 261.5) * 0.19 - 0.01 : (cv - 95.0) * 0.01125 / (171.2102946929 - 95.0); }
float m_hombro(float x) { x = max(0.0, x); return x <= ${f(HOMBRO)} ? x : ${f(HOMBRO)} + ${f(1 - HOMBRO)} * (1.0 - exp(-(x - ${f(HOMBRO)}) / ${f(1 - HOMBRO)})); }
float m_709(float x) { return x < 0.018 ? 4.5 * x : 1.099 * pow(x, 0.45) - 0.099; }
vec4 efecto(vec2 uv) {
  vec4 c = leer(uv); vec3 r = recto(c);
  vec3 l = ${mat(e)} * vec3(m_slog3(r.r), m_slog3(r.g), m_slog3(r.b));
  vec3 o = vec3(m_709(m_hombro(l.r)), m_709(m_hombro(l.g)), m_709(m_hombro(l.b)));
  return pre(mix(r, o, intensidad), c.a);
}`;
}

/** Lo que pide pintar() para un clip con entrada de color, con la forma de los efectos de sombreador (pintor.conEfectos):
 *  va antes que sus efectos, que trabajan ya en Rec. 709 */
export function efectoEntrada(c: { color?: { entrada: EntradaColor; intensidad: number } }): { clave: string; fs: string; u: Record<string, number> }[] {
  if (!c.color || c.color.intensidad <= 0 || !MATRIZ[c.color.entrada]) return [];
  return [{ clave: `entrada_${c.color.entrada}`, fs: `${CABECERA_EF}\n${glslEntrada(c.color.entrada)}\nvoid main() { lua_color = efecto(v_uv); }`, u: { intensidad: c.color.intensidad } }];
}

/** La entrada de un medio: la que eligió el usuario o, si no eligió, la que dicen sus metadatos */
export function entradaDe(r: { medidas?: { gamma?: string; primarias?: string }; color?: { entrada?: EntradaColor | 'normal' } } | undefined): EntradaColor | null {
  if (!r) return null;
  const e = r.color?.entrada;
  if (e) return e === 'normal' ? null : e;
  if (r.medidas?.gamma === 's-log3') return r.medidas.primarias === 's-gamut3' ? 'slog3' : 'slog3cine';
  return null;
}
