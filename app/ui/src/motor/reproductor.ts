// Lua · reproductor. Vista previa con los proxies. Arrastrar el cabezal pide el fotograma exacto. Reproducir
// lleva el reloj del audio y decodifica en orden. Las dos cosas pintan con `pintar`, igual que la exportación.
import type { VideoSample } from 'mediabunny';
import type { ClipVideo, Secuencia } from './tipos';
import { FuenteVideo, Lectores } from './fuente';
import { Pintor } from './pintor';
import { Textos } from './texto';
import { pintar, tiempoFuente, type Proveedor } from './pintar';
import { TASA, Tomas, cargarAudio, programar, programarVivo, type Nivel, type ProgramaVivo } from './audio';
import { prepararLimitador } from './sonoridad';

export interface Estadisticas {
  pintados: number;
  saltados: number;
  segundos: number;
}

/** Largo de un trocito de sonido a otra velocidad que 1, en segundos */
const GRANO = 0.09;

export class Reproductor {
  readonly pintor: Pintor;
  readonly textos = new Textos();
  readonly ctx = new AudioContext({ sampleRate: TASA, latencyHint: 'interactive' });
  readonly buffers = new Map<string, AudioBuffer>();
  private fuentes = new Map<string, FuenteVideo>();
  f = 0;
  reproduciendo = false;
  /** Velocidad de la reproducción (J, K y L, editor/LineaMarcha.tsx). A otra que 1 suena a trocitos (grano). Parar la devuelve a 1 */
  velocidad = 1;
  /** Los trocitos que suenan a otra velocidad (grano), para pararlos con lo demás */
  private granos: AudioBufferSourceNode[] = [];
  private proxGrano = 0;
  /** Cuándo arrancó la última reproducción: la hora del reloj del audio en que suena el fotograma f0 (grabar voz) */
  inicio: { t0: number; f0: number } | null = null;
  onFotograma?: (f: number) => void;
  private ocupado = false;
  private pendiente: number | null = null;
  private nodos: AudioBufferSourceNode[] = [];
  private lectores: Lectores | null = null;
  stats: Estadisticas = { pintados: 0, saltados: 0, segundos: 0 };
  /** Si una prueba la pone, cada vuelta del bucle apunta cuándo empezó y cada
   *  fotograma cuánto tardó en pintarse. Sin ella no se apunta nada */
  traza: { vueltas: number[]; pintados: [number, number, number][] } | null = null;
  /** Salida de la vista previa. El máster pasa por aquí antes de los altavoces, y de aquí leen los medidores
   *  (un analizador por canal). La exportación no pasa por este nodo. */
  readonly salida: GainNode;
  /** medidores del máster y de cada bus (pico real y sonoridad), para Medidores y el mezclador */
  readonly tomas = new Tomas();
  private analizadores: AnalyserNode[] = [];
  private muestras = new Float32Array(1024);

