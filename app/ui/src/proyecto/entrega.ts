// Lua · formato, cadencia, varias secuencias y lo que hace falta para entregar. Operaciones puras sobre el proyecto, como ops.ts.
// La secuencia activa es siempre secuencias[0]: el resto de la app ya la lee de ahí, así que cambiar de secuencia es
// ponerla la primera, y deshacer lo devuelve todo a como estaba.
import type { Clave } from '../motor/tipos';
import { FORMATOS, normalizar, fotogramasFuente, cambiarFormato, cortar, borrar } from './ops';
import { fpsDe, nuevoId, segundosDesde, duracionSecuencia, type Clip, type Proyecto, type RecursoP, type SecuenciaP } from './modelo';

// ------------------------------------------------------------ cadencia
/** Las cadencias que se pueden elegir, como fracción (la de OpenTimelineIO). 23,976 y 29,97 son las de NTSC */
export const CADENCIAS: { id: string; nombre: string; q: [number, number] }[] = [
  { id: '23.976', nombre: '23,976', q: [24000, 1001] },
  { id: '24', nombre: '24', q: [24, 1] },
  { id: '25', nombre: '25', q: [25, 1] },
  { id: '29.97', nombre: '29,97', q: [30000, 1001] },
  { id: '30', nombre: '30', q: [30, 1] },
  { id: '50', nombre: '50', q: [50, 1] },
  { id: '59.94', nombre: '59,94', q: [60000, 1001] },
  { id: '60', nombre: '60', q: [60, 1] },
];
/** La cadencia de la lista más cercana a f (los f/s nominales del medio que mide el servidor) */
export function cadenciaCercana(f: number): [number, number] {
  if (!(f > 0)) return [30, 1];
  let mejor = CADENCIAS[4];
  for (const c of CADENCIAS) if (Math.abs(c.q[0] / c.q[1] - f) < Math.abs(mejor.q[0] / mejor.q[1] - f)) mejor = c;
  return [...mejor.q];
}
export const cadenciaTexto = (q: [number, number]) =>
  CADENCIAS.find((c) => c.q[0] * q[1] === q[0] * c.q[1])?.nombre ?? String(Math.round((q[0] / q[1]) * 1000) / 1000).replace('.', ',');

/** Cambia la cadencia de la secuencia. Todo lo que va en fotogramas pasa a la nueva sin moverse en el tiempo: el
 *  principio y el final de cada clip se redondean por separado (así no se abren huecos ni se pisan), y el salto en la
 *  fuente hacia abajo, para que el último fotograma que lee un clip exista */
export function cambiarCadencia(s: SecuenciaP, q: [number, number], recursos: Record<string, RecursoP>) {
  const f0 = fpsDe(s), f1 = q[0] / q[1];
  if (Math.abs(f0 - f1) < 1e-9) { s.formato = { ...s.formato, fps: q }; return; }
  const k = f1 / f0, r = (x: number) => Math.round(x * k);
  const claves = (cs?: Clave[]) => cs?.map((c) => [r(c[0]), ...c.slice(1)] as Clave);
  for (const c of s.clips) {
    const a = r(c.en), b = r(c.en + c.dur);
    c.en = a; c.dur = Math.max(1, b - a);
    if (c.desde) c.desde = [Math.floor(segundosDesde(c) * f1 + 1e-6), f1];
    const rec = c.recurso ? recursos[c.recurso] : undefined;
    if (rec && rec.tipo !== 'imagen' && !c.congelado) {
      const v = c.velocidad ?? 1, tot = fotogramasFuente(rec, f1) - 1, d = c.desde ? c.desde[0] : 0;
      c.dur = Math.max(1, Math.min(c.dur, Math.floor((tot - d) / v + 1e-9) + 1));
    }
    if (c.fundidos) c.fundidos = [r(c.fundidos[0]), r(c.fundidos[1])];
    if (c.transicion) c.transicion = { ...c.transicion, dur: Math.max(2, r(c.transicion.dur)) };
    if (c.volumen) c.volumen = claves(c.volumen);
    if (c.transform) for (const key of Object.keys(c.transform) as (keyof NonNullable<Clip['transform']>)[]) c.transform[key] = claves(c.transform[key]);
    if (c.animacion?.entra) c.animacion = { ...c.animacion, entra: { ...c.animacion.entra, dur: Math.max(1, r(c.animacion.entra.dur)) } };
    if (c.animacion?.sale) c.animacion = { ...c.animacion, sale: { ...c.animacion.sale, dur: Math.max(1, r(c.animacion.sale.dur)) } };
    delete c.ancla;   // normalizar lo vuelve a apuntar con los tiempos nuevos
  }
  const usados = new Set<number>();
  for (const m of [...(s.marcadores ?? [])].sort((a, b) => a.f - b.f)) {
    let f = r(m.f); while (usados.has(f)) f++;
    m.f = f; usados.add(f);
  }
  if (s.rango) {
    if (s.rango.en !== undefined) s.rango.en = r(s.rango.en);
    if (s.rango.sal !== undefined) s.rango.sal = Math.max((s.rango.en ?? -1) + 1, r(s.rango.sal));
  }
  s.formato = { ...s.formato, fps: q };
  normalizar(s);
}

