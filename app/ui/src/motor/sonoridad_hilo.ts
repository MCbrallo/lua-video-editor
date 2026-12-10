// Lua · cierre. El trabajo pesado de medir el máster, en un hilo aparte. Con un proyecto de 15 min, analizar
// los 90 tramos y buscar la ganancia en el hilo de la página paraba la interfaz unos 14 s al abrir (105 cuadros de más
// de 50 ms) y unos 90 ms después de cada cambio. Son las mismas funciones de sonoridad.ts: el resultado es idéntico.
import { analizar, buscarGanancia, lufsCanales } from './sonoridad';

type Pedido = { n: number; tipo: 'analizar'; L: Float32Array; R: Float32Array; previo: number } | { n: number; tipo: 'ganancia'; e: Float32Array; tp: Float32Array } | { n: number; tipo: 'lufs'; chs: Float32Array[]; tasa: number };

self.onmessage = (ev: MessageEvent<Pedido>) => {
  const p = ev.data;
  try {
    if (p.tipo === 'analizar') {
      const b = analizar(p.L, p.R, p.previo);
      (self as unknown as Worker).postMessage({ n: p.n, b }, [b.e.buffer, b.tp.buffer]);
    } else if (p.tipo === 'lufs') {
      (self as unknown as Worker).postMessage({ n: p.n, l: lufsCanales(p.chs, p.tasa) });
    } else {
      (self as unknown as Worker).postMessage({ n: p.n, g: buscarGanancia({ e: p.e, tp: p.tp }) });
    }
  } catch (e) {
    (self as unknown as Worker).postMessage({ n: p.n, error: String((e as Error)?.message ?? e) });
  }
};
