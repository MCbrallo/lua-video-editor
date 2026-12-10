// Lua · el pintor de las vistas de las pestañas Transiciones y Efectos. Las vistas no imitan al motor: llaman a la
// misma pintar() con una secuencia pequeña hecha de planos de muestra dibujados por código (nunca personas), así
// los sombreadores, los parámetros, la pirámide y el desenfoque de movimiento son los mismos que en la exportación.
// Un Pintor por tamaño (como mucho cuatro vivos, cada uno con su contexto WebGL2) y una cola por pintor, porque
// pintar() espera las muestras antes de pintar y dos vistas no pueden pisarse el lienzo.
import { VideoSample } from 'mediabunny';
import { Pintor } from '../motor/pintor';
import { pintar, type Proveedor } from '../motor/pintar';
import type { Secuencia } from '../motor/tipos';
import type { Textos } from '../motor/texto';

interface Vivo { p: Pintor; c: HTMLCanvasElement; cola: Promise<unknown> }
const pintores = new Map<string, Vivo>();
const MAX = 4;

function pintorDe(w: number, h: number): Vivo | null {
  const k = `${w}x${h}`;
  const hay = pintores.get(k);
  if (hay && !hay.p.gl.isContextLost()) { pintores.delete(k); pintores.set(k, hay); return hay; }
  if (hay) pintores.delete(k);
  try {
    const c = document.createElement('canvas');
    const v: Vivo = { p: new Pintor(c, w, h), c, cola: Promise.resolve() };
    pintores.set(k, v);
    while (pintores.size > MAX) {
      const [kv, viejo] = pintores.entries().next().value as [string, Vivo];
      // se suelta su contexto ya, para no llegar al tope de contextos del navegador
      viejo.p.gl.getExtension('WEBGL_lose_context')?.loseContext();
      pintores.delete(kv);
    }
    return v;
  } catch { return null; }
}

/** Las muestras como proveedor de fotogramas: cada clip lee el lienzo de su `recurso` */
function proveedor(fuentes: Record<string, HTMLCanvasElement>): Proveedor {
  return {
    cierra: true,
    muestra: async (clip) => { const f = fuentes[clip.recurso]; return f ? new VideoSample(new VideoFrame(f, { timestamp: 0 })) : null; },
  };
}

const sinTextos = {} as Textos;

/** Pinta el fotograma f de la secuencia y lo copia al lienzo de destino. Con `trozo` copia solo esa parte del
 *  fotograma (x, y en píxeles del fotograma), para las vistas que enseñan un detalle ampliado. Devuelve false si no hay
 *  WebGL2. Se resuelve cuando ya está en el destino */
export function pintarSecuencia(sec: Secuencia, f: number, fuentes: Record<string, HTMLCanvasElement>, destino: HTMLCanvasElement, trozo?: [number, number], textos?: Textos): Promise<boolean> {
  const v = pintorDe(sec.ancho, sec.alto);
  if (!v) return Promise.resolve(false);
  const hecho = v.cola.then(async () => {
    // las vistas de la pestaña Texto traen sus rótulos (editor/PlantillasTexto.tsx)
    await pintar(sec, f, proveedor(fuentes), v.p, textos ?? sinTextos);
    const x = destino.getContext('2d'); if (!x) return false;
    const [sx, sy] = trozo ?? [0, 0];
    x.clearRect(0, 0, destino.width, destino.height);
    x.drawImage(v.c, sx, sy, destino.width, destino.height, 0, 0, destino.width, destino.height);
    return true;
  }).catch((e) => { console.warn('vista', e); return false; });
  v.cola = hecho;
  return hecho;
}
