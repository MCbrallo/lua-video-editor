// Lua · sincronizar por el sonido y multicámara (línea de tiempo). Dos cámaras y un micro grabando lo
// mismo se alinean buscando dónde se parecen más sus sonidos. Primero a lo grueso con la energía de la voz cada 10 ms
// (aguanta micros muy distintos, como el de la cámara y uno de solapa) y luego afinando con la onda a 2 kHz alrededor de
// ese punto. Si el pico no es claro, se usa la hora de grabación. Todo es cálculo puro, sin numpy: el
// servidor solo da la señal ya bajada con ffmpeg y las pruebas corren en node.
import { nuevoId, type Clip, type GrupoSync, type Proyecto, type RecursoP, type SecuenciaP } from './modelo';
import * as op from './ops';
import { ponerTramo } from './medios';

// ------------------------------------------------------------ FFT
/** FFT compleja en su sitio, radix 2. `inv` hace la inversa sin dividir por n */
export function fft(re: Float64Array, im: Float64Array, inv = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j ^= b;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inv ? 2 : -2) * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang), h = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < h; k++) {
        const a = i + k, b = a + h;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
const pot2 = (n: number) => { let k = 1; while (k < n) k <<= 1; return k; };

/** Correlación cruzada por FFT. c[k] = Σ a[t + k]·b[t], con k de −(nb − 1) a na − 1. `phat` blanquea el espectro
 *  (GCC-PHAT), que deja el pico fino aunque los dos micros suenen distinto. Devuelve los valores y el k del índice 0 */
export function correlacion(a: Float32Array | Float64Array, b: Float32Array | Float64Array, phat = 0): { c: Float64Array; k0: number } {
  const n = pot2(a.length + b.length);
  const ar = new Float64Array(n), ai = new Float64Array(n), br = new Float64Array(n), bi = new Float64Array(n);
  ar.set(a); br.set(b);
  fft(ar, ai); fft(br, bi);
  for (let i = 0; i < n; i++) {
    // A · conj(B)
    let r = ar[i] * br[i] + ai[i] * bi[i], m = ai[i] * br[i] - ar[i] * bi[i];
    if (phat) { const mag = Math.pow(Math.hypot(r, m) + 1e-12, phat); r /= mag; m /= mag; }
    ar[i] = r; ai[i] = m;
  }
  fft(ar, ai, true);
  // de k = −(nb − 1) a na − 1; los negativos están al final
  const nb = b.length, na = a.length, c = new Float64Array(na + nb - 1);
  for (let k = -(nb - 1); k < na; k++) c[k + nb - 1] = ar[(k + n) % n] / n;
  return { c, k0: -(nb - 1) };
}

// ------------------------------------------------------------ señales
/** Energía de la voz cada 10 ms (logaritmo del RMS) y su subida, que es lo que se correla a lo grueso: los golpes,
 *  las sílabas y los aplausos suben a la vez en todos los micros aunque cada uno coloree el sonido a su manera */
export function arranques(x: Float32Array, tasa: number): Float64Array {
  const paso = Math.max(1, Math.round(tasa / 100)), n = Math.floor(x.length / paso);
  const e = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = i * paso, f = j + paso; j < f; j++) s += x[j] * x[j];
    e[i] = Math.log(Math.sqrt(s / paso) + 1e-4);
  }
  const o = new Float64Array(n);
  for (let i = 1; i < n; i++) o[i] = Math.max(0, e[i] - e[i - 1]);
  return normal(o);
}
function normal(x: Float64Array): Float64Array {
  let m = 0; for (const v of x) m += v; m /= x.length || 1;
  let d = 0; for (const v of x) d += (v - m) ** 2; d = Math.sqrt(d / (x.length || 1)) || 1;
  return x.map((v) => (v - m) / d);
}

