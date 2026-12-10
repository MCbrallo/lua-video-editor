// Lua · audio. La misma función programa los clips en un AudioContext (vista previa) y en un
// OfflineAudioContext (exportación y medida), con los mismos buses, compresores, ganancia de máster y limitador
// (sonoridad.ts), así que lo que suena es lo que se exporta.
// Cada clip: fuente → ecualizador → canales → volumen → fundidos (con el microfundido de cada corte) → su pista
// (compresor, si tiene) → su bus (volumen, silencio, compresor) → máster → limitador de pico real.
import type { Canales, ClipAudio, Ecualizador, MezclaBus, Secuencia } from './tipos';
import { valor } from './curvas';
import { dinamicaDe } from './dinamica';
import { sonarConCurva } from './tiempo_curva';
import { filtroVoz } from './voces';
import { analizarAparte, gananciaAparte } from './sonoridad_aparte';
import { RETRASO_LIMITADOR, compresor, limitador, medidor, modulosListos, prepararLimitador, type Bloques } from './sonoridad';

export const TASA = 48000;
const RETRASO = RETRASO_LIMITADOR / TASA;   // lo que tarda en salir el audio del limitador
/** Microfundido de cada corte, a cada lado, en segundos. Quita el chasquido de cortar en seco sin cambiar la duración */
export const MICRO = 0.01;
/** Los huecos más largos que esto no se rellenan con tono de sala */
const HUECO_MAX = 20;
export const BUSES = ['voz', 'musica', 'efectos', 'ambiente'] as const;
const db = (x: number) => Math.pow(10, x / 20);
/** Un tiempo en segundos llevado a la muestra entera más cercana (mezclarPorTramos) */
const qs = (x: number) => Math.round(x * TASA) / TASA;

export async function cargarAudio(ctx: BaseAudioContext, url: string): Promise<AudioBuffer> {
  const b = await (await fetch(url)).arrayBuffer();
  return await ctx.decodeAudioData(b);
}

/** Los filtros del ecualizador, en cadena. Ninguno si va plano. Los mismos en la vista previa y al exportar */
export function filtrosEq(ctx: BaseAudioContext, e?: Ecualizador): BiquadFilterNode[] {
  if (!e) return [];
  const f: BiquadFilterNode[] = [];
  const poner = (tipo: BiquadFilterType, hz: number, db: number, q = 0.8) => {
    const b = ctx.createBiquadFilter(); b.type = tipo; b.frequency.value = hz; b.gain.value = db; b.Q.value = q; f.push(b);
  };
  if (e.paso_alto) poner('highpass', e.paso_alto, 0, 0.707);
  if (e.graves) poner('lowshelf', 150, e.graves);
  if (e.medios) poner('peaking', 2500, e.medios, 1);
  if (e.agudos) poner('highshelf', 7000, e.agudos);
  return f;
}

/** Qué canal suena (micrófonos inalámbricos de dos personas, una en cada lado). Devuelve el nodo de salida */
export function canalizar(ctx: BaseAudioContext, modo: Canales | undefined, entrada: AudioNode): AudioNode {
  if (!modo || modo === 'ambos') return entrada;
  const div = ctx.createChannelSplitter(2), jun = ctx.createChannelMerger(2);
  entrada.connect(div);
  const de = modo === 'izq' || modo === 'izq2' ? 0 : 1;
  if (modo === 'izq') div.connect(jun, 0, 0);
  else if (modo === 'der') div.connect(jun, 1, 1);
  else { div.connect(jun, de, 0); div.connect(jun, de, 1); }
  return jun;
}

// ------------------------------------------------------------ el plan: microfundidos y tono de sala
/** Un relleno de tono de sala: el ruido de fondo de un clip en bucle, en segundos de la secuencia */
export interface Relleno { pista?: string; bus?: string; recurso: string; t0: number; t1: number; db: number; eq?: Ecualizador; canales?: Canales }
export interface Plan { micro: Map<string, [boolean, boolean]>; rellenos: Relleno[] }

