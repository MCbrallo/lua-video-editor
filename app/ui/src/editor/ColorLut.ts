// Lua · color: lo que el panel de color pide al servidor. Los LUT .cube del disco (la lista de
// Biblioteca\Looks y el texto de cada uno, que lee el motor), el diálogo para elegir uno del banco del usuario, los
// preajustes guardados y el color copiado para pegarlo en otros clips.
import { api, puente } from '../api';
import { lectorLuts, type Correccion } from '../motor/colorClip';

// el motor lee los .cube por aquí, también al exportar
lectorLuts((ruta) => api<{ texto: string }>(`/api/color/lut?ruta=${encodeURIComponent(ruta)}`).then((r) => r.texto));

export interface LutDisco { nombre: string; ruta: string }
let lista: Promise<{ carpeta: string; luts: LutDisco[] }> | null = null;
/** Los .cube de Biblioteca\Looks. Se vuelve a mirar con refrescar (al abrir la lista) */
export function lutsDisco(refrescar = false) {
  if (!lista || refrescar) lista = api<{ carpeta: string; luts: LutDisco[] }>('/api/color/luts').catch(() => ({ carpeta: '', luts: [] }));
  return lista;
}

/** El nombre de un .cube por su ruta, sin carpeta ni extensión */
export const nombreLut = (ruta: string) => ruta.split(/[\\/]/).pop()!.replace(/\.cube$/i, '');

/** Abre el diálogo de archivos del sistema en Looks (o donde diga el usuario) y devuelve la ruta del .cube, o null.
 *  Fuera de la ventana de Lua (la maqueta) no hay diálogo */
export async function elegirCube(): Promise<string | null> {
  const b = puente(); if (!b) return null;
  const { carpeta } = await lutsDisco();
  const r: string = await b.elegir_uno(carpeta);
  return r || null;
}
export const hayDialogo = () => !!puente();

// ---- Preajustes ----------------------------------------------------------------------------------------------------
export interface Preajuste { nombre: string; correccion: Correccion }
let preajustes: Preajuste[] | null = null;
const avisados = new Set<() => void>();
export async function verPreajustes(): Promise<Preajuste[]> {
  if (!preajustes) preajustes = (await api<{ preajustes: Preajuste[] }>('/api/color/preajustes').catch(() => ({ preajustes: [] }))).preajustes;
  return preajustes;
}
export const preajustesYa = () => preajustes ?? [];
export function alCambiarPreajustes(f: () => void) { avisados.add(f); return () => { avisados.delete(f); }; }
async function guardar(l: Preajuste[]) {
  preajustes = l;
  avisados.forEach((f) => f());
  await api('/api/color/preajustes', { preajustes: l });
}
/** Guarda (o sustituye, si ya hay uno con ese nombre) un preajuste */
export async function guardarPreajuste(nombre: string, c: Correccion) {
  const l = (await verPreajustes()).filter((x) => x.nombre.toLowerCase() !== nombre.toLowerCase());
  await guardar([...l, { nombre, correccion: structuredClone(c) }].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')));
}
export async function borrarPreajuste(nombre: string) {
  await guardar((await verPreajustes()).filter((x) => x.nombre !== nombre));
}

// ---- Copiar y pegar el color ---------------------------------------------------------------------------------------
let copiado: Correccion | null = null;
export const colorCopiado = () => copiado;
export function copiarColor(c: Correccion | undefined) { copiado = c ? structuredClone(c) : null; }
