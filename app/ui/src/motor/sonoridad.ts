// Lua · sonoridad del máster. La mezcla se mide con BS.1770-4 (ponderación K,
// bloques de 400 ms y doble puerta) y se lleva a −14 LUFS con una ganancia. Un limitador de pico real con anticipación
// deja el máster bajo el techo. El limitador, los compresores y los medidores son AudioWorklet hechos con las mismas
// funciones de dinamica.ts, y corren igual al reproducir y al exportar, así que lo que suena es lo que se exporta.
import { K48, analizarTramo, crearCompresor, crearLimitador, crearMedidor, crearPicoReal, type PresetDinamica } from './dinamica';

export const OBJETIVO_LUFS = -14;
/** El único techo del máster: el pico real del archivo entregado. Es lo que se enseña siempre */
export const TECHO_DBTP = -1.5;
/** El AAC sube el pico real (−3 dBFS de muestra acababa en −2,2 dBTP en el MP4). Medido con el
 *  AAC de ffmpeg a 192 kb/s sobre el limitador de pico real: entre 0,2 y 0,8 dB con mezclas normales, más solo con
 *  ruido muy limitado. El limitador trabaja 1 dB por debajo para que el MP4 quede en el techo y no encima */
export const MARGEN_AAC = 1;
export const TECHO_LIMITADOR = TECHO_DBTP - MARGEN_AAC;
/** @deprecated nombre viejo. El techo ya es de pico real: usar TECHO_DBTP */
export const TECHO_DBFS = TECHO_DBTP;
export const ANTICIPO = 240;                    // muestras a 48 kHz, 5 ms de anticipación
/** Lo que tarda en salir el audio del limitador, en muestras (anticipación más el detector de pico real) */
export const RETRASO_LIMITADOR = ANTICIPO + 5;

function filtrar(x: Float32Array, f: number[]): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = f[0] * x[i] + f[1] * x1 + f[2] * x2 - f[3] * y1 - f[4] * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

/** Sonoridad integrada en LUFS de unos canales. -Infinity si es silencio. */
export function lufsCanales(chs: Float32Array[], tasa = 48000): number {
  const canales = chs.slice(0, 2).map((c) => filtrar(filtrar(c, K48[0]), K48[1]));
  const largo = chs[0]?.length ?? 0;
  const bloque = Math.round(0.4 * tasa), paso = Math.round(0.1 * tasa);
  const energias: number[] = [];
  for (let i = 0; i + bloque <= largo; i += paso) {
    let e = 0;
    for (const ch of canales) { let s = 0; for (let j = i; j < i + bloque; j++) s += ch[j] * ch[j]; e += s / bloque; }
    energias.push(e);
  }
  return integrar(energias);
}

/** Sonoridad integrada en LUFS de un búfer. -Infinity si es silencio. */
export function lufsIntegrado(b: AudioBuffer): number {
  const chs: Float32Array[] = [];
  for (let c = 0; c < Math.min(2, b.numberOfChannels); c++) chs.push(b.getChannelData(c));
  return lufsCanales(chs, b.sampleRate);
}

/** La doble puerta de BS.1770-4 sobre las energías de los bloques de 400 ms */
function integrar(energias: ArrayLike<number>): number {
  const L = (e: number) => -0.691 + 10 * Math.log10(e);
  let s = 0, n = 0;
  for (let i = 0; i < energias.length; i++) if (L(energias[i]) > -70) { s += energias[i]; n++; }
  if (!n) return -Infinity;
  const rel = L(s / n) - 10;
  let s2 = 0, n2 = 0;
  for (let i = 0; i < energias.length; i++) { const e = energias[i]; if (L(e) > -70 && L(e) > rel) { s2 += e; n2++; } }
  return n2 ? L(s2 / n2) : L(s / n);
}

