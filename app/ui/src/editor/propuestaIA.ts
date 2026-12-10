// Lua · propuestas de la IA. En vez de cambiar el proyecto, la IA puede proponer: lo hace en una copia
// (como un ensayo) y deja aquí el resultado. El usuario lo ve en el visor, lo acepta (entra en el proyecto como un paso
// que se deshace) o lo descarta. Si el usuario tocó algo entre medias, al aceptar se rehace sobre lo de ahora.
import { useSyncExternalStore } from 'react';
import { segundosDesde, velocidad, type Proyecto } from '../proyecto/modelo';

export interface Propuesta {
  id: string; nombre: string; pasos: string[];
  /** el proyecto en el que se propuso: otro proyecto abierto no la ve ni la acepta */
  pid: string;
  /** el proyecto como quedaría */
  Q: Proyecto;
  /** la secuencia de la que partió, para saber si el usuario cambió algo después */
  base: string;
  /** rehacer la propuesta sobre el proyecto de ahora */
  rehacer: (actual: Proyecto) => Promise<Proyecto>;
  /** lo que cambia, en una línea por cosa */
  cambios: string[];
  /** 'previa' es una vista previa de Lua (quitar muletillas, acortar pausas), no de la IA */
  de?: 'ia' | 'previa';
  /** los fotogramas de la propuesta donde hay un corte nuevo, para escucharlos uno a uno */
  marcas?: number[];
  /** el nombre del paso de deshacer y lo que se dice al aceptar */
  etiqueta?: string; aviso?: string;
}
let actual: Propuesta | null = null;
const oyentes = new Set<() => void>();
export const ponerPropuesta = (p: Propuesta | null) => { actual = p; oyentes.forEach((f) => f()); };
export const propuesta = () => actual;
export const usePropuesta = () => useSyncExternalStore((f) => { oyentes.add(f); return () => { oyentes.delete(f); }; }, () => actual);

/** Las diferencias entre dos secuencias, contadas para una persona: clips nuevos, quitados y cambiados por pista */
export function cambiosEntre(A: Proyecto, B: Proyecto): string[] {
  const a = A.secuencias[0], b = B.secuencias[0];
  const ia = new Map(a.clips.map((c) => [c.id, c])), ib = new Map(b.clips.map((c) => [c.id, c]));
  const nombre = (pid: string) => (b.pistas.find((p) => p.id === pid) ?? a.pistas.find((p) => p.id === pid))?.nombre ?? pid;
  const cuenta = new Map<string, [number, number, number]>();
  const sumar = (pid: string, k: 0 | 1 | 2) => { const x = cuenta.get(nombre(pid)) ?? [0, 0, 0]; x[k]++; cuenta.set(nombre(pid), x); };
  for (const c of b.clips) { const o = ia.get(c.id); if (!o) sumar(c.pista, 0); else if (JSON.stringify(o) !== JSON.stringify(c)) sumar(c.pista, 2); }
  for (const c of a.clips) if (!ib.has(c.id)) sumar(c.pista, 1);
  const out = [...cuenta].map(([p, [n, q, m]]) => `${p}: ${[n && `${n} ${n === 1 ? 'nuevo' : 'nuevos'}`, q && `${q} ${q === 1 ? 'quitado' : 'quitados'}`, m && `${m} ${m === 1 ? 'cambiado' : 'cambiados'}`].filter(Boolean).join(', ')}`);
  if (JSON.stringify(a.subtitulos ?? []) !== JSON.stringify(b.subtitulos ?? [])) out.push('Subtítulos cambiados');
  if (JSON.stringify(a.cierre ?? null) !== JSON.stringify(b.cierre ?? null)) out.push('Final cambiado');
  return out.length ? out : ['Nada cambia'];
}

/** Los cortes que hay en B y no en A, en fotogramas de B. Un corte es una junta entre dos clips seguidos
 *  de una pista donde la fuente salta. Se reconoce por el tiempo de fuente a cada lado, así un corte que ya estaba
 *  y solo se movió no cuenta como nuevo */
export function cortesNuevos(A: Proyecto, B: Proyecto, fps: number): number[] {
  const juntas = (P: Proyecto) => {
    const s = P.secuencias[0], out: { f: number; k: string }[] = [];
    const porPista = new Map<string, typeof s.clips>();
    for (const c of s.clips) if (c.recurso) { const l = porPista.get(c.pista) ?? []; l.push(c); porPista.set(c.pista, l); }
    for (const [pid, l] of porPista) {
      l.sort((a, b) => a.en - b.en);
      for (let i = 1; i < l.length; i++) {
        const a = l[i - 1], b = l[i];
        if (Math.abs(a.en + a.dur - b.en) > 1) continue;
        const fa = segundosDesde(a) + (a.dur / fps) * velocidad(a), fb = segundosDesde(b);
        if (a.recurso === b.recurso && Math.abs(fa - fb) < 0.6 / fps) continue;
        out.push({ f: b.en, k: `${pid}|${a.recurso}:${fa.toFixed(2)}|${b.recurso}:${fb.toFixed(2)}` });
      }
    }
    return out;
  };
  const antes = new Set(juntas(A).map((x) => x.k));
  const fs = juntas(B).filter((x) => !antes.has(x.k)).map((x) => x.f).sort((a, b) => a - b);
  return fs.filter((f, i) => i === 0 || f - fs[i - 1] > Math.round(fps * 0.3));
}
