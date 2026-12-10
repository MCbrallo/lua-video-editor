// Lua · cierre. Manda a sonoridad_hilo.ts el análisis de cada tramo y la búsqueda de la ganancia, para que la
// interfaz no se pare mientras se mide el máster. Sin Worker (las pruebas en node) o si el hilo falla, se hace aquí
// mismo con las mismas funciones: la medida no cambia, solo dónde se calcula.
import { analizar, buscarGanancia, lufsCanales, type Bloques } from './sonoridad';

let hilo: Worker | null | undefined;
let n = 0;
const esperando = new Map<number, { ok: (x: any) => void; mal: (e: Error) => void }>();

function elHilo(): Worker | null {
  if (hilo !== undefined) return hilo;
  try {
    if (typeof Worker === 'undefined') return (hilo = null);
    hilo = new Worker(new URL('./sonoridad_hilo.ts', import.meta.url), { type: 'module' });
    hilo.onmessage = (ev) => {
      const r = ev.data, w = esperando.get(r.n); if (!w) return;
      esperando.delete(r.n);
      if (r.error) w.mal(new Error(r.error)); else w.ok(r.b ?? r.g ?? r.l);
    };
    // si el hilo no arranca, lo pendiente y lo que venga se calcula aquí
    hilo.onerror = () => { hilo = null; esperando.forEach((w) => w.mal(new Error('sin hilo'))); esperando.clear(); };
  } catch { hilo = null; }
  return hilo;
}

function pedir<T>(msg: Record<string, unknown>, mover: Transferable[]): Promise<T> | null {
  const h = elHilo(); if (!h) return null;
  const k = ++n;
  return new Promise<T>((ok, mal) => { esperando.set(k, { ok, mal }); h.postMessage({ ...msg, n: k }, mover); });
}

/** analizar() de sonoridad.ts en el hilo aparte. Copia los canales: los del AudioBuffer no se pueden mover */
export async function analizarAparte(L: Float32Array, R: Float32Array, previo: number): Promise<Bloques> {
  const l = L.slice(), r = R.slice();
  const p = pedir<Bloques>({ tipo: 'analizar', L: l, R: r, previo }, [l.buffer, r.buffer]);
  if (p) try { return await p; } catch { /* sigue aquí */ }
  return analizar(L, R, previo);
}

/** buscarGanancia() de sonoridad.ts en el hilo aparte. Usa copias, así `b` sigue valiendo si hay que hacerlo aquí */
export async function gananciaAparte(b: Bloques): Promise<ReturnType<typeof buscarGanancia>> {
  const e = b.e.slice(), tp = b.tp.slice();
  const p = pedir<ReturnType<typeof buscarGanancia>>({ tipo: 'ganancia', e, tp }, [e.buffer, tp.buffer]);
  if (p) try { return await p; } catch { /* sigue aquí */ }
  return buscarGanancia(b);
}

/** lufsCanales() de sonoridad.ts en el hilo aparte. Medir un clip al elegirlo paraba la interfaz en el hilo de la
 *  página. Recibe copias propias de los canales (se mueven al hilo). Si no hay hilo, se mide aquí con la misma función */
export async function lufsAparte(chs: Float32Array[], tasa: number): Promise<number> {
  const copia = chs.map((c) => c.slice());
  const p = pedir<number>({ tipo: 'lufs', chs: copia, tasa }, copia.map((c) => c.buffer));
  if (p) try { return await p; } catch { /* sigue aquí */ }
  return lufsCanales(chs, tasa);
}

/** La sonoridad de un tramo (desde y duración en segundos) sin parar la interfaz. Antes copiaba todo el tramo a un
 *  AudioBuffer nuevo y lo medía en el hilo de la página: con una música de 3 min eran unos 50 ms y con un clip de 1 h
 *  habrían sido más de un gigabyte y varios segundos. Ahora va a un hilo aparte y, pasados 10 min, se mide por muestreo
 *  (20 trozos de 30 s repartidos por el tramo). null si dura menos de medio segundo */
export const MAX_MEDIDA = 600, TROZO = 30, TROZOS = 20;
export async function lufsDeTramo(b: Pick<AudioBuffer, 'sampleRate' | 'length' | 'numberOfChannels' | 'getChannelData'>, desde: number, dur: number): Promise<number | null> {
  const sr = b.sampleRate, i0 = Math.max(0, Math.round(desde * sr)), n = Math.min(b.length - i0, Math.round(dur * sr));
  if (n < sr * 0.5) return null;
  const nc = Math.min(2, b.numberOfChannels), chs: Float32Array[] = [];
  for (let k = 0; k < nc; k++) {
    const x = b.getChannelData(k);
    if (n <= MAX_MEDIDA * sr) { chs.push(x.subarray(i0, i0 + n)); continue; }
    const t = Math.round(TROZO * sr), y = new Float32Array(t * TROZOS);
    for (let j = 0; j < TROZOS; j++) y.set(x.subarray(i0 + Math.floor(j * (n - t) / (TROZOS - 1)), i0 + Math.floor(j * (n - t) / (TROZOS - 1)) + t), j * t);
    chs.push(y);
  }
  return lufsAparte(chs, sr);
}
