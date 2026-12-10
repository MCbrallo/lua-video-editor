// Lua · operaciones sobre la secuencia, parte «atributos»: copiar atributos, claves de valores y efectos de imagen. Sale de ops.ts, que sigue exportándolo todo.
import type { Clave } from '../motor/tipos';
import { type Clip, type SecuenciaP } from './modelo';
import { clip, pista, normalizar } from './ops_base';

/** Lo que se puede copiar de un clip a otros: cómo se ve y cómo suena, no qué es ni dónde está */
export type Atributos = Pick<Clip, 'transform' | 'recorte' | 'voltear' | 'efectos' | 'animacion' | 'eq' | 'volumen' | 'fundidos' | 'correccion' | 'mascaras' | 'fusion' | 'croma'>;
export function atributosDe(c: Clip): Atributos {
  const a: Atributos = {};
  if (c.transform) a.transform = structuredClone(c.transform);
  if (c.recorte) a.recorte = [...c.recorte] as Clip['recorte'];
  if (c.voltear) a.voltear = { ...c.voltear };
  if (c.efectos?.length) a.efectos = structuredClone(c.efectos);
  if (c.animacion) a.animacion = structuredClone(c.animacion);
  if (c.mascaras?.length) a.mascaras = structuredClone(c.mascaras); if (c.fusion) a.fusion = c.fusion; if (c.croma) a.croma = structuredClone(c.croma);
  if (c.correccion) a.correccion = structuredClone(c.correccion);
  if (c.eq) a.eq = { ...c.eq };
  if (c.volumen && c.volumen.length === 1) a.volumen = structuredClone(c.volumen);
  if (c.fundidos) a.fundidos = [...c.fundidos] as [number, number];
  return a;
}
/** Pega los atributos en los clips: lo de la imagen en los de vídeo e imagen, lo del sonido en los de audio (o en el
 *  audio enlazado de un vídeo). Devuelve cuántos cambió */
export function pegarAtributos(s: SecuenciaP, ids: string[], a: Atributos): number {
  let n = 0;
  for (const id of ids) {
    const c = clip(s, id); if (!c || pista(s, c.pista)?.bloqueada) continue;
    const tipo = pista(s, c.pista)?.tipo;
    if (tipo === 'video' || tipo === 'imagen') {
      for (const k of ['transform', 'recorte', 'voltear', 'efectos', 'animacion', 'correccion', 'mascaras', 'fusion', 'croma'] as const) { if (a[k]) (c as any)[k] = structuredClone(a[k]); else delete c[k]; }
      const e = c.enlace ? clip(s, c.enlace) : undefined;
      if (e) { if (a.eq) e.eq = { ...a.eq }; if (a.volumen) e.volumen = structuredClone(a.volumen); }
      n++;
    } else if (tipo === 'audio') {
      if (a.eq) c.eq = { ...a.eq }; if (a.volumen) c.volumen = structuredClone(a.volumen); if (a.fundidos) c.fundidos = [...a.fundidos] as [number, number];
      n++;
    }
  }
  normalizar(s);
  return n;
}

/** Fotogramas clave de una propiedad de la transformación. rel es el fotograma dentro del clip. Con una sola clave
 *  el valor es fijo. poner: pone o cambia la clave en rel (si la propiedad ya tiene claves) o el valor fijo (si no) */
export function claveEn(claves: Clave[] | undefined, rel: number): number {
  return claves ? claves.findIndex((k) => k[0] === rel && claves.length > 1) : -1;
}
export function ponerValor(claves: Clave[] | undefined, rel: number, v: number): Clave[] {
  if (!claves || claves.length <= 1) return [[0, v]];
  const i = claves.findIndex((k) => k[0] === rel);
  const out = claves.map((k) => [...k] as Clave);
  if (i >= 0) out[i][1] = v; else out.push([rel, v]);
  return out.sort((a, b) => a[0] - b[0]);
}
/** Pone una clave en rel con el valor que tiene ahí, o la quita si ya hay una. Con una sola clave que quede, vuelve a
 *  ser un valor fijo */
export function alternarClave(claves: Clave[] | undefined, rel: number, valorAhora: number): Clave[] | undefined {
  const base: Clave[] = claves && claves.length > 1 ? claves.map((k) => [...k] as Clave) : [];
  const i = base.findIndex((k) => k[0] === rel);
  if (i >= 0) base.splice(i, 1);
  else {
    // la primera clave fija el valor de antes al principio, para que haya algo que animar
    if (!base.length) { const v0 = claves?.[0]?.[1] ?? valorAhora; if (rel !== 0) base.push([0, v0]); }
    base.push([rel, valorAhora]);
  }
  base.sort((a, b) => a[0] - b[0]);
  return base.length ? (base.length === 1 ? [[0, base[0][1]]] : base) : undefined;
}

// ---- Efectos de imagen (motor/efectos.ts) ------------------------------------------------------------------------
/** Los clips en que se puede poner un efecto: de vídeo o de imagen, y no bloqueados */
function conImagen(s: SecuenciaP, ids: string[]): Clip[] {
  return ids.map((id) => clip(s, id)).filter((c): c is Clip => !!c && !pista(s, c.pista)?.bloqueada && ['video', 'imagen'].includes(pista(s, c.pista)?.tipo ?? ''));
}
/** Añade un efecto a los clips, o cambia su intensidad si ya lo tenían. Devuelve en cuántos */
export function ponerEfecto(s: SecuenciaP, ids: string[], tipo: string, intensidad: number): number {
  const cs = conImagen(s, ids);
  for (const c of cs) {
    const e = (c.efectos ??= []), x = e.find((y) => y.tipo === tipo);
    if (x) x.intensidad = intensidad; else e.push({ tipo, intensidad });
  }
  return cs.length;
}
export function quitarEfecto(s: SecuenciaP, id: string, tipo: string) {
  const c = clip(s, id); if (!c?.efectos) return;
  c.efectos = c.efectos.filter((e) => e.tipo !== tipo);
  if (!c.efectos.length) delete c.efectos;
}
/** Una receta sustituye los efectos que hubiera, para que se vea como es */
export function ponerReceta(s: SecuenciaP, ids: string[], efectos: [string, number][]): number {
  const cs = conImagen(s, ids);
  for (const c of cs) c.efectos = efectos.map(([tipo, intensidad]) => ({ tipo, intensidad }));
  return cs.length;
}
/** Sube o baja un efecto en la lista (el orden cambia el resultado: grano antes o después del desenfoque) */
export function moverEfecto(s: SecuenciaP, id: string, tipo: string, d: -1 | 1) {
  const c = clip(s, id); if (!c?.efectos) return;
  const i = c.efectos.findIndex((e) => e.tipo === tipo), j = i + d;
  if (i < 0 || j < 0 || j >= c.efectos.length) return;
  [c.efectos[i], c.efectos[j]] = [c.efectos[j], c.efectos[i]];
}
