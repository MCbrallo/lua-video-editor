// Lua · las salidas dentro de la cola de exportación (ColaExportar.tsx). El vídeo y el GIF van por el
// camino de siempre (pintar, WebCodecs, /terminar) y luego, si hace falta, el servidor cambia el códec, el contenedor o
// hace el GIF con su paleta. El audio, la portada y los subtítulos sueltos no codifican vídeo y van por aquí.
import { api, urlMedia } from '../api';
import { medirMaster, mezclar } from '../motor/audio';
import { aImagen, pintarPortada, type RotuloPortada } from '../motor/salidas_portada';
import { aWav, type FormatoAudio, type QueSale } from '../proyecto/salidas';
import type { Hecho, PistaQC, Trabajo } from './ColaExportar';

/** Lo que pide el diálogo además del vídeo de siempre. Sin él, MP4 H.264 a la cadencia de la secuencia */
export interface SalidaPedido {
  que: QueSale;
  /** f/s del archivo si no son los de la secuencia */
  fps?: number;
  codec?: 'h264' | 'hevc';
  /** HEVC por WebCodecs en este equipo (si no, H.264 de mucha calidad y el servidor lo pasa a HEVC con NVENC) */
  hevcDirecto?: boolean;
  /** tasa a medida en Mb/s, que hace el servidor (WebCodecs en Windows no hace caso de la tasa) */
  mbps?: number;
  /** calidad para el servidor (cq de NVENC o crf de la CPU) cuando él codifica */
  q?: number;
  contenedor?: 'mp4' | 'mov';
  gifFps?: number;
  audio?: FormatoAudio;
  portada?: { f: number; formato: 'jpg' | 'png'; rotulo?: RotuloPortada | null };
  /** los subtítulos en archivo que van junto a lo exportado (o solos) */
  subs?: { sufijo: string; ext: 'srt' | 'vtt'; texto: string }[];
}

export const extDe = (t: { salida?: SalidaPedido }) => {
  const s = t.salida;
  if (!s || s.que === 'video') return s?.contenedor ?? 'mp4';
  return s.que === 'gif' ? 'gif' : s.que === 'audio' ? s.audio ?? 'wav' : s.que === 'portada' ? s.portada?.formato ?? 'jpg' : 'srt';
};
/** Las que no codifican vídeo */
export const otraSalida = (s?: SalidaPedido) => !!s && (s.que === 'audio' || s.que === 'portada' || s.que === 'subtitulos');
/** El vídeo que sale del motor necesita otro paso en el servidor */
export const derivaVideo = (s?: SalidaPedido) => !!s && (s.que === 'gif' || s.codec === 'hevc' || !!s.mbps || s.contenedor === 'mov');

let hevc: Promise<boolean> | null = null;
/** ¿Codifica WebCodecs HEVC por la tarjeta con calidad fija en este equipo? Se pregunta una vez */
export function puedeHevc(): Promise<boolean> {
  if (!hevc) hevc = (async () => {
    try {
      if (typeof VideoEncoder === 'undefined') return false;
      const r = await VideoEncoder.isConfigSupported({ codec: 'hvc1.1.6.L153.B0', width: 1920, height: 1080, hardwareAcceleration: 'prefer-hardware', bitrateMode: 'quantizer' } as VideoEncoderConfig);
      return !!r.supported;
    } catch { return false; }
  })();
  return hevc;
}

/** ¿Y el servidor? Sin tarjeta NVIDIA no lo hace el ffmpeg que trae Lua */
export const puedeHevcServidor = () => api<{ puede: boolean }>('/api/salidas/hevc').then((r) => r.puede, () => true);

/** Tras /terminar (o en lugar de él, si es HEVC de WebCodecs): el paso del servidor. Devuelve el nombre nuevo en salidas */
export async function derivar(t: Trabajo, tmp: string): Promise<string> {
  const s = t.salida!;
  if (s.que === 'gif') return (await api<{ salida: string }>('/api/salidas/derivar', { salida: tmp, tipo: 'gif', fps: s.gifFps })).salida;
  if (s.hevcDirecto) return (await api<{ salida: string }>('/api/salidas/derivar', { salida: tmp, tipo: 'hevc', contenedor: s.contenedor })).salida;
  return (await api<{ salida: string }>('/api/salidas/derivar', { salida: tmp, tipo: 'video', codec: s.codec, q: s.q, mbps: s.mbps, contenedor: s.contenedor })).salida;
}

/** Los subtítulos junto al archivo exportado, con su nombre y el sufijo del idioma */
export async function subsJunto(t: Trabajo, ruta: string): Promise<Hecho['extras']> {
  const out: Hecho['extras'] = [];
  for (const x of t.salida?.subs ?? []) {
    try { const r = await api<{ ruta: string }>('/api/salidas/texto', { pid: t.pid, junto: ruta, sufijo: x.sufijo, ext: x.ext, texto: x.texto }); out.push({ tipo: 'subtitulos', ruta: r.ruta }); }
    catch { /* el vídeo ya está: un subtítulo que no se escribe no lo tira */ }
  }
  return out;
}

