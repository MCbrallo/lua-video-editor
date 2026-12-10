// Lua · operaciones sobre la secuencia, parte «base»: las ayudas comunes (imán, enlaces, huecos, normalizar). Todo lo demás de las operaciones se apoya aquí. Sale de ops.ts, que sigue exportándolo todo.
import { segundosDesde, type Clip, type Pista, type RecursoP, type SecuenciaP, type TipoPista, type Papel } from './modelo';

// una imagen fija dura lo que se quiera
/** Cuántos fotogramas de la secuencia da la fuente entera (los k con k/fps antes de su final). Un bruto de 1000 da 1000.
 *  La milésima de margen es por la duración de ffprobe, con seis decimales: 33,333333 s a 30 f/s son 1000, no 999 */
export const fotogramasFuente = (r: RecursoP, fps: number) => Math.max(1, Math.floor(r.medidas.duracion * fps + 1e-3));
// el último fotograma que se puede leer
export const totalFuente = (r: RecursoP | undefined, fps: number) => (r && r.tipo !== 'imagen' ? fotogramasFuente(r, fps) - 1 : Infinity);

export const enPista = (s: SecuenciaP, pid: string) => s.clips.filter((c) => c.pista === pid).sort((a, b) => a.en - b.en);
export const pistaPrincipal = (s: SecuenciaP) => s.pistas.find((p) => p.principal)!;
/** El imán de la principal está encendido (por defecto). Apagado, la principal es una pista como las demás */
export const conIman = (s: SecuenciaP) => pistaPrincipal(s).iman !== false;
export const imanEn = (s: SecuenciaP, pid: string) => pid === pistaPrincipal(s).id && conIman(s);
export const clip = (s: SecuenciaP, id: string) => s.clips.find((c) => c.id === id);
export const pista = (s: SecuenciaP, id: string) => s.pistas.find((p) => p.id === id);
export const libre = (s: SecuenciaP, pid: string, en: number, dur: number, salvo: Set<string> = new Set()) =>
  !s.clips.some((c) => c.pista === pid && !salvo.has(c.id) && c.en < en + dur && en < c.en + c.dur);
export const desdeF = (c: Clip) => (c.desde ? c.desde[0] : 0);
export const vel = (c: Clip) => (c.congelado ? 0 : c.velocidad ?? 1);
/** Fotogramas de la fuente que avanza un tramo de k fotogramas de la secuencia. Hacia abajo: así el último fotograma
 *  que lee un clip (desde + (dur − 1)·vel) nunca pasa del final de la fuente al cortar o recortar */
export const aFuente = (c: Clip, k: number) => Math.floor(k * vel(c) + 1e-9);
export const correrDesde = (c: Clip, k: number) => { if (c.desde) c.desde = [Math.max(0, c.desde[0] + aFuente(c, k)), c.desde[1]]; };
export const copiarVel = (de: Clip, a: Clip) => {
  if (de.velocidad) a.velocidad = de.velocidad; else delete a.velocidad;
  if (de.cambiarTono) a.cambiarTono = true; else delete a.cambiarTono;
  if (de.curvaVel) a.curvaVel = structuredClone(de.curvaVel); else delete a.curvaVel;   // tiempo: la curva va con su audio
};