/** El pico de una correlación y lo claro que es: cuántas desviaciones saca al resto, sin contar ±guarda alrededor */
function pico(c: Float64Array, desde = 0, hasta = c.length, guarda = 5) {
  let i0 = desde;
  for (let i = desde; i < hasta; i++) if (c[i] > c[i0]) i0 = i;
  let m = 0, d = 0, n = 0;
  for (let i = desde; i < hasta; i++) if (Math.abs(i - i0) > guarda) { m += c[i]; n++; }
  m /= n || 1;
  for (let i = desde; i < hasta; i++) if (Math.abs(i - i0) > guarda) d += (c[i] - m) ** 2;
  d = Math.sqrt(d / (n || 1)) || 1e-12;
  // el segundo pico más alto fuera de la guarda: si se parece al primero hay dos sitios posibles
  let seg = -Infinity;
  for (let i = desde; i < hasta; i++) if (Math.abs(i - i0) > guarda && c[i] > seg) seg = c[i];
  // posición con decimales por la parábola de los tres puntos del pico
  const y0 = c[i0 - 1] ?? c[i0], y1 = c[i0], y2 = c[i0 + 1] ?? c[i0], den = y0 - 2 * y1 + y2;
  const fino = den < 0 ? i0 + 0.5 * (y0 - y2) / den : i0;
  return { i: fino, psr: (c[i0] - m) / d, segundo: (seg - m) / d };
}

export interface Alineado { lag: number; psr: number; claro: boolean; fino: boolean }
/** Por umbral: el ruido de una correlación larga llega a unas 5 desviaciones. Un pico de verdad pasa de 9 y saca al
 *  segundo un 30 % (medido con voz sintética, micros distintos y ruido) */
export const UMBRAL = 9;

/** Cuántos segundos va `b` por detrás de `a`: lo que suena en a en el segundo t suena en b en t − lag. a y b mono a
 *  `tasa` (2 kHz). Primero por la energía cada 10 ms y luego afinando con la onda en ±60 ms */
export function alinear(a: Float32Array, b: Float32Array, tasa: number): Alineado {
  const ea = arranques(a, tasa), eb = arranques(b, tasa);
  const { c, k0 } = correlacion(ea, eb);
  const p = pico(c, 0, c.length, 30);
  const lagG = (p.i + k0) / 100;
  const claro = p.psr >= UMBRAL && p.psr - p.segundo > 0.3 * p.psr;
  // afinar: un trozo de 20 s de b donde se solapan, contra el mismo trozo de a con margen
  let lag = lagG, fino = false;
  const solapeIni = Math.max(0, -lagG), solapeFin = Math.min(b.length / tasa, a.length / tasa - lagG);
  if (claro && solapeFin - solapeIni > 2) {
    const dur = Math.min(20, solapeFin - solapeIni), t0 = solapeIni + (solapeFin - solapeIni - dur) / 2;
    const margen = 0.06;
    const bi = Math.floor(t0 * tasa), bn = Math.floor(dur * tasa);
    const ai = Math.max(0, Math.floor((t0 + lagG - margen) * tasa)), an = Math.min(a.length - ai, bn + Math.ceil(2 * margen * tasa));
    if (an > bn / 2) {
      const sa = Float64Array.from(a.subarray(ai, ai + an)), sb = Float64Array.from(b.subarray(bi, bi + bn));
      const r = correlacion(sa, sb, 0.8);
      // solo los desplazamientos dentro del margen
      // c[k] mide a[ai + t + k] contra b[bi + t]: el retraso L en muestras es k + ai − bi
      const kmin = Math.floor((lagG - margen) * tasa) - ai + bi, kmax = kmin + Math.ceil(2 * margen * tasa);
      const d0 = Math.max(0, kmin - r.k0), d1 = Math.min(r.c.length, kmax - r.k0 + 1);
      if (d1 - d0 > 4) {
        const q = pico(r.c, d0, d1, 3);
        if (q.psr > 4) { lag = (q.i + r.k0 + ai - bi) / tasa; fino = true; }
      }
    }
  }
  return { lag, psr: p.psr, claro, fino };
}