const finFuente = (c: ClipAudio, fps: number) => c.desde + (c.dur / fps) * (c.vel ?? 1);
/** B sigue a A sin corte: misma pista y fuente, pegados y con el audio seguido. Ahí no hay chasquido ni hueco */
export function seguidos(a: ClipAudio, b: ClipAudio, fps: number): boolean {
  return a.recurso === b.recurso && a.pista === b.pista && a.en + a.dur === b.en && (a.vel ?? 1) === (b.vel ?? 1)
    && Math.abs(finFuente(a, fps) - b.desde) < 0.5 / TASA + 1e-6 && JSON.stringify(a.eq ?? null) === JSON.stringify(b.eq ?? null)
    && (a.canales ?? 'ambos') === (b.canales ?? 'ambos');
}
/** El volumen de un clip en un punto (fotogramas desde su principio), en dB */
const volEn = (c: ClipAudio, f: number) => (c.volumen && c.volumen.length > 1 ? valor(c.volumen, f, 0) : c.volumen_db ?? 0);

const planes = new WeakMap<Secuencia, Plan>();
/** Dónde va microfundido cada clip y dónde hay que poner tono de sala. Depende solo de la secuencia */
export function plan(sec: Secuencia): Plan {
  let p = planes.get(sec);
  if (p) return p;
  const fps = sec.fps, micro = new Map<string, [boolean, boolean]>(), rellenos: Relleno[] = [];
  const porPista = new Map<string, ClipAudio[]>();
  for (const c of sec.audio) { const k = c.pista ?? '·'; porPista.set(k, [...(porPista.get(k) ?? []), c]); }
  for (const cs of porPista.values()) {
    cs.sort((a, b) => a.en - b.en);
    cs.forEach((c) => micro.set(c.id, [true, true]));
    for (let i = 0; i + 1 < cs.length; i++) {
      const A = cs[i], B = cs[i + 1];
      if (seguidos(A, B, fps)) { micro.get(A.id)![1] = false; micro.get(B.id)![0] = false; continue; }
      const hueco = B.en - (A.en + A.dur);
      if (!(A.tono || B.tono) || hueco < 0 || hueco > HUECO_MAX * fps) continue;
      const S = A.tono ? A : B;
      rellenos.push({ pista: S.pista, bus: S.bus, recurso: S.recurso, t0: (A.en + A.dur) / fps - MICRO, t1: B.en / fps + MICRO,
        db: S === A ? volEn(A, A.dur) : volEn(B, 0), ...(S.eq ? { eq: S.eq } : {}), ...(S.canales ? { canales: S.canales } : {}) });
    }
  }
  p = { micro, rellenos };
  planes.set(sec, p);
  return p;
}

/** El trozo más tranquilo de un audio (0,5 s con menos energía, sin silencio digital), en segundos. Es su ruido de
 *  fondo: lo que suena en la sala cuando nadie habla */
export function trozoSilencioso(b: AudioBuffer, largo = 0.5): [number, number] | null {
  const bloque = Math.round(0.01 * b.sampleRate), W = Math.round(largo / 0.01), n = Math.floor(b.length / bloque);
  if (n < W + 2) return null;
  const c0 = b.getChannelData(0), c1 = b.numberOfChannels > 1 ? b.getChannelData(1) : c0;
  const e = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    let s = 0;
    // una muestra de cada cuatro basta para la energía y hace la búsqueda rápida en brutos de 40 min
    for (let i = k * bloque, f = i + bloque; i < f; i += 4) s += c0[i] * c0[i] + c1[i] * c1[i];
    e[k] = s / (bloque / 2);
  }
  let suma = 0, muertos = 0, mejor = Infinity, en = -1;
  const MUERTO = 1e-9;                      // −90 dB: eso es silencio digital, no sala
  for (let k = 0; k < n; k++) {
    suma += e[k]; if (e[k] < MUERTO) muertos++;
    if (k >= W) { suma -= e[k - W]; if (e[k - W] < MUERTO) muertos--; }
    if (k >= W - 1 && !muertos && suma < mejor) { mejor = suma; en = k - W + 1; }
  }
  return en < 0 ? null : [(en * bloque) / b.sampleRate, ((en + W) * bloque) / b.sampleRate];
}

const bucles = new WeakMap<AudioBuffer, AudioBuffer | null>();
/** El ruido de fondo de un audio hecho bucle: el trozo tranquilo con su final fundido en su principio (a igual
 *  potencia, 50 ms), así al dar la vuelta no hay salto */
