// Lua · los componentes que se bajan cuando hacen falta, en la interfaz (servidor/componentes.py). Un solo estado para
// todas las pantallas. Mientras algo baja se pregunta dos veces por segundo, y si no, nada.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { api } from '../api';
import Desplegable from '../ui/Desplegable';
import { confirmar } from '../ui/Confirmar';
import { textoError } from '../ui/explicar';
import { Ic } from './iconos';

export interface Componente {
  id: string; nombre: string; para: string; licencia: string; bytes: number; bajado: number;
  estado: 'falta' | 'bajando' | 'parado' | 'puesto' | 'error'; texto?: string; velocidad?: number; error?: string;
}
interface Estado { componentes: Componente[]; libre: number; tarjeta: string; tarjetas: { nombre: string; integrada: boolean }[]; usa: string | null }
let E: Estado | null = null, reloj: number | null = null;
const oyentes = new Set<() => void>();
const poner = (e: Estado) => { E = e; oyentes.forEach((f) => f()); };

export async function leerComponentes() {
  poner(await api<Estado>('/api/componentes'));
  const baja = E!.componentes.some((c) => c.estado === 'bajando');
  if (baja && reloj === null) reloj = window.setInterval(() => void leerComponentes().catch(() => {}), 500);
  if (!baja && reloj !== null) { clearInterval(reloj); reloj = null; }
}
export function useComponentes() {
  useEffect(() => { if (!E) void leerComponentes().catch(() => {}); }, []);
  return useSyncExternalStore((f) => { oyentes.add(f); return () => { oyentes.delete(f); }; }, () => E);
}
const pedir = (id: string, que: 'bajar' | 'parar' | 'borrar') => api(`/api/componentes/${id}${que === 'borrar' ? '' : `/${que}`}`, que === 'borrar' ? undefined : {}, que === 'borrar' ? 'DELETE' : 'POST').then(leerComponentes);
export const mb = (b: number) => (b < 995e6 ? `${Math.max(1, Math.round(b / 1e6))} MB` : `${(b / 1e9).toFixed(1).replace('.', ',')} GB`);

/** Cómo va y sus botones. Lo usan Preferencias y el sitio donde hace falta */
function Mandos({ c, ids = [c.id], error, borrar }: { c: Componente; ids?: string[]; error: (t: string | null) => void; borrar?: boolean }) {
  const hacer = (que: 'bajar' | 'parar' | 'borrar') => void Promise.all(ids.map((i) => pedir(i, que))).then(() => error(null)).catch((e) => error(textoError(e, que === 'borrar' ? 'borrarlo' : 'bajarlo')));
  const quitar = async () => { if (await confirmar({ titulo: `¿Borrar ${c.nombre.toLowerCase()}?`, texto: `Deja libres ${mb(c.bytes)}. Lo que ya está hecho en tus proyectos se queda, y lo puedes volver a bajar.`, aceptar: 'Borrar', peligro: true })) hacer('borrar'); };
  return (
    <span className="comp-mandos">
      {c.estado === 'bajando' ? <button className="btn bajo contorno" data-prueba={`comp-parar-${c.id}`} onClick={() => hacer('parar')}>{Ic.pausa(14)} Parar</button>
        : c.estado !== 'puesto' && <button className="btn bajo contorno" data-prueba={`comp-bajar-${c.id}`} onClick={() => hacer('bajar')}>{Ic.descargar(14)} {c.bajado ? 'Seguir' : `Bajar ${mb(c.bytes)}`}</button>}
      {borrar && (c.estado === 'puesto' || (c.bajado > 0 && c.estado !== 'bajando')) && <button className="btn bajo contorno" data-prueba={`comp-borrar-${c.id}`} onClick={() => void quitar()}>{Ic.papelera(14)} Borrar</button>}
    </span>
  );
}
function Barra({ c }: { c: Componente }) {
  if (c.estado !== 'bajando' && !(c.bajado && c.estado !== 'puesto')) return null;
  const v = c.estado === 'bajando' && c.velocidad ? `, a ${(c.velocidad / 1e6).toFixed(1).replace('.', ',')} MB por segundo` : '';
  return (
    <span className="comp-barra">
      <span className="vl-barra"><span style={{ width: `${Math.round(c.bajado / c.bytes * 100)}%` }} /></span>
      <span className="etq num">{c.estado === 'bajando' && c.texto && c.texto !== 'Bajando' ? `${c.texto}. ` : ''}{mb(c.bajado)} de {mb(c.bytes)}{v}</span>
    </span>
  );
}