// ------------------------------------------------------------ formato
const forma = (w: number, h: number) => (w > h * 1.05 ? 'h' : h > w * 1.05 ? 'v' : 'c');

/** El formato que corresponde a un medio por su proporción: el de la lista que se le parece (a menos de un 2 %), en 4K
 *  si el medio es 4K y horizontal, y si no se parece a ninguno, a medida con el lado corto de 1080 */
export function formatoDeMedio(r: RecursoP): { ancho: number; alto: number } {
  const w = r.medidas.ancho || 1080, h = r.medidas.alto || 1920, a = w / h;
  const f = FORMATOS.find((x) => Math.abs(x.ancho / x.alto / a - 1) < 0.02);
  if (f) return f.uhd && Math.min(w, h) >= 2000 ? { ancho: f.uhd[0], alto: f.uhd[1] } : { ancho: f.ancho, alto: f.alto };
  const k = 1080 / Math.min(w, h), par = (x: number) => Math.round((x * k) / 2) * 2;
  return { ancho: Math.min(4096, par(w)), alto: Math.min(4096, par(h)) };
}

/** El primer vídeo de un proyecto vacío decide el formato y la cadencia. Vacío quiere decir
 *  sin clips y sin otro vídeo entre los medios. Devuelve true si cambió algo */
export function fijarPorPrimerVideo(s: SecuenciaP, P: Proyecto, rid: string): boolean {
  const r = P.recursos[rid];
  if (!r || r.tipo !== 'video' || s.clips.length || s.formatoElegido) return false;
  if (Object.entries(P.recursos).some(([k, x]) => k !== rid && x.tipo === 'video')) return false;
  const f = formatoDeMedio(r), q = cadenciaCercana(r.medidas.fps);
  const antes = JSON.stringify(s.formato);
  cambiarFormato(s, f.ancho, f.alto, { fps: q, elegido: false });
  return JSON.stringify(s.formato) !== antes;
}

/** Un vídeo de otra forma que la secuencia (horizontal en vertical, vertical en horizontal o cualquiera de los dos en
 *  cuadrado). Es cuando llenar el cuadro recorta mucho y hay que preguntar */
export function otraForma(s: SecuenciaP, r: RecursoP | undefined) {
  if (!r || r.tipo !== 'video' || !r.medidas.ancho || !r.medidas.alto) return false;
  return forma(r.medidas.ancho, r.medidas.alto) !== forma(s.formato.ancho, s.formato.alto);
}
/** Escala que deja el vídeo entero dentro del cuadro, relativa a la que lo llena (pintar cubre el lienzo) */
export function escalaEncajar(W: number, H: number, r: RecursoP) {
  const w = r.medidas.ancho || 1, h = r.medidas.alto || 1;
  return Math.min(W / w, H / h) / Math.max(W / w, H / h);
}
/** Encaja entero (con bandas) o deja que llene el cuadro los clips de vídeo dados que sean de otra forma */
export function encajarVideos(s: SecuenciaP, ids: string[], recursos: Record<string, RecursoP>, modo: 'encajar' | 'llenar') {
  for (const id of ids) {
    const c = s.clips.find((x) => x.id === id), r = c?.recurso ? recursos[c.recurso] : undefined;
    if (!c || !r || !otraForma(s, r)) continue;
    if (modo === 'encajar') c.transform = { ...c.transform, escala: [[0, Math.round(escalaEncajar(s.formato.ancho, s.formato.alto, r) * 1e4) / 1e4]] };
    else if (c.transform?.escala) { delete c.transform.escala; if (!Object.keys(c.transform).length) delete c.transform; }
  }
}

