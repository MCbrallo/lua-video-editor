// Lua · diferencias entre dos estados del proyecto. Cada transacción se guarda en el
// diario como el parche que la hace y el que la deshace. Así el deshacer no tiene límite, sigue al cerrar y abrir, y un
// cierre a la fuerza se recupera aplicando lo que el diario tenga por delante del proyecto guardado.
//
// Un parche es una lista de cambios { r: ruta, v: valor } (sin `v` es borrar). Las listas de objetos con `id` único
// (clips, pistas, marcadores con id) se comparan por id, y su orden va aparte en { r, o: [ids] }. El resto de listas
// se cambian enteras si no son iguales.

export type Ruta = (string | number)[];
export type Cambio = { r: Ruta; v?: unknown; o?: string[] };
export type Parche = Cambio[];

const esObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const conIds = (a: unknown[]) => a.length > 0 && a.every((x) => esObj(x) && typeof x.id === 'string') && new Set(a.map((x: any) => x.id)).size === a.length;

export function iguales(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((x, i) => iguales(x, bb[i]));
  }
  const ka = Object.keys(a as object), kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && iguales((a as any)[k], (b as any)[k]));
}

const copia = <T,>(x: T): T => (x === undefined ? x : structuredClone(x));

/** Lo que hay que hacer para pasar de `a` a `b`. */
export function diferencia(a: unknown, b: unknown, r: Ruta = [], out: Parche = []): Parche {
  if (iguales(a, b)) return out;
  if (esObj(a) && esObj(b)) {
    for (const k of Object.keys(a)) if (!(k in b)) out.push({ r: [...r, k] });
    for (const k of Object.keys(b)) {
      if (!(k in a)) out.push({ r: [...r, k], v: copia(b[k]) });
      else diferencia(a[k], b[k], [...r, k], out);
    }
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b) && (conIds(a) || a.length === 0) && conIds(b)) {
    // lista con ids: por elemento (la clave en la ruta es "#id") y el orden aparte
    const ma = new Map(a.map((x: any) => [x.id as string, x])), mb = new Map(b.map((x: any) => [x.id as string, x]));
    for (const id of ma.keys()) if (!mb.has(id)) out.push({ r: [...r, `#${id}`] });
    for (const [id, x] of mb) {
      if (!ma.has(id)) out.push({ r: [...r, `#${id}`], v: copia(x) });
      else diferencia(ma.get(id), x, [...r, `#${id}`], out);
    }
    const oa = a.map((x: any) => x.id).filter((id: string) => mb.has(id)), ob = b.map((x: any) => x.id);
    const nuevosAlFinal = iguales([...oa, ...ob.filter((id: string) => !ma.has(id))], ob);
    if (!nuevosAlFinal) out.push({ r, o: ob });
    return out;
  }
  out.push({ r, v: copia(b) });
  return out;
}

function hijo(x: any, k: string | number): any {
  if (Array.isArray(x) && typeof k === 'string' && k.startsWith('#')) return x.find((e: any) => e?.id === k.slice(1));
  return x[k];
}

function poner(x: any, k: string | number, v: unknown) {
  if (Array.isArray(x) && typeof k === 'string' && k.startsWith('#')) {
    const id = k.slice(1), i = x.findIndex((e: any) => e?.id === id);
    if (v === undefined) { if (i >= 0) x.splice(i, 1); }
    else if (i >= 0) x[i] = v;
    else x.push(v);
    return;
  }
  if (v === undefined) delete x[k];
  else x[k] = v;
}

/** Aplica un parche sobre `obj` (lo cambia) y lo devuelve. */
export function aplicar<T>(obj: T, p: Parche): T {
  let raiz: any = obj;
  for (const c of p) {
    if (c.o) {
      const lista = c.r.reduce((x: any, k) => hijo(x, k), raiz) as any[];
      if (!Array.isArray(lista)) throw new Error(`parche: ${c.r.join('.')} no es una lista`);
      const pos = new Map(c.o.map((id, i) => [id, i]));
      lista.sort((a: any, b: any) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9));
      continue;
    }
    if (c.r.length === 0) { raiz = copia(c.v); continue; }
    let x = raiz;
    for (const k of c.r.slice(0, -1)) {
      x = hijo(x, k);
      if (x === undefined || x === null) throw new Error(`parche: no existe ${c.r.join('.')}`);
    }
    poner(x, c.r[c.r.length - 1], copia(c.v));
  }
  return raiz as T;
}

// Aplicar sin copiar el proyecto entero. Copia por encima solo cada objeto o lista del camino de
// cada cambio (una vez) y deja compartido todo lo demás con el original, que no se toca. Deshacer y rehacer copiaban
// los 1,5 MB de un proyecto de 1 h en cada paso, y así lo que no cambia conserva su identidad
const copiaSup = (x: any) => (Array.isArray(x) ? x.slice() : { ...x });
function reponer(x: any, k: string | number, v: unknown) {
  if (Array.isArray(x) && typeof k === 'string' && k.startsWith('#')) { const i = x.findIndex((e: any) => e?.id === k.slice(1)); if (i >= 0) x[i] = v; return; }
  x[k] = v;
}
export function aplicarCopiando<T>(obj: T, p: Parche): T {
  const nuevos = new Set<unknown>();
  let raiz: any = copiaSup(obj); nuevos.add(raiz);
  const bajar = (ruta: Ruta) => {
    let x = raiz;
    for (const k of ruta) {
      const h = hijo(x, k);
      if (h === undefined || h === null || typeof h !== 'object') throw new Error(`parche: no existe ${ruta.join('.')}`);
      if (nuevos.has(h)) { x = h; continue; }
      const c = copiaSup(h); nuevos.add(c); reponer(x, k, c); x = c;
    }
    return x;
  };
  for (const c of p) {
    if (c.o) {
      const lista = bajar(c.r);
      if (!Array.isArray(lista)) throw new Error(`parche: ${c.r.join('.')} no es una lista`);
      const pos = new Map(c.o.map((id, i) => [id, i]));
      lista.sort((a: any, b: any) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9));
      continue;
    }
    if (c.r.length === 0) { raiz = copia(c.v); nuevos.add(raiz); continue; }
    poner(bajar(c.r.slice(0, -1)), c.r[c.r.length - 1], copia(c.v));
  }
  return raiz as T;
}