const comprobar = (tmp: string) => api<{ bytes: number; pistas: PistaQC[]; errores_decodificado: string; sonoridad: Hecho['sonoridad'] }>(`/api/salidas/comprobar/${encodeURIComponent(tmp)}`);

/** Audio, portada y subtítulos sueltos: lo que no pasa por el codificador de vídeo. Deja el trabajo hecho o lanza */
export async function correrOtra(t: Trabajo, avisar: () => void, parado: () => void): Promise<Hecho> {
  const s = t.salida!, t0 = performance.now();
  const seg = () => (performance.now() - t0) / 1000;
  if (s.que === 'subtitulos') {
    t.estado = 'terminando'; t.fase = 'Escribiendo los subtítulos'; avisar();
    const extras: Hecho['extras'] = [];
    for (const x of s.subs ?? []) extras.push({ tipo: 'subtitulos', ruta: (await api<{ ruta: string }>('/api/salidas/texto', { pid: t.pid, nombre: t.nombre, sufijo: x.sufijo, ext: x.ext, texto: x.texto })).ruta });
    if (!extras.length) throw new Error('No hay subtítulos en ese tramo.');
    return { que: 'subtitulos', ruta: extras[0].ruta, segundos: seg(), fps: 0, bytes: s.subs!.reduce((a, x) => a + new Blob([x.texto]).size, 0), errores: '', sonoridad: null, extras: extras.slice(1) };
  }
  if (s.que === 'portada') {
    t.estado = 'exportando'; t.fase = 'Pintando la portada'; t.p = 0.2; avisar();
    const px = await pintarPortada(t.sec, s.portada!.f, { urlVideo: (rid) => urlMedia(rid, 'maestro'), ancho: t.ancho, alto: t.alto, rotulo: s.portada!.rotulo });
    parado();
    const b = new Uint8Array(await (await aImagen(px, t.ancho, t.alto, s.portada!.formato)).arrayBuffer());
    t.estado = 'terminando'; t.p = 1; t.fase = 'Guardando la portada'; avisar();
    const g = await api<{ ruta: string; bytes: number }>(`/api/salidas/imagen?pid=${encodeURIComponent(t.pid)}&nombre=${encodeURIComponent(t.nombre)}&ext=${s.portada!.formato}`, b);
    return { que: 'portada', ruta: g.ruta, segundos: seg(), fps: 0, bytes: g.bytes, errores: '', sonoridad: null, extras: [], imagen: { ancho: t.ancho, alto: t.alto } };
  }
  // solo el audio: la misma mezcla que la exportación (máster medido, limitador), en WAV de 24 bits, y el servidor lo
  // pasa a MP3 o AAC y mide la sonoridad con ffmpeg
  t.estado = 'preparando'; t.fase = 'Preparando el audio'; avisar();
  const R = t.rep(); if (!R) throw new Error('El editor se ha cerrado antes de empezar.');
  await R.cargarAudios(t.sec);
  const buffers = new Map<string, AudioBuffer>();
  for (const c of t.sec.audio) { const b = R.buffers.get(c.recurso); if (b) buffers.set(c.recurso, b); }
  if (!buffers.size) throw new Error('Esta secuencia no tiene nada que suene.');
  const sec = { ...t.sec, master_db: await medirMaster(t.sec, buffers) };
  parado();
  t.estado = 'exportando'; t.fase = 'Mezclando'; t.p = 0.1; avisar();
  const wav = aWav(await mezclar(sec, buffers, t.desde, t.hasta));
  parado();
  let tmp = `aud_${t.pid}_${Date.now()}.wav`;
  const TROZO = 8 * 1024 * 1024;
  try {
    for (let pos = 0; pos < wav.length; pos += TROZO) {
      parado();
      await api(`/api/salida/${encodeURIComponent(tmp)}?pos=${pos}&nuevo=${pos ? 0 : 1}`, wav.subarray(pos, pos + TROZO));
      t.p = 0.1 + 0.8 * Math.min(1, (pos + TROZO) / wav.length); t.fase = 'Guardando'; avisar();
    }
    t.estado = 'terminando'; t.p = 1; t.fase = s.audio === 'wav' ? 'Comprobando el audio' : 'Codificando y midiendo la sonoridad'; avisar();
    tmp = (await api<{ salida: string }>('/api/salidas/derivar', { salida: tmp, tipo: 'audio', formato: s.audio })).salida;
    const c = await comprobar(tmp);
    const g = await api<{ ruta: string }>('/api/salidas/llevar', { pid: t.pid, salida: tmp, nombre: t.nombre, ext: s.audio });
    tmp = '';
    return { que: 'audio', ruta: g.ruta, segundos: seg(), fps: 0, bytes: c.bytes, errores: c.errores_decodificado, extras: [],
      audio: c.pistas.find((x) => x.tipo === 'audio'), sonoridad: c.sonoridad ?? null };
  } finally {
    if (tmp) void api(`/api/salida/${encodeURIComponent(tmp)}`, undefined, 'DELETE').catch(() => {});
  }
}

export { comprobar as comprobarSalida };