/** La ganancia que lleva la mezcla a −14 LUFS, entre −30 y +30 dB. 0 si es silencio. */
export function gananciaMaster(b: AudioBuffer): number {
  const l = lufsIntegrado(b);
  if (!isFinite(l)) return 0;
  return Math.max(-30, Math.min(30, Math.round((OBJETIVO_LUFS - l) * 100) / 100));
}

// ------------------------------------------------------------ medir el máster sin volver a mezclar
/** Lo que se guarda de un tramo de mezcla, por cada milisegundo: energía con ponderación K y pico real (dinamica.ts) */
export interface Bloques { e: Float32Array; tp: Float32Array }

export function analizar(L: Float32Array, R: Float32Array, previo: number): Bloques {
  return analizarTramo(L, R, previo, K48, crearPicoReal);
}

/** Cómo queda la mezcla con una ganancia de máster y el limitador, sin mezclar otra vez. El limitador se imita en
 *  pasos de 1 ms con sus mismas reglas (la menor ganancia de los 5 ms siguientes, rampa de 5 ms y suelta de 80 ms)
 *  y la energía de cada milisegundo baja con el cuadrado de su ganancia. Las pruebas comparan esto con el limitador de
 *  verdad: menos de 0,2 dB */
export function estimar(b: Bloques, gananciaDb: number, techoDbtp = TECHO_LIMITADOR): { lufs: number; pico: number } {
  const a = Math.pow(10, gananciaDb / 20), techo = Math.pow(10, techoDbtp / 20), n = b.e.length, V = 5;
  const obj = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = a * b.tp[i]; obj[i] = p > techo ? techo / p : 1; }
  // mínimo de los últimos 6 ms y media de los 6 siguientes: la rampa del limitador antes del pico
  const h = new Float32Array(n);
  for (let i = 0; i < n; i++) { let m = 1; for (let k = Math.max(0, i - V); k <= i; k++) if (obj[k] < m) m = obj[k]; h[i] = m; }
  const suelta = Math.exp(-1 / 80);
  let g = 1, pico = 0;
  const sub = new Float64Array(Math.ceil(n / 100));
  for (let i = 0; i < n; i++) {
    let s = 0, c = 0;
    for (let k = i; k <= Math.min(n - 1, i + V); k++) { s += h[k]; c++; }
    const m = s / c;
    g = m < g ? m : m + (g - m) * suelta;
    sub[(i / 100) | 0] += b.e[i] * a * a * g * g;
    const p = a * b.tp[i] * g; if (p > pico) pico = p;
  }
  // bloques de 400 ms cada 100 ms, como lufsCanales (48 muestras por milisegundo, 19 200 por bloque)
  // un trozo final de menos de 100 ms no llena bloque (lufsCanales tampoco cuenta los bloques que no caben)
  const llenos = Math.floor(n / 100), energias: number[] = [];
  for (let k = 0; k + 4 <= llenos; k++) energias.push((sub[k] + sub[k + 1] + sub[k + 2] + sub[k + 3]) / 19200);
  return { lufs: integrar(energias), pico: pico > 0 ? 20 * Math.log10(pico) : -Infinity };
}

/** La ganancia de máster que deja la mezcla a −14 LUFS después del limitador. Se busca sobre la estimación hasta que
 *  queda a menos de 0,05 dB (con una voz ya comprimida una sola corrección se quedaba corta) */
export function buscarGanancia(b: Bloques): { ganancia: number; lufs: number; pico: number; cruda: number } {
  const cruda = estimar(b, 0, 99).lufs;
  if (!isFinite(cruda)) return { ganancia: 0, lufs: -Infinity, pico: -Infinity, cruda };
  let x = Math.max(-30, Math.min(30, OBJETIVO_LUFS - cruda)), r = estimar(b, x);
  for (let i = 0; i < 8 && Math.abs(OBJETIVO_LUFS - r.lufs) >= 0.05; i++) {
    x = Math.max(-30, Math.min(30, x + (OBJETIVO_LUFS - r.lufs)));
    r = estimar(b, x);
  }
  x = Math.round(x * 100) / 100;
  return { ganancia: x, ...estimar(b, x), cruda };
}

