// Lua · palabras y subtítulos sobre la línea de tiempo (3.5 y 5.3). Sin React, para el
// editor, las pruebas y la IA. Una palabra suena si su centro cae dentro de un clip activo de la pista de voz. Sus
// tiempos en la secuencia salen del clip (regla 4 del esquema), así que recortar, mover o devolver un tramo arrastra
// los subtítulos solos.
import type { CapaSubtitulos, EstiloRotulo, PalabraSub } from '../motor/tipos';
import { bloques } from '../motor/subtitulos';
import { fpsDe, nuevoId, segundosDesde, velocidad, type Clip, type PalabraT, type Proyecto, type SecuenciaP, type Subtitulos } from './modelo';
import * as op from './ops';
import { estiloSubtitulos } from './ajuste_subtitulos';

export interface PalabraEnLinea {
  clave: string;          // recurso:palabra
  rid: string;
  w: PalabraT;
  clip: string;           // el clip de voz donde suena
  i: number;              // índice en su transcripción
  start: number;          // segundos de la secuencia, con los bordes del subtítulo recortados al clip
  end: number;
  ini: number;            // segundos de la secuencia, con los bordes generosos de corte
  fin: number;
}

export const clave = (rid: string, wid: string) => `${rid}:${wid}`;
/** Una palabra suena en un clip si su centro cae dentro del trozo de fuente del clip. Con un margen de un microsegundo
 *  en los dos bordes, para que el final de un clip y el principio del siguiente (el mismo fotograma, sumado por dos
 *  caminos) no dejen en medio una palabra que no suena en ninguno */
const dentro = (m: number, d0: number, d1: number) => m >= d0 - 1e-6 && m < d1 - 1e-6;
/** El centro de una palabra con los bordes ajustados a la energía. Los bordes de corte son generosos y a
 *  veces se meten en el silencio de delante, y su centro podía caer en una pausa quitada con la palabra aún sonando */
export const centro = (w: PalabraT) => ((w.ini_sub ?? w.ini) + (w.fin_sub ?? w.fin)) / 2;

/** Las palabras que suenan en la pista de voz `pid`, en orden. */
export function palabrasEn(s: SecuenciaP, P: Proyecto, pid: string): PalabraEnLinea[] {
  const fps = fpsDe(s), out: PalabraEnLinea[] = [];
  const clips = s.clips.filter((c) => c.pista === pid && c.recurso && !c.desactivado && P.transcripciones?.[c.recurso]).sort((a, b) => a.en - b.en);
  for (const c of clips) {
    const v = velocidad(c), T = P.transcripciones![c.recurso!], d0 = segundosDesde(c), d1 = d0 + c.dur / fps * v, t0 = c.en / fps;
    for (const i of indicesEntre(T.palabras, d0, d1)) {
      const w = T.palabras[i];
      const a = Math.max(w.ini_sub, d0), b = Math.min(w.fin_sub, d1);
      out.push({ clave: clave(c.recurso!, w.id), rid: c.recurso!, w, clip: c.id, i,
        start: t0 + (a - d0) / v, end: Math.max(t0 + (a - d0) / v + 0.04, t0 + (b - d0) / v),
        ini: t0 + (Math.max(w.ini, d0) - d0) / v, fin: t0 + (Math.min(w.fin, d1) - d0) / v });
    }
  }
  return out;
}

/** Las palabras cuyo centro cae en [d0, d1), en el orden de la transcripción, buscando por bisección
 *  en los centros ordenados (se guardan por transcripción). Antes cada clip recorría todas las palabras de su bruto:
 *  con 1 h de charla, 1.100 clips por 4.500 palabras en cada cambio. Mismo criterio que `dentro` */
const centrosDe = new WeakMap<PalabraT[], { c: Float64Array; i: Int32Array }>();
function indicesEntre(L: PalabraT[], d0: number, d1: number): number[] {
  let x = centrosDe.get(L);
  if (!x) {
    const orden = L.map((w, i) => [centro(w), i] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    x = { c: Float64Array.from(orden.map((o) => o[0])), i: Int32Array.from(orden.map((o) => o[1])) };
    centrosDe.set(L, x);
  }
  const { c, i } = x, a = d0 - 1e-6, b = d1 - 1e-6;
  let lo = 0, hi = c.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (c[m] < a) lo = m + 1; else hi = m; }
  const out: number[] = [];
  for (let k = lo; k < c.length && c[k] < b; k++) out.push(i[k]);
  return out.length > 1 ? out.sort((p, q) => p - q) : out;
}

