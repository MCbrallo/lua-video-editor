// Lua · lo que el usuario quita de la galería. Las plantillas de texto, las
// animaciones y los looks que trae Lua no se borran, se esconden: dejan de salir en sus listas y en sus
// desplegables, y un clip que ya usa uno lo sigue enseñando. Se eligen en Preferencias, Galería, y viven en el servidor
// (srv_preferencias, «ocultos»), así valen para todos los proyectos y sobreviven a una reinstalación de la app.
// Las claves: «texto:<id de plantilla>», «anim:entra:<id>», «anim:sale:<id>», «anim:durante:<id>», «animtexto:<id>»
// y «look:<id>».
import { useEffect, useState } from 'react';
import { api } from '../api';

let ocultos = new Set<string>();
let carga: Promise<void> | null = null;
const oyentes = new Set<() => void>();
const avisar = () => oyentes.forEach((f) => f());

export function cargarOcultos(): Promise<void> {
  if (!carga) carga = api<{ ocultos?: string[] }>('/api/preferencias').then((r) => { ocultos = new Set(r.ocultos ?? []); avisar(); }).catch(() => { carga = null; });
  return carga;
}
export const oculto = (clave: string) => ocultos.has(clave);
/** Lo que se ve de una lista: lo que no está escondido y, aunque lo esté, lo que ya está puesto (`actual`) */
export function aLaVista<T>(lista: T[], clave: (x: T) => string, actual?: string | null): T[] {
  return lista.filter((x) => { const k = clave(x); return !ocultos.has(k) || (actual != null && k.endsWith(`:${actual}`)); });
}
export async function ponerOcultos(cambios: Record<string, boolean>) {
  const n = new Set(ocultos);
  for (const [k, v] of Object.entries(cambios)) { if (v) n.add(k); else n.delete(k); }
  const r = await api<{ ocultos?: string[] }>('/api/preferencias', { ocultos: [...n].sort() }, 'PUT');
  ocultos = new Set(r.ocultos ?? []); avisar();
}
/** Para que una lista se vuelva a pintar cuando cambia lo escondido */
export function useOcultos(): Set<string> {
  const [, setN] = useState(0);
  useEffect(() => { const f = () => setN((x) => x + 1); oyentes.add(f); void cargarOcultos(); return () => { oyentes.delete(f); }; }, []);
  return ocultos;
}
