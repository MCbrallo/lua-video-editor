// Lua · dinámica del audio: compresor, limitador de pico real y medidor de sonoridad. Cada uno es una función que
// crea su estado y procesa muestras, sin nada de fuera. Se usan tal cual en las pruebas de unidad y, pasadas a texto,
// dentro de los AudioWorklet de la vista previa y de la exportación (sonoridad.ts). Así lo que se prueba es lo que suena.
// Ninguna función nombra a otra de este archivo: si una necesita otra, la recibe como argumento, porque al compilar
// los nombres de fuera cambian y el texto de la función ya no los encontraría.

/** Un compresor ya elegido, con sus parámetros. Los nombres son los que ve el usuario. Lo técnico va en `tip` */
export interface PresetDinamica { id: string; nombre: string; tip: string; umbral: number; ratio: number; ataque: number; suelta: number; rodilla: number; ganancia: number }

export const DINAMICAS: PresetDinamica[] = [
  { id: 'suave', nombre: 'Algo más pareja', tip: 'Compresor suave, 2:1 desde −20 dB. Iguala sin que se note', umbral: -20, ratio: 2, ataque: 0.015, suelta: 0.2, rodilla: 8, ganancia: 2 },
  { id: 'pareja', nombre: 'Voz más pareja', tip: 'Compresor 3:1 desde −24 dB, ataque 8 ms, suelta 160 ms. Las frases flojas suben y las fuertes bajan', umbral: -24, ratio: 3, ataque: 0.008, suelta: 0.16, rodilla: 6, ganancia: 4 },
  { id: 'locutor', nombre: 'Voz de locutor', tip: 'Compresor 4:1 desde −28 dB, rápido. Voz muy igualada y cercana, como en la radio', umbral: -28, ratio: 4, ataque: 0.005, suelta: 0.12, rodilla: 6, ganancia: 7 },
  { id: 'compacta', nombre: 'Música compacta', tip: 'Compresor lento 2:1 desde −18 dB. La música no sube y baja tanto bajo la voz', umbral: -18, ratio: 2, ataque: 0.03, suelta: 0.3, rodilla: 10, ganancia: 2 },
  { id: 'golpes', nombre: 'Contener golpes', tip: 'Limitador a −10 dB, 20:1 con ataque de 1 ms. Para golpes, risas o aplausos que se disparan', umbral: -10, ratio: 20, ataque: 0.001, suelta: 0.08, rodilla: 2, ganancia: 0 },
];
export const dinamicaDe = (id?: string) => (id ? DINAMICAS.find((d) => d.id === id) : undefined);

/** Detector de pico real (ITU-R BS.1770-4, anexo 2) con sobremuestreo ×4: entre cada dos muestras calcula tres puntos
 *  con un filtro de 12 coeficientes por fase (seno cardinal con ventana de Hann). `paso` recibe la muestra más nueva y
 *  devuelve el pico real del tramo que empieza 6 muestras atrás, porque los puntos intermedios necesitan muestras de
 *  después. Con `umbral`, los tramos que no pueden pasar de él no se interpolan (se devuelve el pico de muestra) */
export function crearPicoReal(umbral = 0) {
  const T = 12, F = 3, w = new Float64Array(F * T);
  let sabs = 0;
  for (let p = 1; p <= F; p++) {
    let s = 0, a = 0;
    for (let k = 0; k < T; k++) {
      const d = p / 4 - (k - 5);                       // distancia del punto a la muestra j+k-5
      const sinc = Math.abs(d) < 1e-9 ? 1 : Math.sin(Math.PI * d) / (Math.PI * d);
      const v = sinc * 0.5 * (1 + Math.cos((Math.PI * d) / 6.5));
      w[(p - 1) * T + k] = v; s += v;
    }
    for (let k = 0; k < T; k++) { w[(p - 1) * T + k] /= s; a += Math.abs(w[(p - 1) * T + k]); }
    if (a > sabs) sabs = a;
  }
  const L = new Float64Array(T), R = new Float64Array(T);
  let i = 0;
  return {
    sabs,
    paso(xl: number, xr: number): number {
      L[i] = xl; R[i] = xr; i = (i + 1) % T;           // ahora L[i] es la más vieja (j-5) y L[i+5] la del tramo (j)
      const j = (i + 5) % T;
      const base = Math.max(Math.abs(L[j]), Math.abs(R[j]));
      let m = 0;
      for (let k = 0; k < T; k++) { const a = Math.abs(L[k]), b = Math.abs(R[k]); if (a > m) m = a; if (b > m) m = b; }
      if (m * sabs <= umbral || m === 0) return base;
      let pk = base;
      for (let p = 0; p < F; p++) {
        let yl = 0, yr = 0;
        for (let k = 0; k < T; k++) { const c = w[p * T + k], q = (i + k) % T; yl += c * L[q]; yr += c * R[q]; }
        const a = Math.abs(yl), b = Math.abs(yr);
        if (a > pk) pk = a; if (b > pk) pk = b;
      }
      return pk;
    },
  };
}