export function bucleTono(b: AudioBuffer): AudioBuffer | null {
  if (bucles.has(b)) return bucles.get(b)!;
  const t = trozoSilencioso(b);
  let r: AudioBuffer | null = null;
  if (t) {
    const s0 = Math.round(t[0] * b.sampleRate), s1 = Math.round(t[1] * b.sampleRate), C = Math.round(0.05 * b.sampleRate), Lp = s1 - s0 - C;
    r = new AudioBuffer({ numberOfChannels: b.numberOfChannels, length: Lp, sampleRate: b.sampleRate });
    for (let ch = 0; ch < b.numberOfChannels; ch++) {
      const x = b.getChannelData(ch), y = new Float32Array(Lp);
      for (let j = 0; j < Lp; j++) y[j] = x[s0 + j];
      for (let j = 0; j < C; j++) { const u = (j / C) * Math.PI / 2; y[j] = x[s0 + j] * Math.sin(u) + x[s0 + Lp + j] * Math.cos(u); }
      r.copyToChannel(y, ch);
    }
  }
  bucles.set(b, r);
  return r;
}

/** Programa una envolvente de fundidos: sube de 0 a 1 en `fi` s, baja a 0 en los últimos `fo` s de `D`. `u0` es el
 *  punto de la envolvente donde empieza a sonar, en el instante `a0`; `t0` es el instante del punto 0 */
function envolvente(g: AudioParam, D: number, fi: number, fo: number, u0: number, a0: number, t0: number) {
  if (fi + fo > D && fi + fo > 0) { const k = D / (fi + fo); fi *= k; fo *= k; }
  const pts: [number, number][] = [[0, fi > 0 ? 0 : 1], [fi, 1], [D - fo, 1], [D, fo > 0 ? 0 : 1]];
  const v = (u: number) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ua, va] = pts[i], [ub, vb] = pts[i + 1];
      if (u <= ub) return ub > ua ? va + ((vb - va) * (u - ua)) / (ub - ua) : vb;
    }
    return pts[pts.length - 1][1];
  };
  g.setValueAtTime(v(u0), a0);
  for (const [u, x] of pts) if (u > u0 + 1e-9) g.linearRampToValueAtTime(x, t0 + u);
}

// ------------------------------------------------------------ medidores de la vista previa
export interface Nivel { pk: number; tp: number; corta: number; momentanea: number }
/** Tomas de medida de la vista previa: un medidor por bus y otro para el máster ya limitado, que siguen vivos entre
 *  reproducciones. La exportación no lleva tomas */
export class Tomas {
  private medidores = new Map<string, AudioWorkletNode>();
  private hist = new Map<string, number[]>();
  private mudo: GainNode | null = null;
  readonly niveles = new Map<string, Nivel>();
  conectar(ctx: BaseAudioContext, clave: string, nodo: AudioNode) {
    let m = this.medidores.get(clave);
    if (!m) {
      if (!this.mudo) { this.mudo = ctx.createGain(); this.mudo.gain.value = 0; this.mudo.connect(ctx.destination); }
      m = medidor(ctx, this.mudo);
      m.port.onmessage = (ev) => {
        const [e, pk, tp] = ev.data as number[];
        const h = this.hist.get(clave) ?? []; h.push(e); if (h.length > 60) h.shift(); this.hist.set(clave, h);
        const L = (xs: number[]) => { const s = xs.reduce((a, c) => a + c, 0) / Math.max(1, xs.length); return s > 0 ? -0.691 + 10 * Math.log10(s) : -Infinity; };
        this.niveles.set(clave, { pk, tp, corta: L(h), momentanea: L(h.slice(-8)) });
      };
      this.medidores.set(clave, m);
    }
    nodo.connect(m);
  }
  /** Al parar, los medidores se vacían para que la sonoridad corta empiece de nuevo */
  vaciar() { this.hist.clear(); this.niveles.clear(); }
}

// ------------------------------------------------------------ el cierre
/** El sonido del fundido a negro del final (Secuencia.cierre): de su volumen a silencio en los últimos fotogramas, con
 *  una curva que baja despacio al principio y deprisa al final, como se oye natural. Funciona empezando a sonar antes
 *  del cierre o en mitad de él. t0: el instante del contexto en que suena el fotograma `desde` */