// ------------------------------------------------------------ varias secuencias
export const secuencia = (P: Proyecto, sid: string) => P.secuencias.find((x) => x.id === sid);
const idSec = (P: Proyecto) => { let i = P.secuencias.length + (P.papeleraSecuencias?.length ?? 0) + 1; const ya = new Set([...P.secuencias, ...(P.papeleraSecuencias ?? [])].map((x) => x.id)); while (ya.has(`s${i}`)) i++; return `s${i}`; };
/** Un nombre que no tenga otra secuencia: «Vertical», «Vertical 2»… */
export function nombreLibre(P: Proyecto, base: string) {
  const ya = new Set(P.secuencias.map((x) => x.nombre));
  if (!ya.has(base)) return base;
  let i = 2; while (ya.has(`${base} ${i}`)) i++;
  return `${base} ${i}`;
}

/** Pone la secuencia sid la primera, que es la que se edita */
export function activarSecuencia(P: Proyecto, sid: string) {
  const i = P.secuencias.findIndex((x) => x.id === sid);
  if (i > 0) P.secuencias.unshift(...P.secuencias.splice(i, 1));
}

/** Una secuencia vacía con el formato y la cadencia de la activa y sus mismas pistas, sin clips. Queda activa */
export function nuevaSecuencia(P: Proyecto, nombre?: string): string {
  const a = P.secuencias[0];
  const s: SecuenciaP = {
    id: idSec(P), nombre: nombreLibre(P, nombre ?? 'Secuencia'), formato: structuredClone(a.formato),
    pistas: [
      { id: 'T1', tipo: 'texto', nombre: 'Rótulos' },
      { id: 'V1', tipo: 'video', nombre: 'Principal', principal: true },
      { id: 'A1', tipo: 'audio', nombre: 'Voz', papel: 'voz' },
      { id: 'A2', tipo: 'audio', nombre: 'Música', papel: 'musica' },
    ],
    clips: [], mezcla: structuredClone(a.mezcla), marcadores: [],
  };
  P.secuencias.unshift(s);
  return s.id;
}

/** Copia la secuencia sid (clips, pistas, marcadores y subtítulos) y la deja activa. Con formato, la copia va en ese
 *  formato con el vídeo reencuadrado por el centro: lo que estaba encajado entero pasa a llenar el cuadro nuevo */
export function duplicarSecuencia(P: Proyecto, sid: string, formato?: { ancho: number; alto: number; nombre?: string }): string | null {
  const o = secuencia(P, sid); if (!o) return null;
  const s = structuredClone(o);
  s.id = idSec(P);
  // los clips con ids nuevos, con sus enlaces y anclas a los ids nuevos
  const nuevo = new Map(s.clips.map((c) => [c.id, nuevoId('c')]));
  for (const c of s.clips) {
    c.id = nuevo.get(c.id)!;
    if (c.enlace) c.enlace = nuevo.get(c.enlace) ?? undefined;
    if (!c.enlace) delete c.enlace;
    if (c.ancla) { const a = nuevo.get(c.ancla[0]); if (a) c.ancla = [a, c.ancla[1], c.ancla[2]]; else delete c.ancla; }
  }
  s.marcadores = (s.marcadores ?? []).map((m) => ({ ...m, id: nuevoId('m') }));
  if (formato) {
    const W0 = o.formato.ancho, H0 = o.formato.alto;
    cambiarFormato(s, formato.ancho, formato.alto);
    for (const c of s.clips) {
      const r = c.recurso ? P.recursos[c.recurso] : undefined, e = c.transform?.escala;
      if (!r || r.tipo !== 'video' || !e || e.length !== 1) continue;
      // encajado entero para el formato de antes: en el nuevo llena el cuadro, centrado
      if (Math.abs(e[0][1] - escalaEncajar(W0, H0, r)) < 2e-3) { delete c.transform!.escala; if (!Object.keys(c.transform!).length) delete c.transform; }
    }
    s.nombre = nombreLibre(P, formato.nombre ?? `${o.nombre} ${formato.ancho > formato.alto ? 'horizontal' : formato.ancho < formato.alto ? 'vertical' : 'cuadrado'}`);
  } else s.nombre = nombreLibre(P, `${o.nombre} copia`);
  P.secuencias.unshift(s);
  return s.id;
}

