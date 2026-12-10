// Lua · operaciones de la pestaña Medios. Quitar, renombrar y cambiar un medio
// en todo el proyecto, llevar un tramo de la fuente a la línea de tiempo (poner, insertar y sobrescribir), tramos
// guardados, carpetas, etiquetas y buscar por lo que se dice. Cambian el proyecto que reciben, que siempre es la copia
// que abre el almacén en cada transacción.
import { nuevoId, type Clip, type Proyecto, type RecursoP, type SecuenciaP, type Papel } from './modelo';
import * as op from './ops';

// ------------------------------------------------------------ usos y quitar
/** Cuántos clips usan el medio en todas las secuencias. Un vídeo con su voz enlazada cuenta uno */
export function usosDe(P: Proyecto, rid: string): number {
  return usosTodos(P).get(rid) ?? 0;
}
/** Los usos de todos los medios en una sola pasada, con los clips por id. La pestaña Medios los
 *  pedía uno a uno y cada uno buscaba los enlaces recorriendo la lista: 100 ms en cada cambio con 3.000 clips */
export function usosTodos(P: Proyecto): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of P.secuencias) {
    const porId = new Map(s.clips.map((c) => [c.id, c])), tipo = new Map(s.pistas.map((p) => [p.id, p.tipo]));
    for (const c of s.clips) {
      if (!c.recurso) continue;
      const e = c.enlace ? porId.get(c.enlace) : undefined;
      if (e && e.recurso === c.recurso && tipo.get(c.pista) === 'audio') continue;
      out.set(c.recurso, (out.get(c.recurso) ?? 0) + 1);
    }
  }
  return out;
}

/** Quita el medio del proyecto con todos sus clips, su transcripción, sus tramos guardados y su sitio en los grupos.
 *  Un grupo que se queda con un solo medio deja de tener sentido y se va */
export function quitarMedio(P: Proyecto, rid: string) {
  for (const s of P.secuencias) {
    const ids = s.clips.filter((c) => c.recurso === rid).map((c) => c.id);
    // lo bloqueado también se va: el medio deja de existir
    const bloq = s.pistas.filter((p) => p.bloqueada);
    bloq.forEach((p) => { p.bloqueada = false; });
    if (ids.length) op.borrar(s, ids);
    bloq.forEach((p) => { p.bloqueada = true; });
    // un micro enlazado a un vídeo que se va, o un vídeo cuyo micro se va, se queda sin desfase
    for (const c of s.clips) if (c.fuenteDesfase && !c.enlace) delete c.fuenteDesfase;
  }
  delete P.recursos[rid];
  if (P.transcripciones) delete P.transcripciones[rid];
  for (const [k, sc] of Object.entries(P.subclips ?? {})) if (sc.recurso === rid) delete P.subclips![k];
  for (const [k, g] of Object.entries(P.grupos ?? {})) {
    g.miembros = g.miembros.filter((m) => m.recurso !== rid);
    if (g.miembros.length < 2) { delete P.grupos![k]; continue; }
    if (g.audio === rid) g.audio = g.miembros[0].recurso;
  }
}

export function renombrarMedio(P: Proyecto, id: string, nombre: string) {
  const n = nombre.trim(); if (!n) return;
  if (P.recursos[id]) P.recursos[id].nombre = n;
  else if (P.subclips?.[id]) P.subclips[id].nombre = n;
  else if (P.grupos?.[id]) P.grupos[id].nombre = n;
}

/** Cambia un medio por otro archivo en todo el proyecto. Los clips se quedan donde están y con su tramo, recortados si el
 *  archivo nuevo es más corto. El medio nuevo hereda el nombre visible, la carpeta y la etiqueta. La transcripción del
 *  viejo no vale para el nuevo y se quita */
