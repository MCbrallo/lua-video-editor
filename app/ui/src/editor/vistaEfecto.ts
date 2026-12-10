// Lua · vistas de los efectos y las recetas en la pestaña Efectos. Cada vista es una secuencia pequeña con la
// imagen de muestra como clip, pintada con la misma pintar() que la exportación (editor/efectosVista.ts): mismos
// sombreadores, mismos parámetros, misma pirámide y el mismo desenfoque de movimiento. Con un corte, la parte
// izquierda enseña el original (el mismo plano sin el efecto) y una línea fina marca el borde.
//
// La muestra se dibuja aquí por código, sin fotos: un puerto al atardecer con cielo, sol, mar, casas de colores, una
// barca roja, una caja de naranjas y el muelle de piedra. Tiene altas luces, sombras profundas, tonos cálidos de
// madera y fruta, grises neutros, colores saturados y detalle fino, para que cada efecto se note. Nunca personas.
// Los de encuadre que van sobre un clip más pequeño (marco, marco de pantalla) ponen la muestra encima de otro plano.
import type { ClipVideo, Secuencia, Transform, ValoresParam } from '../motor/tipos';
import { muestraB } from './vistaTrMuestras';
import { pintarSecuencia } from './efectosVista';

/** Los efectos que cambian con el tiempo. Estos se animan a su ritmo en la vista */
export const MUEVEN = new Set(['grano', 'vhs', 'temblor', 'latido', 'mano', 'zona', 'rastro']);

/** Los efectos de detalle fino, que a tamaño de miniatura no se ven aunque estén: con ellos la vista enseña un trozo
 *  ampliado del fotograma, como si se mirara de cerca. Se pintan sobre un fotograma virtual de DETALLE_ALTO píxeles
 *  CSS de alto, así el desenfoque y los cuadros se ven como en un visor grande */
export const DETALLE = new Set(['desenfoque', 'pixelar', 'grano']);
const DETALLE_ALTO = 300;
/** El centro del trozo ampliado, en fracciones de la muestra: la barca, el mar con brillos y el borde del monte */
const DETALLE_CENTRO: [number, number] = [0.6, 0.66];

// ---- la muestra ---------------------------------------------------------------------------------------------------