// ------------------------------------------------------------ grupos
export interface Senal { rid: string; datos: Float32Array | null; tasa: number; fecha?: number | null }

/** El medio cuyo sonido manda en el grupo: uno solo de audio (el micro) y si no, el de más duración con sonido */
export function sonidoQueManda(P: Proyecto, rids: string[]): string {
  const conSon = rids.filter((r) => P.recursos[r]?.medidas.tiene_audio);
  const micro = conSon.filter((r) => P.recursos[r].tipo === 'audio');
  const lista = micro.length ? micro : conSon.length ? conSon : rids;
  return [...lista].sort((x, y) => P.recursos[y].medidas.duracion - P.recursos[x].medidas.duracion)[0];
}

export interface ResultadoSync { grupo: GrupoSync; avisos: string[] }
/** Alinea los medios contra el que manda el sonido. Los que no tienen un pico claro van por su hora de grabación, si
 *  la hay. Devuelve el grupo con cada miembro en segundos desde el principio del grupo, o null si no se puede */
export function sincronizar(P: Proyecto, senales: Senal[], nombre: string): ResultadoSync | null {
  const rids = senales.map((x) => x.rid);
  const ref = sonidoQueManda(P, rids);
  const sr = senales.find((x) => x.rid === ref)!;
  const avisos: string[] = [];
  const d = new Map<string, number>([[ref, 0]]);
  let metodo: 'audio' | 'fecha' = 'audio', peor = Infinity;
  for (const s of senales) {
    if (s.rid === ref) continue;
    const n = P.recursos[s.rid]?.nombre ?? s.rid;
    let hecho = false;
    if (s.datos && sr.datos && s.datos.length && sr.datos.length) {
      const r = alinear(sr.datos, s.datos, s.tasa);
      if (r.claro) { d.set(s.rid, r.lag); peor = Math.min(peor, r.psr); hecho = true; }
    }
    if (!hecho && s.fecha != null && sr.fecha != null) {
      d.set(s.rid, s.fecha - sr.fecha); metodo = 'fecha';
      avisos.push(`${n} no tiene un sonido claro en común. Va por su hora de grabación`);
      hecho = true;
    }
    if (!hecho) avisos.push(`${n} no se pudo alinear (ni sonido en común ni hora de grabación)`);
  }
  if (d.size < 2) return null;
  const min = Math.min(...d.values());
  const miembros = rids.filter((r) => d.has(r)).map((r) => ({ recurso: r, d: d.get(r)! - min }));
  // las cámaras primero, por orden de llegada: son los ángulos 1, 2, 3 y 4
  miembros.sort((x, y) => (P.recursos[x.recurso].tipo === 'video' ? 0 : 1) - (P.recursos[y.recurso].tipo === 'video' ? 0 : 1));
  const confianza = metodo === 'audio' && Number.isFinite(peor) ? Math.min(1, peor / 30) : undefined;
  return { grupo: { nombre, miembros, metodo, ...(confianza !== undefined ? { confianza } : {}), audio: ref }, avisos };
}

/** Las cámaras del grupo, que son los ángulos en orden */
export const angulos = (P: Proyecto, g: GrupoSync) => g.miembros.filter((m) => P.recursos[m.recurso]?.tipo === 'video');

// ------------------------------------------------------------ poner el grupo y multicámara
/** Pone el grupo en el cabezal: la primera cámara en la principal con el sonido que manda enlazado y corrido lo que
 *  toque. Con dos cámaras o más es un clip multicámara (se cambia de ángulo con 1 a 4). Solo el tramo donde están a la
 *  vez la cámara y el sonido */
