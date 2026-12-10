// Lua · preferencias de edición («Preferencias de edición»). Se guardan en este equipo y cambian al
// momento en el editor abierto. Cada una hace algo de verdad:
//   pasoAvance      fotogramas que salta Mayús+flecha (por defecto 10)
//   durImagen       segundos que dura una imagen al ponerla (por defecto 3)
//   oirArrastre     se oye un trocito de la mezcla al arrastrar el cabezal o ir fotograma a fotograma
//   formatoTiempo   cómo se escribe el tiempo del cabezal: código de tiempo, segundos o fotogramas
//   avisoExportar   suena un aviso y sale una notificación al acabar de exportar
import { useEffect, useState } from 'react';

export type FormatoTiempo = 'codigo' | 'segundos' | 'fotogramas';
export interface PrefEdicion { pasoAvance: number; durImagen: number; oirArrastre: boolean; formatoTiempo: FormatoTiempo; avisoExportar: boolean }

const CLAVE = 'montaxe.edicion';
export const PREF_DEFECTO: PrefEdicion = { pasoAvance: 10, durImagen: 3, oirArrastre: false, formatoTiempo: 'codigo', avisoExportar: true };

let actual: PrefEdicion | null = null;
const oyentes = new Set<(p: PrefEdicion) => void>();

/** Las preferencias de ahora. Lo que falte o esté roto vale lo de por defecto (un equipo nuevo, una versión vieja) */
export function pref(): PrefEdicion {
  if (actual) return actual;
  let x: Partial<PrefEdicion> = {};
  try { x = JSON.parse(localStorage.getItem(CLAVE) ?? '{}') ?? {}; } catch { /* sin almacenamiento o roto */ }
  const p = { ...PREF_DEFECTO, ...x };
  if (!(p.pasoAvance >= 1 && p.pasoAvance <= 120)) p.pasoAvance = PREF_DEFECTO.pasoAvance;
  if (!(p.durImagen >= 0.5 && p.durImagen <= 60)) p.durImagen = PREF_DEFECTO.durImagen;
  if (!['codigo', 'segundos', 'fotogramas'].includes(p.formatoTiempo)) p.formatoTiempo = 'codigo';
  actual = p;
  return p;
}

export function ponerPref(c: Partial<PrefEdicion>): PrefEdicion {
  actual = { ...pref(), ...c };
  try { localStorage.setItem(CLAVE, JSON.stringify(actual)); } catch { /* sin almacenamiento */ }
  oyentes.forEach((f) => f(actual!));
  return actual;
}

/** Repinta el componente cuando cambia una preferencia */
export function usePref(): PrefEdicion {
  const [p, setP] = useState(pref);
  useEffect(() => { oyentes.add(setP); return () => { oyentes.delete(setP); }; }, []);
  return p;
}
