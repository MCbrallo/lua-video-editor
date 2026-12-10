// Lua · salidas. Lo que no depende de la pantalla: ajustes a mano
// (resolución, cadencia, calidad, códec y contenedor), GIF, solo audio, subtítulos en SRT y VTT (también bilingües),
// medidas de la portada y el kit de serie. Funciones puras sobre la secuencia compilada, como entrega.ts.
import type { CapaSubtitulos, Secuencia } from '../motor/tipos';
import type { Proyecto, SecuenciaP } from './modelo';

export type QueSale = 'video' | 'gif' | 'audio' | 'portada' | 'subtitulos';
export const QUE_SALE: { id: QueSale; nombre: string; ayuda: string }[] = [
  { id: 'video', nombre: 'Vídeo', ayuda: 'El vídeo con su audio, para uno o varios destinos' },
  { id: 'gif', nombre: 'GIF', ayuda: 'Un tramo corto en bucle, sin sonido' },
  { id: 'audio', nombre: 'Solo el audio', ayuda: 'La mezcla final, con la misma sonoridad que el vídeo' },
  { id: 'portada', nombre: 'Portada', ayuda: 'Un fotograma como imagen, con un rótulo encima si quieres' },
  { id: 'subtitulos', nombre: 'Solo los subtítulos', ayuda: 'Los subtítulos en SRT y VTT, sin vídeo' },
];

// ------------------------------------------------------------ ajustes a mano
export type Calidad = 'baja' | 'recomendada' | 'alta' | 'maxima' | 'tasa';
export interface AjustesManual {
  /** lado corto en píxeles. 0, el del destino */
  lado: number;
  /** f/s de salida. 0, los de la secuencia */
  fps: number;
  calidad: Calidad;
  /** con calidad «tasa», en Mb/s */
  mbps: number;
  codec: 'h264' | 'hevc';
  contenedor: 'mp4' | 'mov';
}
export const AJUSTES_BASE: AjustesManual = { lado: 0, fps: 0, calidad: 'recomendada', mbps: 16, codec: 'h264', contenedor: 'mp4' };
export const LADOS = [480, 720, 1080, 1440, 2160];
export const FPS_SALIDA = [24, 25, 30, 50, 60];
export const CALIDADES: { id: Calidad; nombre: string; ayuda: string }[] = [
  { id: 'baja', nombre: 'Ligera', ayuda: 'Pesa poco. Para mandar o revisar' },
  { id: 'recomendada', nombre: 'Recomendada', ayuda: 'La de siempre. Muy por encima de lo que piden las redes' },
  { id: 'alta', nombre: 'Alta', ayuda: 'Para archivar o para volver a montar' },
  { id: 'maxima', nombre: 'Máxima', ayuda: 'Casi sin pérdida. Pesa mucho' },
  { id: 'tasa', nombre: 'A medida', ayuda: 'Los Mb/s que digas. Se codifica otra vez en el servidor con la tarjeta' },
];
export const esManual = (a: AjustesManual) => a.lado !== 0 || a.fps !== 0 || a.calidad !== 'recomendada' || a.codec !== 'h264' || a.contenedor !== 'mp4';

const par = (x: number) => Math.max(2, Math.round(x / 2) * 2);
/** Las medidas con otro lado corto, en la forma del destino. Nunca más de 4096 por lado */
export function conLado(ancho: number, alto: number, lado: number): { ancho: number; alto: number } {
  if (!lado) return { ancho, alto };
  const k = Math.min(lado / Math.min(ancho, alto), 4096 / Math.max(ancho, alto));
  return { ancho: par(ancho * k), alto: par(alto * k) };
}
export const nombreLado = (l: number) => (l === 2160 ? '4K' : l === 1440 ? '2K' : `${l}p`);

/** El cuantizador de WebCodecs (la calidad se fija así, no con la tasa). En 4K, dos puntos más, como antes.
 *  Para HEVC se usa la misma escala, que da archivos más pequeños con la misma calidad */
