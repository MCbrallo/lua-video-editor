// Lua · voz de teléfono y de radio. Sin modelo: banda, realce, compresión y saturación
// suave, con intensidad. Son nodos de Web Audio puestos en la cadena de cada clip dentro de programar() (motor/audio.ts),
// así suenan igual en el AudioContext de la vista previa y en el OfflineAudioContext de la exportación y de la medida
// del máster. El compresor es el del navegador y no un AudioWorklet porque la medida por tramos no siempre carga los
// módulos, y entonces mediría otra cosa. Retrasa la voz 6 ms, muy por debajo de un fotograma.
import type { FiltroVoz, TipoFiltroVoz } from './tipos';

interface Receta { bajo: number; alto: number; pico: number; picoDb: number; q: number; umbral: number; ratio: number; empuje: number; ganancia: number }

/** Lo que hace cada filtro con la intensidad a tope. Por debajo, todo se acerca a no tocar nada */
const RECETAS: Record<TipoFiltroVoz, Receta> = {
  // la banda de la telefonía (300 a 3400 Hz), un realce nasal hacia 1,8 kHz y la línea algo rota
  telefono: { bajo: 300, alto: 3400, pico: 1800, picoDb: 5, q: 1.1, umbral: -30, ratio: 6, empuje: 3.2, ganancia: 7 },
  // un receptor pequeño: más banda que el teléfono, cuerpo hacia 1 kHz, muy comprimida y menos rota
  radio: { bajo: 170, alto: 5200, pico: 1100, picoDb: 4, q: 0.8, umbral: -34, ratio: 8, empuje: 1.9, ganancia: 9 },
};

export const FILTROS_VOZ: { id: TipoFiltroVoz; nombre: string; tip: string }[] = [
  { id: 'telefono', nombre: 'Teléfono', tip: 'Como una llamada: solo la banda del teléfono, con algo de saturación. Para citar una llamada o un audio' },
  { id: 'radio', nombre: 'Radio', tip: 'Como un receptor de radio pequeño: menos graves y agudos, muy comprimida' },
];

const db = (x: number) => Math.pow(10, x / 20);
/** De 20 Hz (o 20 kHz) a la frecuencia de la receta, en escala logarítmica, según la intensidad */
const hacia = (desde: number, a: number, k: number) => desde * Math.pow(a / desde, k);

// una curva por empuje: se reaprovecha entre clips y entre reproducciones
const curvas = new Map<number, Float32Array<ArrayBuffer>>();
function curva(empuje: number): Float32Array<ArrayBuffer> {
  const k = Math.round(empuje * 100) / 100;
  let c = curvas.get(k);
  if (!c) {
    const N = 2049, n = Math.tanh(k);
    c = new Float32Array(N);
    // tanh normalizada: suave para lo flojo, redondea los picos. Con empuje 1 casi no se nota
    for (let i = 0; i < N; i++) { const x = (i / (N - 1)) * 2 - 1; c[i] = Math.tanh(k * x) / n; }
    curvas.set(k, c);
  }
  return c;
}

/** Pone el filtro de voz detrás de `entrada` y devuelve el nodo de salida. Sin filtro o con intensidad 0, la entrada */
export function filtroVoz(ctx: BaseAudioContext, f: FiltroVoz | undefined, entrada: AudioNode): AudioNode {
  const R = f && RECETAS[f.tipo];
  const k = Math.max(0, Math.min(1, f?.intensidad ?? 0));
  if (!R || k < 0.005) return entrada;
  let cola = entrada;
  const pon = (n: AudioNode) => { cola.connect(n); cola = n; };
  const bq = (tipo: BiquadFilterType, hz: number, q = 0.707, g = 0) => { const b = ctx.createBiquadFilter(); b.type = tipo; b.frequency.value = hz; b.Q.value = q; b.gain.value = g; return b; };
  const bajo = hacia(20, R.bajo, k), alto = hacia(20000, R.alto, k);
  // dos de cada para que la banda caiga a 24 dB por octava, como una línea de verdad
  pon(bq('highpass', bajo)); pon(bq('highpass', bajo));
  pon(bq('lowpass', alto)); pon(bq('lowpass', alto));
  pon(bq('peaking', R.pico, R.q, R.picoDb * k));
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = R.umbral * k; comp.ratio.value = 1 + (R.ratio - 1) * k; comp.knee.value = 6;
  comp.attack.value = 0.003; comp.release.value = 0.15;
  pon(comp);
  const empuje = 1 + (R.empuje - 1) * k;
  const g = ctx.createGain(); g.gain.value = empuje; pon(g);
  const ws = ctx.createWaveShaper(); ws.curve = curva(empuje); ws.oversample = 'none'; pon(ws);
  // lo que la saturación añade por encima de la banda se vuelve a cortar
  pon(bq('lowpass', alto));
  const sal = ctx.createGain(); sal.gain.value = db(R.ganancia * k) / empuje; pon(sal);
  return cola;
}
