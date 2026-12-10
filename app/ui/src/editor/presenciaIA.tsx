// Lua · presencia de la IA. Editar a la vez con un agente solo es de fiar si se ve qué hace. Tres señales:
// en la cabecera, «IA trabajando» mientras llama a la API (y «IA conectada» un rato después); en la regla, el tramo que
// acaba de tocar, con su nombre; y en la línea de tiempo, un borde verde discontinuo en los clips que puso la IA y
// el usuario aún no ha tocado (al tocarlos quedan fijados y el borde se va, proyecto/fijados.ts).
// La API de la IA (api_ia.ts) avisa de cada llamada con tocar() y de cada cambio con cambio().
import { useEffect, useState } from 'react';
import type { Proyecto } from '../proyecto/modelo';
import { ponerPermiso, usePermiso } from './puertaIA';

type Estado = { ultima: number; quien?: string; tramo: { a: number; b: number; etiqueta: string; t: number } | null };
let estado: Estado = { ultima: 0, tramo: null };
const oyentes = new Set<() => void>();
const avisar = () => oyentes.forEach((f) => f());

const TRABAJANDO = 12_000, CONECTADA = 10 * 60_000, TRAMO = 90_000;

/** Un encargo que llega por la puerta (puertaIA.ts), con el nombre de la app de IA que lo manda */
export function entra(quien: string) { estado = { ...estado, ultima: Date.now(), quien: quien || estado.quien }; avisar(); }

/** La IA ha llamado a la API */
export function tocar() { estado = { ...estado, ultima: Date.now() }; avisar(); }

/** La IA ha cambiado el proyecto: el tramo es lo que va de lo primero a lo último que tocó, en fotogramas */
export function cambio(antes: Proyecto, despues: Proyecto, etiqueta: string) {
  const a0 = new Map(antes.secuencias[0].clips.map((c) => [c.id, c])), d0 = new Map(despues.secuencias[0].clips.map((c) => [c.id, c]));
  let a = Infinity, b = -Infinity;
  const marcar = (c: { en: number; dur: number }) => { a = Math.min(a, c.en); b = Math.max(b, c.en + c.dur); };
  for (const [id, c] of d0) { const v = a0.get(id); if (!v || JSON.stringify(v) !== JSON.stringify(c)) { marcar(c); if (v) marcar(v); } }
  for (const [id, v] of a0) if (!d0.has(id)) marcar(v);
  estado = { ...estado, ultima: Date.now(), tramo: Number.isFinite(a) ? { a, b, etiqueta, t: Date.now() } : estado.tramo };
  avisar();
}

/** Envuelve la API de la IA para que cada llamada, también las de dentro (texto, audio…), cuente como presencia */
export function conPresencia<T extends object>(api: T, antes: () => void = tocar): T {
  const envolver = (o: any): any => new Proxy(o, {
    get(t, k) {
      const v = t[k];
      // lo congelado (las operaciones de ops.ts empaquetadas) se devuelve tal cual: un Proxy no puede cambiarlo
      const d = Object.getOwnPropertyDescriptor(t, k);
      if (d && !d.configurable && !d.writable) return v;
      if (typeof v === 'function') return (...args: unknown[]) => { antes(); return v.apply(t, args); };
      if (v && typeof v === 'object' && !Array.isArray(v)) return envolver(v);
      return v;
    },
  });
  return envolver(api);
}

export function usePresencia() {
  const [, set] = useState(0);
  useEffect(() => {
    const f = () => set((x) => x + 1); oyentes.add(f);
    const i = setInterval(f, 2000);
    return () => { oyentes.delete(f); clearInterval(i); };
  }, []);
  const ahora = Date.now(), d = ahora - estado.ultima;
  return { quien: estado.quien, trabajando: d < TRABAJANDO, conectada: d < CONECTADA, tramo: estado.tramo && ahora - estado.tramo.t < TRAMO ? estado.tramo : null };
}

/** En la cabecera: un punto verde y qué hace. Nada si la IA no ha aparecido en los últimos 10 minutos */
export function MarcaIA() {
  const p = usePresencia(), permiso = usePermiso();
  if (!p.conectada) return null;
  const quien = p.quien || 'Una IA';
  return (
    <span className={`marca-ia${p.trabajando ? ' trabajando' : ''}`} data-prueba="marca-ia" role="status"
      data-tip={p.trabajando ? `${quien} está cambiando el proyecto ahora. Lo suyo se deshace desde su aviso o el historial, no con Ctrl+Z` : `${quien} ha usado este proyecto hace poco. Sus clips llevan un borde verde hasta que los tocas`}>
      <i />{p.quien || 'IA'}<span className="mia-mas">{p.trabajando ? ' trabajando' : ' conectada'}</span>
      {permiso?.si && <button data-prueba="sacar-ia" data-tip="Se queda fuera al momento. Vuelves a dejarla entrar en la pestaña IA" onClick={() => void ponerPermiso(false)}>Sacar</button>}
    </span>
  );
}

/** En la regla: el tramo que la IA acaba de tocar, con su nombre, durante minuto y medio */
export function TramoIA({ X0, z }: { X0: number; z: number }) {
  const p = usePresencia();
  if (!p.tramo) return null;
  const w = Math.max(2, (p.tramo.b - p.tramo.a) * z);
  return (
    <div className={`ia-tramo-agente${p.trabajando ? ' vivo' : ''}`} style={{ left: X0 + p.tramo.a * z, width: w }} data-tip={`La IA: ${p.tramo.etiqueta}`}>
    </div>
  );
}