/** Azar fijo, para que la muestra salga siempre igual */
function azar(semilla: number) {
  let s = semilla >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** Dibuja la muestra a w por h píxeles. Todo va en fracciones del ancho y el alto, y el detalle fino en píxeles */
export function dibujarMuestra(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d')!;
  const X = (u: number) => u * w, Y = (v: number) => v * h;
  const p = Math.max(1, Math.round(h / 120));   // un trazo fino, que sigue siendo fino al crecer
  const r = azar(7);

  // cielo, de azul hondo arriba a melocotón en el horizonte
  const cielo = x.createLinearGradient(0, 0, 0, Y(0.6));
  cielo.addColorStop(0, '#2C5F9E'); cielo.addColorStop(0.45, '#7FAFD9'); cielo.addColorStop(0.8, '#EBC6A2'); cielo.addColorStop(1, '#F6D2A4');
  x.fillStyle = cielo; x.fillRect(0, 0, w, Y(0.6));
  // nubes suaves y neutras
  x.fillStyle = 'rgba(255,255,255,0.55)';
  for (const [u, v, a, b] of [[0.5, 0.14, 0.11, 0.035], [0.58, 0.12, 0.07, 0.03], [0.9, 0.2, 0.09, 0.028]]) { x.beginPath(); x.ellipse(X(u), Y(v), X(a), Y(b), 0, 0, 7); x.fill(); }
  // el sol: un halo amplio y un centro casi blanco, la alta luz de la muestra
  const sx = X(0.76), sy = Y(0.34);
  const halo = x.createRadialGradient(sx, sy, 0, sx, sy, Y(0.34));
  halo.addColorStop(0, 'rgba(255,244,214,0.95)'); halo.addColorStop(0.25, 'rgba(255,226,170,0.55)'); halo.addColorStop(1, 'rgba(255,214,160,0)');
  x.fillStyle = halo; x.fillRect(0, 0, w, Y(0.6));
  x.fillStyle = '#FFFDF5'; x.beginPath(); x.arc(sx, sy, Y(0.065), 0, 7); x.fill();

  // montes lejanos, azul grisáceo
  x.fillStyle = '#7389A6';
  x.beginPath(); x.moveTo(X(0.35), Y(0.6));
  for (const [u, v] of [[0.42, 0.5], [0.52, 0.53], [0.62, 0.47], [0.7, 0.52], [0.84, 0.49], [0.93, 0.54], [1, 0.52], [1, 0.6]]) x.lineTo(X(u), Y(v));
  x.closePath(); x.fill();

  // el mar, con brillos finos y el reflejo del sol
  const mar = x.createLinearGradient(0, Y(0.6), 0, Y(0.82));
  mar.addColorStop(0, '#3F7F98'); mar.addColorStop(1, '#14435B');
  x.fillStyle = mar; x.fillRect(0, Y(0.6), w, Y(0.22));
  for (let k = 0; k < 120; k++) {
    const v = 0.61 + r() * 0.2, u = r(), largo = X(0.02 + r() * 0.05);
    const cerca = Math.abs(u - 0.76) < 0.07;
    x.fillStyle = cerca ? 'rgba(255,240,200,0.95)' : 'rgba(170,215,230,0.45)';
    x.fillRect(X(u) - largo / 2, Y(v), cerca ? largo * 1.4 : largo, p);
  }

  // la barca roja con su franja blanca y el mástil
  x.fillStyle = '#C42F25';
  x.beginPath(); x.moveTo(X(0.5), Y(0.66)); x.lineTo(X(0.67), Y(0.66)); x.lineTo(X(0.64), Y(0.73)); x.lineTo(X(0.53), Y(0.73)); x.closePath(); x.fill();
  x.fillStyle = '#F4F1EA'; x.fillRect(X(0.505), Y(0.665), X(0.16), Math.max(p, Y(0.012)));
  x.fillStyle = '#2A2F35'; x.fillRect(X(0.585), Y(0.5), p, Y(0.16));
  x.fillStyle = '#F2C230'; x.beginPath(); x.arc(X(0.88), Y(0.72), Y(0.022), 0, 7); x.fill();

  // las casas del muelle, cada una con su color, su sombra lateral, el tejado y ventanas con marco blanco
  const casas: [number, number, number, string, string][] = [
    [0, 0.11, 0.3, '#F1EDE4', '#D3CEC4'], [0.11, 0.21, 0.24, '#DE9F78', '#BF8160'], [0.21, 0.3, 0.33, '#98BAD4', '#7C9EB8'], [0.3, 0.39, 0.27, '#E0AE36', '#C08F22'],
  ];
  for (const [a, b, alto, color, sombra] of casas) {
    x.fillStyle = color; x.fillRect(X(a), Y(alto), X(b - a), Y(0.8 - alto));
    x.fillStyle = sombra; x.fillRect(X(b) - X(0.012), Y(alto), X(0.012), Y(0.8 - alto));
    x.fillStyle = '#A9472F'; x.fillRect(X(a) - p, Y(alto) - Y(0.035), X(b - a) + 2 * p, Y(0.035));
    for (const fy of [alto + 0.08, alto + 0.24, alto + 0.4]) {
      if (fy > 0.7) continue;
      for (const fu of [0.25, 0.62]) {
        const vx = X(a + (b - a) * fu), vw = X((b - a) * 0.22), vh = Y(0.09);
        x.fillStyle = '#FFFFFF'; x.fillRect(vx - p, Y(fy) - p, vw + 2 * p, vh + 2 * p);
        x.fillStyle = '#1A1F25'; x.fillRect(vx, Y(fy), vw, vh);
      }
    }
  }
  // un balcón de barrotes finos en la casa azul
  x.fillStyle = '#2A2F35';
  x.fillRect(X(0.212), Y(0.55), X(0.075), p);
  for (let u = 0.214; u < 0.285; u += 0.01) x.fillRect(X(u), Y(0.55), p, Y(0.04));

  // el muelle de piedra, con su sombra honda bajo el borde y las juntas de los sillares
  x.fillStyle = '#0F1216'; x.fillRect(0, Y(0.8), w, Y(0.035));
  const piedra = x.createLinearGradient(0, Y(0.835), 0, h);
  piedra.addColorStop(0, '#9A9C9E'); piedra.addColorStop(1, '#6F7275');
  x.fillStyle = piedra; x.fillRect(0, Y(0.835), w, h - Y(0.835));
  x.fillStyle = 'rgba(40,44,48,0.55)';
  for (const v of [0.9, 0.96]) x.fillRect(0, Y(v), w, p);
  for (let k = 0; k < 14; k++) { const u = (k + (k % 2 ? 0.5 : 0)) / 7 % 1; x.fillRect(X(u), Y(k < 7 ? 0.835 : 0.9), p, Y(0.06)); }

  // la caja de madera con naranjas, el tono cálido de piel
  x.fillStyle = '#8E5E38'; x.fillRect(X(0.66), Y(0.8), X(0.22), Y(0.15));
  x.fillStyle = '#6E4526'; for (const v of [0.85, 0.9]) x.fillRect(X(0.66), Y(v), X(0.22), p);
  x.fillStyle = '#B07C50'; x.fillRect(X(0.66), Y(0.8), X(0.22), p);
  for (let k = 0; k < 6; k++) {
    const ox = X(0.68 + k * 0.034), oy = Y(0.79 - (k % 2) * 0.02), rad = Y(0.034);
    const g = x.createRadialGradient(ox - rad * 0.35, oy - rad * 0.35, rad * 0.1, ox, oy, rad);
    g.addColorStop(0, '#FFC06A'); g.addColorStop(0.6, '#F0891E'); g.addColorStop(1, '#B85A0C');
    x.fillStyle = g; x.beginPath(); x.arc(ox, oy, rad, 0, 7); x.fill();
  }
  return c;
}

// ---- cómo se enseña cada efecto -------------------------------------------------------------------------------------

interface Vista {
  /** la muestra más pequeña, encima de otro plano (marco, marco de pantalla), y bajada un poco */
  pip?: number; dy?: number;
  /** parámetros de la vista (dónde está la zona del foco o de la lupa: la barca) */
  p?: ValoresParam;
  /** una transformación que se mueve, para enseñar el desenfoque de movimiento */
  transform?: Transform;
  /** fotogramas de un ciclo y el fotograma de la vista quieta */
  ciclo?: number; quieto?: number;
  /** lo que se compara al pasar el ratón, si no es el plano sin nada */
  original?: [string, number][];
  /** dos clips, uno en cada mitad */
  dos?: boolean;
}
const k1 = (v: number) => [[0, v]] as [number, number][];
const BARCA = { x: k1(0.585), y: k1(0.69) };
const VISTAS: Record<string, Vista> = {
  marco: { pip: 0.64 },
  dispositivo: { pip: 0.58, dy: 0.05 },
  lupa: { p: { ...BARCA, tamano: k1(0.22), aumento: k1(2.2) } },
  foco: { p: { ...BARCA, ancho: k1(0.34), alto: k1(0.3), fundido: k1(0) } },
  fondo: { p: { ...BARCA, ancho: k1(0.36), alto: k1(0.4) } },
  zona: { p: { ...BARCA, aumento: k1(2.4), empieza: k1(0.4), dura: k1(0.9), vuelta: k1(1) }, ciclo: 100, quieto: 50 },
  rastro: { transform: { escala: k1(1.4), x: [[0, 0.65], [12, 0.35, 'ease_in_out'], [24, 0.65, 'ease_in_out']] }, ciclo: 24, quieto: 6, original: [['rastro', 0]] },
  dividida: { dos: true },
};

const FPS = 30;

/** La secuencia de la vista de una lista de efectos en el fotograma f */
function secuencia(lista: [string, number][], W: number, H: number): Secuencia {
  const v = lista.length === 1 ? VISTAS[lista[0][0]] ?? {} : {};
  const efectos = lista.map(([tipo, intensidad]) => ({ tipo, intensidad, ...(v.p ? { p: v.p } : {}) }));
  const largo = v.ciclo ?? 100000;
  const clip = (id: string, recurso: string, z: number, extra: Partial<ClipVideo>): ClipVideo => ({ id, recurso, en: 0, dur: largo, desde: 0, z, ...extra });
  const video: ClipVideo[] = [];
  if (v.pip) {
    video.push(clip('f', 'b', 0, { efectos: [{ tipo: 'desenfoque', intensidad: 0.5 }, { tipo: 'apagado', intensidad: 0.35 }] }));
    video.push(clip('m', 'm', 1, { efectos, transform: { escala: k1(v.pip), y: k1(0.5 + (v.dy ?? 0)) } }));
  } else if (v.dos) {
    const lado = (n: number) => lista.length && lista[0][1] > 0 ? efectos.map((e) => ({ ...e, p: { lugar: k1(n) } })) : [];
    video.push(clip('m', 'm', 0, { efectos: lado(0) }), clip('b', 'b', 1, { efectos: lado(1) }));
    if (!lista.length || !(lista[0][1] > 0)) video.pop();
  } else video.push(clip('m', 'm', 0, { efectos, ...(v.transform ? { transform: v.transform } : {}) }));
  return { ancho: W, alto: H, fps: FPS, duracion_f: largo, video, textos: [], audio: [] };
}

/** El fotograma de la vista a los `tiempo` segundos (0, la vista quieta) */
function fotograma(lista: [string, number][], tiempo: number) {
  const v = lista.length === 1 ? VISTAS[lista[0][0]] : undefined;
  if (!tiempo) return v?.quieto ?? 0;
  const f = Math.round(tiempo * FPS);
  return v?.ciclo ? f % v.ciclo : f;
}

let fuentes: { k: string; f: Record<string, HTMLCanvasElement> } | null = null;
function fuentesDe(W: number, H: number) {
  const k = `${W}x${H}`;
  if (fuentes?.k !== k) fuentes = { k, f: { m: dibujarMuestra(W, H), b: muestraB(W, H) } };
  return fuentes.f;
}

// lo que tiene cada vista: si se está pintando (y lo último que se pidió) y lo ya pintado para la cortinilla
const estado = new WeakMap<HTMLCanvasElement, { ocupado: boolean; siguiente?: () => void; efecto?: { clave: string; img: HTMLCanvasElement }; original?: { clave: string; img: HTMLCanvasElement } }>();
const lienzoDe = (w: number, h: number, viejo?: HTMLCanvasElement) => { const c = viejo ?? document.createElement('canvas'); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } return c; };

