// Lua · el color en el proyecto: poner y quitar la corrección de los clips, la capa de ajuste y lo que
// pasa al motor al compilar. La cuenta del color está en motor/colorClip.ts.
import type { Secuencia } from '../motor/tipos';
import { hayCorreccion, type Correccion } from '../motor/colorClip';
import { anadirPista, clip, normalizar } from './ops';
import { nuevoId, type SecuenciaP } from './modelo';

/** Pone (o quita, sin corrección) el color en los clips de vídeo, imagen y capas de ajuste. Devuelve cuántos */
export function ponerCorreccion(s: SecuenciaP, ids: string[], c: Correccion | undefined): number {
  let n = 0;
  for (const id of ids) {
    const x = clip(s, id), p = x && s.pistas.find((y) => y.id === x.pista);
    if (!x || !p || p.bloqueada || (p.tipo !== 'video' && p.tipo !== 'imagen') || x.texto !== undefined) continue;
    if (c && hayCorreccion(c)) x.correccion = structuredClone(c); else delete x.correccion;
    n++;
  }
  return n;
}

/** Una capa de ajuste de en a en+dur, en una pista de vídeo por encima de todas las de imagen (así afecta a todo lo que
 *  se ve debajo, pero no a los rótulos). Usa una pista de ajustes libre si la hay. Devuelve su id */
export function crearAjuste(s: SecuenciaP, en: number, dur: number): string {
  const visual = (t: string) => t === 'video' || t === 'imagen';
  const arriba = s.pistas.findIndex((p) => visual(p.tipo));
  const libre = (pid: string) => !s.clips.some((c) => c.pista === pid && c.en < en + dur && en < c.en + c.dur);
  // una pista que solo tiene capas de ajuste, no está bloqueada y está libre en el tramo
  let p = s.pistas.find((x, i) => x.tipo === 'video' && !x.principal && !x.bloqueada && i <= arriba
    && s.clips.filter((c) => c.pista === x.id).every((c) => c.ajuste) && libre(x.id));
  if (!p) {
    p = anadirPista(s, 'video');
    s.pistas = s.pistas.filter((x) => x !== p);
    s.pistas.splice(Math.max(0, arriba), 0, p);
    let nombre = 'Ajustes', j = 2; while (s.pistas.some((x) => x !== p && x.nombre === nombre)) nombre = `Ajustes ${j++}`;
    p.nombre = nombre;
  }
  const id = nuevoId('c');
  s.clips.push({ id, pista: p.id, en, dur: Math.max(1, dur), ajuste: true, por: { autor: 'usuario' } });
  normalizar(s);
  return id;
}

/** Pasa al motor la corrección de los clips y las capas de ajuste. Lo llama compilar() con la secuencia ya hecha */
export function conColor(s: SecuenciaP, sec: Secuencia): Secuencia {
  const por = new Map(s.clips.map((c) => [c.id, c]));
  for (const v of [...sec.video, ...(sec.imagenes ?? [])]) {
    const c = por.get(v.id)?.correccion;
    if (c && hayCorreccion(c)) v.correccion = c;
  }
  const orden = new Map(s.pistas.map((p, i) => [p.id, i]));
  const ajustes = s.clips.filter((c) => {
    const p = s.pistas.find((x) => x.id === c.pista);
    return c.ajuste && !c.desactivado && p && !p.oculta && (p.tipo === 'video' || p.tipo === 'imagen');
  }).map((c) => ({ id: c.id, en: c.en, dur: c.dur, z: s.pistas.length - (orden.get(c.pista) ?? 0),
    ...(c.correccion && hayCorreccion(c.correccion) ? { correccion: c.correccion } : {}), ...(c.efectos?.length ? { efectos: c.efectos } : {}),
    // cabos: la opacidad de la capa de ajuste (la de su transformación, con claves)
    ...(c.transform?.opacidad?.length ? { opacidad: c.transform.opacidad } : {}) }))
    .filter((a) => a.correccion || a.efectos);
  if (ajustes.length) sec.ajustes = ajustes;
  return sec;
}
