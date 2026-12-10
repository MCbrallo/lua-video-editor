// Lua · un segundo pintor para el visor. Pinta un fotograma suelto con la misma pintar() que la vista previa y la
// exportación, en otro lienzo y desde otra fuente: el original (o su maestro) a tamaño de la secuencia para ver a
// calidad completa al parar, o la copia ligera para el «antes» de comparar. Solo fotogramas parados: al reproducir
// manda el reproductor con sus copias ligeras.
import { FuenteVideo } from '../motor/fuente';
import { Pintor } from '../motor/pintor';
import { Textos } from '../motor/texto';
import { pintar, type Proveedor } from '../motor/pintar';
import type { Secuencia } from '../motor/tipos';

export class PintorAparte {
  readonly pintor: Pintor;
  readonly textos = new Textos();
  private fuentes = new Map<string, Promise<FuenteVideo>>();
  private ocupado = false;
  private pendiente: { sec: Secuencia; f: number; listo: (ok: boolean) => void } | null = null;
  private cerrado = false;

  constructor(readonly lienzo: HTMLCanvasElement, ancho: number, alto: number, private url: (rid: string) => string) {
    this.pintor = new Pintor(lienzo, ancho, alto);
  }

  private fuente(rid: string) {
    let f = this.fuentes.get(rid);
    if (!f) {
      f = new FuenteVideo(this.url(rid)).abrir();
      f.catch(() => this.fuentes.delete(rid));
      this.fuentes.set(rid, f);
    }
    return f;
  }

  /** Pinta el fotograma f de sec. Si llega otro pedido mientras pinta, este se salta y solo se pinta el último, como en
   *  el reproductor. Devuelve true si lo que queda en el lienzo es justo lo pedido */
  pintar(sec: Secuencia, f: number): Promise<boolean> {
    return new Promise((listo) => {
      if (this.pendiente) this.pendiente.listo(false);
      this.pendiente = { sec, f, listo };
      void this.siguiente();
    });
  }

  private async siguiente() {
    if (this.ocupado || !this.pendiente || this.cerrado) return;
    const { sec, f, listo } = this.pendiente;
    this.pendiente = null;
    this.ocupado = true;
    let ok = false;
    try {
      const prov: Proveedor = { cierra: true, muestra: async (clip, t) => (await this.fuente(clip.recurso)).muestra(t) };
      await pintar(sec, f, prov, this.pintor, this.textos);
      ok = !this.pendiente;
    } catch { ok = false; }
    this.ocupado = false;
    listo(ok);
    void this.siguiente();
  }

  /** Cierra las fuentes de los medios que ya no están en la secuencia, para no dejar lectores abiertos */
  soltar(sec: Secuencia) {
    const usados = new Set(sec.video.map((c) => c.recurso));
    for (const [rid, f] of this.fuentes) if (!usados.has(rid)) { this.fuentes.delete(rid); void f.then((x) => x.cerrar()).catch(() => {}); }
  }

  cerrar() {
    this.cerrado = true;
    if (this.pendiente) { this.pendiente.listo(false); this.pendiente = null; }
    for (const f of this.fuentes.values()) void f.then((x) => x.cerrar()).catch(() => {});
    this.fuentes.clear();
    // suelta el contexto de WebGL, que el navegador tiene pocos
    (this.pintor.gl.getExtension('WEBGL_lose_context') as { loseContext(): void } | null)?.loseContext();
  }
}

/** La secuencia sin efectos ni color de la cámara: el «antes» de comparar. Con clips elegidos, solo en esos */
export function sinRetoques(sec: Secuencia, ids: string[] | null): Secuencia {
  const toca = (id: string) => !ids || !ids.length || ids.includes(id);
  return {
    ...sec,
    video: sec.video.map((c) => (toca(c.id) ? { ...c, efectos: undefined, color: undefined, correccion: undefined } : c)),
    imagenes: sec.imagenes?.map((c) => (toca(c.id) ? { ...c, efectos: undefined, correccion: undefined } : c)),
    // sin la corrección de color ni las capas de ajuste (color)
    ajustes: sec.ajustes?.filter((a) => !toca(a.id)),
  };
}