/** Pinta la muestra con la lista de efectos (id e intensidad, en orden) en el lienzo de destino, a su tamaño en
 *  píxeles, a los `tiempo` segundos. `corte` de 0 a 1: lo que queda a su izquierda se ve sin efecto, con una línea fina
 *  en el borde. Si la vista se está pintando, se pinta lo último que se pidió al acabar */
export function pintarEfecto(lista: [string, number][], tiempo: number, destino: HTMLCanvasElement, corte = 0): void {
  const w = destino.width, h = destino.height;
  if (!w || !h) return;
  let st = estado.get(destino);
  if (!st) { st = { ocupado: false }; estado.set(destino, st); }
  const pedir = async () => {
    st!.ocupado = true;
    // con un efecto de detalle, el fotograma virtual es más grande que la vista y se copia solo un trozo
    const z = esDetalle(lista) ? Math.max(1, DETALLE_ALTO / Math.max(1, destino.clientHeight || h)) : 1;
    const W = Math.round(w * z), H = Math.round(h * z);
    const trozo: [number, number] = [Math.round(Math.min(W - w, Math.max(0, DETALLE_CENTRO[0] * W - w / 2))), Math.round(Math.min(H - h, Math.max(0, DETALLE_CENTRO[1] * H - h / 2)))];
    const f = fotograma(lista, tiempo), src = fuentesDe(W, H);
    // el efecto: si no cambia (los quietos con la cortinilla en marcha) se reutiliza lo ya pintado
    const clave = `${JSON.stringify(lista)}|${f}|${W}x${H}`;
    if (st!.efecto?.clave !== clave) {
      const img = lienzoDe(w, h, st!.efecto?.img);
      await pintarSecuencia(secuencia(lista, W, H), f, src, img, trozo);
      st!.efecto = { clave, img };
    }
    let orig: HTMLCanvasElement | null = null;
    if (corte > 0.001) {
      const v = lista.length === 1 ? VISTAS[lista[0][0]] : undefined, ol = v?.original ?? (v?.pip ? lista.map(([t]) => [t, 0] as [string, number]) : []);
      const co = `${JSON.stringify(ol)}|${v?.ciclo ? f : 0}|${W}x${H}|${JSON.stringify(lista.map((x) => x[0]))}`;
      if (st!.original?.clave !== co) {
        const img = lienzoDe(w, h, st!.original?.img);
        await pintarSecuencia(secuencia(ol.length ? ol : [], W, H), v?.ciclo ? f : 0, src, img, trozo);
        st!.original = { clave: co, img };
      }
      orig = st!.original.img;
    }
    const x = destino.getContext('2d');
    if (x) {
      x.clearRect(0, 0, w, h); x.drawImage(st!.efecto.img, 0, 0);
      if (orig) cortinilla(x, orig, w, h, corte);
    }
    st!.ocupado = false;
    const sig = st!.siguiente; st!.siguiente = undefined; sig?.();
  };
  if (st.ocupado) st.siguiente = () => void pedir(); else void pedir();
}