/** Limitador de pico real con anticipación. El pico real de cada tramo pide una ganancia (techo / pico); se toma la
 *  menor de las últimas N y se suaviza con una media de N, así la ganancia baja en rampa y llega justo al pico. Después
 *  sube con una suelta de 80 ms. El audio sale retrasado N + 5 muestras (el detector va 6 por detrás).
 *  `techo` en amplitud lineal. Las dos salidas pueden ser la misma si el audio es mono */
export function crearLimitador(tasa: number, techo: number, N: number, crearPicoReal: (u: number) => { paso(l: number, r: number): number }) {
  const det = crearPicoReal(techo * 0.98);
  const D = N + 5, bl = new Float32Array(D + 1), br = new Float32Array(D + 1);
  // mínimo de la ventana con una cola monótona, así cuesta lo mismo con cualquier anticipación
  const M = N + 1, qv = new Float64Array(M), qt = new Float64Array(M);
  let qa = 0, qz = 0, t = 0, w = 0;
  const ah = new Float64Array(N).fill(1);
  let suma = N, ih = 0;
  const suelta = Math.exp(-1 / (0.08 * tasa));
  let g = 1;
  return {
    retraso: D,
    procesar(L: Float32Array, R: Float32Array | null, oL: Float32Array, oR: Float32Array | null, n: number) {
      for (let k = 0; k < n; k++) {
        const xl = L[k], xr = R ? R[k] : xl;
        bl[w] = xl; br[w] = xr;
        const tp = det.paso(xl, xr);
        const obj = tp > techo ? techo / tp : 1;
        while (qz !== qa && qv[(qz - 1 + M) % M] >= obj) qz = (qz - 1 + M) % M;
        qv[qz] = obj; qt[qz] = t; qz = (qz + 1) % M;
        while (qt[qa] <= t - N) qa = (qa + 1) % M;
        const h = qv[qa];
        suma += h - ah[ih]; ah[ih] = h; ih = (ih + 1) % N;
        if (ih === 0) { suma = 0; for (let x = 0; x < N; x++) suma += ah[x]; }   // que el redondeo no se acumule
        const m = Math.min(1, suma / N);
        g = m < g ? m : m + (g - m) * suelta;
        const s = (w + 1) % (D + 1);                   // la muestra de hace D, la que sale ahora
        oL[k] = bl[s] * g; if (oR) oR[k] = br[s] * g;
        w = s; t++;
      }
    },
  };
}

/** Compresor con detector de pico enlazado en estéreo, rodilla suave y ataque y suelta en dB. Sin retraso */
export function crearCompresor(tasa: number, p: { umbral: number; ratio: number; ataque: number; suelta: number; rodilla: number; ganancia: number }) {
  const at = Math.exp(-1 / (p.ataque * tasa)), su = Math.exp(-1 / (p.suelta * tasa));
  const T = p.umbral, Rt = p.ratio, W = Math.max(0.01, p.rodilla), mk = p.ganancia, K = Math.LN10 / 20;
  let env = 0, gUlt = Math.exp(mk * K), envUlt = 0;
  return {
    procesar(L: Float32Array, R: Float32Array | null, oL: Float32Array, oR: Float32Array | null, n: number) {
      for (let k = 0; k < n; k++) {
        const xl = L[k], xr = R ? R[k] : xl;
        const a = Math.max(Math.abs(xl), Math.abs(xr));
        const x = a > 1e-6 ? 20 * Math.log10(a) : -120;
        const d = x - T;
        let gr = 0;
        if (2 * d > W) gr = d / Rt - d;
        else if (2 * d > -W) { const q = d + W / 2; gr = ((1 / Rt - 1) * q * q) / (2 * W); }
        env = gr < env ? at * env + (1 - at) * gr : su * env + (1 - su) * gr;
        // la exponencial solo se recalcula si la ganancia se ha movido algo (no se oye por debajo de 0,001 dB)
        if (Math.abs(env - envUlt) > 0.001) { envUlt = env; gUlt = Math.exp((env + mk) * K); }
        oL[k] = xl * gUlt; if (oR) oR[k] = xr * gUlt;
      }
    },
  };
}