/** Los subtítulos de la secuencia listos para pintar. */
export function compilarSubtitulos(s: SecuenciaP, P: Proyecto, estilos: Map<string, EstiloRotulo>, z: (pid: string) => number): CapaSubtitulos[] {
  const out: CapaSubtitulos[] = [], fps = fpsDe(s);
  for (const cfg of s.subtitulos ?? []) {
    const pista = s.pistas.find((p) => p.id === cfg.pista), E = estiloSubtitulos(estilos.get(cfg.estilo), cfg);
    if (!pista || pista.oculta || !E) continue;
    const quitar = new Set(cfg.quitar ?? []), enf = new Set(cfg.enfasis ?? []), partir = new Set(cfg.partir ?? []), unir = new Set(cfg.unir ?? []);
    const L = palabrasEn(s, P, cfg.de).filter((x) => !quitar.has(x.clave));
    const palabras: PalabraSub[] = L.map((x) => ({ t: cfg.cambios?.[x.clave] ?? x.w.t, start: x.start, end: x.end, clave: x.clave }));
    const cortes = [...new Set(s.clips.filter((c) => c.pista === cfg.de).flatMap((c) => [c.en, c.en + c.dur]))];
    const ix = (set: Set<string>) => new Set(L.map((x, i) => (set.has(x.clave) ? i : -1)).filter((i) => i >= 0));
    const B = palabras.length ? bloques(palabras, E, fps, { enfasis: ix(enf), cortes, partir: ix(partir), unir: ix(unir) }) : [];
    out.push({ id: cfg.pista, estilo: E, palabras, bloques: B, enfasis: [...ix(enf)], z: z(cfg.pista) });
  }
  return out;
}

// ------------------------------------------------------------------ operaciones
/** Crea una pista de subtítulos de la voz `de`, encima de las de vídeo y debajo de los rótulos. */
export function crearSubtitulos(s: SecuenciaP, de: string, estilo: string): string {
  const ya = s.subtitulos?.find((x) => x.de === de);
  if (ya) return ya.pista;
  let k = 1; while (s.pistas.some((p) => p.id === `S${k}`)) k++;
  const id = `S${k}`;
  const prin = s.pistas.findIndex((p) => p.principal);
  const rot = s.pistas.findIndex((p) => p.tipo === 'texto');
  const pos = rot >= 0 && rot < prin ? rot + 1 : Math.max(0, prin);
  s.pistas.splice(pos, 0, { id, tipo: 'subtitulos', nombre: 'Subtítulos' });
  s.subtitulos = [...(s.subtitulos ?? []), { pista: id, de, estilo }];
  return id;
}

const cfgDe = (s: SecuenciaP, pista: string) => s.subtitulos?.find((x) => x.pista === pista);

export function cambiarEstiloSubtitulos(s: SecuenciaP, pista: string, estilo: string) { const c = cfgDe(s, pista); if (c) c.estilo = estilo; }

/** Corrige cómo se escribe una palabra. Vacío o igual al original quita la corrección. */
export function corregirPalabra(s: SecuenciaP, pista: string, k: string, texto: string, original: string) {
  const c = cfgDe(s, pista); if (!c) return;
  const t = texto.trim(), cambios = { ...(c.cambios ?? {}) };
  if (!t || t === original) delete cambios[k]; else cambios[k] = t;
  if (Object.keys(cambios).length) c.cambios = cambios; else delete c.cambios;
}