export function ponerGrupo(s: SecuenciaP, P: Proyecto, gid: string, f: number, fps: number, modo: 'poner' | 'insertar' = 'poner'): string | null {
  const g = P.grupos?.[gid]; if (!g) return null;
  const cams = angulos(P, g);
  const v0 = cams[0], a = g.miembros.find((m) => m.recurso === g.audio);
  if (!v0 || !a) return null;
  const rv = P.recursos[v0.recurso], ra = P.recursos[a.recurso];
  const T0 = Math.max(v0.d, a.d), T1 = Math.min(v0.d + rv.medidas.duracion, a.d + ra.medidas.duracion);
  if (T1 - T0 < 1 / fps * 2) return null;
  const id = ponerTramo(s, v0.recurso, rv, T0 - v0.d, T1 - v0.d, f, fps, modo);
  const v = op.clip(s, id)!;
  if (cams.length > 1) v.multicam = { grupo: gid, angulo: 0 };
  enlazarSonido(s, v, g, v0.d, fps);
  op.normalizar(s);
  return id;
}

/** El audio enlazado del clip pasa a ser el del medio que manda, corrido para la cámara que enseña (dv) */
function enlazarSonido(s: SecuenciaP, v: Clip, g: GrupoSync, dv: number, fps: number) {
  const a = g.miembros.find((m) => m.recurso === g.audio)!;
  const desf = (dv - a.d) * fps;
  let e = v.enlace ? op.clip(s, v.enlace) : undefined;
  if (!e) {
    const A = s.pistas.find((x) => x.tipo === 'audio' && x.papel === 'voz' && !x.bloqueada) ?? op.anadirPista(s, 'audio', 'voz');
    e = { id: nuevoId('c'), pista: A.id, recurso: g.audio, en: v.en, dur: v.dur, desde: v.desde ? [...v.desde] as [number, number] : [0, fps], enlace: v.id, por: { autor: 'usuario' } };
    v.enlace = e.id; s.clips.push(e);
  }
  e.recurso = g.audio;
  if (Math.abs(desf) > 1e-6) e.fuenteDesfase = desf; else delete e.fuenteDesfase;
}

/** Cambia el ángulo del clip multicámara de la principal que está en f. Si f cae dentro, se corta ahí y cambia solo lo
 *  de la derecha. Devuelve el id del trozo cambiado o un texto que explica por qué no */
export function cambiarAngulo(s: SecuenciaP, P: Proyecto, f: number, angulo: number, fps: number): { id: string } | { error: string } {
  const pp = op.pistaPrincipal(s);
  const c = s.clips.find((x) => x.pista === pp.id && x.multicam && f >= x.en && f < x.en + x.dur);
  if (!c || !c.multicam) return { error: 'Pon el cabezal sobre un clip multicámara' };
  const g = P.grupos?.[c.multicam.grupo];
  if (!g) return { error: 'El grupo de este clip ya no existe' };
  const cams = angulos(P, g), j = cams[angulo];
  if (!j) return { error: `Este grupo tiene ${cams.length} ${cams.length === 1 ? 'ángulo' : 'ángulos'}` };
  if (c.multicam.angulo === angulo) return { id: c.id };
  const actual = cams[c.multicam.angulo];
  // el trozo que cambia, y en qué segundo del grupo empieza
  const piezaEn = f;
  const tg = (c.desde ? c.desde[0] / fps : 0) + (piezaEn - c.en) / fps + actual.d;
  const dur = c.en + c.dur - piezaEn;
  const rj = P.recursos[j.recurso];
  if (tg - j.d < -0.5 / fps || tg - j.d + dur / fps > rj.medidas.duracion + 0.5 / fps)
    return { error: `El ángulo ${angulo + 1} no tiene imagen en todo ese tramo` };
  let x = c;
  if (piezaEn > c.en) { const der = op.cortar(s, [c.id], piezaEn)[0]; x = op.clip(s, der)!; }
  x.recurso = j.recurso;
  // con decimales a propósito: así el sonido sigue exacto y el vídeo enseña el fotograma más cercano
  x.desde = [Math.max(0, (tg - j.d) * fps), fps];
  x.multicam = { grupo: c.multicam.grupo, angulo };
  enlazarSonido(s, x, g, j.d, fps);
  op.normalizar(s);
  return { id: x.id };
}