export function cambiarMedio(P: Proyecto, viejo: string, nuevo: string, r: RecursoP) {
  const antes = P.recursos[viejo];
  P.recursos[nuevo] = { ...r, ...(antes?.carpeta ? { carpeta: antes.carpeta } : {}), ...(antes?.etiqueta ? { etiqueta: antes.etiqueta } : {}) };
  if (viejo === nuevo) return;
  for (const s of P.secuencias) {
    const fps = s.formato.fps[0] / s.formato.fps[1];
    const total = r.tipo === 'imagen' ? Infinity : op.fotogramasFuente(r, fps) - 1;
    for (const c of s.clips) {
      if (c.recurso !== viejo) continue;
      c.recurso = nuevo;
      if (!c.desde || total === Infinity) continue;
      // el último fotograma que lee el clip tiene que existir en el archivo nuevo
      const v = c.congelado ? 0 : c.velocidad ?? 1;
      if (c.desde[0] > total) c.desde = [Math.max(0, total - 1), c.desde[1]];
      const cabe = v ? Math.floor((total - c.desde[0]) / v) + 1 : c.dur;
      if (c.dur > cabe) c.dur = Math.max(1, cabe);
    }
    // un vídeo sin sonido no puede llevar la voz enlazada
    if (r.tipo === 'video' && !r.medidas.tiene_audio) {
      const fuera = new Set(s.clips.filter((c) => c.recurso === nuevo && s.pistas.find((p) => p.id === c.pista)?.tipo === 'audio' && !c.fuenteDesfase).map((c) => c.id));
      for (const c of s.clips) if (c.enlace && fuera.has(c.enlace)) delete c.enlace;
      s.clips = s.clips.filter((c) => !fuera.has(c.id));
    }
    op.normalizar(s);
  }
  for (const sc of Object.values(P.subclips ?? {})) if (sc.recurso === viejo) { sc.recurso = nuevo; sc.sal = Math.min(sc.sal, r.medidas.duracion); sc.en = Math.min(sc.en, sc.sal); }
  for (const g of Object.values(P.grupos ?? {})) { for (const m of g.miembros) if (m.recurso === viejo) m.recurso = nuevo; if (g.audio === viejo) g.audio = nuevo; }
  if (P.transcripciones) delete P.transcripciones[viejo];
  delete P.recursos[viejo];
}

// ------------------------------------------------------------ llevar un tramo a la línea de tiempo
export type Modo = 'poner' | 'insertar' | 'sobrescribir';

const libre = (s: SecuenciaP, pid: string, en: number, dur: number, salvo?: Set<string>) =>
  !s.clips.some((c) => c.pista === pid && !salvo?.has(c.id) && c.en < en + dur && en < c.en + c.dur);
const pistaDe = (s: SecuenciaP, c: Clip) => s.pistas.find((p) => p.id === c.pista);
const enlazadoAVideo = (s: SecuenciaP, c: Clip) => !!c.enlace && pistaDe(s, s.clips.find((x) => x.id === c.enlace) ?? c)?.tipo === 'video' && pistaDe(s, c)?.tipo === 'audio';

/** Los fotogramas de un tramo en segundos de la fuente: desde (en fotogramas de la secuencia) y duración. El último
 *  fotograma que lee el clip existe en la fuente */
export function tramoEnFotogramas(r: RecursoP, en: number, sal: number, fps: number) {
  const total = op.fotogramasFuente(r, fps) - 1;
  const d0 = Math.max(0, Math.min(total - 1, Math.round(en * fps)));
  const fin = Math.max(d0 + 1, Math.min(total + 1, Math.round(sal * fps)));
  return { desde: d0, dur: Math.max(1, fin - d0) };
}

/** Corta los clips de la pista que cruzan el fotograma f (con sus enlazados) */
function cortarEn(s: SecuenciaP, pid: string, f: number) {
  const ids = s.clips.filter((c) => c.pista === pid && f > c.en && f < c.en + c.dur).map((c) => c.id);
  if (ids.length) op.cortar(s, ids, f);
}

/** Lleva el tramo [en, sal) en segundos del medio a la línea de tiempo. Poner es como el + de la biblioteca: el vídeo
 *  entra en el corte más cercano. Insertar parte lo que hay en el cabezal y empuja lo de detrás. Sobrescribir tapa lo
 *  que hay desde el cabezal durante el tramo. El vídeo va a la principal con su voz enlazada, el audio a su pista */
