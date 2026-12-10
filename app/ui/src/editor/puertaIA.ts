// Lua · la puerta de la IA, del lado de la página. La IA habla con el servidor de Lua, que le pide un código
// (servidor/srv_puerta.py), y el servidor le pasa aquí lo que hay que hacer. Se pregunta con una petición larga que vuelve en
// cuanto hay algo. Cada encargo corre por su cuenta, así una exportación no para a lo demás.
// Antes la IA entraba por el puerto de depuración de WebView2, que no tiene contraseña.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { ErrorLua } from '../proyecto/errores';
import { conPresencia, entra } from './presenciaIA';

interface Encargo { id: string; cuerpo: string; editor: boolean; cliente: string }
export interface Permiso { si: boolean; motivo: string | null; cliente: string | null }
const oyentes = new Set<() => void>();
let permiso: Permiso | null = null, vuelta = 0;
const poner = (p: Permiso) => { permiso = p; oyentes.forEach((f) => f()); };

// si el usuario la saca a mitad de un encargo, lo siguiente que intente ya no pasa
const mirar = () => {
  if (!permiso?.si) throw new ErrorLua('IA_SIN_PERMISO', 'El usuario ha quitado el permiso a la IA', 'Para y pregúntale');
  entra('');
};

async function hacer(e: Encargo) {
  const w = window as any, ia = w.lua?.api;
  let r: unknown;
  if (e.editor && !ia) r = { ok: false, error: { codigo: 'SIN_PROYECTO', mensaje: 'No hay ningún proyecto abierto en Lua', arreglo: 'Usa lua_proyecto con accion abrir o nuevo' } };
  else {
    entra(e.cliente);
    try {
      const f = new Function('api', 'app', `return (async () => { ${e.cuerpo}\n })();`);
      r = { ok: true, valor: await f(ia && conPresencia(ia, mirar), conPresencia(w.luaApp, mirar)) };
    } catch (x: any) { r = { ok: false, error: ia?.errorPlano ? ia.errorPlano(x) : { codigo: 'ERROR', mensaje: String(x?.message ?? x) } }; }
  }
  await api('/api/puerta/respuesta', { id: e.id, r }).catch(() => {});
}

async function escuchar(yo: number) {
  while (yo === vuelta && permiso?.si) {
    try {
      const { encargos, si } = await api<{ encargos: Encargo[]; si: boolean }>('/api/puerta/siguiente');
      encargos.forEach((e) => void hacer(e));
      if (!si) { poner({ ...permiso!, si: false }); return; }
    } catch { await new Promise((f) => setTimeout(f, 1500)); }
  }
}

export async function leerPermiso() { poner(await api<Permiso>('/api/puerta')); void escuchar(++vuelta); }
export async function ponerPermiso(si: boolean) { poner(await api<Permiso>('/api/puerta', { si })); void escuchar(++vuelta); }
export function usePermiso() {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((x) => x + 1); oyentes.add(f); return () => { oyentes.delete(f); }; }, []);
  return permiso;
}
