// Lua · clips compuestos como una capa (cabos). Al compilar, los clips de dentro de un compuesto se abren en
// la secuencia con su tiempo de fuera (proyecto/compuesto.ts, aplanarCompuestos), así los lectores de vídeo los ven y
// los abren a tiempo. Pero lo de fuera del compuesto (transformación, animación, recorte, volteo, color, efectos,
// máscaras, fusión y croma) va sobre el conjunto, no sobre cada clip: una viñeta sobre dos capas que se solapan se pone
// una vez. Para eso pintar() pinta antes lo de dentro de cada compuesto con la misma pintar() en un lienzo propio con
// transparencia, y el compuesto pasa a ser un vídeo más cuyo fotograma es ese lienzo. Lo que se ve es lo que sale: la
// vista previa y la exportación pasan por aquí igual.
import type { VideoSample } from 'mediabunny';
import type { ClipVideo, Secuencia, Transform, ValoresParam } from './tipos';
import type { Animacion } from './animaciones';
import { Pintor } from './pintor';
import type { Proveedor } from './pintar';
import type { Textos } from './texto';
import type { Correccion } from './colorClip';
import type { Mascara } from './mascaras';
import type { Croma } from './croma';

/** Un compuesto ya compilado: su tramo de fuera, su capa y lo que lleva encima */
export interface ClipGrupo {
  id: string; en: number; dur: number; z?: number;
  transform?: Transform; recorte?: [number, number, number, number]; voltear?: { h?: boolean; v?: boolean };
  efectos?: { tipo: string; intensidad: number; p?: ValoresParam }[]; animacion?: Animacion; correccion?: Correccion;
  mascaras?: Mascara[]; fusion?: string; croma?: Croma;
}

/** El lienzo de un compuesto: un Pintor con transparencia que limpia a transparente, para que se vea lo de debajo */
class PintorGrupo extends Pintor {
  constructor(ancho: number, alto: number) {
    const cv = new OffscreenCanvas(ancho, alto);
    // el contexto se pide antes con alfa: el de Pintor lo pide sin él y recibe este (el mismo tipo devuelve el mismo)
    cv.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: true });
    super(cv, ancho, alto);
  }
  override limpiar() { const gl = this.gl; gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
}
// uno por cada pintor (y por nivel, si un compuesto lleva otro dentro), con el tamaño de su lienzo
const hijos = new WeakMap<Pintor, PintorGrupo>();
function hijoDe(p: Pintor): PintorGrupo {
  let h = hijos.get(p);
  if (!h || h.ancho !== p.ancho || h.alto !== p.alto) { h = new PintorGrupo(p.ancho, p.alto); hijos.set(p, h); }
  return h;
}

/** El compuesto al que pertenece un id de dentro (`X/c`, o `X/Y/c` si va en otro dentro de X): el más largo */
function dueno(id: string, ids: string[]): string | undefined {
  let d: string | undefined;
  for (const g of ids) if (id.startsWith(`${g}/`) && (!d || g.length > d.length)) d = g;
  return d;
}

type Pintar = (sec: Secuencia, f: number, prov: Proveedor, pintor: Pintor, textos: Textos) => Promise<void>;

/** Lo llama pintar() al empezar. Pinta lo de dentro de cada compuesto que se ve en f y devuelve la secuencia con esos
 *  clips cambiados por un vídeo por compuesto, el proveedor que da su fotograma y cerrar(), que suelta los fotogramas
 *  al acabar. null si no hay compuestos */
export async function prepararGrupos(sec: Secuencia, f: number, prov: Proveedor, pintor: Pintor, textos: Textos, pintar: Pintar):
  Promise<{ sec: Secuencia; prov: Proveedor; cerrar: () => void } | null> {
  const gs = sec.grupos;
  if (!gs?.length) return null;
  const ids = gs.map((g) => g.id);
  // los de arriba del todo en esta secuencia: los que no van dentro de otro de la lista
  const arriba = gs.filter((g) => !dueno(g.id, ids));
  const de = (id: string, g: string) => id.startsWith(`${g}/`);
  const fuera = <T extends { id: string }>(l: T[] | undefined) => l?.filter((c) => !dueno(c.id, ids));
  const frames = new Map<string, VideoFrame>();
  const hijo = hijoDe(pintor);
  for (const g of arriba) {
    if (f < g.en || f >= g.en + g.dur) continue;
    const dentro = <T extends { id: string }>(l: T[] | undefined) => l?.filter((c) => de(c.id, g.id));
    const sub: Secuencia = { ...sec, video: dentro(sec.video)!, imagenes: dentro(sec.imagenes), textos: dentro(sec.textos)!, formas: dentro(sec.formas),
      ajustes: dentro(sec.ajustes), grupos: dentro(sec.grupos), subtitulos: [] };
    await pintar(sub, f, prov, hijo, textos);
    // una copia del lienzo: el mismo pintor sirve para el siguiente compuesto
    frames.set(g.id, new VideoFrame(hijo.lienzo as OffscreenCanvas, { timestamp: 0 }));
  }
  const capas: ClipVideo[] = arriba.filter((g) => frames.has(g.id)).map((g) => ({
    id: g.id, recurso: `grupo:${g.id}`, en: g.en, dur: g.dur, desde: 0, z: g.z,
    ...(g.transform ? { transform: g.transform } : {}), ...(g.recorte ? { recorte: g.recorte } : {}), ...(g.voltear ? { voltear: g.voltear } : {}),
    ...(g.efectos?.length ? { efectos: g.efectos } : {}), ...(g.animacion ? { animacion: g.animacion } : {}), ...(g.correccion ? { correccion: g.correccion } : {}),
    ...(g.mascaras?.length ? { mascaras: g.mascaras } : {}), ...(g.fusion ? { fusion: g.fusion } : {}), ...(g.croma ? { croma: g.croma } : {}),
  }));
  // el fotograma del compuesto como una muestra de vídeo: pintar() solo usa su giro, toVideoFrame() y close()
  const muestra = (id: string) => { const fr = frames.get(id)!; return { rotation: 0, toVideoFrame: () => fr.clone(), close: () => {} } as unknown as VideoSample; };
  return {
    sec: { ...sec, video: [...fuera(sec.video)!, ...capas], imagenes: fuera(sec.imagenes), textos: fuera(sec.textos)!, formas: fuera(sec.formas), ajustes: fuera(sec.ajustes), grupos: undefined },
    prov: { cierra: prov.cierra, muestra: (c, t) => (frames.has(c.id) && c.recurso.startsWith('grupo:') ? Promise.resolve(muestra(c.id)) : prov.muestra(c, t)) },
    cerrar: () => { frames.forEach((x) => x.close()); frames.clear(); },
  };
}