  constructor(lienzo: HTMLCanvasElement, public sec: Secuencia, ancho: number, alto: number,
    private urlVideo: (rid: string) => string, public urlAudio: (rid: string) => string | null) {
    this.pintor = new Pintor(lienzo, ancho, alto);
    this.salida = new GainNode(this.ctx, { channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
    this.salida.connect(this.ctx.destination);
    const div = this.ctx.createChannelSplitter(2);
    this.salida.connect(div);
    for (let c = 0; c < 2; c++) {
      const a = new AnalyserNode(this.ctx, { fftSize: 1024, smoothingTimeConstant: 0 });
      div.connect(a, c);
      this.analizadores.push(a);
    }
  }

  /** Niveles del máster en este instante, por canal: pico y RMS en amplitud lineal (0 a 1). En silencio si no suena. */
  niveles(): { pico: number[]; rms: number[]; master?: Nivel } {
    const pico = [0, 0], rms = [0, 0];
    if (!this.reproduciendo) return { pico, rms };
    const master = this.tomas.niveles.get('master');
    this.analizadores.forEach((a, c) => {
      a.getFloatTimeDomainData(this.muestras);
      let p = 0, e = 0;
      for (let i = 0; i < this.muestras.length; i++) { const v = this.muestras[i], m = Math.abs(v); if (m > p) p = m; e += v * v; }
      pico[c] = p; rms[c] = Math.sqrt(e / this.muestras.length);
    });
    return { pico, rms, master };
  }

  async preparar() {
    for (const c of this.sec.video) await this.fuente(c.recurso);
    await this.cargarAudios(this.sec);
  }

  /** Cambia lo que se ve y suena (después de cada edición). Primero pinta el fotograma actual y después carga el
   *  audio nuevo, que con un vídeo de 9 min tarda unos segundos y dejaba el visor en negro mientras. */
  async actualizar(sec: Secuencia) {
    const sonaba = this.reproduciendo;
    if (sonaba) this.parar();
    this.sec = sec;
    // el último pedido, no el último pintado: si justo antes se mandó el cabezal a otro sitio (poner una transición
    // lleva el cabezal al corte), repintar no lo devuelve atrás
    await this.irA(Math.min(this.destino ?? this.f, sec.duracion_f - 1));
    this.audioListo = this.cargarAudios(sec);
    await this.audioListo;
    if (sonaba) await this.reproducir();
  }
  private audioListo: Promise<void> = Promise.resolve();
  async cargarAudios(sec: Secuencia) {
    // si otra llamada ya lo está cargando, se espera a esa en vez de saltarlo
    await Promise.all(sec.audio.map((c) => {
      if (this.buffers.has(c.recurso)) return undefined;
      let p = this.cargando.get(c.recurso);
      if (!p) {
        // «rid@1.5» es el audio estirado a esa velocidad conservando el tono, que hace el servidor
        // y «rid~estudio» la voz mejorada con la mejora de voz
        const [base, v] = c.recurso.split('@'), [rid, vl] = base.split('~'), u0 = this.urlAudio(rid);
        if (!u0) return undefined;
        const u = u0 + (vl ? `&vl=${vl}` : '') + (v ? `&vel=${v}` : '');
        p = cargarAudio(this.ctx, u).then((b) => { this.buffers.set(c.recurso, b); }).finally(() => this.cargando.delete(c.recurso));
        this.cargando.set(c.recurso, p);
      }
      return p;
    }));
  }
  private cargando = new Map<string, Promise<void>>();

  // una sola apertura por fuente aunque la pidan a la vez el cabezal y un lector adelantado
  private abriendo = new Map<string, Promise<FuenteVideo>>();
  private fuente(rid: string): Promise<FuenteVideo> {
    let f = this.abriendo.get(rid);
    if (!f) {
      f = new FuenteVideo(this.urlVideo(rid)).abrir().then((x) => { this.fuentes.set(rid, x); return x; });
      f.catch(() => this.abriendo.delete(rid));
      this.abriendo.set(rid, f);
    }
    return f;
  }

  /** Salta a un fotograma. Si llega otro mientras pinta, se queda solo el último. */
  /** El último fotograma pedido, aunque todavía se esté pintando */
  destino: number | null = null;
  async irA(f: number): Promise<void> {
    f = Math.max(0, Math.min(this.sec.duracion_f - 1, Math.round(f)));
    this.destino = f;
    if (this.reproduciendo) this.parar();
    if (this.ocupado) { this.pendiente = f; return; }
    this.ocupado = true;
    try {
      // cabos: las muestras dadas se cierran al acabar pase lo que pase (cerrar dos veces no hace nada). Si
      // pintar() falla a medias o se salta un clip, ninguna se queda sin cerrar
      const dadas: VideoSample[] = [];
      const prov: Proveedor = { cierra: true, muestra: async (clip, t) => { const s = await (await this.fuente(clip.recurso)).muestra(t); if (s) dadas.push(s); return s; } };
      try { await pintar(this.sec, f, prov, this.pintor, this.textos); } finally { dadas.forEach((s) => s.close()); }
      this.f = f;
      this.onFotograma?.(f);
    } finally {
      this.ocupado = false;
    }
    if (this.pendiente !== null) { const p = this.pendiente; this.pendiente = null; await this.irA(p); }
  }

  async reproducir(): Promise<void> {
    this.destino = null;
    if (this.reproduciendo) return;
    await this.audioListo;            // que suene todo lo que se ve
    await prepararLimitador(this.ctx);
    // Si el contexto de audio no arranca (política de reproducción automática), no se queda colgado. Avisa y para
    await Promise.race([this.ctx.resume(), new Promise((r) => setTimeout(r, 600))]);
    if (this.ctx.state !== 'running') throw new Error('El audio no arranca (el contexto sigue suspendido)');
    const sec = this.sec, fps = sec.fps, f0 = this.f, vel = this.velocidad;
    const t0 = this.ctx.currentTime + 0.08;
    this.tomas.vaciar();
    // Lo que suena se programa a 8 s vista y se completa al avanzar (audio.ts, programarVivo). Un reloj aparte lo
    // sigue completando aunque la ventana no pinte (minimizada), como antes sonaba todo
    const prog = vel === 1 ? programarVivo(this.ctx, sec, this.buffers, f0, t0, this.salida, this.tomas) : null;
    this.programa = prog;
    this.nodos = prog?.nodos ?? [];
    const fAhora = () => f0 + Math.floor((this.ctx.currentTime - t0) * fps * vel);
    if (prog) this.relojAudio = window.setInterval(() => prog.seguir(fAhora()), 250);
    this.inicio = { t0, f0 };
    this.reproduciendo = true;
    this.stats = { pintados: 0, saltados: 0, segundos: 0 };
    let ultimo = f0 - 1;
    // al reproducir se abren con un segundo de adelanto, para que el corte no se note
    const lectores = this.lectores = new Lectores(sec, (rid) => this.fuente(rid), { antes: fps });
    const prov: Proveedor = { cierra: false, muestra: (clip: ClipVideo, t: number) => lectores.muestra(clip, t) };
    this.proxGrano = t0;
    const paso = async () => {
      if (!this.reproduciendo) return;
      const vuelta = performance.now(); this.traza?.vueltas.push(vuelta);
      // a otra velocidad suena a trocitos solapados que avanzan al ritmo de la imagen: el tono se conserva (J, K y L)
      if (vel !== 1) while (this.proxGrano < this.ctx.currentTime + 0.12) {
        const fg = f0 + (this.proxGrano - t0) * fps * vel;
        if (fg < sec.duracion_f) this.grano(fg, this.proxGrano);
        this.proxGrano += GRANO / 2;
      }
      const f = f0 + Math.floor((this.ctx.currentTime - t0) * fps * vel);
      if (f >= sec.duracion_f) { this.parar(); return; }
      prog?.seguir(f);
      if (f > ultimo && !this.ocupado) {
        this.ocupado = true;
        if (f > ultimo + 1) this.stats.saltados += f - ultimo - 1;
        this.f = Math.max(f, f0);
        lectores.mantener(this.f);
        // cabos: si se para a medias (J con L sonando), el pintado puede fallar; el visor no se queda ocupado
        try { await pintar(sec, this.f, prov, this.pintor, this.textos); } catch (e) { if (this.reproduciendo) console.error(e); /* parado a medias: el siguiente irA repinta */ } finally { this.ocupado = false; }
        if (!this.reproduciendo) return;
        this.stats.pintados++;
        this.traza?.pintados.push([vuelta, performance.now(), this.f]);
        ultimo = this.f;
        this.onFotograma?.(this.f);
      }
      this.stats.segundos = Math.max(0, this.ctx.currentTime - t0);
      requestAnimationFrame(() => void paso());
    };
    requestAnimationFrame(() => void paso());
  }

  private programa: ProgramaVivo | null = null;
  private relojAudio = 0;
  parar() {
    this.reproduciendo = false;
    this.velocidad = 1;
    window.clearInterval(this.relojAudio); this.relojAudio = 0;
    this.nodos.forEach((n) => { try { n.stop(); } catch { /* ya parado */ } });
    this.nodos = [];
    this.programa?.soltar(); this.programa = null;
    this.granos.forEach((n) => { try { n.stop(); } catch { /* ya parado */ } });
    this.granos = [];
    this.lectores?.cerrar();
    this.lectores = null;
  }

  /** Un trocito de lo que suena en el fotograma f, con su mezcla de siempre (buses, volumen, fundidos y la ganancia
   *  del máster, sin el limitador, que solo hace falta al exportar). Sube y baja en triángulo, así dos solapados a la
   *  mitad suman siempre lo mismo. Sirve a 2×, 4×, lento (desde reproducir) y hacia atrás (LineaMarcha lo pide a ritmo) */
  grano(f: number, cuando = this.ctx.currentTime + 0.03) {
    if (this.ctx.state !== 'running') { void this.ctx.resume(); return; }
    const sec = this.sec, fps = sec.fps, k = Math.max(0, Math.floor(f));
    if (k >= sec.duracion_f) return;
    const g = this.ctx.createGain(), v = Math.pow(10, (sec.master_db ?? 0) / 20);
    g.gain.setValueAtTime(0, cuando); g.gain.linearRampToValueAtTime(v, cuando + GRANO / 2); g.gain.linearRampToValueAtTime(0, cuando + GRANO);
    g.connect(this.salida);
    const nodos = programar(this.ctx, sec, this.buffers, k, cuando, g, Math.min(sec.duracion_f, k + Math.ceil(GRANO * fps) + 1), false);
    for (const n of nodos) { try { n.stop(cuando + GRANO); } catch { /* ya parado */ } }
    this.granos = [...this.granos, ...nodos].slice(-64);
    window.setTimeout(() => { try { g.disconnect(); } catch { /* ya suelto */ } }, (cuando - this.ctx.currentTime + GRANO) * 1000 + 300);
  }

  cerrar() {
    this.parar();
    this.fuentes.forEach((f) => f.cerrar());
    void this.ctx.close();
  }
}