function cierreSonido(g: AudioParam, sec: Secuencia, desde: number, t0: number) {
  const fps = sec.fps, F0 = sec.duracion_f - sec.cierre!, base = g.value, N = 64;
  const p0 = Math.max(0, (desde - F0) / sec.cierre!);
  if (p0 >= 1) { g.value = 0; return; }
  const curva = new Float32Array(N);
  for (let i = 0; i < N; i++) { const p = p0 + (1 - p0) * (i / (N - 1)); curva[i] = base * Math.cos((p * Math.PI) / 2) ** 2; }
  const ini = t0 + Math.max(0, F0 - desde) / fps, dur = (sec.duracion_f - Math.max(F0, desde)) / fps;
  if (dur > 0.01) g.setValueCurveAtTime(curva, Math.max(0, ini), dur);
}

// ------------------------------------------------------------ programar
/** Programa todos los clips de audio desde el fotograma `desde` de la secuencia, para que suenen en el instante
 *  `cuando` del contexto. Con `conMaster`, pasa por la ganancia del máster y el limitador (hay que haber llamado antes
 *  a prepararLimitador en ese contexto), y se adelanta lo que el limitador retrasa. Los compresores de pista y de bus
 *  necesitan también prepararLimitador; si no está, suenan sin compresor (solo le pasa a Ajustar bajo la voz, que
 *  mide la voz y la música por separado). Devuelve las fuentes para pararlas. */
export function programar(ctx: BaseAudioContext, sec: Secuencia, buffers: Map<string, AudioBuffer>, desde: number,
  cuando: number, destino: AudioNode, hasta = sec.duracion_f, conMaster = true, tomas?: Tomas): AudioBufferSourceNode[] {
  const m = montar(ctx, sec, buffers, desde, cuando, destino, hasta, conMaster, tomas);
  for (const c of sec.audio) m.ponerClip(c);
  for (const r of m.P.rellenos) m.ponerRelleno(r);
  const { nodos, cadena } = m;
  // En la vista previa, cuando todo ha acabado se suelta la cadena y se paran sus procesadores, que si no siguen
  // corriendo (un limitador nuevo por cada vez que se pulsa reproducir)
  if (typeof AudioContext !== 'undefined' && ctx instanceof AudioContext) {
    let quedan = nodos.length;
    const soltar = () => soltarCadena(cadena);
    if (!quedan) soltar();
    nodos.forEach((n) => n.addEventListener('ended', () => { if (--quedan === 0) soltar(); }));
  }
  return nodos;
}

const soltarCadena = (cadena: AudioNode[]) => window.setTimeout(() => cadena.forEach((x) => {
  try { x.disconnect(); } catch { /* ya suelto */ }
  if (x instanceof AudioWorkletNode) x.port.postMessage('fin');
}), 300);

/** La vista previa programa por delante solo los próximos segundos y va añadiendo según avanza
 *  (`seguir`, con el fotograma de ahora). Antes programaba de golpe todo lo que quedaba: en una charla de 1 h, unos
 *  2.600 clips con sus nodos, y el hilo de audio pasaba el 100 % del tiempo recorriendo nodos que aún no sonaban
 *  (riesgo de cortes en el sonido y arranque lento). Suena igual: los mismos nodos con los mismos tiempos */
export interface ProgramaVivo { nodos: AudioBufferSourceNode[]; seguir: (f: number) => void; soltar: () => void }
export function programarVivo(ctx: AudioContext, sec: Secuencia, buffers: Map<string, AudioBuffer>, desde: number, cuando: number,
  destino: AudioNode, tomas?: Tomas, adelanto = 8): ProgramaVivo {
  const m = montar(ctx, sec, buffers, desde, cuando, destino, sec.duracion_f, true, tomas), fps = sec.fps, ventana = adelanto * fps;
  const clips = sec.audio.filter((c) => c.en + c.dur > desde).sort((a, b) => a.en - b.en);
  const rell = m.P.rellenos.filter((r) => r.t1 * fps > desde).sort((a, b) => a.t0 - b.t0);
  let i = 0, j = 0, suelto = false;
  const seguir = (f: number) => {
    if (suelto) return;
    const lim = f + ventana, tarde = f + 2;     // lo que ya debía sonar empieza donde va la reproducción, no al principio
    while (i < clips.length && clips[i].en < lim) { const c = clips[i++]; m.ponerClip(c, c.en < tarde && f > desde ? tarde : desde); }
    while (j < rell.length && rell[j].t0 * fps < lim) { const r = rell[j++]; m.ponerRelleno(r, r.t0 * fps < tarde && f > desde ? tarde : desde); }
  };
  seguir(desde);
  return { nodos: m.nodos, seguir, soltar: () => { if (!suelto) { suelto = true; soltarCadena(m.cadena); } } };
}