/** Reemplaza un texto en todas las palabras que lo tienen (buscar y reemplazar). Devuelve cuántas cambió. */
export function reemplazarTexto(s: SecuenciaP, P: Proyecto, pista: string, buscar: string, poner: string): number {
  const c = cfgDe(s, pista); if (!c || !buscar.trim()) return 0;
  const b = buscar.trim().toLocaleLowerCase('es'); let n = 0;
  const cambios = { ...(c.cambios ?? {}) };
  for (const x of palabrasEn(s, P, c.de)) {
    const actual = cambios[x.clave] ?? x.w.t, limpio = actual.toLocaleLowerCase('es').replace(/[.,;:!?¡¿«»"]/g, '');
    if (limpio !== b) continue;
    const signos = actual.match(/[.,;:!?»"]+$/)?.[0] ?? '';
    cambios[x.clave] = poner.trim() + signos; n++;
  }
  if (Object.keys(cambios).length) c.cambios = cambios; else delete c.cambios;
  return n;
}

const alternarEn = (lista: string[] | undefined, k: string) => (lista?.includes(k) ? lista.filter((x) => x !== k) : [...(lista ?? []), k]);
export function alternarEnfasis(s: SecuenciaP, pista: string, k: string) { const c = cfgDe(s, pista); if (c) c.enfasis = alternarEn(c.enfasis, k); }
/** Que la palabra empiece bloque (partir) o que no lo empiece nunca (unir). Una quita la otra. */
export function partirEn(s: SecuenciaP, pista: string, k: string) {
  const c = cfgDe(s, pista); if (!c) return;
  c.partir = alternarEn(c.partir, k); c.unir = (c.unir ?? []).filter((x) => x !== k);
}
export function unirEn(s: SecuenciaP, pista: string, k: string) {
  const c = cfgDe(s, pista); if (!c) return;
  c.unir = alternarEn(c.unir, k); c.partir = (c.partir ?? []).filter((x) => x !== k);
}
export function ocultarEnSubtitulos(s: SecuenciaP, pista: string, k: string) { const c = cfgDe(s, pista); if (c) c.quitar = alternarEn(c.quitar, k); }

/** Muletillas que se quitan sin dudar. «pues», «bueno», «vale» o «este» a veces son contenido, así que van aparte. */
export const MULETILLAS = new Set(['eh', 'em', 'ehm', 'emm', 'mm', 'mmm', 'ah', 'um', 'uh', 'uhm', 'hmm']);
export const DUDOSAS = new Set(['pues', 'bueno', 'vale', 'este', 'o sea', 'en plan', 'sabes', 'pois', 'ou sexa', 'home', 'digo', 'mira']);
export const limpiar = (t: string) => t.toLocaleLowerCase('es').replace(/[^\p{L}\p{N} ]/gu, '').trim();
/** Las que casi siempre son contenido («este coche», «mira esto», «digo que…»): solo se marcan si van sueltas, con una
 *  pausa delante o detrás, que es como suenan cuando son muletilla */
const DUDOSAS_SUELTAS = new Set(['este', 'sabes', 'vale', 'home', 'digo', 'mira']);

/** Las muletillas dudosas de una pista de voz. No se quitan solas: se marcan en la
 *  transcripción para decidir a mano. Las de dos palabras («o sea», «en plan», «ou sexa») marcan las dos. Devuelve las
 *  claves */
export function dudosas(L: PalabraEnLinea[], pausa = 0.2): Set<string> {
  const out = new Set<string>();
  const hueco = (i: number) => (i <= 0 || i >= L.length ? Infinity : L[i].ini - L[i - 1].fin);
  for (let i = 0; i < L.length; i++) {
    const a = limpiar(L[i].w.t);
    if (!a || MULETILLAS.has(a)) continue;
    const dos = i + 1 < L.length ? `${a} ${limpiar(L[i + 1].w.t)}` : '';
    if (dos && DUDOSAS.has(dos)) { out.add(L[i].clave); out.add(L[i + 1].clave); i++; continue; }
    if (!DUDOSAS.has(a)) continue;
    if (DUDOSAS_SUELTAS.has(a) && hueco(i) < pausa && hueco(i + 1) < pausa) continue;
    out.add(L[i].clave);
  }
  return out;
}

// ------------------------------------------------------------------ energía de la voz
/** La energía de la voz de un medio, cada 10 ms, en dB (palabras.py, paso 4). Los silencios se miden con ella y no con
 *  los tiempos de las palabras, que Whisper alarga sobre las pausas. */
export interface Energia { paso: number; suelo: number; db: ArrayLike<number> }
export type Energias = (rid: string) => Energia | undefined;
export function leerEnergia(j: { paso: number; suelo: number; db120: string }): Energia {
  const b = atob(j.db120), db = new Float32Array(b.length);
  for (let k = 0; k < b.length; k++) db[k] = b.charCodeAt(k) - 120;
  // el suelo no baja de −80 dB. Con silencio digital (un micro con puerta de ruido, una voz sintética, una
  // grabación de pantalla) el percentil 10 salía en −180, por debajo de lo que se guarda (−120), y no había ni un
  // silencio: ni pausas que apretar ni cortes limpios. Las energias.json ya hechas se arreglan aquí sin rehacerlas
  return { paso: j.paso, suelo: Math.max(j.suelo, SUELO_MIN), db };
}
const SUELO_MIN = -80;
const MARGEN_DB = 8, MIN_SILENCIO = 0.06;   // hueco por debajo del suelo más 8 dB, y 60 ms seguidos
/** Silencios de verdad entre t0 y t1 (segundos de la fuente), de 60 ms o más */
export function huecos(E: Energia, t0: number, t1: number): [number, number][] {
  const out: [number, number][] = [], lim = E.suelo + MARGEN_DB;
  const a = Math.max(0, Math.floor(t0 / E.paso)), b = Math.min(E.db.length, Math.ceil(t1 / E.paso));
  let k0 = -1;
  for (let k = a; k <= b; k++) {
    const callado = k < b && E.db[k] <= lim;
    if (callado && k0 < 0) k0 = k;
    if (!callado && k0 >= 0) { if ((k - k0) * E.paso >= MIN_SILENCIO) out.push([k0 * E.paso, k * E.paso]); k0 = -1; }
  }
  return out;
}
const masLargo = (H: [number, number][]) => H.reduce<[number, number] | null>((m, h) => (!m || h[1] - h[0] > m[1] - m[0] ? h : m), null);
/** El silencio de verdad entre dos palabras seguidas de la fuente, o null si no lo hay */
function silencioEntre(E: Energia | undefined, a: PalabraT, b: PalabraT) {
  if (!E) return undefined;
  return masLargo(huecos(E, Math.min(a.fin_sub, b.ini_sub) - 0.03, Math.max(b.ini_sub, a.fin_sub) + 0.03));
}
const maxDb = (E: Energia, t0: number, t1: number) => { let m = -200; for (let k = Math.floor(t0 / E.paso); k <= Math.ceil(t1 / E.paso) && k < E.db.length; k++) if (k >= 0) m = Math.max(m, E.db[k]); return m; };
/** Dónde cortar entre dos palabras seguidas. En el medio del silencio de verdad si lo hay. Si no, en el valle de energía
 *  entre las dos (habla seguida), si baja al menos 6 dB de la más floja. Si ni eso, van pegadas */
export function corteEntre(E: Energia | undefined, a: PalabraT, b: PalabraT): { t: number; tipo: 'silencio' | 'valle' | 'pegado' | 'sin energía' } {
  if (!E) return { t: (a.fin + b.ini) / 2, tipo: 'sin energía' };
  const h = silencioEntre(E, a, b);
  if (h && (h[0] + h[1]) / 2 > centro(a) && (h[0] + h[1]) / 2 < centro(b)) return { t: (h[0] + h[1]) / 2, tipo: 'silencio' };
  // el valle se busca sin pasar del centro de ninguna de las dos, para que cada una siga en su lado del corte
  const t0 = Math.max(Math.min(a.fin_sub, b.ini_sub) - 0.06, centro(a) + 0.02), t1 = Math.min(Math.max(a.fin_sub, b.ini_sub) + 0.06, centro(b) - 0.02);
  let kv = -1, v = 1e9;
  for (let k = Math.max(0, Math.floor(t0 / E.paso)); k <= Math.ceil(t1 / E.paso) && k < E.db.length; k++) if (E.db[k] < v) { v = E.db[k]; kv = k; }
  if (kv < 0) return { t: (centro(a) + centro(b)) / 2, tipo: 'pegado' };
  const pico = Math.min(maxDb(E, a.ini_sub, a.fin_sub), maxDb(E, b.ini_sub, b.fin_sub));
  return { t: (kv + 0.5) * E.paso, tipo: pico - v >= 6 ? 'valle' : 'pegado' };
}
const finDeFrase = (t: string) => /[.?!…]["»”)]*$/.test(t.trim());

/** Edición por texto: quita del montaje el sonido (y la imagen enlazada) de unas palabras. Cada grupo de palabras
 *  seguidas se corta en el medio del silencio de verdad que lo separa de la palabra de fuera. Si va pegado a ella sin
 *  pausa, el corte no parte la palabra: el grupo crece hasta la siguiente pausa, como mucho dos palabras, y si ni así
 *  la hay se corta en el medio y se avisa. Lo quitado sigue en la fuente y vuelve tirando del borde. */
export function quitarPalabras(s: SecuenciaP, P: Proyecto, pid: string, claves: string[], enF?: Energias, crecer = false) {
  const fps = fpsDe(s), L = palabrasEn(s, P, pid), quitar = new Set(claves);
  const anadidas: string[] = []; let pegados = 0;
  const grupos = () => {
    const G: { clip: string; i: number; j: number }[] = [];
    for (let i = 0; i < L.length; i++) {
      if (!quitar.has(L[i].clave)) continue;
      let j = i;
      while (j + 1 < L.length && quitar.has(L[j + 1].clave) && L[j + 1].clip === L[i].clip) j++;
      G.push({ clip: L[i].clip, i, j }); i = j;
    }
    return G;
  };
  const en = (rid: string) => enF?.(rid);
  // en lo automático (muletillas), lo que va pegado a la voz sin pausa ni valle crece hasta una palabra por lado
  //. A mano no: se corta en el valle y se avisa, porque quitar palabras que no se eligieron sorprende
  if (enF && crecer) for (const g of grupos()) {
    for (const lado of [-1, 1] as const) {
      let k = lado < 0 ? g.i : g.j;
      for (let n = 0; n < 1; n++) {
        const fuera = L[k + lado];
        if (!fuera || fuera.clip !== g.clip || quitar.has(fuera.clave)) break;
        const [a, b] = lado < 0 ? [fuera, L[k]] : [L[k], fuera];
        if (corteEntre(en(a.rid), a.w, b.w).tipo !== 'pegado') break;
        quitar.add(fuera.clave); anadidas.push(fuera.w.t); k += lado;
      }
    }
  }
  const cortes: { clip: string; a: number; b: number }[] = [];
  for (const { clip, i, j } of grupos()) {
    const c = op.clip(s, clip)!, aSeq = (t: number) => c.en / fps + (t - segundosDesde(c)) / velocidad(c);
    const borde = (x: PalabraEnLinea, y: PalabraEnLinea) => {
      const k = corteEntre(en(x.rid), x.w, y.w);
      if (k.tipo === 'pegado') pegados++;
      return aSeq(k.t);
    };
    const prev = L[i - 1], next = L[j + 1];
    cortes.push({ clip, a: prev && prev.clip === clip ? borde(prev, L[i]) : -Infinity, b: next && next.clip === clip ? borde(L[j], next) : Infinity });
  }
  // de atrás adelante, así los tiempos de los grupos de antes siguen valiendo
  for (const g of cortes.reverse()) {
    const c = op.clip(s, g.clip); if (!c) continue;
    const fa = g.a === -Infinity ? c.en : Math.max(c.en, Math.round(g.a * fps)), fb = g.b === Infinity ? c.en + c.dur : Math.min(c.en + c.dur, Math.round(g.b * fps));
    if (fb - fa < 1) continue;
    // se corta por el vídeo si el audio va con él, para que la imagen se vaya también
    const base = c.enlace ? op.clip(s, c.enlace) : undefined, objetivo = base && s.pistas.find((p) => p.id === base.pista)?.tipo === 'video' ? base : c;
    const medio = trozo(s, objetivo, fa, fb);
    if (medio) op.borrarConRizo(s, [medio]);
  }
  return { anadidas, pegados };
}

/** Pausas largas entre palabras del mismo clip, medidas con la energía. Cada silencio de más de 0,3 s se
 *  deja en 0,12 s dentro de una frase y en 0,18 s tras un punto, como apretar(), repartido a los dos lados. */
/** Lo que se deja de cada silencio según la frontera (el ritmo de charla.py): dentro de una frase,
 *  tras una coma (cláusula), tras un punto (frase) y tras un punto con un silencio largo de verdad, de más de
 *  `ideaDesde` s (cambio de idea). Sin ritmo, el de apretar(): 0,12 y 0,18 */
export interface Ritmo { palabra: number; clausula: number; frase: number; idea: number; ideaDesde: number }
export const RITMO_CHARLA: Ritmo = { palabra: 0.12, clausula: 0.2, frase: 0.32, idea: 0.6, ideaDesde: 1 };
const finDeClausula = (t: string) => /[,;:]["»”')\]]*$/.test(t.trim());
function dejarEn(t: string, silencio: number, r?: Ritmo) {
  if (!r) return finDeFrase(t) ? 0.18 : 0.12;
  if (finDeFrase(t)) return silencio >= r.ideaDesde ? r.idea : r.frase;
  return finDeClausula(t) ? r.clausula : r.palabra;
}

export function pausasLargas(s: SecuenciaP, P: Proyecto, pid: string, en: Energias, mas = 0.3, ritmo?: Ritmo) {
  const fps = fpsDe(s), L = palabrasEn(s, P, pid), out: { clip: string; a: number; b: number }[] = [];
  for (let i = 0; i + 1 < L.length; i++) {
    const x = L[i], y = L[i + 1];
    if (x.clip !== y.clip) continue;
    const h = silencioEntre(en(x.rid), x.w, y.w);
    if (!h || h[1] - h[0] <= mas) continue;
    const c = op.clip(s, x.clip)!, v = velocidad(c), aSeq = (t: number) => c.en / fps + (t - segundosDesde(c)) / v, dejar = dejarEn(x.w.t, h[1] - h[0], ritmo) * v;
    if (h[1] - h[0] <= dejar + 0.04) continue;
    out.push({ clip: x.clip, a: aSeq(h[0] + dejar / 2), b: aSeq(h[1] - dejar / 2) });
  }
  return out;
}
export function acortarPausas(s: SecuenciaP, P: Proyecto, pid: string, en: Energias, mas = 0.3, ritmo?: Ritmo) {
  const fps = fpsDe(s), H = pausasLargas(s, P, pid, en, mas, ritmo);
  for (const g of H.reverse()) {
    const c = op.clip(s, g.clip); if (!c) continue;
    const fa = Math.max(c.en, Math.round(g.a * fps)), fb = Math.min(c.en + c.dur, Math.round(g.b * fps));
    if (fb - fa < 2) continue;
    const base = c.enlace ? op.clip(s, c.enlace) : undefined, objetivo = base && s.pistas.find((p) => p.id === base.pista)?.tipo === 'video' ? base : c;
    const medio = trozo(s, objetivo, fa, fb);
    if (medio) op.borrarConRizo(s, [medio]);
  }
}

/** Corta un clip en [fa, fb) y devuelve el id del trozo del medio. */
function trozo(s: SecuenciaP, c: Clip, fa: number, fb: number): string | null {
  let medio = c.id;
  if (fa > c.en) { const der = op.cortar(s, [c.id], fa); const d = der.find((id) => op.clip(s, id)?.pista === c.pista); if (!d) return null; medio = d; }
  const m = op.clip(s, medio)!;
  if (fb < m.en + m.dur) op.cortar(s, [medio], fb);
  return medio;
}

/** Palabras quitadas que se pueden devolver, para pintarlas tachadas en su sitio de la transcripción. Son las de la
 *  fuente que no suenan en ningún clip de esta pista y que están pegadas a un clip: en el salto entre dos clips seguidos
 *  del mismo medio (lo que se cortó por dentro), antes del primero o después del último (lo que se recortó por los
 *  bordes). `antes` es el clip que crece al devolver por su final y `despues` el que crece por su principio. */
export interface Quitadas { antes?: string; despues?: string; palabras: PalabraT[]; rid: string; t0: number; t1: number }
export function quitadasEntre(s: SecuenciaP, P: Proyecto, pid: string): Quitadas[] {
  const fps = fpsDe(s), out: Quitadas[] = [];
  const clips = s.clips.filter((c) => c.pista === pid && c.recurso && P.transcripciones?.[c.recurso]).sort((a, b) => a.en - b.en);
  const fuente = (c: Clip) => [segundosDesde(c), segundosDesde(c) + c.dur / fps * velocidad(c)] as const;
  const suena = (rid: string, m: number) => clips.some((c) => c.recurso === rid && !c.desactivado && dentro(m, fuente(c)[0], fuente(c)[1]));
  const entre = (rid: string, t0: number, t1: number) => P.transcripciones![rid].palabras.filter((w) => { const m = centro(w); return dentro(m, t0, t1) && !suena(rid, m); });
  for (let k = 0; k < clips.length; k++) {
    const c = clips[k], rid = c.recurso!, [ini, fin] = fuente(c);
    const prev = clips[k - 1], next = clips[k + 1];
    // seguidos en la línea y con la fuente hacia delante: lo de en medio es un corte por dentro
    const pegadoAntes = prev && prev.recurso === rid && prev.en + prev.dur === c.en && ini >= fuente(prev)[1] - 1e-6;
    const pegadoDespues = next && next.recurso === rid && c.en + c.dur === next.en && fuente(next)[0] >= fin - 1e-6;
    // por el principio: lo que hay en la fuente entre el final del trozo de antes de este medio (si lo hay) y aquí
    if (!pegadoAntes) {
      const t0 = Math.max(0, ...clips.filter((x) => x.recurso === rid && fuente(x)[1] <= ini + 1e-6).map((x) => fuente(x)[1]));
      const ws = entre(rid, t0, ini); if (ws.length) out.push({ despues: c.id, palabras: ws, rid, t0, t1: ini });
    }
    const t1 = pegadoDespues ? segundosDesde(next) : Math.min(...clips.filter((x) => x.recurso === rid && fuente(x)[0] >= fin - 1e-6).map((x) => fuente(x)[0]), Infinity);
    const ws = entre(rid, fin, t1); if (ws.length) out.push({ antes: c.id, despues: pegadoDespues ? next.id : undefined, palabras: ws, rid, t0: fin, t1 });
  }
  return out;
}

/** Devuelve lo quitado: el clip de antes crece por su final hasta donde empieza lo siguiente en la fuente, o el de
 *  después crece por su principio cuando lo quitado está delante de él. Con rizo, para no pisar nada. */
export function devolverEntre(s: SecuenciaP, P: Proyecto, q: Quitadas) {
  const fps = fpsDe(s);
  const objetivo = (c: Clip) => { const b = c.enlace ? op.clip(s, c.enlace) : undefined; return b && s.pistas.find((p) => p.id === b.pista)?.tipo === 'video' ? b : c; };
  // por un borde suelto se devuelve todo el hueco de la fuente hasta el trozo de este medio que ya se usa, o hasta su
  // principio o su final: es justo lo que se quitó, así quitar y devolver deja el montaje exacto
  const t0 = q.t0, t1 = q.t1;
  if (q.antes) {
    const a = op.clip(s, q.antes); if (!a) return;
    const hasta = q.despues && op.clip(s, q.despues) ? segundosDesde(op.clip(s, q.despues)!) : t1;
    const n = Math.round((hasta - segundosDesde(a)) * fps / velocidad(a)) - a.dur;
    if (n > 0) op.recortarRizo(s, objetivo(a).id, 'fin', n, P.recursos, fps);
  } else if (q.despues) {
    const b = op.clip(s, q.despues); if (!b) return;
    const n = Math.round((segundosDesde(b) - t0) * fps / velocidad(b));
    if (n > 0) op.recortarRizo(s, objetivo(b).id, 'ini', -n, P.recursos, fps);
  }
}

void nuevoId;
