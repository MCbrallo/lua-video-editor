// Lua · oír al arrastrar el cabezal (Preferencias, Edición). Al ojear o ir fotograma a fotograma con la
// preferencia puesta, suena un trocito de 80 ms de lo que hay en ese punto, como en Premiere y CapCut. Es solo una
// pista para el oído mientras se busca un corte: no pasa por el máster ni por los efectos, y no cambia nada de lo que
// se ve ni de lo que se exporta (eso sigue saliendo de pintar() y de la mezcla del reproductor).
import type { Secuencia } from '../motor/tipos';
import { pref } from './prefEdicion';

const TROZO = 0.08, ESPERA = 45;
let ctx: AudioContext | null = null;
let ultimo = 0;

export function oirEn(f: number, sec: Secuencia, buffers: Map<string, AudioBuffer> | undefined) {
  if (!pref().oirArrastre || !buffers) return;
  const ahora = performance.now();
  if (ahora - ultimo < ESPERA) return;   // al arrastrar llegan muchos; uno cada 45 ms basta
  ultimo = ahora;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const fps = sec.fps;
    for (const a of sec.audio) {
      if (f < a.en || f >= a.en + a.dur) continue;
      const b = buffers.get(a.recurso); if (!b) continue;
      const vel = a.vel ?? 1, t = a.desde + ((f - a.en) / fps) * vel;
      if (t < 0 || t >= b.duration) continue;
      const db = a.volumen && a.volumen.length > 1 ? a.volumen[0][1] : a.volumen_db ?? a.volumen?.[0]?.[1] ?? 0;
      const g = ctx.createGain(), s = ctx.createBufferSource(), t0 = ctx.currentTime;
      s.buffer = b; s.playbackRate.value = vel;
      // un fundido de 8 ms a cada lado para que no chasquee
      const v = Math.pow(10, db / 20) * 0.8;
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(v, t0 + 0.008);
      g.gain.setValueAtTime(v, t0 + TROZO - 0.008); g.gain.linearRampToValueAtTime(0, t0 + TROZO);
      s.connect(g).connect(ctx.destination);
      s.start(t0, t, TROZO * vel);
    }
  } catch { /* sin audio en este equipo: no pasa nada */ }
}