// ------------------------------------------------------------ los AudioWorklet
// El código de dinamica.ts pasado a texto. Las funciones se reciben unas a otras como argumento (ver dinamica.ts)
const CODIGO = () => `
const crearPicoReal = (${crearPicoReal.toString()});
const crearLimitador = (${crearLimitador.toString()});
const crearCompresor = (${crearCompresor.toString()});
const crearMedidor = (${crearMedidor.toString()});
const K48 = ${JSON.stringify(K48)};
const vacio = new Float32Array(128);
class Limitador extends AudioWorkletProcessor {
  constructor(o) { super(); const p = o.processorOptions; this.l = crearLimitador(sampleRate, p.techo, p.n, crearPicoReal); this.port.onmessage = () => { this.fin = true; }; }
  process(ent, sal) {
    const e = ent[0] || [], s = sal[0], n = s[0].length;
    // sin entrada sigue sacando lo que tiene dentro (la cola de la anticipación)
    this.l.procesar(e[0] || vacio, e[1] || null, s[0], s[1] || null, n);
    return !this.fin;
  }
}
class Compresor extends AudioWorkletProcessor {
  constructor(o) { super(); this.c = crearCompresor(sampleRate, o.processorOptions); this.port.onmessage = () => { this.fin = true; }; }
  process(ent, sal) {
    const e = ent[0] || [], s = sal[0], n = s[0].length;
    if (!e[0]) { for (const c of s) c.fill(0); return true; }
    this.c.procesar(e[0], e[1] || null, s[0], s[1] || null, n);
    return !this.fin;
  }
}
class Medidor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.m = crearMedidor(Math.round(sampleRate * 0.05), K48, crearPicoReal);
    this.sal = (e, pk, tp) => this.port.postMessage([e, pk, tp]);
  }
  process(ent, sal) {
    const e = ent[0] || [];
    this.m.procesar(e[0] || vacio, e[1] || null, (e[0] || vacio).length, this.sal);
    if (sal[0] && sal[0][0]) sal[0][0].fill(0);
    return true;
  }
}
registerProcessor('lua-limitador', Limitador);
registerProcessor('lua-compresor', Compresor);
registerProcessor('lua-medidor', Medidor);
`;
let url: string | null = null;
const cargados = new WeakSet<BaseAudioContext>();

/** Carga los procesadores de audio de Lua en un contexto. Hay que esperarla antes de `programar` con máster o
 *  con compresores */
export async function prepararLimitador(ctx: BaseAudioContext) {
  if (cargados.has(ctx)) return;
  url ??= URL.createObjectURL(new Blob([CODIGO()], { type: 'application/javascript' }));
  await ctx.audioWorklet.addModule(url);
  cargados.add(ctx);
}
export const modulosListos = (ctx: BaseAudioContext) => cargados.has(ctx);

export function limitador(ctx: BaseAudioContext): AudioWorkletNode {
  return new AudioWorkletNode(ctx, 'lua-limitador', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit',
    processorOptions: { techo: Math.pow(10, TECHO_LIMITADOR / 20), n: ANTICIPO } });
}

export function compresor(ctx: BaseAudioContext, p: PresetDinamica): AudioWorkletNode {
  const { umbral, ratio, ataque, suelta, rodilla, ganancia } = p;
  return new AudioWorkletNode(ctx, 'lua-compresor', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit',
    processorOptions: { umbral, ratio, ataque, suelta, rodilla, ganancia } });
}

/** Un medidor (pico, pico real y energía K cada 50 ms). Va a un nodo mudo para que el navegador lo haga correr */
export function medidor(ctx: BaseAudioContext, mudo: AudioNode): AudioWorkletNode {
  const m = new AudioWorkletNode(ctx, 'lua-medidor', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 2, channelCountMode: 'explicit' });
  m.connect(mudo);
  return m;
}
