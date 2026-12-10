// Lua · «Ajustar bajo la voz». Port del rider : mira
// la voz y la música cada 10 ms y baja la música justo lo necesario para que nunca quede a menos de `objetivo` dB de la
// voz mientras se habla. Donde la música ya está baja no la toca, y en los huecos suena a su nivel, con un techo. En
// el motor de antes se aplicaba al audio. Aquí sale como fotogramas clave de volumen del clip de música, que se ven y se tocan.
// Los valores por defecto son los de la receta de charla (MEZ.03: el rider apunta a 14 dB para que el 10 %
// peor no baje de 10).
import type { Clave } from '../motor/tipos';

export const HOP_S = 0.01;          // 10 ms
const VENT = 40;                    // 400 ms para medir el nivel local
const ANTES = 8;                    // la bajada empieza 80 ms antes de que hable
const ATAQUE = 0.02, SUELTA = 0.35; // segundos
const TECHO = -30;                  // nunca baja más de 30 dB

export interface OpcionesRider { objetivo: number; huecos: number; techo: number }
export const RIDER_CHARLA: OpcionesRider = { objetivo: 14, huecos: -8, techo: -4 };

/** dB RMS en ventanas de 400 ms centradas, una cada 10 ms, de un canal (o la media de varios). */
export function nivel(canales: Float32Array[], tasa: number): Float32Array {
  const hop = Math.round(tasa * HOP_S), len = canales[0]?.length ?? 0, n = Math.floor(len / hop);
  const e = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = i * hop; k < (i + 1) * hop; k++) {
      let x = 0; for (const c of canales) x += c[k]; x /= canales.length; s += x * x;
    }
    e[i] = s / hop;
  }
  // media móvil de VENT tramas, centrada como np.convolve(..., 'same')
  const out = new Float32Array(n), m = Math.floor(VENT / 2);
  let acc = 0;
  const pre = new Float64Array(n + 1); for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + e[i];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - m), b = Math.min(n, i - m + VENT);
    acc = (pre[b] - pre[a]) / VENT;
    out[i] = 10 * Math.log10(acc + 1e-12);
  }
  return out;
}

/** Dónde se habla: a menos de 20 dB del máximo de la voz, con los huecos de menos de 150 ms tapados para que la
 *  música no rebote entre palabras (binary_closing con 15 tramas). */
export function habla(V: Float32Array): Uint8Array {
  let max = -Infinity; for (const v of V) if (v > max) max = v;
  const h = new Uint8Array(V.length); for (let i = 0; i < V.length; i++) h[i] = V[i] > max - 20 ? 1 : 0;
  // cierre: dilatar y luego erosionar con un elemento de 15
  const r = 7, dil = new Uint8Array(h.length), out = new Uint8Array(h.length);
  for (let i = 0; i < h.length; i++) { let x = 0; for (let k = Math.max(0, i - r); k <= Math.min(h.length - 1, i + r) && !x; k++) x = h[k]; dil[i] = x; }
  for (let i = 0; i < h.length; i++) {
    let x = 1;
    for (let k = i - r; k <= i + r && x; k++) x = k < 0 || k >= h.length ? 1 : dil[k];   // fuera del borde cuenta como 1, como scipy
    out[i] = x;
  }
  return out;
}

const mediana = (a: number[]) => { if (!a.length) return NaN; const b = [...a].sort((x, y) => x - y); const k = (b.length - 1) / 2; return (b[Math.floor(k)] + b[Math.ceil(k)]) / 2; };
const percentil = (a: number[], p: number) => { if (!a.length) return NaN; const b = [...a].sort((x, y) => x - y); const k = (b.length - 1) * p / 100, i = Math.floor(k); return b[i] + (b[Math.min(b.length - 1, i + 1)] - b[i]) * (k - i); };

/** Ganancia base de la música: su nivel mediano en los huecos queda `huecos` dB respecto a la voz. */
export function gananciaAuto(V: Float32Array, M: Float32Array, h: Uint8Array, huecos: number) {
  const n = Math.min(V.length, M.length), vh: number[] = [], hu: number[] = [], todo: number[] = [];
  for (let i = 0; i < n; i++) { todo.push(M[i]); if (h[i]) vh.push(V[i]); else hu.push(M[i]); }
  const base = hu.length >= 50 ? hu : todo;
  return Math.round((mediana(vh) + huecos - mediana(base)) * 10) / 10;
}

/** Ganancia en dB por trama de 10 ms para la música (0 o negativa), con M ya con su ganancia base. */
export function curva(V: Float32Array, M: Float32Array, h: Uint8Array, objetivo: number, techo: number): Float32Array {
  const n = Math.min(V.length, M.length), vh: number[] = [];
  for (let i = 0; i < n; i++) if (h[i]) vh.push(V[i]);
  const tope = mediana(vh) + techo;
  const falta = new Float32Array(n);
  for (let i = 0; i < n; i++) falta[i] = Math.max(TECHO, h[i] ? Math.min(0, V[i] - objetivo - M[i]) : Math.min(0, tope - M[i]));
  const g = new Float32Array(n), a = Math.exp(-HOP_S / ATAQUE), s = Math.exp(-HOP_S / SUELTA);
  let y = 0;
  for (let i = 0; i < n; i++) {
    let ad = falta[i]; for (let k = i + 1; k <= i + ANTES && k < n; k++) if (falta[k] < ad) ad = falta[k];
    const c = ad < y ? a : s;
    y = c * y + (1 - c) * ad; g[i] = y;
  }
  return g;
}

/** Voz sobre música mientras se habla (MEZ.03): la mediana y el 10 % peor, en dB. */
export function informe(V: Float32Array, M: Float32Array, h: Uint8Array) {
  const n = Math.min(V.length, M.length), d: number[] = [], hu: number[] = [];
  for (let i = 0; i < n; i++) { if (h[i]) d.push(V[i] - M[i]); else hu.push(M[i]); }
  return { mediana: Math.round(mediana(d) * 10) / 10, peor10: Math.round(percentil(d, 10) * 10) / 10, huecos_dbfs: Math.round(mediana(hu) * 10) / 10 };
}

/** De la curva de 10 ms a fotogramas clave: Ramer, Douglas y Peucker con una tolerancia de 0,5 dB, más una clave
 *  al menos cada 2 s para que se pueda tocar a mano. Los tiempos en fotogramas desde el principio del clip. */
export function aClaves(g: Float32Array, base: number, fps: number, tol = 0.5): Clave[] {
  const n = g.length; if (!n) return [[0, base]];
  const quedan = new Uint8Array(n); quedan[0] = quedan[n - 1] = 1;
  const pila: [number, number][] = [[0, n - 1]];
  while (pila.length) {
    const [a, b] = pila.pop()!;
    let peor = -1, d = tol;
    for (let i = a + 1; i < b; i++) {
      const v = g[a] + (g[b] - g[a]) * (i - a) / (b - a);
      if (Math.abs(g[i] - v) > d) { d = Math.abs(g[i] - v); peor = i; }
    }
    if (peor > 0) { quedan[peor] = 1; pila.push([a, peor], [peor, b]); }
  }
  const cada = Math.round(2 / HOP_S); let ult = 0;
  for (let i = 0; i < n; i++) { if (quedan[i]) ult = i; else if (i - ult >= cada) { quedan[i] = 1; ult = i; } }
  const out: Clave[] = [];
  for (let i = 0; i < n; i++) if (quedan[i]) out.push([Math.round(i * HOP_S * fps * 100) / 100, Math.round((g[i] + base) * 10) / 10]);
  return out;
}
