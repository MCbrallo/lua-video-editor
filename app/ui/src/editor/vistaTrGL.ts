// Lua · el pintor de las vistas de transiciones. Cada vista es una secuencia de dos planos de muestra (A y B,
// vistaTrMuestras.ts) con la transición en el corte, pintada con la misma pintar() que la exportación
// (editor/efectosVista.ts). Así las básicas (fundido, por negro, empujes, zoom) se ven con su desenfoque de
// movimiento y las de sombreador con sus parámetros, igual que saldrán. A 30 f/s, como el proyecto.
import type { ClipVideo, Secuencia } from '../motor/tipos';
import { muestraA, muestraB, muestraSaltoA, muestraSaltoB, SALTO } from './vistaTrMuestras';
import { pintarSecuencia } from './efectosVista';

const FPS = 30;

/** El punto de la transición que se ve en la vista quieta: el que mejor dice qué hace cada una */
const QUIETA: Record<string, number> = { negro: 0.3, blanco: 0.3, color: 0.3, quemado: 0.32, choque: 0.32, desenfoque: 0.4, lente: 0.42, zoom: 0.55, gris: 0.35,
  suenyo: 0.5, pelicula: 0.42, fuga: 0.45, latigo: 0.42, izquierda: 0.4, derecha: 0.4, arriba: 0.4, abajo: 0.4, 'luz-fundido': 0.45 };
export const puntoQuieto = (id: string) => QUIETA[id] ?? 0.5;

/** Los planos de muestra, por tamaño. El corte suave usa los suyos (un jarrón que salta) */
let fuentes: { k: string; f: Record<string, HTMLCanvasElement> } | null = null;
function fuentesDe(w: number, h: number) {
  const k = `${w}x${h}`;
  if (fuentes?.k !== k) fuentes = { k, f: { a: muestraA(w, h), b: muestraB(w, h), sa: muestraSaltoA(w, h), sb: muestraSaltoB(w, h) } };
  return fuentes.f;
}

/** El encaje del corte suave de la muestra: las cajas del jarrón, como las daría YuNet con una cara */
const ENCAJE = { cara: [[0, 1]], ax: [[0, SALTO.a.x]], ay: [[0, SALTO.a.y]], aa: [[0, SALTO.a.alto]], bx: [[0, SALTO.b.x]], by: [[0, SALTO.b.y]], ba: [[0, SALTO.b.alto]] } as NonNullable<ClipVideo['entra']>['p'];

// una vista que todavía se está pintando no acepta otra: se pinta la última que se pidió al acabar
const ocupado = new WeakMap<HTMLCanvasElement, { siguiente?: () => void }>();

/** Pinta la transición id en el punto p (de 0 a 1; 0 es A quieto y 1 es B quieto) a todo el tamaño del lienzo de
 *  destino, con la duración durS en segundos. hecho() se llama con true cuando ya está pintada */
export function pintarVista(id: string, p: number, destino: HTMLCanvasElement, durS = 0.5, hecho?: (ok: boolean) => void): void {
  const w = destino.width, h = destino.height; if (!w || !h) return;
  const o = ocupado.get(destino);
  const pedir = () => {
    ocupado.set(destino, {});
    const dur = Math.max(2, Math.round(durS * FPS)), N = dur + 30, suave = id === 'suave';
    const t = { tipo: id, dur, ...(suave ? { p: ENCAJE } : {}) };
    const sec: Secuencia = { ancho: w, alto: h, fps: FPS, duracion_f: 2 * N, textos: [], audio: [], video: [
      { id: 'a', recurso: suave ? 'sa' : 'a', en: 0, dur: N, desde: 0, sale: t, z: 0 },
      { id: 'b', recurso: suave ? 'sb' : 'b', en: N, dur: N, desde: 0, entra: t, z: 0 }] };
    const a0 = N - Math.floor(dur / 2);
    const f = p <= 0 ? a0 - 1 : p >= 1 ? a0 + dur : Math.min(a0 + dur - 1, a0 + Math.floor(p * dur));
    void pintarSecuencia(sec, f, fuentesDe(w, h), destino).then((ok) => {
      hecho?.(ok);
      const sig = ocupado.get(destino)?.siguiente;
      ocupado.delete(destino);
      sig?.();
    });
  };
  if (o) o.siguiente = pedir; else pedir();
}

/** El ritmo de la vista en marcha: A quieto, la transición a su duración real, B quieto, y vuelta a empezar */
export const QUIETO_A = 0.7, QUIETO_B = 0.9;
export function fase(t: number, dur: number): { p: number; ciclo: number; k: number } {
  const ciclo = QUIETO_A + dur + QUIETO_B, k = (t % ciclo) / ciclo;
  const x = (t % ciclo - QUIETO_A) / dur;
  return { p: x <= 0 ? 0 : x >= 1 ? 1 : x, ciclo, k };
}

/** La línea fina del ritmo, abajo: el tramo de la transición algo más claro, la marca del corte en su centro y lo
 *  recorrido en blanco. s es la escala de píxeles (devicePixelRatio) */
export function pintarRitmo(destino: HTMLCanvasElement, k: number, dur: number, s: number) {
  const x = destino.getContext('2d'); if (!x) return;
  const w = destino.width, h = destino.height, ciclo = QUIETO_A + dur + QUIETO_B;
  // una sombra suave detrás para que la línea se lea sobre cualquier plano
  const g = x.createLinearGradient(0, h - 16 * s, 0, h);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.32)');
  x.fillStyle = g; x.fillRect(0, h - 16 * s, w, 16 * s);
  const m = 7 * s, y = h - 6 * s, L = w - 2 * m, a = m + L * QUIETO_A / ciclo, b = m + L * (QUIETO_A + dur) / ciclo;
  x.lineCap = 'round'; x.lineWidth = 1.5 * s;
  const tramo = (u0: number, u1: number, c: string) => { if (u1 <= u0) return; x.strokeStyle = c; x.beginPath(); x.moveTo(u0, y); x.lineTo(u1, y); x.stroke(); };
  tramo(m, w - m, 'rgba(255,255,255,0.28)');
  tramo(a, b, 'rgba(255,255,255,0.5)');
  tramo(m, m + L * k, 'rgba(255,255,255,0.95)');
  // la marca del corte, en el centro de la transición
  x.fillStyle = 'rgba(255,255,255,0.95)';
  x.fillRect(Math.round((a + b) / 2 - 0.5 * s), y - 3.5 * s, Math.max(1, s), 7 * s);
}