/** En la función que lo necesita. Dice qué falta y lo baja ahí mismo. Con varios, se bajan juntos y se ve uno solo */
export function FaltaComponente({ id, ids = [id!] }: { id?: string; ids?: string[] }) {
  const todos = useComponentes()?.componentes.filter((x) => ids.includes(x.id));
  const [error, setError] = useState<string | null>(null);
  const L = todos?.filter((x) => x.estado !== 'puesto') ?? [];
  if (!L.length) return null;
  const baja = L.filter((x) => x.estado === 'bajando'), suma = (f: (c: Componente) => number) => L.reduce((n, c) => n + f(c), 0);
  const c: Componente = L.length === 1 ? L[0] : { ...L[0], id: ids[0], bytes: suma((x) => x.bytes), bajado: suma((x) => x.bajado), velocidad: suma((x) => (x.estado === 'bajando' ? x.velocidad ?? 0 : 0)),
    estado: baja.length ? 'bajando' : L.find((x) => x.estado === 'error') ? 'error' : L.some((x) => x.bajado) ? 'parado' : 'falta', texto: baja.find((x) => x.texto && x.texto !== 'Bajando')?.texto, error: L.find((x) => x.error)?.error };
  return (
    <div className="comp-falta" data-prueba={`falta-${c.id}`}>
      <p className="nota insp-desc">{c.estado === 'bajando' ? 'Puedes seguir editando mientras tanto.' : `Esto se baja una vez. Ocupa ${mb(c.bytes)} y después va sin internet.`}</p>
      <Barra c={c} />
      {(error || c.error) && <p className="nota insp-desc" role="alert">{error ?? c.error}</p>}
      <Mandos c={c} ids={L.map((x) => x.id)} error={setError} />
    </div>
  );
}

/** La sección de Preferencias. Cada componente con lo que ocupa y lo que hace, y la tarjeta que usa la IA de Lua */
export function Componentes() {
  const e = useComponentes();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { void leerComponentes().catch((x) => setError(textoError(x, 'leer los componentes'))); }, []);
  const tarjeta = (v: string) => void api('/api/preferencias', { tarjeta: v }, 'PUT').then(leerComponentes).catch((x) => setError(textoError(x, 'guardar la tarjeta')));
  return (
    <div className="pref-grupo" data-prueba="pref-lista-componentes">
      <h3 className="etq mayus">Componentes</h3>
      <p className="etq pref-nota">Partes de Lua que se bajan solo si las usas. Todo corre en tu PC y después no hace falta internet.{e ? ` Tienes ${mb(e.libre)} libres.` : ''}</p>
      {e?.componentes.map((c) => (
        <div className="comp" key={c.id} data-prueba={`comp-${c.id}`} data-estado={c.estado}>
          <span className="comp-que"><b>{c.nombre}</b><span className="etq">{c.para}</span><span className="etq">{c.estado === 'puesto' ? `Puesto. Ocupa ${mb(c.bytes)}.` : `Ocupa ${mb(c.bytes)}.`} {c.licencia}.</span><Barra c={c} />{c.error && <span className="etq" role="alert">{c.error}</span>}</span>
          <Mandos c={c} error={setError} borrar />
        </div>
      ))}
      {error && <p role="alert" className="etq">{error}</p>}
      {e && (
        <div className="pref-fila">
          <span className="etq">Tarjeta</span>
          <div className="pref-valor">
            <Desplegable className="campo peq pref-sel" aria-label="Tarjeta para la IA de Lua" data-prueba="comp-tarjeta" value={e.tarjeta} onChange={(x) => tarjeta(x.target.value)}>
              <option value="auto">Automática</option>
              {e.tarjetas.map((t) => <option key={t.nombre} value={t.nombre}>{t.nombre}</option>)}
              <option value="cpu">El procesador</option>
            </Desplegable>
            <span className="etq">{e.usa ? `Ahora usa ${e.usa}. Si no puede con algo, Lua sigue en otro sitio y te lo dice.` : 'Ahora usa el procesador, que es más lento.'}</span>
          </div>
        </div>
      )}
    </div>
  );
}