/** La cadena de una programación (máster, limitador, buses y pistas) y cómo poner cada clip y cada relleno en ella */
function montar(ctx: BaseAudioContext, sec: Secuencia, buffers: Map<string, AudioBuffer>, desde: number,
  cuando: number, destino: AudioNode, hasta: number, conMaster: boolean, tomas?: Tomas) {
  const fps = sec.fps, nodos: AudioBufferSourceNode[] = [], P = plan(sec), cadena: AudioNode[] = [];
  const worklets = modulosListos(ctx);
  const master = ctx.createGain(); cadena.push(master);
  master.gain.value = conMaster ? db(sec.master_db ?? 0) : 1;
  if (conMaster && sec.cierre && sec.cierre > 0) cierreSonido(master.gain, sec, desde, cuando - (conMaster ? RETRASO : 0));
  if (conMaster) {
    const lim = limitador(ctx); cadena.push(lim);
    master.connect(lim).connect(destino); cuando -= RETRASO;
    if (tomas) tomas.conectar(ctx, 'master', lim);
  } else master.connect(destino);
  // buses y pistas, solo los que hacen falta
  const buses = new Map<string, AudioNode | null>(), pistas = new Map<string, AudioNode | null>();
  const conCompresor = (entrada: AudioNode, id?: string): AudioNode => {
    const d = dinamicaDe(id);
    if (!d || !worklets) return entrada;
    const c = compresor(ctx, d); cadena.push(c); entrada.connect(c); return c;
  };
  const bus = (b = 'efectos'): AudioNode | null => {
    if (buses.has(b)) return buses.get(b)!;
    const m: MezclaBus = sec.mezcla?.buses?.[b] ?? {};
    let n: AudioNode | null = null;
    if (!m.silencio) {
      const g = ctx.createGain(); g.gain.value = db(m.db ?? 0); cadena.push(g);
      const s = conCompresor(g, m.dinamica);
      s.connect(master);
      if (tomas) tomas.conectar(ctx, b, s);
      n = g;
    }
    buses.set(b, n);
    return n;
  };
  const pista = (c: { pista?: string; bus?: string }): AudioNode | null => {
    const k = c.pista ?? '·';
    if (pistas.has(k)) return pistas.get(k)!;
    const b = bus(c.bus);
    let n: AudioNode | null = b;
    const d = c.pista ? sec.mezcla?.pistas?.[c.pista]?.dinamica : undefined;
    if (b && d && worklets && dinamicaDe(d)) {
      const g = ctx.createGain(); cadena.push(g);
      conCompresor(g, d).connect(b);
      n = g;
    }
    pistas.set(k, n);
    return n;
  };

  // d0: desde qué fotograma suena (el de empezar, o más tarde si se programa con retraso, programarVivo)
  const ponerClip = (c: Secuencia['audio'][number], d0 = desde) => {
    const buf = buffers.get(c.recurso);
    const ini = c.en, fin = Math.min(c.en + c.dur, hasta);
    if (!buf || fin <= d0 || ini >= hasta) return;
    const salida = pista(c);
    if (!salida) return;                     // su bus está en silencio
    const empieza = Math.max(ini, d0, desde);
    const salta = empieza - ini;
    // Los instantes van a la rejilla de muestras (qs). Sin eso, el mismo clip podía empezar una muestra antes o
    // después según desde dónde se programara (1/30 s no es exacto en binario), y la mezcla por tramos de la
    // exportación no salía igual que la seguida (prueba_mezcla_tramos.py). Una muestra son 21 µs: no se oye
    const arranque = cuando + qs((empieza - desde) / fps);
    const n = ctx.createBufferSource();
    n.buffer = buf;
    const vel = c.vel ?? 1;
    if (vel !== 1) n.playbackRate.value = vel;
    // dos ganancias en cadena: la del volumen (fija o con claves) y la de los fundidos, para que no se pisen
    const g = ctx.createGain(), v = ctx.createGain();
    const [fi, fo] = c.fundidos ?? [0, 0];
    const tIni = arranque - qs(salta / fps);       // instante en que empezaría el clip entero
    const tFin = tIni + c.dur / fps;
    const a0 = Math.max(0, arranque);
    if (c.volumen && c.volumen.length > 1) {
      // claves de volumen: rampas lineales en ganancia entre claves (van cada pocos fotogramas, la diferencia con una
      // rampa en dB no se oye). Se empieza en el valor del punto donde arranca
      const rel0 = salta + Math.max(0, a0 - arranque) * fps;
      v.gain.setValueAtTime(db(valor(c.volumen, rel0, 0)), a0);
      for (const [f, d] of c.volumen) {
        if (f <= rel0) continue;
        const t = tIni + f / fps;
        if (t > tFin + 1 / fps) break;
        v.gain.linearRampToValueAtTime(db(d), t);
      }
    } else v.gain.value = db(c.volumen_db ?? 0);
    // los fundidos del clip y, en cada borde que es un corte, el microfundido (el mayor de los dos)
    const [mi, mo] = P.micro.get(c.id) ?? [true, true];
    envolvente(g.gain, c.dur / fps, Math.max(fi / fps, mi ? MICRO : 0), Math.max(fo / fps, mo ? MICRO : 0), a0 - tIni, a0, tIni);
    let cola: AudioNode = n;
    for (const f of filtrosEq(ctx, c.eq)) { cola.connect(f); cola = f; }
    cola = filtroVoz(ctx, c.filtroVoz, cola);   // voces: teléfono o radio (motor/voces.ts)
    canalizar(ctx, c.canales, cola).connect(v).connect(g).connect(salida);
    // si el adelanto deja el arranque antes de cero (exportar desde el principio), se empieza más adentro del clip
    const antes = Math.max(0, -arranque);
    // velocidad en curva: la velocidad del búfer sigue la tabla (tiempo_curva.ts)
    if (c.curva && sonarConCurva(n, c.curva, c.desde, salta + antes * fps, fin - ini - salta - antes * fps, a0, fps)) { nodos.push(n); return; }
    n.start(a0, c.desde + (qs(salta / fps) + antes) * vel, Math.max(0, qs((fin - ini - salta) / fps) - antes) * vel);
    nodos.push(n);
  };

  // tono de sala en los huecos y bajo los cortes de los clips que lo piden
  const t0s = desde / fps, t1s = hasta / fps;
  const ponerRelleno = (r: Plan['rellenos'][number], d0 = desde) => {
    const t0l = Math.max(t0s, d0 / fps);
    if (r.t1 <= t0l || r.t0 >= t1s) return;
    const buf = buffers.get(r.recurso), bucle = buf ? bucleTono(buf) : null;
    const salida = bucle ? pista(r) : null;
    if (!bucle || !salida) return;
    const ini = Math.max(r.t0, t0l), fin = Math.min(r.t1, t1s);
    const a = cuando + qs(ini - t0s), a0 = Math.max(0, a), antes = a0 - a;
    if (fin - ini - antes <= 0) return;
    const n = ctx.createBufferSource();
    n.buffer = bucle; n.loop = true;
    const v = ctx.createGain(); v.gain.value = db(r.db);
    const g = ctx.createGain();
    envolvente(g.gain, r.t1 - r.t0, MICRO, MICRO, ini - r.t0 + antes, a0, a0 - (ini - r.t0 + antes));
    let cola: AudioNode = n;
    for (const f of filtrosEq(ctx, r.eq)) { cola.connect(f); cola = f; }
    canalizar(ctx, r.canales, cola).connect(v).connect(g).connect(salida);
    n.start(a0, (qs(ini - r.t0) + antes) % bucle.duration, qs(fin - ini) - antes);
    nodos.push(n);
  };
  return { nodos, cadena, P, ponerClip, ponerRelleno };
}