export function cuantizadorDe(c: Calidad, codec: 'h264' | 'hevc', lado: number, revision = false): number {
  if (revision) return 26;
  const base = { baja: 26, recomendada: 18, alta: 15, maxima: 12, tasa: 14 }[c] + (codec === 'hevc' ? 4 : 0);
  return base + (lado > 1600 && c !== 'maxima' && c !== 'tasa' ? 2 : 0);
}
/** Mb/s aproximados para el resumen (: 19 a 1080×1920 y 30 f/s con el 18) */
export function mbpsAprox(a: AjustesManual, ancho: number, alto: number, fps: number, revision = false) {
  if (a.calidad === 'tasa') return a.mbps;
  const k = revision ? 0.3 : { baja: 0.3, recomendada: 1, alta: 1.6, maxima: 2.6, tasa: 1 }[a.calidad];
  return (19 * ancho * alto) / (1080 * 1920) * Math.sqrt(fps / 30) * k * (a.codec === 'hevc' ? 0.6 : 1);
}

// ------------------------------------------------------------ GIF
export const GIF_LADOS = [240, 320, 480, 720];
export const GIF_FPS = [10, 12, 15, 20, 25];
export const GIF_DUR = [2, 3, 5, 8, 10, 15];
export const GIF_MAX_S = 20;
/** Peso aproximado de un GIF con buena paleta (de 0,08 a 0,12 bytes por píxel y fotograma en vídeo real) */
export const gifBytes = (w: number, h: number, fps: number, s: number) => w * h * fps * s * 0.1;

// ------------------------------------------------------------ solo audio
export type FormatoAudio = 'wav' | 'mp3' | 'm4a';
export const AUDIOS: { id: FormatoAudio; nombre: string; ayuda: string; kbps: number }[] = [
  { id: 'wav', nombre: 'WAV, 48 kHz y 24 bits', ayuda: 'Sin pérdida. Para otro programa o para archivar', kbps: 2304 },
  { id: 'mp3', nombre: 'MP3 a 320 kb/s', ayuda: 'El que abre cualquier cosa', kbps: 320 },
  { id: 'm4a', nombre: 'AAC en M4A a 256 kb/s', ayuda: 'Más fino que el MP3 al mismo peso. Para pódcast y Apple', kbps: 256 },
];

/** Un AudioBuffer como WAV de 24 bits (el formato de trabajo de los estudios). Los valores ya vienen limitados */
export function aWav(b: { numberOfChannels: number; sampleRate: number; length: number; getChannelData(i: number): Float32Array }): Uint8Array {
  const nc = b.numberOfChannels, n = b.length, bps = 3, datos = n * nc * bps;
  const out = new Uint8Array(44 + datos), v = new DataView(out.buffer);
  const txt = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  txt(0, 'RIFF'); v.setUint32(4, 36 + datos, true); txt(8, 'WAVE'); txt(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nc, true); v.setUint32(24, b.sampleRate, true);
  v.setUint32(28, b.sampleRate * nc * bps, true); v.setUint16(32, nc * bps, true); v.setUint16(34, 24, true);
  txt(36, 'data'); v.setUint32(40, datos, true);
  const ch = Array.from({ length: nc }, (_, i) => b.getChannelData(i));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < nc; c++) {
    const x = Math.max(-1, Math.min(1, ch[c][i])), q = Math.round(x < 0 ? x * 0x800000 : x * 0x7FFFFF);
    out[o] = q & 255; out[o + 1] = (q >> 8) & 255; out[o + 2] = (q >> 16) & 255; o += 3;
  }
  return out;
}