/** En qué segundo del grupo está el fotograma f de un clip multicámara */
export function tiempoGrupo(P: Proyecto, c: Clip, f: number, fps: number): number | null {
  const g = c.multicam && P.grupos?.[c.multicam.grupo]; if (!g || !c.multicam) return null;
  const m = angulos(P, g)[c.multicam.angulo]; if (!m) return null;
  return (c.desde ? c.desde[0] / fps : 0) + (f - c.en) / fps + m.d;
}

/** Duración del grupo en segundos: de su principio al final del medio que acaba más tarde */
export const duracionGrupo = (P: Proyecto, g: GrupoSync) => Math.max(0, ...g.miembros.map((m) => m.d + (P.recursos[m.recurso]?.medidas.duracion ?? 0)));

/** Lo que pinta la vista de ángulos: la rejilla de hasta cuatro cámaras sobre el tiempo del grupo, cada una encajada
 *  entera en su cuarto. Es una secuencia del motor más, así se pinta con la misma pintar() de siempre */
export function rejillaAngulos(P: Proyecto, g: GrupoSync, fps: number, W: number, H: number) {
  const cams = angulos(P, g).slice(0, 4);
  const cols = cams.length > 1 ? 2 : 1, filas = cams.length > 2 ? 2 : 1;
  const video = cams.map((m, i) => {
    const r: RecursoP = P.recursos[m.recurso];
    const en = Math.ceil(m.d * fps), dur = op.fotogramasFuente(r, fps);
    // encajar entera en su cuarto: escala sobre la que cubre todo el lienzo
    const fw = r.medidas.ancho || 16, fh = r.medidas.alto || 9;
    const cubrir = Math.max(W / fw, H / fh), cabe = Math.min(W / cols / fw, H / filas / fh);
    return {
      id: `ang${i}`, recurso: m.recurso, en, dur, desde: en / fps - m.d, z: 1,
      fuenteMax: Math.max(0, r.medidas.duracion - 1 / fps),
      transform: { escala: [[0, cabe / cubrir]] as [number, number][], x: [[0, ((i % cols) + 0.5) / cols]] as [number, number][], y: [[0, (Math.floor(i / cols) + 0.5) / filas]] as [number, number][] },
    };
  });
  return { cols, filas, video, duracion_f: Math.max(1, Math.ceil(duracionGrupo(P, g) * fps)) };
}

// ------------------------------------------------------------ montar por quién habla
export interface OpcionesHabla {
  /** segundos que dura como poco un plano antes de cortar a otro */
  minimo: number;
  /** ángulo del plano general para cuando hablan dos a la vez o nadie. null: se sigue en el plano que hay */
  general: number | null;
}
const PASO = 0.05;            // una medida cada 50 ms
const CONFIRMAR = 0.5;        // quien empieza a hablar tiene que seguir medio segundo antes de cortarle
const HUECO = 0.4;            // una respiración o una pausa corta no apaga a quien habla

/** Los cortes de un tramo del grupo [T0, T1) según qué micro suena más. `senales[i]` es el sonido del ángulo i a
 *  `tasa`, que empieza en el segundo `ds[i]` del grupo (null si no tiene). Cada ángulo se compara consigo mismo: su
 *  energía entre su suelo de ruido (percentil 10) y su voz alta (percentil 95), así un micro con más ganancia no gana
 *  siempre. Devuelve [{t, angulo}] en segundos del grupo, el primero en T0 */