export function renombrarSecuencia(P: Proyecto, sid: string, nombre: string) {
  const s = secuencia(P, sid), n = nombre.trim().slice(0, 60);
  if (s && n) s.nombre = n;
}

/** Lleva la secuencia a la papelera del proyecto. La última no se puede borrar. Si era la activa, pasa a serlo la
 *  siguiente */
export function borrarSecuencia(P: Proyecto, sid: string, ahora = new Date().toISOString()): boolean {
  if (P.secuencias.length < 2) return false;
  const i = P.secuencias.findIndex((x) => x.id === sid); if (i < 0) return false;
  const [s] = P.secuencias.splice(i, 1);
  P.papeleraSecuencias = [{ ...s, borrada: ahora }, ...(P.papeleraSecuencias ?? [])];
  return true;
}
export function restaurarSecuencia(P: Proyecto, sid: string) {
  const i = (P.papeleraSecuencias ?? []).findIndex((x) => x.id === sid); if (i < 0) return;
  const [{ borrada: _, ...s }] = P.papeleraSecuencias!.splice(i, 1);
  if (!P.papeleraSecuencias!.length) delete P.papeleraSecuencias;
  s.nombre = nombreLibre(P, s.nombre);
  P.secuencias.unshift(s);
}
export function vaciarPapeleraSecuencias(P: Proyecto) { delete P.papeleraSecuencias; }

// ------------------------------------------------------------ antes de exportar
export interface Aviso { tipo: 'hueco' | 'suelto'; f0: number; f1: number; texto: string; clip?: string }

/** Huecos negros (fotogramas sin vídeo, imagen ni rótulo) y clips de 1 o 2 fotogramas entre desde y hasta. Un
 *  parpadeo negro o un fotograma suelto no se ven a velocidad normal y quedan fatal en el vídeo final */