export function ponerTramo(s: SecuenciaP, rid: string, r: RecursoP, en: number, sal: number, f: number, fps: number, modo: Modo): string {
  const { desde, dur } = tramoEnFotogramas(r, en, sal, fps);
  f = Math.max(0, Math.round(f));
  const por = { autor: 'usuario' as const };
  if (r.tipo === 'video') {
    const P = op.pistaPrincipal(s), iman = op.conIman(s);
    if (modo === 'poner') {
      const id = op.ponerVideo(s, rid, r, f, fps);
      const v = op.clip(s, id)!;
      v.desde = [desde, fps]; v.dur = dur;
      op.normalizar(s);
      return id;
    }
    cortarEn(s, P.id, f);
    if (modo === 'sobrescribir') {
      cortarEn(s, P.id, f + dur);
      const dentro = s.clips.filter((c) => c.pista === P.id && c.en >= f && c.en + c.dur <= f + dur).map((c) => c.id);
      if (dentro.length) op.borrar(s, dentro);
    }
    // sin imán, lo de detrás se corre a mano (sobrescribiendo ya hay hueco)
    if (!iman && modo === 'insertar') for (const c of s.clips) if (c.pista === P.id && c.en >= f) c.en += dur;
    // con imán, medio fotograma antes del clip que empieza en f lo deja delante al ordenar
    const v: Clip = { id: nuevoId('c'), pista: P.id, recurso: rid, en: iman ? f - 0.5 : f, dur, desde: [desde, fps], por };
    s.clips.push(v);
    if (r.medidas.tiene_audio) {
      const A = s.pistas.find((x) => x.tipo === 'audio' && x.papel === 'voz' && !x.bloqueada) ?? op.anadirPista(s, 'audio', 'voz');
      const a: Clip = { id: nuevoId('c'), pista: A.id, recurso: rid, en: v.en, dur, desde: [desde, fps], enlace: v.id, por };
      v.enlace = a.id;
      s.clips.push(a);
    }
    op.normalizar(s);
    return v.id;
  }
  // audio: la música a su pista y lo demás (una grabadora, un micro) a la voz
  const papel: Papel = r.musica ? 'musica' : 'voz';
  const vol = papel === 'musica' ? -14 : 0;
  const nuevo = (pid: string, k: number): Clip => ({ id: nuevoId('c'), pista: pid, recurso: rid, en: k, dur, desde: [desde, fps], volumen: [[0, vol]], fundidos: [0, 0], por });
  const pistas = s.pistas.filter((x) => x.tipo === 'audio' && x.papel === papel && !x.bloqueada);
  if (modo === 'poner') {
    const A = pistas.find((x) => libre(s, x.id, f, dur)) ?? op.anadirPista(s, 'audio', papel);
    const c = nuevo(A.id, f); s.clips.push(c); op.normalizar(s); return c.id;
  }
  // insertar y sobrescribir se hacen en una pista sin audio de vídeos en ese tramo, que lo manda su vídeo
  const sinVideo = (pid: string, a: number, b: number) => !s.clips.some((c) => c.pista === pid && enlazadoAVideo(s, c) && c.en < b && a < c.en + c.dur);
  const A = pistas.find((x) => sinVideo(x.id, f, modo === 'insertar' ? Infinity : f + dur)) ?? op.anadirPista(s, 'audio', papel);
  cortarEn(s, A.id, f);
  if (modo === 'insertar') {
    for (const c of s.clips) { if (c.pista === A.id && c.en >= f) c.en += dur; }
    // cabos: como el vídeo, insertar audio empuja también las demás pistas no bloqueadas (ops.ts, empujarResto)
    op.empujarResto(s, f, dur, A.id);
  } else {
    cortarEn(s, A.id, f + dur);
    s.clips = s.clips.filter((c) => !(c.pista === A.id && c.en >= f && c.en + c.dur <= f + dur));
  }
  const c = nuevo(A.id, f); s.clips.push(c); op.normalizar(s);
  return c.id;
}

// ------------------------------------------------------------ tramos guardados (subclips)
export function guardarTramo(P: Proyecto, rid: string, en: number, sal: number, nombre: string, carpeta?: string): string {
  const id = nuevoId('sc');
  const a = Math.max(0, Math.min(en, sal)), b = Math.max(en, sal);
  P.subclips = { ...(P.subclips ?? {}), [id]: { nombre: nombre.trim() || 'Tramo', recurso: rid, en: a, sal: b, ...(carpeta ? { carpeta } : {}) } };
  return id;
}
export function quitarTramo(P: Proyecto, id: string) { if (P.subclips) delete P.subclips[id]; }

/** Un nombre que no se repite para un tramo nuevo de un medio: «entrevista, tramo 2» */
export function nombreTramo(P: Proyecto, rid: string) {
  const base = (P.recursos[rid]?.nombre ?? 'Medio').replace(/\.[a-z0-9]{2,4}$/i, '');
  const n = Object.values(P.subclips ?? {}).filter((x) => x.recurso === rid).length + 1;
  return `${base}, tramo ${n}`;
}

// ------------------------------------------------------------ carpetas y etiquetas
export const ETIQUETAS: { id: string; nombre: string; color: string }[] = [
  { id: 'buena', nombre: 'Buena', color: '#3D7D5E' },
  { id: 'revisar', nombre: 'Revisar', color: '#B8893F' },
  { id: 'descartar', nombre: 'Descartar', color: '#C0533F' },
];