/** Pone el original a la izquierda del corte y la línea fina en el borde */
function cortinilla(x: CanvasRenderingContext2D, original: HTMLCanvasElement, w: number, h: number, corte: number) {
  const cx = Math.round(corte * w);
  x.drawImage(original, 0, 0, cx, h, 0, 0, cx, h);
  // la línea: blanca, con un filo oscuro a cada lado para que se vea sobre cielo claro y sobre sombra
  const d = Math.max(1, Math.round(window.devicePixelRatio || 1));   // un píxel CSS
  x.fillStyle = 'rgba(15,20,24,0.3)'; x.fillRect(cx - d * 1.5, 0, d * 3, h);
  x.fillStyle = '#FFFFFF'; x.fillRect(cx - d / 2, 0, d, h);
}

/** Si la vista de esta lista se enseña ampliada: solo un efecto suelto de detalle fino */
export function esDetalle(lista: [string, number][]): boolean {
  return lista.length === 1 && DETALLE.has(lista[0][0]);
}

/** Dónde está la cortinilla a los s segundos de pasar el ratón: sale del borde izquierdo (todo con efecto, como la vista
 *  quieta), cruza despacio casi hasta la derecha (casi todo original) y vuelve. Un ciclo cada 4 s, con calma en los extremos.
 *  Nunca toca los bordes, para que la línea se vea siempre */
export function barrido(s: number): number {
  return 0.04 + 0.92 * (0.5 - 0.5 * Math.cos((s / 4) * Math.PI * 2));
}