// ------------------------------------------------------------ subtítulos en archivo
export type ModoSubs = 'quemados' | 'ambos' | 'archivo' | 'nada';
export const MODOS_SUBS: { id: ModoSubs; nombre: string; ayuda: string }[] = [
  { id: 'quemados', nombre: 'En la imagen', ayuda: 'Pintados en el vídeo, como los ves' },
  { id: 'ambos', nombre: 'En la imagen y en archivo', ayuda: 'Pintados, y además en SRT y VTT junto al vídeo' },
  { id: 'archivo', nombre: 'Solo en archivo', ayuda: 'El vídeo limpio y los subtítulos en SRT y VTT, para subirlos aparte' },
  { id: 'nada', nombre: 'Sin subtítulos', ayuda: 'El vídeo limpio y nada más' },
];
export type Bilingue = 'pistas' | 'lineas';
export interface Cue { a: number; b: number; texto: string }

/** Los bloques de una pista de subtítulos como frases con su tiempo en segundos del archivo (desde el tramo) */
export function cuesDe(capa: CapaSubtitulos, fps: number, desde: number, hasta: number): Cue[] {
  const out: Cue[] = [];
  for (const B of capa.bloques) {
    const a = Math.max(B.f0, desde), b = Math.min(B.f1, hasta);
    if (b <= a) continue;
    const texto = B.i.map((i) => capa.palabras[i]?.t ?? '').join(' ').replace(/\s+/g, ' ').trim();
    if (texto) out.push({ a: (a - desde) / fps, b: (b - desde) / fps, texto });
  }
  return out;
}

/** Dos pistas en dos líneas. Manda el tiempo de la primera: cada frase de la segunda va debajo de la frase de la
 *  primera con la que más se pisa, así no salen trocitos de una décima cuando las dos pistas no cortan igual. Lo de la
 *  segunda que no se pisa con nada sale solo, en su tiempo */
export function dosLineas(A: Cue[], B: Cue[]): Cue[] {
  const debajo = A.map(() => [] as string[]);
  const solos: Cue[] = [];
  for (const b of B) {
    let mejor = -1, max = 0;
    A.forEach((a, i) => { const o = Math.min(a.b, b.b) - Math.max(a.a, b.a); if (o > max) { max = o; mejor = i; } });
    if (mejor >= 0) debajo[mejor].push(b.texto); else solos.push({ ...b });
  }
  const out = A.map((a, i) => ({ a: a.a, b: a.b, texto: [a.texto, debajo[i].join(' ')].filter(Boolean).join('\n') }));
  return [...out, ...solos].sort((x, y) => x.a - y.a);
}