/** Mezcla un tramo de la secuencia sin tiempo real, para exportar. Con sus buses, su máster y su limitador. El
 *  limitador retrasa la salida, así que se mezcla un poco más y se quita lo que sobra del principio */
export async function mezclar(sec: Secuencia, buffers: Map<string, AudioBuffer>, desde: number, hasta: number): Promise<AudioBuffer> {
  const n = Math.max(1, Math.round(((hasta - desde) / sec.fps) * TASA)), extra = RETRASO_LIMITADOR;
  const ctx = new OfflineAudioContext({ numberOfChannels: 2, length: n + extra, sampleRate: TASA });
  await prepararLimitador(ctx);
  // aquí no se adelanta: se programa en 0 y se recorta después
  programar(ctx, sec, buffers, desde, RETRASO, ctx.destination, hasta);
  const r = await ctx.startRendering();
  const out = new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate: TASA });
  for (let c = 0; c < 2; c++) out.copyToChannel(r.getChannelData(c).subarray(extra, extra + n), c);
  return out;
}

/** La mezcla de una exportación por tramos de un minuto, en orden. Antes se mezclaba el tramo entero
 *  de una vez: con 1 h, un búfer de 1,4 GB más su copia, y el vídeo esperaba parado a los dos minutos hasta que
 *  acababa la hora entera. Cada tramo empieza 3 s antes y se quita lo que sobra, para que el limitador y
 *  los compresores lleguen al corte con el mismo estado que en la mezcla seguida. Los cortes caen en fotogramas cuyo
 *  instante es una muestra entera (29,97 f/s: cada 5 fotogramas), así los tramos se juntan sin perder ni repetir una
 *  muestra. Una prueba lo compara muestra a muestra con la mezcla seguida */
