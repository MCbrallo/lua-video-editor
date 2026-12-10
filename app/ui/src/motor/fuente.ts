// Lua · lectura de vídeo con Mediabunny y WebCodecs.
// Dos formas de pedir fotogramas. `muestra(t)` para saltar a cualquier sitio (arrastrar el cabezal) y un lector
// secuencial para reproducir y exportar, que decodifica en orden y no vuelve atrás.
import type { ClipVideo, Secuencia } from './tipos';
import { tiempoFuente } from './pintar';
import { Input, ALL_FORMATS, UrlSource, BufferSource, VideoSampleSink, EncodedPacketSink, type VideoSample, type InputVideoTrack } from 'mediabunny';

export class FuenteVideo {
  readonly input: Input;
  pista!: InputVideoTrack;
  sink!: VideoSampleSink;
  ancho = 0;
  alto = 0;
  duracion = 0;
  /** la marca del primer fotograma. El tiempo 0 del motor es el primer fotograma, como en ffmpeg (el proxy empieza en 0
   *  y el original puede no hacerlo) */
  cero = 0;
  /** media separación entre fotogramas. Se pide el fotograma más cercano a t, no el último antes de t: con cadencia
   *  variable (el iPhone con poca luz) las marcas caen unos milisegundos a un lado u otro de la rejilla, y con «el
   *  último antes» medio vídeo salía un fotograma tarde. Es lo que hace ffmpeg al pasar a cadencia constante */
  medio = 0;

  constructor(src: string | ArrayBuffer) {
    this.input = new Input({ source: typeof src === 'string' ? new UrlSource(src) : new BufferSource(src), formats: ALL_FORMATS });
  }

  async abrir(): Promise<this> {
    const p = await this.input.getPrimaryVideoTrack();
    if (!p) throw new Error('El archivo no tiene vídeo');
    this.pista = p;
    // la maqueta de pruebas no tiene GPU (?sin_gpu)
    let acel: HardwareAcceleration = new URLSearchParams(location.search).has('sin_gpu') ? 'no-preference' : 'prefer-hardware';
    // Un H.264 4:4:4 o de 10 bits no lo descodifica la gráfica y con «prefer-hardware» Chrome no
    // pasa solo al de software, sino que falla («only supported by the software decoder»). La exportación del tráiler
    // se paraba en el primer medio así. Se pregunta antes y, si la gráfica no puede, se descodifica por software
    if (acel === 'prefer-hardware') {
      try {
        const cfg = await p.getDecoderConfig();
        if (cfg && !(await VideoDecoder.isConfigSupported({ ...cfg, hardwareAcceleration: 'prefer-hardware' })).supported) acel = 'no-preference';
      } catch { /* sin configuración que preguntar, se queda como estaba */ }
    }
    this.sink = new VideoSampleSink(p, { hardwareAcceleration: acel });
    this.ancho = p.displayWidth;
    this.alto = p.displayHeight;
    this.duracion = await p.computeDuration();
    this.cero = await p.getFirstTimestamp();
    this.medio = await medioFotograma(p);
    return this;
  }

  /** El fotograma que se ve en el segundo t. Quien lo pide lo cierra. */
  muestra(t: number): Promise<VideoSample | null> {
    // Si el editor se cierra mientras se busca un fotograma, la fuente ya está cerrada y no hay nada que enseñar.
    // Antes salía como «fallo sin atender» (InputDisposedError) en el registro
    return this.sink.getSample(this.cero + Math.max(0, t) + this.medio).catch((e) => {
      if (this.cerrada || /dispos/i.test(String(e?.name ?? '') + String(e?.message ?? ''))) return null;
      throw e;
    });
  }
  private cerrada = false;

  lector(t0: number, t1?: number): LectorSecuencial {
    return new LectorSecuencial(this.sink, this.cero + Math.max(0, t0), t1 === undefined ? undefined : this.cero + t1 + this.medio, this.cero + this.medio);
  }

  cerrar() {
    this.cerrada = true;
    this.input.dispose();
  }
}

/** Media separación típica entre fotogramas, por la mediana de las primeras marcas (sin leer los datos) */
async function medioFotograma(p: InputVideoTrack): Promise<number> {
  try {
    const s = new EncodedPacketSink(p); const ts: number[] = [];
    let k = await s.getFirstPacket({ metadataOnly: true });
    while (k && ts.length < 48) { ts.push(k.timestamp); k = await s.getNextPacket(k, { metadataOnly: true }); }
    ts.sort((a, b) => a - b);
    const d = ts.slice(1).map((t, i) => t - ts[i]).filter((x) => x > 1e-5).sort((a, b) => a - b);
    if (!d.length) return 1e-4;
    return Math.min(0.45 * d[d.length >> 1], 0.03);
  } catch { return 1e-4; }
}

export class LectorSecuencial {
  private it: AsyncGenerator<VideoSample, void, unknown>;
  private actual: VideoSample | null = null;
  private siguiente: VideoSample | null = null;
  private fin = false;
  // las peticiones van en fila: un lector abierto antes de tiempo (para no parar en el corte) puede estar todavía
  // descodificando cuando llega la primera de verdad
  private cola: Promise<unknown> = Promise.resolve();
  // cabos: cerrado mientras descodificaba (J con L sonando), lo que llegue después se cierra aquí. Sin esto
  // quedaba una muestra suelta y Mediabunny avisaba de que se recogía sin cerrar
  private cerrado = false;

  /** desplaza: el cero de la fuente más medio fotograma (FuenteVideo) */
  constructor(sink: VideoSampleSink, t0: number, t1: number | undefined, private desplaza = 1e-4) {
    this.it = sink.samples(t0, t1);
  }

