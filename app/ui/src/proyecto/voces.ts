// Lua · voces, la parte del proyecto.
//   1. Al compilar, un clip con la voz separada suena como dos clips del mismo sitio: la voz («rid~sepvoz») y el fondo
//      («rid~sepfondo»), cada uno con su parte del volumen. Son búferes del mismo largo que el audio del medio, así que
//      cortes, velocidad, claves y fundidos valen igual. Voz y fondo a 1 suenan como el original (fondo = mezcla − voz).
//   2. La música que se adapta al vídeo cortando por compases: empieza por su principio, quita compases enteros por el
//      medio si sobra y acaba con su final real o con un fundido que termina justo al acabar una frase.
import type { ClipAudio, Clave } from '../motor/tipos';
import { nuevoId, type Clip, type Pista, type Proyecto, type RecursoP, type SecuenciaP } from './modelo';
import { anadirPista, clip, duracionPrincipal, normalizar } from './ops';

// ------------------------------------------------------------------ separación y filtro, al compilar
/** Pasa a cada audio compilado el filtro de voz de su clip y parte en voz y fondo los que lo piden. Cambia `audio`
 *  en su sitio, así compilar() solo necesita una línea */
export function vocesSecuencia(audio: ClipAudio[], clips: Clip[], P: Proyecto) {
  if (!clips.some((c) => c.filtroVoz || c.separar)) return;
  const porId = new Map(clips.map((c) => [c.id, c]));
  audio.splice(0, audio.length, ...audio.flatMap((a) => vocesClip(a, porId.get(a.id), P)));
}

function vocesClip(a: ClipAudio, c: Clip | undefined, P: Proyecto): ClipAudio[] {
  if (!c) return [a];
  const out: ClipAudio = c.filtroVoz && c.filtroVoz.intensidad > 0 ? { ...a, filtroVoz: c.filtroVoz } : a;
  const S = c.separar, rid = c.recurso;
  if (!S || !rid || !P.recursos[rid]?.separado) return [out];
  // la velocidad que conserva el tono va detrás de la arroba y se queda igual («rid~sepvoz@1.5»)
  const arroba = a.recurso.indexOf('@'), vel = arroba >= 0 ? a.recurso.slice(arroba) : '';
  const partes: ClipAudio[] = [];
  for (const [k, x] of [['voz', S.voz], ['fondo', S.fondo]] as const) {
    if (!(x > 0.001)) continue;
    const d = 20 * Math.log10(Math.min(1, x));
    // el primero se queda con el id del clip: lo buscan Igualar voces y Ajustar bajo la voz
    partes.push({ ...out, id: partes.length ? `${a.id}~${k}` : a.id, recurso: `${rid}~sep${k}${vel}`, volumen_db: (out.volumen_db ?? 0) + d,
      ...(out.volumen ? { volumen: out.volumen.map(([f, v, q]) => (q ? [f, v + d, q] : [f, v + d]) as Clave) } : {}) });
  }
  return partes;
}

/** Las mezclas que se eligen en el desplegable. «A mano» es cualquier otra */
export const MEZCLAS_SEP: { id: string; nombre: string; tip: string; v: { voz: number; fondo: number } | null }[] = [
  { id: 'original', nombre: 'Todo, como se grabó', tip: 'El audio original, sin separar', v: null },
  { id: 'voz', nombre: 'Solo la voz', tip: 'Quita música, ruido y ambiente. Lo que no es voz desaparece', v: { voz: 1, fondo: 0 } },
  { id: 'voz-algo', nombre: 'Voz con algo de fondo', tip: 'La voz entera y el resto al 20 %, para que no suene vacío', v: { voz: 1, fondo: 0.2 } },
  { id: 'fondo', nombre: 'Sin voz', tip: 'Quita la voz y deja la música y el ambiente', v: { voz: 0, fondo: 1 } },
];
export const mezclaDe = (s?: { voz: number; fondo: number }) =>
  !s ? 'original' : MEZCLAS_SEP.find((m) => m.v && Math.abs(m.v.voz - s.voz) < 0.005 && Math.abs(m.v.fondo - s.fondo) < 0.005)?.id ?? 'mano';

// ------------------------------------------------------------------ música que se adapta
export type FinalMusica = 'real' | 'frase';
export type Encaje = { ok: true; quitados: number; entrada: number; fundido: number; final: FinalMusica } | { ok: false; motivo: string; corta?: boolean };

const pistaDe = (s: SecuenciaP, id: string) => s.pistas.find((p) => p.id === id);
const libreEn = (s: SecuenciaP, pid: string, en: number, dur: number) => !s.clips.some((c) => c.pista === pid && c.en < en + dur && en < c.en + c.dur);
const mediana = (xs: number[]) => { const o = [...xs].sort((a, b) => a - b); return o.length ? o[Math.floor(o.length / 2)] : 0; };
/** Compases por frase. Casi toda la música que usa el usuario va en frases de 4 (o de 8, que también cae en 4) */
const FRASE = 4;

/** Encaja un clip de música en el vídeo cortando por compases. La pieza empieza por su principio. Acaba 0,35 s antes
 *  que el vídeo (MUS.FIN), con su final real o con un fundido de un compás que termina justo donde empieza una frase.
 *  Si sobra música, quita compases enteros por el medio, de un primer tiempo a otro, dejando entera la primera frase y
 *  la última antes del final. Lo que no cuadra con compases enteros (menos de uno) se resuelve entrando un poco más
 *  tarde, como en Acabar con su final. Si la pieza no llega, dice que es corta (para alargarla repitiendo un tramo).
 *  Son clips de la misma fuente en dos pistas de música que se cruzan 2 fotogramas, sin escribir audio nuevo */