export async function* mezclarPorTramos(sec: Secuencia, buffers: Map<string, AudioBuffer>, desde: number, hasta: number,
  tramoS = 60, previoS = 3, parado?: () => boolean): AsyncGenerator<{ buf: AudioBuffer; hasta: number }> {
  const fps = sec.fps;
  let L = 1;
  for (let k = 1; k <= 1000; k++) { const x = (k * TASA) / fps; if (Math.abs(x - Math.round(x)) < 1e-6) { L = k; break; } }
  const multiplo = (f: number) => Math.max(L, Math.round(f / L) * L);
  const paso = multiplo(tramoS * fps), previo = multiplo(previoS * fps);
  for (let a = desde; a < hasta; a += paso) {
    if (parado?.()) return;
    const b = Math.min(hasta, a + paso), a0 = a === desde ? desde : Math.max(desde, a - previo);
    const m = await mezclar(sec, buffers, a0, b);
    if (a0 === a) { yield { buf: m, hasta: b }; continue; }
    const quitar = Math.round(((a - a0) / fps) * TASA), n = m.length - quitar;
    const out = new AudioBuffer({ numberOfChannels: 2, length: Math.max(1, n), sampleRate: TASA });
    for (let c = 0; c < 2; c++) out.copyToChannel(m.getChannelData(c).subarray(quitar), c);
    yield { buf: out, hasta: b };
  }
}

// ------------------------------------------------------------ medir el máster
// Antes, cada cambio mezclaba la secuencia entera hasta cuatro veces. Ahora se mezcla por tramos de 10 s sin máster,
// cada tramo se resume en su energía y su pico real por milisegundo y se guarda por la huella de lo que suena en él.
// Un cambio solo vuelve a mezclar los tramos que toca. La ganancia y el limitador se resuelven sobre los resúmenes
// (sonoridad.ts, estimar), sin volver a mezclar.
const TRAMO_S = 10, PREVIO_S = 1, GUARDADOS = 600, MAX_GUARDADOS = 2400;

export interface Medida { ganancia: number; lufs: number; pico: number; cruda: number; tramos: number; nuevos: number; segundos: number }

class Medicion {
  private cache = new Map<string, Bloques>();
  private enCurso = new Map<string, Promise<Bloques>>();
  ultima: Medida | null = null;
  private oyentes = new Set<() => void>();
  escuchar(f: () => void) { this.oyentes.add(f); return () => { this.oyentes.delete(f); }; }

  /** La huella de lo que suena en un tramo, con los tiempos relativos al tramo: si no cambia, el tramo suena igual */
  private huella(sec: Secuencia, P: Plan, buffers: Map<string, AudioBuffer>, a0: number, a: number, b: number): string {
    const fps = sec.fps, partes: string[] = [`${fps}|${a - a0}|${b - a}|${JSON.stringify(sec.mezcla ?? null)}`];
    for (const c of sec.audio) {
      if (c.en >= b || c.en + c.dur <= a0) continue;
      const { id: _id, en, ...resto } = c;
      partes.push(JSON.stringify([en - a, buffers.has(c.recurso), P.micro.get(c.id), resto]));
    }
    for (const r of P.rellenos) if (r.t0 < b / fps && r.t1 > a0 / fps) partes.push(JSON.stringify([r.t0 - a / fps, r.t1 - a / fps, buffers.has(r.recurso), r]));
    return partes.join('\n');
  }