export function revisarAntes(s: SecuenciaP, desde = 0, hasta = duracionSecuencia(s)): Aviso[] {
  const pist = new Map(s.pistas.map((p) => [p.id, p]));
  const ve = s.clips.filter((c) => { const p = pist.get(c.pista); return p && !p.oculta && !c.desactivado && (p.tipo === 'video' || p.tipo === 'imagen' || p.tipo === 'texto'); });
  const out: Aviso[] = [];
  // tramos cubiertos, juntos y ordenados
  const tramos = ve.map((c) => [Math.max(desde, c.en), Math.min(hasta, c.en + c.dur)]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  let t = desde;
  for (const [a, b] of tramos) { if (a > t) out.push({ tipo: 'hueco', f0: t, f1: a, texto: '' }); t = Math.max(t, b); }
  if (t < hasta) out.push({ tipo: 'hueco', f0: t, f1: hasta, texto: '' });
  for (const c of s.clips) {
    const p = pist.get(c.pista);
    if (!p || p.oculta || c.desactivado || p.tipo === 'subtitulos' || c.dur > 2 || c.en + c.dur <= desde || c.en >= hasta) continue;
    // el audio de un vídeo sigue a su vídeo: se avisa una vez, por el vídeo
    if (p.tipo === 'audio' && c.enlace && s.clips.some((x) => x.id === c.enlace && pist.get(x.pista)?.tipo === 'video')) continue;
    out.push({ tipo: 'suelto', f0: c.en, f1: c.en + c.dur, texto: '', clip: c.id });
  }
  const fps = fpsDe(s), neg = !s.fondo || s.fondo === '#000000' ? 'en negro' : 'sin imagen';
  for (const a of out) {
    const n = a.f1 - a.f0;
    if (a.tipo === 'hueco') a.texto = n <= 2 ? `${n === 1 ? 'Un fotograma' : 'Dos fotogramas'} ${neg}` : `${(n / fps).toFixed(1).replace('.', ',')} s ${neg}`;
    else {
      const p = pist.get(s.clips.find((c) => c.id === a.clip)!.pista)!;
      a.texto = `${p.tipo === 'texto' ? 'Rótulo' : p.tipo === 'audio' ? 'Sonido' : p.tipo === 'imagen' ? 'Imagen' : 'Clip'} de ${n === 1 ? 'un fotograma' : 'dos fotogramas'} en ${p.nombre}`;
    }
  }
  return out.sort((a, b) => a.f0 - b.f0);
}

/** El hueco del final que solo tiene sonido (una canción más larga que el vídeo): la secuencia acaba donde acaba la
 *  imagen y lo que suena se apaga en un segundo. Devuelve cuántos clips cortó */
export function acabarConLaImagen(s: SecuenciaP, f: number): number {
  const fps = fpsDe(s), fundido = Math.round(fps);
  const cruzan = s.clips.filter((c) => c.en < f && c.en + c.dur > f).map((c) => c.id);
  for (const id of cruzan) cortar(s, [id], f);
  borrar(s, s.clips.filter((c) => c.en >= f).map((c) => c.id));
  for (const c of s.clips) if (c.en + c.dur === f && cruzan.includes(c.id) && !s.pistas.find((p) => p.id === c.pista && p.tipo !== 'audio'))
    c.fundidos = [c.fundidos?.[0] ?? 0, Math.min(c.dur, Math.max(c.fundidos?.[1] ?? 0, fundido))];
  normalizar(s);
  return cruzan.length;
}

// ------------------------------------------------------------ capítulos y créditos
const reloj = (seg: number, horas: boolean) => {
  const s = Math.floor(seg + 1e-6), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0');
  return horas ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${Math.floor(s / 60)}:${x}`;
};

/** Capítulos de YouTube con los marcadores que tienen nombre, en el tiempo del vídeo exportado (desde el tramo). YouTube
 *  pide que el primero sea 0:00, al menos tres y de 10 s o más cada uno: si falta el 0:00 se pone «Inicio», y lo que no
 *  cumple se dice en `avisos` */
export function capitulos(s: SecuenciaP, desde = 0, hasta = duracionSecuencia(s)): { texto: string; n: number; avisos: string[] } {
  const fps = fpsDe(s);
  const ms = (s.marcadores ?? []).filter((m) => m.texto?.trim() && m.f >= desde && m.f < hasta).sort((a, b) => a.f - b.f)
    .map((m) => ({ t: (m.f - desde) / fps, n: m.texto.trim().replace(/\s+/g, ' ') }));
  if (!ms.length) return { texto: '', n: 0, avisos: [] };
  if (ms[0].t >= 1) ms.unshift({ t: 0, n: 'Inicio' }); else ms[0].t = 0;
  const total = (hasta - desde) / fps, horas = total >= 3600;
  const avisos: string[] = [];
  if (ms.length < 3) avisos.push('YouTube pide al menos tres capítulos');
  const cortos = ms.filter((m, i) => (i + 1 < ms.length ? ms[i + 1].t : total) - m.t < 10).length;
  if (cortos) avisos.push(cortos === 1 ? 'Un capítulo dura menos de 10 s y YouTube no lo acepta' : `${cortos} capítulos duran menos de 10 s y YouTube no los acepta`);
  return { texto: ms.map((m) => `${reloj(m.t, horas)} ${m.n}`).join('\n'), n: ms.length, avisos };
}

/** Los medios que se ven o se oyen en la secuencia entre desde y hasta (pistas a la vista, clips activos) */
export function recursosUsados(s: SecuenciaP, desde = 0, hasta = Infinity): string[] {
  const pist = new Map(s.pistas.map((p) => [p.id, p]));
  const ids = new Set<string>();
  for (const c of s.clips) {
    const p = pist.get(c.pista);
    if (!c.recurso || !p || p.oculta || c.desactivado || (p.tipo === 'audio' && p.silenciada) || c.en + c.dur <= desde || c.en >= hasta) continue;
    ids.add(c.recurso);
  }
  return [...ids];
}

/** Lo que sabe el servidor de dónde salió cada medio (/api/creditos) */
export interface Origen { ruta: string; tipo: 'musica' | 'imagen' | 'sonido' | 'propio'; titulo?: string | null; autor?: string | null; url?: string | null; licencia?: string | null; pack?: string | null; nota?: string | null }

/** El texto de los créditos para la descripción: música, imágenes y sonidos con su origen y licencia. Lo propio (los
 *  brutos del usuario) no sale. Lo que no se sabe se dice, para completarlo a mano antes de publicar */
export function textoCreditos(P: Proyecto, rids: string[], origenes: Origen[]): { texto: string; n: number; sinDatos: number } {
  const por = new Map(origenes.map((o) => [o.ruta, o]));
  const grupos: Record<'musica' | 'imagen' | 'sonido', string[]> = { musica: [], imagen: [], sonido: [] };
  let sinDatos = 0;
  for (const rid of rids) {
    const r = P.recursos[rid]; if (!r) continue;
    const o = por.get(r.ruta);
    const tipo = o?.tipo && o.tipo !== 'propio' ? o.tipo : r.tipo === 'imagen' ? 'imagen' : null;
    if (!tipo) continue;
    const nombre = o?.titulo || r.nombre.replace(/\.[^.]+$/, '');
    const partes: string[] = [];
    if (tipo === 'musica') { partes.push(`«${nombre}»${o?.autor ? `, de ${o.autor}` : ''}`); if (o?.url) partes.push(o.url); }
    else if (tipo === 'imagen') { partes.push(nombre); if (o?.url) partes.push(`Fuente: ${o.url}`); }
    else { partes.push(nombre); if (o?.pack) partes.push(o.pack === 'propio' ? 'Sonido propio' : `Banco ${o.pack}`); }
    if (o?.licencia) partes.push(`Licencia ${o.licencia}`);
    if (!o?.url && !o?.licencia && !(tipo === 'sonido' && o?.pack)) { partes.push('Origen sin apuntar'); sinDatos++; }
    grupos[tipo].push(partes.join('. '));
  }
  const titulos = { musica: 'Música', imagen: 'Imágenes', sonido: 'Sonidos' } as const;
  const bloques = (Object.keys(grupos) as (keyof typeof grupos)[]).filter((k) => grupos[k].length).map((k) => `${titulos[k]}\n${grupos[k].join('\n')}`);
  return { texto: bloques.join('\n\n'), n: Object.values(grupos).reduce((a, b) => a + b.length, 0), sinDatos };
}

// ------------------------------------------------------------ nombre del formato
const comaN = (x: number) => String(Math.round(x * 100) / 100).replace('.', ',');
/** El formato de la lista que tiene esa proporción (a menos de un 1 %, los tamaños redondean), o uno a medida */
export function formatoDe(f: { ancho: number; alto: number }): { id: string; nombre: string; ancho: number; alto: number; uhd?: [number, number] } {
  const a = f.ancho / f.alto;
  const x = FORMATOS.find((y) => Math.abs(y.ancho / y.alto / a - 1) < 0.01);
  if (x) return x;
  return { id: a >= 1 ? `${comaN(a)}:1` : `1:${comaN(1 / a)}`, nombre: 'A medida', ancho: f.ancho, alto: f.alto };
}
export const es4K = (f: { ancho: number; alto: number }) => Math.min(f.ancho, f.alto) >= 2000;
