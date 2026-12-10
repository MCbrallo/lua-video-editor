// Lua · foto en 3D. Una foto con su geometría (servidor/foto3d.py, con MoGe-2) se pinta como una escena: la
// cámara se mueve dentro y lo cercano se desplaza más que lo lejano, como en un travelling de verdad. Lo que la foto no
// tenía detrás de lo cercano sale de una capa de fondo rellenada. Este módulo dice dónde está la cámara en cada
// instante según el movimiento elegido, y carga las imágenes de la geometría.
import type { Camara3D } from './pintor';
import { bezier } from './curvas';

/** Lo que lleva un clip de imagen con la foto en 3D, ya compilado */
export interface Foto3D {
  /** las direcciones de la geometría: la cercanía, el fondo rellenado y su cercanía */
  urls: { prof: string; fondo: string; fondoProf: string };
  /** el movimiento de la cámara */
  mov: Movimiento3D;
  /** cuánto se mueve, de 0 a 1 (0,5 es lo normal) */
  cantidad: number;
  /** dónde está el foco: en el sujeto, cerca o lejos, o un cambio de foco de cerca a lejos */
  foco: 'sujeto' | 'cerca' | 'lejos' | 'cambio';
  /** cuánto se desenfoca lo que no está a foco, de 0 a 1 */
  desenfoque: number;
  /** la cercanía del sujeto (info.json): lo que queda quieto en la órbita y en el vértigo */
  sujeto: number;
  /** de 0 a 1: la curva del movimiento, de constante (0) a suave al empezar y al acabar (1) */
  suave?: number;
}
export type Movimiento3D = 'acercar' | 'alejar' | 'izquierda' | 'derecha' | 'subir' | 'bajar' | 'orbita' | 'vertigo' | 'quieta';

export const MOVIMIENTOS_3D: [Movimiento3D, string, string][] = [
  ['acercar', 'Acercarse', 'La cámara avanza hacia la escena. Lo cercano crece más deprisa que lo lejano'],
  ['alejar', 'Alejarse', 'La cámara retrocede y la escena se abre'],
  ['derecha', 'Travelling a la derecha', 'La cámara se desliza de lado. Lo cercano pasa más deprisa que el fondo'],
  ['izquierda', 'Travelling a la izquierda', 'Igual, hacia el otro lado'],
  ['subir', 'Subir', 'La cámara sube como en una grúa'],
  ['bajar', 'Bajar', 'La cámara baja'],
  ['orbita', 'Órbita', 'La cámara gira alrededor del sujeto, que se queda en su sitio mientras el fondo y lo de delante se mueven'],
  ['vertigo', 'Vértigo', 'La cámara avanza y el objetivo se abre a la vez: el sujeto no cambia de tamaño y el fondo se estira (efecto vértigo)'],
  ['quieta', 'Quieta', 'Sin movimiento, para usar solo el foco o el cambio de foco'],
];

/** La cámara en el instante rel (fotogramas desde que empieza el clip) de un clip de dur fotogramas */
export function camara3D(f: Foto3D, rel: number, dur: number): Camara3D {
  const t = Math.max(0, Math.min(1, rel / Math.max(1, dur - 1)));
  const s = f.suave ?? 0.6;
  // una curva que va de constante (s 0) a la suave de entrada y salida (s 1)
  const u = (1 - s) * t + s * bezier(0.45, 0, 0.55, 1, t);
  const a = Math.max(0, Math.min(1, f.cantidad));
  const cam: Camara3D = { tx: 0, ty: 0, dz: 0, zoom: 1, pivote: f.sujeto, foco: f.sujeto, desenfoque: f.desenfoque };
  const lado = 0.09 * a, avance = 0.45 * a;
  switch (f.mov) {
    case 'acercar': cam.dz = avance * u; cam.pivote = 0; break;
    case 'alejar': cam.dz = avance * (1 - u); cam.pivote = 0; break;
    case 'derecha': cam.tx = -lado * (u - 0.5) * 2; cam.pivote = 0; break;
    case 'izquierda': cam.tx = lado * (u - 0.5) * 2; cam.pivote = 0; break;
    case 'subir': cam.ty = lado * 0.7 * (u - 0.5) * 2; cam.pivote = 0; break;
    case 'bajar': cam.ty = -lado * 0.7 * (u - 0.5) * 2; cam.pivote = 0; break;
    case 'orbita': cam.tx = -lado * 1.3 * (u - 0.5) * 2; cam.dz = avance * 0.15 * Math.sin(Math.PI * u); break;
    case 'vertigo':
      // el sujeto conserva su tamaño: zoom / (1 − dz·sujeto) = 1
      cam.dz = avance * 1.4 * u; cam.zoom = Math.max(0.3, 1 - cam.dz * f.sujeto); cam.pivote = 0; break;
    case 'quieta': break;
  }
  // un poco de margen para que el borde de la foto no se vea al moverse: más cuanto más se mueve
  const margen = 1 + (f.mov === 'quieta' ? 0 : 0.025 + 0.6 * lado + 0.08 * avance);
  cam.zoom *= margen;
  if (f.foco === 'cerca') cam.foco = Math.min(1, f.sujeto + 0.35);
  else if (f.foco === 'lejos') cam.foco = Math.max(0, f.sujeto - 0.45);
  else if (f.foco === 'cambio') cam.foco = Math.min(1, f.sujeto + 0.35) * (1 - u) + Math.max(0, f.sujeto - 0.45) * u;
  return cam;
}

// las imágenes de la geometría: datos, no fotos, así que sin gestión de color ni premultiplicar
const cargadas = new Map<string, Promise<ImageBitmap | null>>();
function datos(url: string, comoDato: boolean) {
  let p = cargadas.get(url);
  if (!p) {
    p = fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((b) => createImageBitmap(b, comoDato ? { colorSpaceConversion: 'none', premultiplyAlpha: 'none' } : {})).catch(() => null);
    cargadas.set(url, p);
  }
  return p;
}
export async function texturas3D(f: Foto3D) {
  const [prof, fondo, fondoProf] = await Promise.all([datos(f.urls.prof, true), datos(f.urls.fondo, false), datos(f.urls.fondoProf, true)]);
  return prof && fondo && fondoProf ? { prof, fondo, fondoProf } : null;
}