  private async tramo(sec: Secuencia, buffers: Map<string, AudioBuffer>, a0: number, a: number, b: number): Promise<Bloques> {
    const fps = sec.fps, previo = Math.round(((a - a0) / fps) * TASA), n = Math.max(1, Math.round(((b - a0) / fps) * TASA));
    const ctx = new OfflineAudioContext({ numberOfChannels: 2, length: n, sampleRate: TASA });
    if (sec.mezcla) await prepararLimitador(ctx);
    programar(ctx, sec, buffers, a0, 0, ctx.destination, b, false);
    const r = await ctx.startRendering();
    return analizarAparte(r.getChannelData(0), r.getChannelData(1), previo);   // en otro hilo (cierre, sonoridad_aparte.ts)
  }

  /** Mide la secuencia. Devuelve null si `vigente` dice que ya no hace falta (llegó otro cambio). Lo que ya se mezcló
   *  se queda guardado igual */
  async medir(sec: Secuencia, buffers: Map<string, AudioBuffer>, vigente: () => boolean = () => true): Promise<Medida | null> {
    const t0 = performance.now(), fps = sec.fps;
    if (!sec.audio.some((c) => buffers.has(c.recurso))) {
      const m = { ganancia: 0, lufs: -Infinity, pico: -Infinity, cruda: -Infinity, tramos: 0, nuevos: 0, segundos: 0 };
      this.publicar(m); return m;
    }
    const P = plan(sec), paso = Math.max(1, Math.round(TRAMO_S * fps)), previo = Math.round(PREVIO_S * fps);
    const partes: Bloques[] = [];
    let nuevos = 0;
    // La caché tiene que ser más grande que la secuencia. Con 723 tramos (2 h) y 600 de tope, la pasada en orden
    // sacaba cada tramo antes de volver a pedirlo y un cambio de un clip remezclaba 717 de 723 (de 3,6 a 6,5 min).
    // Un tramo pesa unos 80 KB (dos Float32 por milisegundo), así que 2.400 son unos 190 MB como mucho
    const tope = Math.min(MAX_GUARDADOS, Math.max(GUARDADOS, Math.ceil(sec.duracion_f / paso) + 40));
    for (let a = 0; a < sec.duracion_f; a += paso) {
      const b = Math.min(sec.duracion_f, a + paso), a0 = Math.max(0, a - previo);
      const k = this.huella(sec, P, buffers, a0, a, b);
      let x = this.cache.get(k);
      if (x) { this.cache.delete(k); this.cache.set(k, x); }      // el más usado, al final
      else {
        if (!vigente()) return null;
        let p = this.enCurso.get(k);
        if (!p) { p = this.tramo(sec, buffers, a0, a, b); this.enCurso.set(k, p); nuevos++; }
        try { x = await p; } finally { this.enCurso.delete(k); }
        this.cache.set(k, x);
        while (this.cache.size > tope) this.cache.delete(this.cache.keys().next().value as string);
      }
      partes.push(x);
    }
    if (!vigente()) return null;
    const n = partes.reduce((s, x) => s + x.e.length, 0), e = new Float32Array(n), tp = new Float32Array(n);
    let o = 0; for (const x of partes) { e.set(x.e, o); tp.set(x.tp, o); o += x.e.length; }
    const r = await gananciaAparte({ e, tp });
    if (!vigente()) return null;      // llegó otro cambio mientras se calculaba en el otro hilo
    const m = { ...r, tramos: partes.length, nuevos, segundos: Math.round(performance.now() - t0) / 1000 };
    this.publicar(m);
    return m;
  }
  private publicar(m: Medida) { this.ultima = m; this.oyentes.forEach((f) => f()); }
}

/** La medida del máster, una sola para la vista previa y la exportación */
export const medicion = new Medicion();

/** La ganancia de máster que deja la secuencia entera a −14 LUFS después del limitador. La vista previa y la
 *  exportación la calculan con esta misma función sobre la misma secuencia (y la segunda vez sale de lo guardado) */
export async function medirMaster(sec: Secuencia, buffers: Map<string, AudioBuffer>): Promise<number> {
  return (await medicion.medir(sec, buffers))?.ganancia ?? 0;
}

// ganchos para las pruebas (maqueta y pruebas con clics): mezclar y medir como la exportación, sin cambiar nada
if (typeof window !== 'undefined') (window as any).luaAudio = { medicion, mezclar, mezclarPorTramos, plan, programar, programarVivo, prepararLimitador };
