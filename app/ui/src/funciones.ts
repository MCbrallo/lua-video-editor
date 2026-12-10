// Lua · qué funciones hay en este PC (servidor/funciones.py). Se lee una vez al abrir, antes del editor. Lo que no hay no sale: un botón
// que solo sabe dar un error es peor que no tenerlo.
import { api } from './api';

export type Funcion = 'transcribir' | 'mejorar_voz' | 'separar_voz' | 'quitar_fondo' | 'seguir' | 'estabilizar' | 'igualar_color' | 'caras' | 'camara_lenta'
  | 'ampliar' | 'foto3d' | 'analizar_musica' | 'describir_musica' | 'buscar_imagenes' | 'youtube';
let F: Partial<Record<Funcion, boolean>> = {};
let pedidas: Promise<void> | null = null;
export const cargarFunciones = () => (pedidas ??= api<typeof F>('/api/funciones').then((r) => { F = r; }, () => { pedidas = null; }));
export const hay = (f: Funcion) => !!F[f];
