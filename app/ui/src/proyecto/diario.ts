// Lua · el diario del proyecto. Sin React ni servidor, para que lo usen el almacén, la prueba
// de las mil operaciones y más adelante la IA.
import type { Proyecto } from './modelo';
import { aplicarCopiando, type Parche } from './parche';

export type Autor = 'usuario' | 'ia';
/** Línea del diario. `tx` es una transacción, `des` y `re` deshacen y rehacen la transacción `id`. */
export type Entrada =
  | { k: 'tx'; id: string; etiqueta: string; autor: Autor; t: number; rev0: number; rev1: number; ad: Parche; at: Parche }
  | { k: 'des' | 're'; id: string; t: number; rev0: number; rev1: number };
export type Tx = Extract<Entrada, { k: 'tx' }>;

export const sinRev = (P: Proyecto) => ({ ...P, rev: 0 });
let nTx = 0;
export const idTx = () => `x${Date.now().toString(36)}${(nTx++).toString(36)}`;

/** Rehace las pilas de deshacer y rehacer desde el diario. Una `tx` con el id de la última sustituye a esa (unir).
 *  Deshacer por autor: cada uno deshace lo suyo, así que `des` y `re` buscan su transacción por id y no la de
 *  arriba, y un paso nuevo solo vacía lo que su mismo autor tenía para rehacer. `sello` dice en qué orden entró cada
 *  transacción en la pila (o volvió a ella) y `selloDes` cuándo se deshizo, para saber qué pasó después. */
export function pilas(diario: Entrada[]) {
  const atras: Tx[] = [], alante: Tx[] = [];
  const sello = new Map<string, number>(), selloDes = new Map<string, number>();
  let n = 0;
  for (const e of diario) {
    n++;
    if (e.k === 'tx') {
      if (atras.length && atras[atras.length - 1].id === e.id) atras[atras.length - 1] = e;
      else { atras.push(e); sello.set(e.id, n); quitarDe(alante, (x) => x.autor === e.autor); }
    } else if (e.k === 'des') {
      const i = buscarDesde(atras, e.id); if (i < 0) continue;
      const [x] = atras.splice(i, 1); alante.push(x); selloDes.set(x.id, n);
    } else if (e.k === 're') {
      const i = buscarDesde(alante, e.id); if (i < 0) continue;
      const [x] = alante.splice(i, 1); atras.push(x); sello.set(x.id, n);
    }
  }
  return { atras, alante, sello, selloDes, n };
}
/** Tope del historial de deshacer: 1.000 pasos. Premiere guarda 32 por defecto y como mucho 100, así que sobra. Cada paso
 *  de un proyecto de una hora pesa unos 0,20 MB, y sin tope 1.000 cambios llegaban a 200 MB. Al pasarse se olvida el más viejo */
export const TOPE_HISTORIAL = 1000;
export function acotar<T>(l: T[], tope = TOPE_HISTORIAL): number { const n = Math.max(0, l.length - tope); if (n) l.splice(0, n); return n; }
const buscarDesde = (l: Tx[], id: string) => { for (let i = l.length - 1; i >= 0; i--) if (l[i].id === id) return i; return -1; };
function quitarDe(l: Tx[], f: (x: Tx) => boolean) { for (let i = l.length - 1; i >= 0; i--) if (f(l[i])) l.splice(i, 1); }

const clave = (r: (string | number)[]) => r.join('\u0001');
/** ¿Tocan dos parches lo mismo? Sí si una ruta de uno es la misma que una del otro o la contiene (un clip entero y su
 *  posición, una lista y su orden). Es lo que decide si un paso que no es el último se puede deshacer solo */
export function solapan(a: Parche, b: Parche): boolean {
  if (!a.length || !b.length) return false;
  const llenas = new Set<string>(), prefijos = new Set<string>();
  for (const c of a) { llenas.add(clave(c.r)); for (let i = 0; i <= c.r.length; i++) prefijos.add(clave(c.r.slice(0, i))); }
  for (const c of b) {
    if (prefijos.has(clave(c.r))) return true;
    for (let i = 0; i < c.r.length; i++) if (llenas.has(clave(c.r.slice(0, i)))) return true;
  }
  return false;
}

/** Lo primero que choca con `t` entre las transacciones que llegaron después (para decir por qué no se deshace) */
export function chocaCon(t: Tx, despues: Tx[]): Tx | undefined { return despues.find((x) => x.id !== t.id && solapan(t.ad, x.ad)); }

/** Aplica lo que el diario tiene por delante de `P` (cierre a la fuerza antes de guardar el proyecto). */
export function recuperar(P: Proyecto, diario: Entrada[]): Proyecto {
  const tx = new Map<string, Tx>();
  let Q = P;
  for (const e of diario) {
    if (e.k === 'tx') {
      const previa = tx.get(e.id); tx.set(e.id, e);
      // una tx que sustituye a otra ya aplicada parte del mismo estado que aquella
      if (previa && Q.rev === previa.rev1 && e.rev0 === previa.rev0) { Q = { ...aplicarCopiando(aplicarCopiando(Q, previa.at), e.ad), rev: e.rev1 }; continue; }
    }
    if (e.rev0 !== Q.rev) continue;
    const t = e.k === 'tx' ? e : tx.get(e.id);
    if (!t) continue;
    Q = { ...aplicarCopiando(Q, e.k === 'des' ? t.at : t.ad), rev: e.rev1 };
  }
  return Q;
}