/** Coeficientes de la ponderación K a 48 kHz (ITU-R BS.1770-4, anexo 1), los dos filtros en cadena */
export const K48 = [[1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585],
  [1.0, -2.0, 1.0, -1.99004745483398, 0.99007225036621]];

/** Medidor del máster o de un bus: cada `bloque` muestras da la energía con ponderación K (suma de los dos canales,
 *  para la sonoridad), el pico de muestra y el pico real. Se pasa a la página con el puerto del worklet */
export function crearMedidor(bloque: number, K: number[][], crearPicoReal: (u: number) => { paso(l: number, r: number): number }) {
  const det = crearPicoReal(0.05);
  const z = new Float64Array(8);                       // estado de los dos filtros de los dos canales
  const f = (x: number, c: number, s: number) => {
    const k = K[s], o = c * 4 + s * 2;
    const y = k[0] * x + z[o];
    z[o] = k[1] * x - k[3] * y + z[o + 1];
    z[o + 1] = k[2] * x - k[4] * y;
    return y;
  };
  let e = 0, pk = 0, tp = 0, cuenta = 0;
  return {
    procesar(L: Float32Array, R: Float32Array | null, n: number, salir: (e: number, pk: number, tp: number) => void) {
      for (let k = 0; k < n; k++) {
        const xl = L[k], xr = R ? R[k] : xl;
        const a = f(f(xl, 0, 0), 0, 1), b = f(f(xr, 1, 0), 1, 1);
        e += a * a + b * b;
        const m = Math.max(Math.abs(xl), Math.abs(xr)); if (m > pk) pk = m;
        const t = det.paso(xl, xr); if (t > tp) tp = t;
        if (++cuenta >= bloque) { salir(e / cuenta, pk, tp); e = 0; pk = 0; tp = 0; cuenta = 0; }
      }
    },
  };
}

/** Análisis de un tramo de mezcla para medir el máster sin volver a mezclar (audio.ts): por cada milisegundo
 *  (48 muestras) la energía con ponderación K (suma de canales) y el pico real. Se salta `previo` muestras del
 *  principio, que solo sirven para que los filtros arranquen con el estado bueno. El pico real solo se interpola donde
 *  la muestra pasa de un cuarto del pico del tramo: lo flojo nunca llega al limitador */
export function analizarTramo(L: Float32Array, R: Float32Array, previo: number, K: number[][], crearPicoReal: (u: number) => { paso(l: number, r: number): number }) {
  const MS = 48, n = L.length;
  let pmax = 0;
  for (let i = previo; i < n; i++) { const a = Math.abs(L[i]), b = Math.abs(R[i]); if (a > pmax) pmax = a; if (b > pmax) pmax = b; }
  const det = crearPicoReal(pmax * 0.25);
  const nb = Math.ceil(Math.max(0, n - previo) / MS);
  const e = new Float32Array(nb), tp = new Float32Array(nb);
  const z = new Float64Array(8);
  const k1 = K[0], k2 = K[1];
  for (let i = 0; i < n + 6; i++) {
    const xl = i < n ? L[i] : 0, xr = i < n ? R[i] : 0;
    // el pico real que sale ahora es el del tramo de 6 muestras atrás
    const t = det.paso(xl, xr), j = i - 6;
    if (j >= previo && j < n) { const b = ((j - previo) / MS) | 0; if (t > tp[b]) tp[b] = t; }
    if (i >= n) continue;
    let y = k1[0] * xl + z[0]; z[0] = k1[1] * xl - k1[3] * y + z[1]; z[1] = k1[2] * xl - k1[4] * y;
    let a = k2[0] * y + z[2]; z[2] = k2[1] * y - k2[3] * a + z[3]; z[3] = k2[2] * y - k2[4] * a;
    y = k1[0] * xr + z[4]; z[4] = k1[1] * xr - k1[3] * y + z[5]; z[5] = k1[2] * xr - k1[4] * y;
    let b2 = k2[0] * y + z[6]; z[6] = k2[1] * y - k2[3] * b2 + z[7]; z[7] = k2[2] * y - k2[4] * b2;
    if (i >= previo) e[((i - previo) / MS) | 0] += a * a + b2 * b2;
  }
  return { e, tp };
}
