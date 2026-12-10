// Lua · un solo formato de tiempo para toda la app (HOJA_DE_RUTA 0.8). Antes había cuatro: el medio decía 0:20 y
// su clip 0:19, y al recortar salía «0:14:19», que se lee como 14 minutos cuando son 14 s y 19 fotogramas.
//   tc(f, fps)        código de tiempo completo 00:00:14:19, para el visor y los datos exactos
//   duracion(seg)     duración corta de un medio, un clip o una pieza: 0:20, redondeada al segundo más cercano
//   tramo(f, fps)     un trozo preciso para los avisos de recortar y mover: 14,6 s o 1:05,3
//   reloj(f, fps)     el tiempo del cabezal tal y como lo prefiere el usuario (Preferencias, Edición)
import { pref } from './prefEdicion';

const d2 = (n: number) => String(n).padStart(2, '0');

/** Código de tiempo horas:minutos:segundos:fotogramas, como Premiere y DaVinci */
export function tc(f: number, fps: number): string {
  const neg = f < 0; f = Math.abs(f);
  const s = Math.floor(f / fps + 1e-9);
  const ff = Math.min(Math.ceil(fps) - 1, Math.round(f - s * fps));
  return `${neg ? '−' : ''}${d2(Math.floor(s / 3600))}:${d2(Math.floor(s / 60) % 60)}:${d2(s % 60)}:${d2(ff)}`;
}

/** Duración corta. Se redondea al segundo más cercano en todas partes, así un medio de 20 s y su clip de 599
 *  fotogramas dicen lo mismo */
export function duracion(seg: number | undefined | null): string {
  if (seg === undefined || seg === null || !isFinite(seg)) return '';
  const t = Math.round(Math.abs(seg)), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
  return h ? `${h}:${d2(m)}:${d2(s)}` : `${m}:${d2(s)}`;
}
export const duracionF = (f: number, fps: number) => duracion(f / fps);

/** Un tramo preciso, con décimas y coma: 0,5 s, 14,6 s, 1:05,3. Para los avisos al recortar o mover, donde importan
 *  los fotogramas y no se puede confundir con minutos */
export function tramo(f: number, fps: number): string {
  const x = Math.round((Math.abs(f) / fps) * 10) / 10;
  if (x < 60) return `${x.toFixed(1).replace('.', ',')} s`;
  const m = Math.floor(x / 60), s = x - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1).replace('.', ',')}`;
}

/** Segundos con dos decimales: 0:14,63 */
function segundos(f: number, fps: number): string {
  const x = Math.round((Math.abs(f) / fps) * 100) / 100, m = Math.floor(x / 60), s = x - m * 60;
  return `${f < 0 ? '−' : ''}${m}:${s < 10 ? '0' : ''}${s.toFixed(2).replace('.', ',')}`;
}

/** El tiempo del cabezal en el formato elegido en Preferencias */
export function reloj(f: number, fps: number): string {
  const p = pref().formatoTiempo;
  return p === 'segundos' ? segundos(f, fps) : p === 'fotogramas' ? String(Math.round(f)) : tc(f, fps);
}

/** Fotogramas por segundo para leer: con coma y como mucho dos decimales (29,97, 25, 23,98) */
export function fpsTexto(fps: number): string {
  return String(Math.round(fps * 100) / 100).replace('.', ',');
}

/** Un nombre de archivo que no cabe en una línea se parte por sus guiones bajos, puntos y guiones, no a mitad de
 *  palabra («charla_sintetica.mp4» y no «charla_sintetica.mp / 4»). Mete un espacio de ancho cero detrás de cada uno */
export const partible = (s: string) => s.replace(/([_.\-])(?=\S)/g, '$1​');