export function quienHabla(senales: (Float32Array | null)[], ds: number[], duraciones: number[], tasa: number, T0: number, T1: number, o: OpcionesHabla): { t: number; angulo: number }[] {
  const n = Math.max(1, Math.ceil((T1 - T0) / PASO)), A = senales.length, med = Math.round(PASO * tasa);
  // con imagen: el ángulo cubre ese momento
  const hayImagen = (i: number, t: number) => t >= ds[i] - 1e-6 && t <= ds[i] + duraciones[i] + 1e-6;
  const act: Float64Array[] = [], crudo: Float64Array[] = [];
  for (let i = 0; i < A; i++) {
    const x = senales[i], db = new Float64Array(n).fill(NaN);
    if (x) for (let k = 0; k < n; k++) {
      const j0 = Math.round((T0 + k * PASO - ds[i]) * tasa);
      if (j0 < 0 || j0 + med > x.length) continue;
      let e = 0; for (let j = j0; j < j0 + med; j++) e += x[j] * x[j];
      db[k] = 10 * Math.log10(e / med + 1e-12);
    }
    const v = [...db].filter((y) => !Number.isNaN(y)).sort((a, b) => a - b);
    const pc = (q: number) => v[Math.min(v.length - 1, Math.floor(q * v.length))];
    const suelo = v.length ? pc(0.1) : 0, alto = v.length ? pc(0.95) : 1, rango = Math.max(6, alto - suelo);
    const a0 = db.map((y) => (Number.isNaN(y) ? NaN : Math.max(0, Math.min(1, (y - suelo) / rango))));
    // mantener el máximo durante una respiración y luego suavizar
    const h = Math.round(HUECO / PASO), m = Math.round(0.3 / PASO);
    const sost = a0.map((_, k) => { let mx = NaN; for (let j = Math.max(0, k - h); j <= k; j++) if (!Number.isNaN(a0[j])) mx = Number.isNaN(mx) ? a0[j] : Math.max(mx, a0[j]); return mx; });
    crudo.push(a0);
    act.push(sost.map((_, k) => { let s = 0, c = 0; for (let j = Math.max(0, k - m); j <= Math.min(n - 1, k + m); j++) if (!Number.isNaN(sost[j])) { s += sost[j]; c++; } return c ? s / c : NaN; }));
  }
  const UMBRAL_VOZ = 0.35, MARGEN = 0.12;
  const deseado = new Int32Array(n);   // ángulo, o −1 seguir igual
  for (let k = 0; k < n; k++) {
    const t = T0 + k * PASO;
    const orden = [...Array(A).keys()].filter((i) => !Number.isNaN(act[i][k]) && hayImagen(i, t)).sort((a, b) => act[b][k] - act[a][k]);
    const b = orden[0], c = orden[1];
    const nadie = b === undefined || act[b][k] < UMBRAL_VOZ;
    const dos = !nadie && c !== undefined && act[c][k] >= UMBRAL_VOZ && act[b][k] - act[c][k] < MARGEN;
    if (!nadie && !dos) deseado[k] = b;
    else deseado[k] = o.general !== null && o.general < A && hayImagen(o.general, t) ? o.general : -1;
  }
  // el primer plano: el primero que se desea, o el general, o el primero con imagen
  let actual = [...deseado].find((x) => x >= 0) ?? -1;
  if (actual < 0) actual = o.general ?? [...Array(A).keys()].find((i) => hayImagen(i, T0)) ?? 0;
  const cortes = [{ t: T0, angulo: actual }];
  let inicio = T0, cand = -1, candK = 0;
  for (let k = 0; k < n; k++) {
    const d = deseado[k], t = T0 + k * PASO;
    // si el plano actual se queda sin imagen hay que cambiar ya, a lo que se desee o al primero que tenga
    if (!hayImagen(actual, t)) {
      const otro = d >= 0 ? d : [...Array(A).keys()].find((i) => hayImagen(i, t));
      if (otro !== undefined && otro !== actual) { cortes.push({ t, angulo: otro }); actual = otro; inicio = t; cand = -1; }
      continue;
    }
    if (d < 0 || d === actual) { cand = -1; continue; }
    if (d !== cand) {
      // el corte va donde empezó a hablar, no donde el otro acabó de apagarse: se busca hacia atrás (hasta 1 s)
      cand = d; candK = k;
      // con la energía sin suavizar, que ni adelanta su voz ni alarga la del otro: mientras suene y suene más que los
      // demás, con huecos de sílaba de hasta 150 ms
      const manda = (j: number) => crudo[d][j] >= UMBRAL_VOZ && crudo.every((x, i) => i === d || Number.isNaN(x[j]) || x[j] < crudo[d][j]);
      let j = k, fallos = 0;
      while (j > 0 && k - j < 1.5 / PASO && fallos < 3) { j--; if (manda(j)) { candK = j; fallos = 0; } else fallos++; }
    }
    const tc = Math.max(inicio, T0 + candK * PASO), tcorte = Math.max(tc, inicio + o.minimo);
    if (t - tc >= CONFIRMAR - 1e-9 && t >= tcorte - 1e-9 && hayImagen(cand, tcorte)) {
      cortes.push({ t: tcorte, angulo: cand }); actual = cand; inicio = tcorte; cand = -1;
    }
  }
  return cortes;
}