/** Imán de la principal y enlaces. Se llama al final de cada operación. */
// Lo mismo que antes, con índices. Buscaba cada clip y cada pista recorriendo la lista y miraba si
// un sitio estaba libre recorriendo todos los clips, así que con 3.000 clips cada operación hacía decenas de millones
// de vueltas (560 ms de un corte en un proyecto de 1 h). Ahora los clips van por id, cada pista lleva su
// lista y el enganche busca su clip de la principal por bisección. El orden de las vueltas y las reglas no cambian
export function normalizar(s: SecuenciaP) {
  const P = pistaPrincipal(s);
  if (conIman(s)) {
    let t = 0;
    for (const c of enPista(s, P.id)) { c.en = t; t += c.dur; }
  }
  let porId = new Map(s.clips.map((c) => [c.id, c]));
  const pistas = new Map(s.pistas.map((x) => [x.id, x]));
  const pistaDe = (id: string) => pistas.get(id) ?? s.pistas.find((x) => x.id === id);
  enganchar(s, porId);
  for (const c of s.clips) {
    if (!c.enlace) continue;
    const v = porId.get(c.enlace);
    if (!v) { delete c.enlace; continue; }
    // el audio sigue a la imagen
    if (pistaDe(c.pista)?.tipo === 'audio' && pistaDe(v.pista)?.tipo === 'video') {
      c.en = v.en; c.dur = v.dur; c.desde = v.desde ? [...v.desde] as [number, number] : undefined; copiarVel(v, c);
      // el micro de un grupo sincronizado es otro medio: su fuente va corrida respecto a la del vídeo (medios)
      if (c.fuenteDesfase && c.desde) c.desde = [Math.max(0, c.desde[0] + c.fuenteDesfase), c.desde[1]];
      if (c.desfase) aplicarDesfase(c, v);
    }
  }
  s.clips = s.clips.filter((c) => c.dur >= 1);
  porId = new Map(s.clips.map((c) => [c.id, c]));
  // cada pista con sus clips, para mirar si un sitio está libre sin recorrer todos
  const enCarril = new Map<string, Clip[]>();
  for (const c of s.clips) { let l = enCarril.get(c.pista); if (!l) enCarril.set(c.pista, (l = [])); l.push(c); }
  const libreEn = (pid: string, en: number, dur: number, salvo: Clip) =>
    !(enCarril.get(pid) ?? []).some((c) => c !== salvo && c.en < en + dur && en < c.en + c.dur);
  const mudar = (c: Clip, a: string) => {
    const l = enCarril.get(c.pista); if (l) { const i = l.indexOf(c); if (i >= 0) l.splice(i, 1); }
    c.pista = a; let m = enCarril.get(a); if (!m) enCarril.set(a, (m = [])); m.push(c);
  };
  const nuevaPista = (tipo: TipoPista, papel?: Papel) => { const x = anadirPista(s, tipo, papel); pistas.set(x.id, x); return x; };
  // El audio que sigue a su vídeo puede caer encima de otro clip de su pista (un audio separado, uno pegado). Entonces
  // se muda a otra pista de audio de su papel donde quepa, o a una nueva, y nunca hay dos clips solapados (azar.ts)
  for (const c of s.clips) {
    const v = c.enlace ? porId.get(c.enlace) : undefined, p = pistaDe(c.pista);
    if (!v || p?.tipo !== 'audio' || pistaDe(v.pista)?.tipo !== 'video' || libreEn(c.pista, c.en, c.dur, c)) continue;
    const otra = s.pistas.find((x) => x.tipo === 'audio' && x.papel === p.papel && !x.bloqueada && libreEn(x.id, c.en, c.dur, c))
      ?? nuevaPista('audio', p.papel);
    mudar(c, otra.id);
  }
  // lo que siguió a la principal puede caer encima de otro clip de su pista: se muda a otra pista de su tipo
  for (const c of [...s.clips]) {
    const p = pistaDe(c.pista);
    if (!p || p.principal || (c.enlace && pistaDe(porId.get(c.enlace)?.pista ?? '')?.tipo === 'video' && p.tipo === 'audio')) continue;
    if (libreEn(c.pista, c.en, c.dur, c)) continue;
    const otra = s.pistas.find((x) => x.tipo === p.tipo && !x.principal && x.papel === p.papel && !x.bloqueada && libreEn(x.id, c.en, c.dur, c))
      ?? nuevaPista(p.tipo, p.papel);
    mudar(c, otra.id);
  }
  anclar(s, porId);
}

/** Qué sigue a la principal: rótulos, capas y efectos. Ni la música (va de punta a punta) ni lo bloqueado ni el
 *  audio enlazado (ese sigue a su vídeo) */
