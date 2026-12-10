// Lua · con qué codifica la exportación en este equipo. Antes solo valía la tarjeta gráfica con calidad fija, y en un
// Windows sin ella no se podía exportar (lo encontró la prueba en la máquina vacía). Se pregunta de mejor a peor y se usa lo
// primero que hay: la gráfica con calidad fija, la gráfica por tasa, y la CPU de las dos maneras.
export interface Codificador { acel: HardwareAcceleration; fija: boolean; bitrate: number }

/** El nivel de H.264 que hace falta para ese tamaño y esa cadencia (tabla A-1 de la norma, macrobloques por segundo y por fotograma) */
export function nivelAvc(w: number, h: number, fps: number): string {
  const mb = Math.ceil(w / 16) * Math.ceil(h / 16), s = mb * fps;
  for (const [n, porSeg, porFoto] of [['28', 245760, 8192], ['2a', 522240, 8704], ['32', 589824, 22080], ['33', 983040, 36864], ['34', 2073600, 36864]] as const)
    if (s <= porSeg && mb <= porFoto) return n;
  return '3e';
}

/** La tasa que da más o menos la misma calidad que el cuantizador. Sale de lo (a 1080 por 1920 y 30 f/s, 18 son unos
 *  20 Mb/s). Seis puntos de cuantizador doblan o parten la tasa, y con más píxeles por segundo hace falta algo menos por píxel */
export const tasaDe = (q: number, w: number, h: number, fps: number) =>
  Math.round(Math.min(120e6, Math.max(2e6, 20e6 * ((w * h * fps) / (1920 * 1080 * 30)) ** 0.85 * 2 ** ((18 - q) / 6))));

type Pregunta = (c: VideoEncoderConfig) => Promise<boolean>;
const alNavegador: Pregunta = async (c) => { try { return !!(await VideoEncoder.isConfigSupported(c)).supported; } catch { return false; } };

export async function elegirCodificador(codec: 'avc' | 'hevc', w: number, h: number, fps: number, q: number, sabe: Pregunta = alNavegador): Promise<Codificador> {
  const bitrate = tasaDe(q, w, h, fps);
  const base = { codec: codec === 'hevc' ? 'hvc1.1.6.L153.B0' : `avc1.6400${nivelAvc(w, h, fps)}`, width: w, height: h, framerate: fps, bitrate, latencyMode: 'quality' };
  for (const acel of ['prefer-hardware', 'no-preference'] as const) for (const fija of [true, false])
    if (await sabe({ ...base, hardwareAcceleration: acel, bitrateMode: fija ? 'quantizer' : 'variable' } as VideoEncoderConfig)) return { acel, fija, bitrate };
  return { acel: 'no-preference', fija: false, bitrate };   // nadie dice que sí: se intenta y, si falla, el error lo explica
}