/** Los trozos multicámara del grupo seguidos en la principal alrededor del fotograma f: desde, hasta y el segundo del
 *  grupo donde empiezan */
export function tramoMulticam(s: SecuenciaP, P: Proyecto, f: number, fps: number) {
  const pp = op.pistaPrincipal(s);
  const lista = s.clips.filter((x) => x.pista === pp.id).sort((a, b) => a.en - b.en);
  const i = lista.findIndex((x) => x.multicam && f >= x.en && f < x.en + x.dur);
  if (i < 0) return null;
  const g = lista[i].multicam!.grupo;
  let a = i, b = i;
  while (a > 0 && lista[a - 1].multicam?.grupo === g && lista[a - 1].en + lista[a - 1].dur === lista[a].en) a--;
  while (b < lista.length - 1 && lista[b + 1].multicam?.grupo === g && lista[b].en + lista[b].dur === lista[b + 1].en) b++;
  const F0 = lista[a].en, F1 = lista[b].en + lista[b].dur, G0 = tiempoGrupo(P, lista[a], F0, fps);
  return G0 === null ? null : { grupo: g, F0, F1, G0 };
}

/** Deja el tramo multicámara del fotograma f cortado como dicen `cortes` (segundos del grupo). Cada plano es un clip
 *  normal que se retoca después con 1 a 4. Un plano cuya cámara no tiene imagen en todo su trozo se queda como estaba */
export function aplicarMontaje(s: SecuenciaP, P: Proyecto, f: number, cortes: { t: number; angulo: number }[], fps: number): { planos: number; saltados: number } {
  const r = tramoMulticam(s, P, f, fps); if (!r) return { planos: 0, saltados: 0 };
  const { F0, F1, G0 } = r;
  const marcas = cortes.map((c) => ({ f: Math.max(F0, Math.min(F1 - 1, F0 + Math.round((c.t - G0) * fps))), angulo: c.angulo }))
    .filter((c, i, xs) => i === 0 || c.f > xs[i - 1].f);
  if (!marcas.length) return { planos: 0, saltados: 0 };
  marcas[0].f = F0;
  const pp = op.pistaPrincipal(s);
  // primero se corta en cada marca, así cada trozo es justo un plano
  for (const m of marcas) {
    const c = s.clips.find((x) => x.pista === pp.id && x.multicam && m.f > x.en && m.f < x.en + x.dur);
    if (c) op.cortar(s, [c.id], m.f);
  }
  // después cada trozo del tramo toma el ángulo de la última marca que tiene delante
  const trozos = s.clips.filter((x) => x.pista === pp.id && x.multicam && x.en >= F0 && x.en < F1).sort((a, b) => a.en - b.en).map((x) => x.en);
  let saltados = 0;
  for (const en of trozos) {
    const m = [...marcas].reverse().find((x) => x.f <= en)!;
    const res = cambiarAngulo(s, P, en, m.angulo, fps);
    if ('error' in res) saltados++;
  }
  return { planos: marcas.length, saltados };
}
