// Lua · Ajustar bajo la voz, la parte que suena. Mezcla aparte, sin tiempo real, la voz (las pistas con
// papel de voz) y la música del clip, mide las dos cada 10 ms con rider.ts y devuelve las claves de volumen del clip.
// Usa la misma programación de audio que la vista previa y la exportación (motor\audio.ts), así que mide lo que suena.
import { programar } from '../motor/audio';
import type { Clave, Secuencia } from '../motor/tipos';
import { fpsDe, segundosDesde, velocidad, type Proyecto, type SecuenciaP } from '../proyecto/modelo';
import * as R from '../proyecto/rider';

const TASA = 16000;   // para medir niveles cada 10 ms basta

async function mezclaSola(sec: Secuencia, audio: Secuencia['audio'], buffers: Map<string, AudioBuffer>, desde: number, hasta: number) {
  const n = Math.max(1, Math.round(((hasta - desde) / sec.fps) * TASA));
  const ctx = new OfflineAudioContext({ numberOfChannels: 1, length: n, sampleRate: TASA });
  programar(ctx, { ...sec, audio }, buffers, desde, 0, ctx.destination, hasta, false);
  const b = await ctx.startRendering();
  return b.getChannelData(0);
}

/** La huella de lo que el ajuste tuvo en cuenta: dónde están la voz y la música. Si cambia, hay que ajustar otra vez. */
export function huellaVoz(s: SecuenciaP, clipId: string) {
  const voz = new Set(s.pistas.filter((p) => p.papel === 'voz').map((p) => p.id));
  const m = s.clips.find((c) => c.id === clipId);
  const partes = s.clips.filter((c) => voz.has(c.pista) && !c.desactivado).map((c) => `${c.en}:${c.dur}:${c.desde?.join('/')}:${c.volumen?.[0]?.[1] ?? 0}`).sort();
  return `${m?.en}:${m?.dur}:${m?.desde?.join('/')}|${partes.join(',')}`;
}

export async function ajustarBajoLaVoz(P: Proyecto, sec: Secuencia, clipId: string, buffers: Map<string, AudioBuffer>, op = R.RIDER_CHARLA):
  Promise<{ claves: Clave[]; antes: ReturnType<typeof R.informe>; despues: ReturnType<typeof R.informe>; base: number; huella: string }> {
  const s = P.secuencias[0], fps = fpsDe(s);
  const c = s.clips.find((x) => x.id === clipId);
  const mc = sec.audio.find((x) => x.id === clipId);
  if (!c || !mc) throw new Error('El clip no suena (¿pista en silencio o desactivado?)');
  if (!buffers.has(mc.recurso)) throw new Error('La música todavía se está cargando');
  const voz = new Set(s.pistas.filter((p) => p.papel === 'voz').map((p) => p.id));
  const deVoz = new Set(s.clips.filter((x) => voz.has(x.pista)).map((x) => x.id));
  const voces = sec.audio.filter((x) => deVoz.has(x.id) && x.en < mc.en + mc.dur && x.en + x.dur > mc.en);
  if (!voces.length) throw new Error('No hay voz debajo de la música');
  if (voces.some((x) => !buffers.has(x.recurso))) throw new Error('La voz todavía se está cargando');
  const v = await mezclaSola(sec, voces, buffers, mc.en, mc.en + mc.dur);
  const m = await mezclaSola(sec, [{ ...mc, volumen: undefined, volumen_db: 0, fundidos: [0, 0] }], buffers, mc.en, mc.en + mc.dur);
  const V = R.nivel([v], TASA), M0 = R.nivel([m], TASA), h = R.habla(V);
  const base = R.gananciaAuto(V, M0, h, op.huecos);
  const M = M0.map((x) => x + base);
  // antes: la música con el volumen fijo que tenía
  const fijo = c.volumen?.length === 1 ? c.volumen[0][1] : (c.rider?.base ?? -14);
  const antes = R.informe(V, M0.map((x) => x + fijo), h);
  const g = R.curva(V, M, h, op.objetivo, op.techo);
  // las claves van en fotogramas de la fuente (modelo.ts, Clip.volumen)
  const d0 = segundosDesde(c) * fps;
  const rel = R.aClaves(g, base, fps);
  const claves = rel.map(([f, x]) => [Math.round((f * velocidad(c) + d0) * 100) / 100, x] as Clave);
  // lo que de verdad suena con esas claves, por el mismo camino que la vista previa y la exportación (no la curva
  // teórica): así el número que se enseña es el del MP4
  const mf = await mezclaSola(sec, [{ ...mc, volumen: rel, volumen_db: base, fundidos: [0, 0] }], buffers, mc.en, mc.en + mc.dur);
  const despues = R.informe(V, R.nivel([mf], TASA), h);
  return { claves, antes, despues, base, huella: huellaVoz(s, clipId) };
}