const dd = (x: number, n = 2) => String(x).padStart(n, '0');
const reloj = (s: number, sep: string) => {
  const ms = Math.round(s * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, x = Math.floor(ms / 1000) % 60;
  return `${dd(h)}:${dd(m)}:${dd(x)}${sep}${dd(ms % 1000, 3)}`;
};
export const aSrt = (L: Cue[]) => L.map((c, i) => `${i + 1}\n${reloj(c.a, ',')} --> ${reloj(c.b, ',')}\n${c.texto}\n`).join('\n');
export const aVtt = (L: Cue[]) => `WEBVTT\n\n${L.map((c) => `${reloj(c.a, '.')} --> ${reloj(c.b, '.')}\n${c.texto}\n`).join('\n')}`;

/** El idioma de cada pista de subtítulos, por la transcripción de los medios de su voz ('es', 'gl'…; '' si no se sabe) */
export function idiomasSubs(P: Proyecto, s: SecuenciaP): Map<string, string> {
  const out = new Map<string, string>();
  for (const cfg of s.subtitulos ?? []) {
    const rid = s.clips.find((c) => c.pista === cfg.de && c.recurso && P.transcripciones?.[c.recurso])?.recurso;
    out.set(cfg.pista, (rid && P.transcripciones?.[rid]?.idioma) || '');
  }
  return out;
}
const NOMBRE_IDIOMA: Record<string, string> = { es: 'español', gl: 'gallego', en: 'inglés', pt: 'portugués', fr: 'francés', it: 'italiano', de: 'alemán', ca: 'catalán', eu: 'euskera' };
export const nombreIdioma = (x: string) => NOMBRE_IDIOMA[x] ?? x;

/** Los archivos de subtítulos de una secuencia compilada: sufijo (vacío o «_es») y texto de SRT y VTT */
export function archivosSubs(sec: Secuencia, idiomas: Map<string, string>, desde: number, hasta: number, bilingue: Bilingue): { sufijo: string; ext: 'srt' | 'vtt'; texto: string }[] {
  const capas = (sec.subtitulos ?? []).map((c) => ({ c, cues: cuesDe(c, sec.fps, desde, hasta) })).filter((x) => x.cues.length);
  if (!capas.length) return [];
  let juegos: { sufijo: string; cues: Cue[] }[];
  if (capas.length === 1) juegos = [{ sufijo: '', cues: capas[0].cues }];
  else if (bilingue === 'lineas') {
    const [a, b] = capas, ia = idiomas.get(a.c.id) || '', ib = idiomas.get(b.c.id) || '';
    juegos = [{ sufijo: ia && ib && ia !== ib ? `_${ia}_${ib}` : '_dos', cues: dosLineas(a.cues, b.cues) }];
  } else {
    const usados = new Set<string>();
    juegos = capas.map((x, i) => {
      let k = idiomas.get(x.c.id) || String(i + 1);
      if (usados.has(k)) k = `${k}${i + 1}`;
      usados.add(k);
      return { sufijo: `_${k}`, cues: x.cues };
    });
  }
  return juegos.flatMap((j) => [{ sufijo: j.sufijo, ext: 'srt' as const, texto: aSrt(j.cues) }, { sufijo: j.sufijo, ext: 'vtt' as const, texto: aVtt(j.cues) }]);
}

// ------------------------------------------------------------ portada
export const PORTADAS: { id: string; nombre: string; ayuda: string }[] = [
  { id: 'reels', nombre: 'Reels y TikTok', ayuda: 'La portada del vídeo vertical, a 1080×1920' },
  { id: 'youtube', nombre: 'YouTube', ayuda: 'La miniatura, a 1280×720. En vertical, la de Shorts a 1080×1920' },
  { id: 'publicacion', nombre: 'Publicación', ayuda: 'Para el muro, a 1080 de ancho en la forma de la secuencia' },
  { id: 'secuencia', nombre: 'Tamaño de la secuencia', ayuda: 'Las medidas de la secuencia, sin cambiar nada' },
];
/** Medidas de la portada para una red. Siempre en la forma de la secuencia, nunca con bandas */
export function medidasPortada(id: string, W: number, H: number): { ok: true; ancho: number; alto: number } | { ok: false; motivo: string } {
  const a = W / H;
  switch (id) {
    case 'reels': return a > 0.95 ? { ok: false, motivo: 'Solo en vertical' } : { ok: true, ancho: 1080, alto: par((1080 * H) / W) };
    case 'youtube': return a < 0.95 ? { ok: true, ancho: 1080, alto: par((1080 * H) / W) } : { ok: true, ancho: 1280, alto: par((1280 * H) / W) };
    case 'publicacion': return a < 0.74 || a > 1.92 ? { ok: false, motivo: a < 0.74 ? 'No en 9:16' : 'Demasiado ancho' } : { ok: true, ancho: 1080, alto: par((1080 * H) / W) };
    default: return { ok: true, ancho: W, alto: H };
  }
}
export type SitioRotulo = 'estilo' | 'arriba' | 'centro' | 'abajo';
export const SITIOS: { id: SitioRotulo; nombre: string }[] = [
  { id: 'estilo', nombre: 'Donde lo pone el estilo' }, { id: 'arriba', nombre: 'Arriba' }, { id: 'centro', nombre: 'En el centro' }, { id: 'abajo', nombre: 'Abajo' },
];

// ------------------------------------------------------------ kit de serie
/** Todo lo que se repite en los vídeos de una serie : qué sale, a dónde, con qué ajustes, los subtítulos,
 *  la portada y los estilos de los rótulos. Vive en la carpeta Kits y también en el proyecto (P.kit), así una
 *  plantilla guardada desde un proyecto de la serie lo lleva dentro */
export interface KitSerie {
  id: string;
  nombre: string;
  que: QueSale;
  destinos: string[];
  ajustes: AjustesManual;
  subs: { modo: ModoSubs; bilingue: Bilingue };
  capitulos?: boolean;
  creditos?: boolean;
  gif?: { lado: number; fps: number; dur: number };
  audio?: FormatoAudio;
  portada?: { red: string; formato: 'jpg' | 'png'; texto: string; estilo: string; sitio: SitioRotulo };
  /** los estilos de los rótulos y de los subtítulos de la serie (ids de estilos) */
  rotulos?: { texto?: string; subtitulos?: string };
  /** cómo se monta un vídeo de la serie. Con él, un proyecto nuevo con este kit sale montado al llegar su
   *  primer vídeo: se transcribe, se aplica el estilo y se ponen la entrada en el 0 y el cierre al final */
  serie?: SerieKit;
}

/** Lo que hace a una serie : sus letras van en `rotulos`; aquí el
 *  idioma de la voz, el formato, sus colores, que son los mandos de color de sus recetas (mismo id), y sus tres
 *  recetas. `textos` rellena los huecos de texto de la entrada y del cierre; lo que no está sale como en la receta */
export interface SerieKit {
  explica?: string;
  idioma: 'es' | 'gl' | 'en';
  /** nombres de la serie que Whisper debe conocer, además del glosario */
  vocabulario?: string[];
  formato?: { ancho: number; alto: number; fps: number };
  colores?: { id: string; nombre: string; valor: string }[];
  estilo?: { receta: string; preajuste?: string; mandos?: Record<string, number | string> };
  entrada?: { receta: string; textos?: Record<string, string> };
  cierre?: { receta: string; textos?: Record<string, string> };
}

/** Los estilos que usa la secuencia: el más repetido en los rótulos y el de la primera pista de subtítulos */
export function estilosDeSecuencia(s: SecuenciaP): { texto?: string; subtitulos?: string } {
  const n = new Map<string, number>();
  const textos = new Set(s.pistas.filter((p) => p.tipo === 'texto').map((p) => p.id));
  for (const c of s.clips) if (textos.has(c.pista) && c.estilo) n.set(c.estilo, (n.get(c.estilo) ?? 0) + 1);
  const texto = [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const subtitulos = s.subtitulos?.[0]?.estilo;
  return { ...(texto ? { texto } : {}), ...(subtitulos ? { subtitulos } : {}) };
}
/** Pone los estilos del kit en los rótulos y los subtítulos de la secuencia. Devuelve cuántas cosas cambió */
export function ponerEstilosKit(s: SecuenciaP, r: KitSerie['rotulos']): number {
  if (!r) return 0;
  let n = 0;
  const textos = new Set(s.pistas.filter((p) => p.tipo === 'texto').map((p) => p.id));
  if (r.texto) for (const c of s.clips) if (textos.has(c.pista) && c.texto !== undefined && c.estilo !== r.texto) { c.estilo = r.texto; n++; }
  if (r.subtitulos) for (const st of s.subtitulos ?? []) if (st.estilo !== r.subtitulos) { st.estilo = r.subtitulos; n++; }
  return n;
}
/** ¿Hay algo de los estilos del kit que la secuencia no tenga ya? */
export function faltanEstilosKit(s: SecuenciaP, r: KitSerie['rotulos']) {
  if (!r) return false;
  const c = structuredClone({ ...s, clips: s.clips.filter((x) => x.texto !== undefined), subtitulos: s.subtitulos });
  return ponerEstilosKit(c as SecuenciaP, r) > 0;
}

export const EXT: Record<QueSale, (a: AjustesManual, fa: FormatoAudio, fp: 'jpg' | 'png') => string> = {
  video: (a) => `.${a.contenedor}`, gif: () => '.gif', audio: (_a, fa) => `.${fa}`, portada: (_a, _f, fp) => `.${fp}`, subtitulos: () => '.srt',
};
