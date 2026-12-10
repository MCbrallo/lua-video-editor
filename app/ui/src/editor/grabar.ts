// Lua · grabar voz. El micrófono entra en el mismo contexto de audio que la vista
// previa, así cada muestra lleva la hora del reloj del audio y se sabe a qué fotograma cae: la grabación queda en su
// sitio sin adivinar el retraso de MediaRecorder. Sin cancelación de eco ni control automático de ganancia, que
// estropean la voz (lo que haga falta se hace después, con el ecualizador y la sonoridad).

const PROCESADOR = `
class Grabar extends AudioWorkletProcessor {
  constructor() { super(); this.on = false; this.buf = new Float32Array(4096); this.n = 0; this.t = 0; this.pico = 0; this.bloques = 0;
    this.port.onmessage = (e) => { this.on = e.data === 'on'; this.n = 0; }; }
  process(entradas) {
    const c = entradas[0] && entradas[0][0];
    if (!c) return true;
    for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > this.pico) this.pico = a; }
    if (++this.bloques % 8 === 0) { this.port.postMessage({ pico: this.pico }); this.pico = 0; }
    if (this.on) {
      if (this.n === 0) this.t = currentTime;
      this.buf.set(c, this.n); this.n += c.length;
      if (this.n + 128 > this.buf.length) { this.port.postMessage({ t: this.t, d: this.buf.slice(0, this.n) }); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('lua-grabar', Grabar);
`;

const cargados = new WeakSet<BaseAudioContext>();

export class Grabadora {
  private trozos: { t: number; d: Float32Array }[] = [];
  pico = 0;
  private constructor(private ctx: AudioContext, private stream: MediaStream, private nodo: AudioWorkletNode, private fuente: MediaStreamAudioSourceNode, private sumidero: GainNode) {
    nodo.port.onmessage = (e) => {
      if (e.data.pico !== undefined) this.pico = Math.max(e.data.pico, this.pico * 0.85);
      else this.trozos.push(e.data);
    };
  }

  static async abrir(ctx: AudioContext, dispositivo?: string): Promise<Grabadora> {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Esta ventana no deja usar el micrófono');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: {
      deviceId: dispositivo ? { exact: dispositivo } : undefined, channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    if (!cargados.has(ctx)) {
      const url = URL.createObjectURL(new Blob([PROCESADOR], { type: 'text/javascript' }));
      await ctx.audioWorklet.addModule(url); URL.revokeObjectURL(url); cargados.add(ctx);
    }
    await ctx.resume();
    const fuente = ctx.createMediaStreamSource(stream);
    const nodo = new AudioWorkletNode(ctx, 'lua-grabar', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
    // el procesador solo corre si está conectado a la salida. Va mudo
    const sumidero = ctx.createGain(); sumidero.gain.value = 0;
    fuente.connect(nodo).connect(sumidero).connect(ctx.destination);
    return new Grabadora(ctx, stream, nodo, fuente, sumidero);
  }

  static async microfonos(): Promise<MediaDeviceInfo[]> {
    try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput'); } catch { return []; }
  }

  empezar() { this.trozos = []; this.nodo.port.postMessage('on'); }

  /** Para y da las muestras con la hora (del reloj del audio) de la primera */
  async parar(): Promise<{ t0: number; muestras: Float32Array; tasa: number }> {
    this.nodo.port.postMessage('off');
    await new Promise((r) => setTimeout(r, 120));        // lo que queda en camino
    const n = this.trozos.reduce((a, x) => a + x.d.length, 0), m = new Float32Array(n);
    let k = 0; for (const x of this.trozos) { m.set(x.d, k); k += x.d.length; }
    return { t0: this.trozos[0]?.t ?? this.ctx.currentTime, muestras: m, tasa: this.ctx.sampleRate };
  }

  cerrar() {
    try { this.fuente.disconnect(); this.nodo.disconnect(); this.sumidero.disconnect(); } catch { /* ya */ }
    this.stream.getTracks().forEach((t) => t.stop());
  }
}

/** WAV de 16 bits mono */
export function wav(m: Float32Array, tasa: number): Blob {
  const b = new ArrayBuffer(44 + m.length * 2), v = new DataView(b);
  const txt = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  txt(0, 'RIFF'); v.setUint32(4, 36 + m.length * 2, true); txt(8, 'WAVE'); txt(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, tasa, true);
  v.setUint32(28, tasa * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); txt(36, 'data'); v.setUint32(40, m.length * 2, true);
  for (let i = 0; i < m.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, m[i])) * 0x7fff, true);
  return new Blob([b], { type: 'audio/wav' });
}