  /** El fotograma más cercano a t (el último que empieza antes de t más medio fotograma). Es del lector, no se cierra fuera. */
  en(t: number): Promise<VideoSample | null> {
    if (this.cerrado) return Promise.resolve(null);
    const r = this.cola.then(() => this.avanzar(t + this.desplaza));
    this.cola = r.catch(() => {});
    return r;
  }

  private async avanzar(t: number): Promise<VideoSample | null> {
    while (!this.fin) {
      if (!this.siguiente) {
        const r = await this.it.next();
        if (this.cerrado) { if (!r.done) r.value.close(); return null; }
        if (r.done) { this.fin = true; break; }
        this.siguiente = r.value;
      }
      if (this.siguiente.timestamp <= t) {
        this.actual?.close();
        this.actual = this.siguiente;
        this.siguiente = null;
      } else break;
    }
    return this.actual;
  }

  cerrar() {
    this.cerrado = true;
    this.actual?.close();
    this.siguiente?.close();
    this.actual = this.siguiente = null;
    void this.it.return(undefined);
  }
}

/** Los lectores de una reproducción o de una exportación. Antes había uno por clip, abierto al llegar al clip y sin
 *  cerrar hasta el final. Con muchos cortes eso deja decenas de descodificadores abiertos y en cada corte se para a
 *  buscar el fotograma clave anterior. Aquí:
 *  1. Un clip que ya no se ve cierra su lector.
 *  2. Un clip que sigue a otro de la misma toma hereda su lector si su principio está un poco más adelante en la
 *     fuente (un corte con Ctrl+B, o una pausa quitada). Seguir descodificando es más barato que buscar otra vez.
 *  3. Un clip que va a empezar y no puede heredar abre su lector unos fotogramas antes, así el corte no espera.
 *  `simple` es la forma de antes, para medir la diferencia (prueba de rendimiento). */
export class Lectores {
  private abiertos = new Map<string, { l: LectorSecuencial; rid: string; hasta: number; t: number }>();
  private libres: { l: LectorSecuencial; rid: string; t: number }[] = [];
  /** cuántos lectores llegó a haber abiertos a la vez, para la prueba */
  maximo = 0;
  heredados = 0;
  adelantados = 0;
  private static readonly HEREDAR_S = 1.5;
  /** cabos: tras cerrar, nadie abre lectores nuevos (un pintado a medias o uno adelantado que llega tarde) */
  private cerrado = false;

  constructor(private sec: Secuencia, private fuente: (rid: string) => Promise<FuenteVideo>,
    private opciones: { simple?: boolean; antes?: number } = {}) {}

  private fin(c: ClipVideo) { return c.en + c.dur + Math.ceil((c.sale?.dur ?? 0) / 2); }
  private inicio(c: ClipVideo) { return c.en - Math.floor((c.entra?.dur ?? 0) / 2); }

  async muestra(clip: ClipVideo, t: number): Promise<VideoSample | null> {
    if (this.cerrado) return null;
    let x = this.abiertos.get(clip.id);
    if (!x) {
      const i = this.opciones.simple ? -1 : this.libres.findIndex((y) => y.rid === clip.recurso && y.t <= t + 1e-3 && t - y.t <= Lectores.HEREDAR_S);
      if (i >= 0) { const y = this.libres.splice(i, 1)[0]; x = { l: y.l, rid: y.rid, hasta: this.fin(clip), t }; this.heredados++; }
      else {
        const fu = await this.fuente(clip.recurso);
        if (this.cerrado) return null;
        x = { l: fu.lector(t), rid: clip.recurso, hasta: this.fin(clip), t };
      }
      this.abiertos.set(clip.id, x);
      this.maximo = Math.max(this.maximo, this.abiertos.size + this.libres.length);
    }
    x.t = t;
    return x.l.en(t);
  }

  /** Antes de pintar el fotograma f */
  mantener(f: number) {
    if (this.opciones.simple) return;
    // los libres que nadie heredó en el fotograma anterior se cierran
    this.libres.forEach((y) => y.l.cerrar()); this.libres = [];
    for (const [id, x] of this.abiertos) if (f >= x.hasta) { this.abiertos.delete(id); this.libres.push({ l: x.l, rid: x.rid, t: x.t }); }
    // abrir antes de tiempo los que van a empezar y no pueden heredar
    const antes = this.opciones.antes ?? 0;
    if (!antes) return;
    for (const c of this.sec.video) {
      const a = this.inicio(c);
      if (a <= f || a > f + antes || this.abiertos.has(c.id)) continue;
      const t0 = tiempoFuente(this.sec, c, Math.max(c.en, a));
      const hereda = [...this.abiertos.values()].some((x) => x.rid === c.recurso && x.hasta === a && x.t <= t0 + 1e-3 && t0 - x.t <= Lectores.HEREDAR_S);
      if (hereda) continue;
      this.adelantados++;
      void this.fuente(c.recurso).then((fu) => {
        if (this.cerrado || this.abiertos.has(c.id)) return;
        const l = fu.lector(t0);
        this.abiertos.set(c.id, { l, rid: c.recurso, hasta: this.fin(c), t: t0 });
        this.maximo = Math.max(this.maximo, this.abiertos.size + this.libres.length);
        void l.en(t0);   // que empiece a descodificar ya
      });
    }
  }

  cerrar() {
    this.cerrado = true;
    this.abiertos.forEach((x) => x.l.cerrar()); this.abiertos.clear();
    this.libres.forEach((y) => y.l.cerrar()); this.libres = [];
  }
}
