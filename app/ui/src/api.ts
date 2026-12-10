// Lua · llamadas al servidor local. El token llega en el fragmento de la URL y nunca va a los registros.
const TOKEN = typeof location === 'undefined' ? '' : new URLSearchParams(location.hash.slice(1)).get('t') ?? '';

export function urlMedia(rid: string, tipo: 'maestro' | 'proxy' | 'audio' | 'original' | 'miniatura'): string {
  return `/media/${rid}/${tipo}?t=${encodeURIComponent(TOKEN)}`;
}

/** Foto en 3D: un archivo de la geometría de una foto (servidor/foto3d.py) */
export function urlFoto3d(huella: string, archivo: string, v?: number): string {
  return `/media/foto3d/${huella}/${archivo}?t=${encodeURIComponent(TOKEN)}${v ? `&v=${v}` : ''}`;
}

/** Una pieza de la biblioteca de música, para escucharla antes de ponerla */
export function urlMusica(ruta: string): string {
  return `/media/musica?ruta=${encodeURIComponent(ruta)}&t=${encodeURIComponent(TOKEN)}`;
}
/** Una imagen de la biblioteca, entera o en miniatura (lado de 320) */
export function urlImagen(ruta: string, min = false): string {
  return `/media/imagen?ruta=${encodeURIComponent(ruta)}${min ? '&min=1' : ''}&t=${encodeURIComponent(TOKEN)}`;
}
/** Un sonido del banco, para escucharlo */
export function urlSonido(id: string): string {
  return `/media/sonido?id=${encodeURIComponent(id)}&t=${encodeURIComponent(TOKEN)}`;
}
/** La portada que vino con la pieza */
export function urlPortada(id: string): string {
  return `/media/portada?id=${encodeURIComponent(id)}&t=${encodeURIComponent(TOKEN)}`;
}

/** Los datos del mapa de documental (app\\mapas, Natural Earth) */
export function urlMapa(): string {
  return `/api/mapa/datos?t=${encodeURIComponent(TOKEN)}`;
}
export function urlFuente(nombre: string): string {
  return `/api/fuente/${nombre.split('/').map(encodeURIComponent).join('/')}?t=${encodeURIComponent(TOKEN)}`;
}

export async function api<T = any>(ruta: string, cuerpo?: unknown, metodo?: string): Promise<T> {
  const r = await fetch(ruta, {
    method: metodo ?? (cuerpo === undefined ? 'GET' : 'POST'),
    headers: { 'x-token': TOKEN, ...(cuerpo instanceof Uint8Array ? {} : { 'content-type': 'application/json' }) },
    body: cuerpo === undefined ? undefined : cuerpo instanceof Uint8Array ? (cuerpo as unknown as BodyInit) : JSON.stringify(cuerpo),
  });
  // Un 500 de texto plano o una respuesta que no es JSON no tiran la página con un «Unexpected token I»
  const texto = await r.text();
  let j: any;
  try { j = JSON.parse(texto); } catch { j = undefined; }
  if (!r.ok) throw Object.assign(new Error(j?.error ?? `Error ${r.status}`), r.status === 501 ? { codigo: 'NO_ESTA' } : j?.codigo ? { codigo: j.codigo, componente: j.componente } : {});   // 501, funciones.py
  if (j === undefined) throw new Error('La respuesta del servidor no se entiende');
  return j as T;
}

export function registro(texto: string) {
  console.log(texto);
  api('/api/registro', { texto }).catch(() => {});
}

/** Lo que pide la página al sistema (diálogo de archivos, mostrar en la carpeta). Lo pone pywebview. */
export function puente(): any | null {
  return (window as any).pywebview?.api ?? null;
}

export interface RecursoServidor {
  id: string;
  ruta: string;
  nombre: string;
  medidas: { tipo?: 'video' | 'audio' | 'imagen'; ancho: number; alto: number; fps: number; duracion: number; tiene_audio: boolean; hdr?: boolean; rotacion?: number; gamma?: string; primarias?: string };
  maestro: string | null;
  proxy: string | null;
  audio: string | null;
  musica?: import('./proyecto/modelo').MusicaA;
  maestro_propio: boolean;
}