export function crearCarpeta(P: Proyecto, nombre: string): string {
  const id = nuevoId('cp');
  const usados = new Set((P.carpetas ?? []).map((c) => c.nombre));
  let n = nombre.trim() || 'Carpeta', k = 2;
  while (usados.has(n)) n = `${nombre.trim() || 'Carpeta'} ${k++}`;
  P.carpetas = [...(P.carpetas ?? []), { id, nombre: n }];
  return id;
}
export function renombrarCarpeta(P: Proyecto, id: string, nombre: string) {
  const c = P.carpetas?.find((x) => x.id === id); if (c && nombre.trim()) c.nombre = nombre.trim();
}
/** Quita la carpeta. Lo que tenía vuelve a estar suelto, nada se pierde */
export function quitarCarpeta(P: Proyecto, id: string) {
  P.carpetas = (P.carpetas ?? []).filter((c) => c.id !== id);
  for (const r of Object.values(P.recursos)) if (r.carpeta === id) delete r.carpeta;
  for (const s of Object.values(P.subclips ?? {})) if (s.carpeta === id) delete s.carpeta;
}
/** Mueve medios o tramos a una carpeta (null, sueltos) */
export function moverACarpeta(P: Proyecto, ids: string[], carpeta: string | null) {
  for (const id of ids) {
    const x = P.recursos[id] ?? P.subclips?.[id];
    if (!x) continue;
    if (carpeta) x.carpeta = carpeta; else delete x.carpeta;
  }
}
export function ponerEtiqueta(P: Proyecto, ids: string[], etiqueta: string | null) {
  for (const id of ids) {
    const x = P.recursos[id] ?? P.subclips?.[id];
    if (!x) continue;
    if (etiqueta) x.etiqueta = etiqueta; else delete x.etiqueta;
  }
}

// ------------------------------------------------------------ buscar por lo que se dice
export interface Dicho { rid: string; t: number; fin: number; antes: string; dicho: string; despues: string }
const plano = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9ñç' ]+/g, ' ').replace(/\s+/g, ' ').trim();

// Whisper escribe los números con cifras («4 centímetros») y quien busca escribe lo que oyó («cuatro
// centímetros»). Para buscar, las cifras pasan a palabras en los dos lados, hasta 999.999 (con los puntos de miles)
const UNO = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince',
  'dieciseis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidos', 'veintitres', 'veinticuatro', 'veinticinco', 'veintiseis',
  'veintisiete', 'veintiocho', 'veintinueve'];
const DIEZ = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CIEN = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];
function hasta999(n: number): string {
  if (n < 30) return UNO[n];
  if (n < 100) return DIEZ[Math.floor(n / 10)] + (n % 10 ? ` y ${UNO[n % 10]}` : '');
  if (n === 100) return 'cien';
  return CIEN[Math.floor(n / 100)] + (n % 100 ? ` ${hasta999(n % 100)}` : '');
}
export function enLetra(s: string): string {
  return s.replace(/(\d)[.](?=\d{3}\b)/g, '$1').replace(/\d+/g, (d) => {
    const n = Number(d); if (d.length > 6 || !Number.isFinite(n)) return d;
    if (n < 1000) return hasta999(n);
    const m = Math.floor(n / 1000), r = n % 1000;
    return `${m === 1 ? 'mil' : `${hasta999(m)} mil`}${r ? ` ${hasta999(r)}` : ''}`;
  });
}
const planoB = (s: string) => plano(enLetra(s));

/** Las frases de todas las transcripciones del proyecto donde se dice lo buscado, sin mirar tildes ni mayúsculas. La
 *  última palabra puede estar a medias («sentin» encuentra «Sentinel»). Cada resultado con unas palabras de contexto */
export function buscarDicho(P: Proyecto, q: string, max = 60): Dicho[] {
  const pq = planoB(q); if (pq.length < 2) return [];
  const out: Dicho[] = [];
  for (const [rid, T] of Object.entries(P.transcripciones ?? {})) {
    if (!P.recursos[rid]) continue;
    const ws = T.palabras.filter((w) => !w.oculta);
    // el texto plano de todas las palabras, y dónde empieza cada una, para pasar de la letra a la palabra
    let txt = ''; const ini: number[] = [];
    for (const w of ws) { ini.push(txt.length); txt += planoB(w.t) + ' '; }
    const palabraEn = (k: number) => { let lo = 0, hi = ini.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ini[m] <= k) lo = m; else hi = m - 1; } return lo; };
    let k = txt.indexOf(pq);
    while (k >= 0 && out.length < max) {
      // solo desde el principio de una palabra
      if (k === 0 || txt[k - 1] === ' ') {
        const a = palabraEn(k), b = palabraEn(k + pq.length - 1);
        const tx = (i: number, j: number) => ws.slice(Math.max(0, i), Math.max(0, j)).map((w) => w.t).join(' ');
        out.push({ rid, t: ws[a].ini, fin: ws[b].fin, antes: tx(a - 5, a), dicho: tx(a, b + 1), despues: tx(b + 1, b + 7) });
      }
      k = txt.indexOf(pq, k + 1);
    }
  }
  return out.sort((x, y) => (x.rid === y.rid ? x.t - y.t : (P.recursos[x.rid].nombre).localeCompare(P.recursos[y.rid].nombre)));
}