export function encajarPorCompases(s: SecuenciaP, id: string, recursos: Record<string, RecursoP>, fps: number, final: FinalMusica): Encaje {
  const c = clip(s, id); if (!c || !c.recurso) return { ok: false, motivo: 'Elige un clip de música' };
  const r = recursos[c.recurso], M = r?.musica, p = pistaDe(s, c.pista);
  if (!M) return { ok: false, motivo: 'La pieza todavía no está analizada' };
  if (!p || p.bloqueada) return { ok: false, motivo: 'La pista está bloqueada' };
  const db = [...(M.downbeats ?? [])].sort((a, b) => a - b);
  if (db.length < 2 * FRASE) return { ok: false, motivo: 'No encuentro los compases de esta pieza' };
  if (final === 'real' && M.final === undefined) return { ok: false, motivo: 'Esta pieza no tiene un final claro. Prueba con el fundido' };
  const fin = duracionPrincipal(s) - Math.round(0.35 * fps);
  if (fin < 2 * fps) return { ok: false, motivo: 'El vídeo es demasiado corto' };
  const en0 = fin - c.en < 2 * fps ? 0 : c.en, D = (fin - en0) / fps;
  const compas = mediana(db.slice(1).map((t, i) => t - db[i]));
  const fuente = Math.min(M.final ?? Infinity, r.medidas.duracion);
  // dónde acaba la música en la pieza: su final, o el principio de una frase (el último compás va fundido)
  let P: number, iP: number;
  if (final === 'real') { P = M.final!; iP = db.findIndex((t) => t > P - compas / 2); if (iP < 0) iP = db.length; }
  else {
    // la primera frase que da para todo el vídeo, aceptando entrar hasta un compás tarde
    iP = db.findIndex((t, i) => i >= FRASE && i % FRASE === 0 && t <= fuente - compas / 2 && t >= D - compas * 0.999);
    if (iP < 0) return { ok: false, motivo: 'La pieza es más corta que el vídeo', corta: true };
    P = db[iP];
  }
  if (P < D - compas * 0.999) return { ok: false, motivo: 'La pieza es más corta que el vídeo', corta: true };
  const X = P - D;                       // lo que sobra
  let trozos: [number, number][] = [[0, P]], entrada = Math.max(0, -X), quitados = 0;
  if (X > 0) {
    // el salto de i a j quita db[j] − db[i] s: al menos lo que sobra y menos de un compás más, que se entra tarde
    let mejor: { i: number; j: number; nota: number } | null = null;
    for (const [i0, j1] of [[FRASE, iP - FRASE], [1, iP - 1]]) {
      for (let i = i0; i < db.length; i++) for (let j = i + 1; j <= j1 && j < db.length; j++) {
        const R = db[j] - db[i];
        if (R < X - 1e-3) continue;
        if (R - X >= compas) break;
        // mejor si se sale y se entra en principio de frase, después si se entra en uno; luego lo que menos retrasa
        const nota = (i % FRASE === 0 && j % FRASE === 0 ? 0 : j % FRASE === 0 ? 1 : 2) * 100 + (R - X);
        if (!mejor || nota < mejor.nota - 1e-6) mejor = { i, j, nota };
      }
      if (mejor) break;
    }
    if (!mejor) return { ok: false, motivo: 'No encuentro dónde quitar compases sin que se note' };
    trozos = [[0, db[mejor.i]], [db[mejor.j], P]];
    entrada = db[mejor.j] - db[mejor.i] - X; quitados = mejor.j - mejor.i;
  }
  const fundido = final === 'frase' ? Math.round(Math.max(1.5, Math.min(4, compas)) * fps) : 0;
  const Xf = 2;
  const base = c.rider?.base ?? (c.volumen?.length === 1 ? c.volumen[0][1] : -14);
  let otra: Pista = p;
  if (trozos.length > 1) {
    otra = s.pistas.find((x) => x.id !== p.id && x.tipo === 'audio' && x.papel === p.papel && !x.bloqueada && libreEn(s, x.id, en0, fin - en0))
      ?? anadirPista(s, 'audio', p.papel);
  }
  const molde: Clip = structuredClone(c);
  // el ajuste bajo la voz se hizo con otra música debajo de cada palabra: se deja el volumen base
  delete molde.rider; delete molde.velocidad; delete molde.cambiarTono;
  s.clips = s.clips.filter((x) => x.id !== c.id);
  let t = en0 + Math.round(entrada * fps);
  trozos.forEach(([t0, t1], i) => {
    const ultimo = i === trozos.length - 1, pre = i ? Xf : 0;
    const en = t - pre, desde = Math.max(0, Math.round(t0 * fps) - pre);
    const dur = ultimo ? fin - en : Math.round((t1 - t0) * fps) + pre;
    const x: Clip = { ...structuredClone(molde), id: i ? nuevoId('c') : c.id, pista: i % 2 ? otra.id : p.id, en, dur, desde: [desde, fps],
      volumen: [[0, base]], fundidos: [i ? Xf : Math.min(molde.fundidos?.[0] ?? 0, Math.floor(dur / 2)), ultimo ? Math.min(fundido, Math.floor(dur / 2)) : Xf] };
    s.clips.push(x);
    t = en + dur;
  });
  normalizar(s);
  return { ok: true, quitados, entrada, fundido: fundido / fps, final };
}