export const sigue = (s: SecuenciaP, c: Clip, porId?: Map<string, Clip>) => {
  const p = pista(s, c.pista);
  if (!p || p.principal || p.bloqueada || (p.tipo === 'audio' && p.papel === 'musica')) return false;
  return !(c.enlace && p.tipo === 'audio' && pista(s, (porId ? porId.get(c.enlace) : clip(s, c.enlace))?.pista ?? '')?.tipo === 'video');
};

/** Enganche (CapCut, linkage). Un clip enganchado que no se ha movido a mano desde la última vez sigue al clip de la
 *  principal que tenía debajo, que puede haber corrido por el imán, por un rizo o por moverlo. Se reconoce que no se
 *  ha movido a mano porque sigue en el sitio que se apuntó al engancharlo. */
export function enganchar(s: SecuenciaP, porId: Map<string, Clip>) {
  if (s.enganche === false) return;
  const prin = pistaPrincipal(s).id;
  for (const c of s.clips) {
    if (!c.ancla || !sigue(s, c, porId)) continue;
    const [id, off, enAntes] = c.ancla, v = porId.get(id);
    if (!v || v.pista !== prin || c.en !== enAntes + off) continue;
    c.en = Math.max(0, v.en + off);
  }
}

/** Apunta a qué clip de la principal va enganchado cada clip, con su sitio de ahora */
export function anclar(s: SecuenciaP, porId: Map<string, Clip>) {
  const prin = enPista(s, pistaPrincipal(s).id);
  // el primero de la principal que cubre c.en (sin solapes en la principal, por bisección; con solapes, el de siempre)
  const sinSolapes = prin.every((x, i) => i === 0 || prin[i - 1].en + prin[i - 1].dur <= x.en);
  const debajo = (en: number) => {
    if (!sinSolapes) return prin.find((x) => x.en <= en && en < x.en + x.dur);
    let a = 0, b = prin.length - 1, r = -1;
    while (a <= b) { const m = (a + b) >> 1; if (prin[m].en <= en) { r = m; a = m + 1; } else b = m - 1; }
    // r es el último que empieza antes; si hay clips de duración 0 delante, el primero que cubre es el mismo
    return r >= 0 && en < prin[r].en + prin[r].dur ? prin[r] : undefined;
  };
  for (const c of s.clips) {
    const v = sigue(s, c, porId) ? debajo(c.en) : undefined;
    if (v) c.ancla = [v.id, c.en - v.en, v.en]; else delete c.ancla;
  }
}

/** Enciende o apaga el imán de la principal (P). Al encenderlo, la principal se cierra sin huecos */
export function alternarIman(s: SecuenciaP) {
  const P = pistaPrincipal(s);
  if (P.iman === false) delete P.iman; else P.iman = false;
  normalizar(s);
}
/** Enciende o apaga el enganche de rótulos y capas a la principal */
export function alternarEnganche(s: SecuenciaP) {
  if (s.enganche === false) delete s.enganche; else s.enganche = false;
  normalizar(s);
}

export function primeraPista(s: SecuenciaP, tipo: TipoPista, papel?: Papel): Pista {
  let p = s.pistas.find((x) => x.tipo === tipo && (!papel || x.papel === papel) && !x.principal);
  if (!p) p = anadirPista(s, tipo, papel);
  return p;
}

/** Hueco libre en una pista a partir de `en`. Si choca, al final de lo que hay. */
export function hueco(s: SecuenciaP, pid: string, en: number, dur: number) {
  if (libre(s, pid, en, dur)) return en;
  return Math.max(en, ...enPista(s, pid).map((c) => c.en + c.dur));
}

