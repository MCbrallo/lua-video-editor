// Lua · portada (salidas). Un fotograma de la secuencia pintado con pintar(), la misma función de la vista
// previa y de la exportación, al tamaño de la red. El rótulo de encima es un rótulo más de la secuencia para ese
// fotograma, así sale con la letra, el contorno y la sombra de su estilo como cualquier otro.
import type { ClipTexto, ClipVideo, EstiloRotulo, Secuencia } from './tipos';
import { FuenteVideo, Lectores } from './fuente';
import { Pintor } from './pintor';
import { Textos } from './texto';
import { pintar, type Proveedor } from './pintar';

export interface RotuloPortada { texto: string; estilo: EstiloRotulo; sitio: 'estilo' | 'arriba' | 'centro' | 'abajo' }

/** Los píxeles (RGBA, de arriba abajo) del fotograma f a ancho×alto, con el rótulo si lo hay */
export async function pintarPortada(sec: Secuencia, f: number, o: { urlVideo: (rid: string) => string; ancho: number; alto: number; rotulo?: RotuloPortada | null }): Promise<Uint8Array> {
  const W = o.ancho, H = o.alto;
  const lienzo = new OffscreenCanvas(W, H);
  const pintor = new Pintor(lienzo, W, H);
  const textos = new Textos();
  const fuentes = new Map<string, Promise<FuenteVideo>>();
  const fuente = (rid: string) => { let x = fuentes.get(rid); if (!x) { x = new FuenteVideo(o.urlVideo(rid)).abrir(); fuentes.set(rid, x); } return x; };
  let s = sec;
  if (o.rotulo?.texto.trim()) {
    // empieza mucho antes y acaba mucho después: sin animación de entrada ni de salida en la portada
    const t: ClipTexto = { id: 'portada', en: f - 100000, dur: 200000, texto: o.rotulo.texto.trim(), estilo: o.rotulo.estilo, z: 3e6 };
    if (o.rotulo.sitio !== 'estilo') {
      const d = textos.dibujado(t, W, H), meta = { arriba: 0.2, centro: 0.5, abajo: 0.8 }[o.rotulo.sitio] * H;
      t.transform = { y: [[0, 0.5 + (meta - (d.caja[1] + d.caja[3]) / 2) / H]] };
    }
    s = { ...sec, textos: [...sec.textos, t] };
  }
  const lectores = new Lectores(s, fuente, { simple: true });
  const prov: Proveedor = { cierra: false, muestra: (clip: ClipVideo, t: number) => lectores.muestra(clip, t) };
  try {
    await pintar(s, f, prov, pintor, textos);
    return pintor.leer();
  } finally {
    lectores.cerrar();
    for (const x of fuentes.values()) void x.then((y) => y.cerrar()).catch(() => {});
  }
}

/** Los píxeles a JPG (calidad 0,92) o PNG */
export async function aImagen(px: Uint8Array, W: number, H: number, formato: 'jpg' | 'png'): Promise<Blob> {
  const c = new OffscreenCanvas(W, H), g = c.getContext('2d')!;
  g.putImageData(new ImageData(new Uint8ClampedArray(px), W, H), 0, 0);
  return c.convertToBlob(formato === 'png' ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.92 });
}