/** Cuánto material hay en la fuente a cada lado del clip, en fotogramas de la secuencia. */
export function margenFuente(c: Clip, r: RecursoP | undefined, fps: number) {
  // tiempo: un compuesto tiene lo que dura su secuencia de dentro (proyecto/compuesto.ts)
  if (c.compuesto) return { antes: Math.floor(desdeF(c) / vel(c)), despues: Math.floor((c.compuesto.dur - desdeF(c) - 1) / vel(c) + 1e-9) + 1 - c.dur };   // cabos: con su velocidad
  if (!r || c.texto !== undefined || r.tipo === 'imagen' || c.congelado) return { antes: Infinity, despues: Infinity };
  const total = totalFuente(r, fps);
  // caben floor((total − desde)/vel) + 1 fotogramas sin leer fuera
  return { antes: Math.floor(desdeF(c) / vel(c)), despues: Math.floor((total - desdeF(c)) / vel(c) + 1e-9) + 1 - c.dur };
}

export function anadirPista(s: SecuenciaP, tipo: TipoPista, papel?: Papel): Pista {
  const pre = tipo === 'audio' ? 'A' : tipo === 'texto' ? 'T' : tipo === 'subtitulos' ? 'S' : 'V';
  let k = 1; while (s.pistas.some((p) => p.id === `${pre}${k}`)) k++;
  const nombres: Record<string, string> = { video: 'Vídeo', imagen: 'Imagen', texto: 'Rótulos', subtitulos: 'Subtítulos', voz: 'Voz', musica: 'Música', efectos: 'Efectos', ambiente: 'Ambiente' };
  // el nombre, con un número si ya hay otra que se llama igual (Voz, Voz 2)
  const base = nombres[tipo === 'audio' ? papel ?? 'efectos' : tipo];
  let nombre = base, j = 2; while (s.pistas.some((x) => x.nombre === nombre)) nombre = `${base} ${j++}`;
  const p: Pista = { id: `${pre}${k}`, tipo, nombre, ...(tipo === 'audio' ? { papel: papel ?? 'efectos' } : {}) };
  // las visuales encima de la principal, las de audio al final
  if (tipo === 'audio') s.pistas.push(p);
  else s.pistas.splice(Math.max(0, s.pistas.findIndex((x) => x.principal)), 0, p);
  return p;
}
export const finFuente = (c: Clip, fps: number) => segundosDesde(c) + c.dur / fps;

export const duracionPrincipal = (s: SecuenciaP) => Math.max(0, ...s.clips.filter((c) => c.pista === pistaPrincipal(s).id).map((c) => c.en + c.dur));
export const vecinos = (s: SecuenciaP, c: Clip) => {
  const l = enPista(s, c.pista), i = l.findIndex((x) => x.id === c.id);
  const antes = i > 0 && l[i - 1].en + l[i - 1].dur === c.en ? l[i - 1] : undefined;
  const despues = i >= 0 && i < l.length - 1 && l[i + 1].en === c.en + c.dur ? l[i + 1] : undefined;
  return { antes, despues };
};
export const conEnlace = (s: SecuenciaP, c: Clip) => (c.enlace && pista(s, c.pista)?.tipo === 'audio' && pista(s, clip(s, c.enlace)?.pista ?? '')?.tipo === 'video' ? clip(s, c.enlace)! : c);
export const fuenteDe = (c: Clip, recursos: Record<string, RecursoP>, fps: number) => (c.recurso ? totalFuente(recursos[c.recurso], fps) : Infinity);
/** El audio enlazado con corte J o L: empieza desfase[0] fotogramas después de su vídeo (antes si es negativo) y acaba
 *  desfase[1] después. Se ajusta para que no lea antes del principio de su fuente y dure al menos un fotograma */
export function aplicarDesfase(c: Clip, v: Clip) {
  let [di, df] = c.desfase ?? [0, 0];
  const vv = vel(v) || 1;
  di = Math.round(Math.max(di, -v.en, -Math.floor(desdeF(v) / vv + 1e-9)));
  df = Math.round(df);
  if (v.dur - di + df < 1) df = 1 - v.dur + di;
  if (!di && !df) { delete c.desfase; return; }
  c.desfase = [di, df];
  c.en = v.en + di; c.dur = v.dur - di + df;
  if (c.desde) c.desde = [c.desde[0] + Math.floor(di * vv + 1e-9), c.desde[1]];
}
