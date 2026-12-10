// Lua · funciones con modelos, la parte del motor. Lo que hacen los modelos se prepara en el servidor
// (servidor/modelos_srv.py) y llega como otro medio: una variante del tramo del clip (sin parpadeo, sin ruido,
// estabilizada o con los fotogramas intermedios de RIFE) y una máscara de persona en vídeo gris. compilar() cambia el
// medio del clip por su variante y le pone la máscara, y pintar() la usa (motor/modelosMascara.ts). Lo demás
// (seguimiento e igualar el color) escribe claves y valores normales en el proyecto, que se pintan como siempre.
// Una variante empieza en `a` (segundos de la fuente) y dura b − a, con los mismos segundos que el original. La cámara
// lenta suave tiene k veces más fotogramas en esos mismos segundos, así el clip lento elige los intermedios solo.
import type { VideoSample } from 'mediabunny';
import type { ClipVideo, Secuencia, Clave } from './tipos';
import { tiempoFuente, type Proveedor } from './pintar';
import { valor } from './curvas';
import { EFECTO } from './efectos';
import type { Clip, Proyecto, RecursoP, SecuenciaP } from '../proyecto/modelo';

/** Lo que ya está preparado en la caché: la clave, el tramo de la fuente que cubre y su cadencia */
export interface Preparado { clave: string; a: number; b: number; fps?: number; base?: string | null;
  /** lo que se pidió, para pedirlo igual si la caché se poda (los mismos ajustes dan la misma clave) */
  params?: Record<string, unknown> }

/** Arreglos que se preparan juntos en una variante, en este orden */
export interface Arreglos {
  /** fotogramas que mira deflicker a cada lado (5 suave, 11 fuerte) */
  parpadeo?: number;
  /** 1 poco, 2 medio, 3 mucho. `fino` usa nlmeans, más lento */
  ruido?: { nivel: number; fino?: boolean };
  /** suavidad en fotogramas a cada lado; recorte: ampliar lo justo, bordes negros o rellenar con el borde */
  estabilizar?: { suavidad: number; recorte: 'ampliar' | 'negro' | 'bordes' };
  /** cámara lenta suave: fotogramas por cada uno del original (2 a 8) */
  lenta?: number;
}

export interface ModelosClip {
  arreglos?: Arreglos;
  variante?: Preparado & { arreglos: Arreglos };
  /** quitar el fondo: la máscara de persona y cómo se usa. borde de 0 (suave, como sale) a 1 (duro) */
  fondo?: { calidad: 'rapida' | 'fina'; activo: boolean; invertir?: boolean; borde?: number; hecho?: Preparado;
    /** Cuánto se funden los bordes del vídeo que se ven dentro del lienzo, en fracción del lado corto (0,06) */
    bordes?: number };
  /** la zona seguida: puntos [t, cx, cy, w, h, seguro] en segundos de la fuente y fracción de la imagen como se ve */
  seguimiento?: { a: number; b: number; t0: number; caja: [number, number, number, number]; puntos: number[][]; rastreador?: string };
}

/** Lo que el motor lleva de más en un clip con máscara */
export interface MascaraClip { recurso: string; desfase: number; invertir: boolean; borde: number; bordes?: number }
export type ClipConModelos = ClipVideo & { mascara?: MascaraClip };

// ---- Lo que hay en la caché --------------------------------------------------------------------------------------

/** Las variantes y máscaras que el servidor tiene ya hechas («rid~m.clave»). Lo llena useModelosListos */
export const listos = new Set<string>();
export const idPreparado = (rid: string, p: Preparado) => `${rid}~${p.clave}`;
const mismo = (x: unknown, y: unknown) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null);

/** Lo que el clip pide de la fuente, en segundos: del primer fotograma al último */
export function tramoFuente(c: Clip, fps: number): [number, number] {
  const d = c.desde ? c.desde[0] / c.desde[1] : 0, v = c.congelado ? 0 : c.velocidad ?? 1;
  return [d, d + Math.max(1, c.dur) / fps * v];
}
/** El tramo que se prepara: lo que usa el clip y un segundo a cada lado, para poder recortar un poco sin repetir */
export function tramoPreparar(c: Clip, r: RecursoP, fps: number): [number, number] {
  const [a, b] = tramoFuente(c, fps);
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  // smash: un congelado es un solo fotograma. Basta con preparar ese y un par más, no dos segundos de vídeo
  // (con BiRefNet en el procesador, de 15 min a 30 s)
  // El servidor pide al menos 0,1 s: tres fotogramas a 30 f/s
  if (c.congelado) { const ini = Math.max(0, a - 0.01); return [r3(ini), r3(Math.min(r.medidas.duracion, ini + 0.11))]; }
  return [r3(Math.max(0, a - 1)), r3(Math.min(r.medidas.duracion, b + 1))];
}
const cubre = (p: Preparado, c: Clip, fps: number) => { const [a, b] = tramoFuente(c, fps); return a >= p.a - 1e-3 && b <= p.b + 1 / fps + 1e-3; };

/** La variante que usa el clip ahora mismo (está en la caché y cubre su tramo), o null */
export function varianteActiva(c: Clip, fps: number): (Preparado & { arreglos: Arreglos }) | null {
  const v = c.modelos?.variante;
  return v && c.recurso && listos.has(idPreparado(c.recurso, v)) && cubre(v, c, fps) ? v : null;
}
/** Si la máscara hecha vale para el clip tal como está (sobre la misma variante) */
export function mascaraActiva(c: Clip, fps: number): Preparado | null {
  const h = c.modelos?.fondo?.hecho;
  if (!h || !c.recurso || !listos.has(idPreparado(c.recurso, h)) || !cubre(h, c, fps)) return null;
  return mismo(h.base ?? null, varianteActiva(c, fps)?.clave ?? null) ? h : null;
}
/** Los arreglos pedidos no son los preparados */
export const arreglosCambiados = (c: Clip) => !!c.modelos?.arreglos && !mismo(limpios(c.modelos.arreglos), limpios(c.modelos.variante?.arreglos));
/** Sin lo que está a cero, para comparar y para pedirlo */
export function limpios(x?: Arreglos): Arreglos {
  const o: Arreglos = {};
  if (!x) return o;
  if (x.parpadeo) o.parpadeo = x.parpadeo;
  if (x.ruido?.nivel) o.ruido = { nivel: x.ruido.nivel, ...(x.ruido.fino ? { fino: true } : {}) };
  if (x.estabilizar) o.estabilizar = x.estabilizar;
  if (x.lenta && x.lenta > 1) o.lenta = x.lenta;
  return o;
}

/** compilar(): el clip con su variante y su máscara si están listas. Sin ellas, como siempre (el original) */
export function conModelos(v: ClipVideo, c: Clip | undefined, fps: number): ClipVideo {
  if (!c?.modelos || !c.recurso) return v;
  const va = varianteActiva(c, fps), ma = c.modelos.fondo?.activo ? mascaraActiva(c, fps) : null;
  const o: ClipConModelos = { ...v };
  if (va) {
    o.recurso = idPreparado(c.recurso, va); o.desde = v.desde - va.a;
    o.fuenteMax = Math.max(0, Math.min(v.fuenteMax ?? Infinity, va.b - va.a - 1 / fps));
  }
  if (ma) o.mascara = { recurso: idPreparado(c.recurso, ma), desfase: va ? 0 : ma.a, invertir: !!c.modelos.fondo?.invertir, borde: c.modelos.fondo?.borde ?? 0.3, bordes: c.modelos.fondo?.bordes ?? 0.06 };
  return o;
}

// ---- pintar() ----------------------------------------------------------------------------------------------------

/** Los fotogramas de máscara de los clips activos (null donde no hay). Un fallo al leerla deja el clip sin máscara */
export function mascarasDe(sec: Secuencia, activos: ClipVideo[], f: number, prov: Proveedor): Promise<(VideoSample | null)[]> {
  return Promise.all(activos.map((c) => {
    const m = (c as ClipConModelos).mascara;
    if (!m) return Promise.resolve(null);
    const cm: ClipVideo = { ...c, id: `${c.id}~mascara`, recurso: m.recurso, desde: c.desde - m.desfase, ...(c.fuenteMax !== undefined ? { fuenteMax: c.fuenteMax - m.desfase } : {}) };
    return prov.muestra(cm, tiempoFuente(sec, cm, f)).catch(() => null);
  }));
}

// ---- Seguimiento -------------------------------------------------------------------------------------------------

type Seg = NonNullable<ModelosClip['seguimiento']>;
/** La caja seguida en el segundo t de la fuente (centro y tamaño), entre los dos puntos más cercanos */
export function puntoEn(s: Seg, t: number): [number, number, number, number] | null {
  const P = s.puntos;
  if (!P.length) return null;
  if (t <= P[0][0]) return [P[0][1], P[0][2], P[0][3], P[0][4]];
  if (t >= P[P.length - 1][0]) { const q = P[P.length - 1]; return [q[1], q[2], q[3], q[4]]; }
  let lo = 0, hi = P.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[m][0] <= t) lo = m; else hi = m; }
  const A = P[lo], B = P[hi], k = (t - A[0]) / Math.max(1e-6, B[0] - A[0]);
  return [1, 2, 3, 4].map((i) => A[i] + (B[i] - A[i]) * k) as [number, number, number, number];
}

/** Medidas del medio como se ve (con el giro del archivo puesto) */
export function medidasVistas(r: RecursoP): [number, number] {
  const gira = (r.medidas.rotacion ?? 0) % 180 !== 0;
  return gira ? [r.medidas.alto, r.medidas.ancho] : [r.medidas.ancho, r.medidas.alto];
}

/** De un punto de la imagen como se ve (u, v de 0 a 1) a la capa (lo que queda tras recortar y voltear, que es lo que
 *  usan los efectos con enCapa) y al lienzo (fracción del ancho y del alto), con la colocación del clip en rel.
 *  Aproximado: sin el giro del clip y sin el recorte en un vídeo girado */
export function aCapaYLienzo(c: Clip, r: RecursoP, rel: number, u: number, v: number, W: number, H: number) {
  const [vw, vh] = medidasVistas(r), gira = (r.medidas.rotacion ?? 0) % 180 !== 0;
  const [l, t, rr, b] = gira ? [0, 0, 0, 0] : c.recorte ?? [0, 0, 0, 0];
  let cu = (u - l) / Math.max(1e-3, 1 - l - rr), cv = (v - t) / Math.max(1e-3, 1 - t - b);
  if (c.voltear?.h) cu = 1 - cu;
  if (c.voltear?.v) cv = 1 - cv;
  const tr = c.transform ?? {};
  const k = Math.max(W / vw, H / vh) * valor(tr.escala, rel, 1), est = valor(tr.ancho, rel, 1);
  const lw = vw * k * est * (1 - l - rr), lh = vh * k * (1 - t - b);
  const cx = valor(tr.x, rel, 0.5) * W + ((l - rr) / 2) * vw * k * est, cy = valor(tr.y, rel, 0.5) * H + ((t - b) / 2) * vh * k;
  return { capa: [cu, cv] as [number, number], lienzo: [(cx + (cu - 0.5) * lw) / W, (cy + (cv - 0.5) * lh) / H] as [number, number] };
}

/** Lo contrario de aCapaYLienzo: de un punto del lienzo (fracción) a la imagen como se ve (u, v de 0 a 1) */
export function deLienzo(c: Clip, r: RecursoP, rel: number, X: number, Y: number, W: number, H: number): [number, number] {
  const o = aCapaYLienzo(c, r, rel, 0, 0, W, H), e = aCapaYLienzo(c, r, rel, 1, 1, W, H);
  return [(X - o.lienzo[0]) / Math.max(1e-6, e.lienzo[0] - o.lienzo[0]), (Y - o.lienzo[1]) / Math.max(1e-6, e.lienzo[1] - o.lienzo[1])];
}

/** A qué se puede aplicar un seguimiento: otros clips que coinciden en el tiempo (se mueven con él) y los efectos del
 *  propio clip que tienen un centro (Foco, Lupa, Desenfoque de fondo, Zoom a una zona) */
export function destinosSeguir(s: SecuenciaP, c: Clip): { id: string; nombre: string }[] {
  const o: { id: string; nombre: string }[] = [];
  for (const e of c.efectos ?? []) {
    const d = EFECTO.get(e.tipo);
    if (d?.params?.some((p) => p.id === 'x') && d.params.some((p) => p.id === 'y')) o.push({ id: `efecto:${e.tipo}`, nombre: `${d.nombre}, en este clip` });
  }
  for (const x of s.clips) {
    if (x.id === c.id || x.pista === c.pista || x.en >= c.en + c.dur || x.en + x.dur <= c.en || x.enlace === c.id) continue;
    const p = s.pistas.find((y) => y.id === x.pista);
    if (!p || p.tipo === 'audio' || p.tipo === 'subtitulos') continue;
    o.push({ id: `clip:${x.id}`, nombre: x.texto !== undefined ? `Rótulo «${x.texto.split('\n')[0].slice(0, 24)}»` : `${p.nombre}, clip en ${Math.round(x.en)}` });
  }
  return o;
}

/** Escribe las claves que hacen que el destino siga la zona. Un clip conserva dónde estaba al principio y se mueve lo
 *  mismo que la zona en el lienzo (como enganchar en otros editores). Un efecto del clip pone su centro en la zona.
 *  Devuelve cuántas claves ha puesto. Las claves van cada dos fotogramas, lineales, y se pueden tocar después */
export function aplicarSeguimiento(s: SecuenciaP, P: Proyecto, cid: string, destino: string, fps: number): number {
  const c = s.clips.find((x) => x.id === cid), seg = c?.modelos?.seguimiento, r = c?.recurso ? P.recursos[c.recurso] : undefined;
  if (!c || !seg || !r) return 0;
  const W = s.formato.ancho, H = s.formato.alto;
  const tf = (f: number) => (c.desde ? c.desde[0] / c.desde[1] : 0) + (f - c.en) / fps * (c.congelado ? 0 : c.velocidad ?? 1);
  const en = (f: number) => { const p = puntoEn(seg, tf(f)); return p ? aCapaYLienzo(c, r, f - c.en, p[0], p[1], W, H) : null; };
  const r4 = (x: number) => Math.round(x * 10000) / 10000;
  if (destino.startsWith('efecto:')) {
    const e = c.efectos?.find((x) => x.tipo === destino.slice(7));
    if (!e) return 0;
    const kx: Clave[] = [], ky: Clave[] = [];
    for (let f = c.en; f < c.en + c.dur; f += 2) { const q = en(f); if (q) { kx.push([f - c.en, r4(q.capa[0])]); ky.push([f - c.en, r4(q.capa[1])]); } }
    e.p = { ...(e.p ?? {}), x: kx, y: ky };
    return kx.length * 2;
  }
  const T = s.clips.find((x) => x.id === destino.slice(5));
  if (!T) return 0;
  const f0 = Math.max(T.en, c.en), f1 = Math.min(T.en + T.dur, c.en + c.dur);
  const ref = en(f0);
  if (!ref || f1 <= f0) return 0;
  const tr = T.transform ?? {};
  const x0 = valor(tr.x, f0 - T.en, 0.5), y0 = valor(tr.y, f0 - T.en, 0.5);
  const kx: Clave[] = [], ky: Clave[] = [];
  for (let f = f0; f < f1; f += 2) {
    const q = en(f); if (!q) continue;
    kx.push([f - T.en, r4(x0 + q.lienzo[0] - ref.lienzo[0])]); ky.push([f - T.en, r4(y0 + q.lienzo[1] - ref.lienzo[1])]);
  }
  const ult = en(f1 - 1);
  if (ult && (f1 - 1 - f0) % 2) { kx.push([f1 - 1 - T.en, r4(x0 + ult.lienzo[0] - ref.lienzo[0])]); ky.push([f1 - 1 - T.en, r4(y0 + ult.lienzo[1] - ref.lienzo[1])]); }
  T.transform = { ...tr, x: kx, y: ky };
  return kx.length * 2;
}

// ---- Igualar el color --------------------------------------------------------------------------------------------

/** La estadística de color de un clip (servidor, modelos_trabajo.color): Lab de media y desviación, croma media y el
 *  RGB lineal medio sin negros ni quemados */
export interface EstadColor { L: [number, number]; a: [number, number]; b: [number, number]; croma: number; bajo: number; alto: number; rgb: [number, number, number]; hdr?: boolean }
/** Los valores del básico de la corrección de color (motor/colorClip.ts, P_BASICO, de −1 a 1) */
export interface ValoresBasico { exposicion: number; contraste: number; temperatura: number; tinte: number; saturacion: number }

const lim = (x: number, a = 1) => Math.round(Math.max(-a, Math.min(a, x)) * 100) / 100;
/** Lo que hay que poner en el básico del clip `obj` para que se parezca a `ref`, con la misma cuenta que el sombreador
 *  de colorClip.ts: la exposición en pasos de 2 EV, el balance como ganancias lineales del rojo y el azul (temperatura)
 *  y del verde (tinte), el contraste como la curva en S de fuerza exp(0,85·c) y la saturación como (1 + s).
 *  Sin modelo: solo medias y desviaciones (un «mundo gris» de cada clip) */
export function igualarColor(ref: EstadColor, obj: EstadColor): ValoresBasico {
  const [Rr, Gr, Br] = ref.rgb, [Ro, Go, Bo] = obj.rgb;
  const pR = (Rr / Gr) / Math.max(1e-4, Ro / Go), pB = (Br / Gr) / Math.max(1e-4, Bo / Go);
  const gG = 2 / Math.max(1e-3, pR + pB);
  const temperatura = (gG * pR - 1) / 0.22, tinte = (1 - gG) / 0.18;
  // luminancia relativa de L*: la diferencia de exposición en pasos
  const Y = (L: number) => Math.pow((L + 16) / 116, 3);
  const ev = Math.log2(Math.max(1e-4, Y(ref.L[0])) / Math.max(1e-4, Y(obj.L[0])));
  const contraste = Math.log(Math.max(0.2, ref.L[1] / Math.max(1e-3, obj.L[1]))) / 0.85;
  const saturacion = ref.croma / Math.max(1e-3, obj.croma) - 1;
  // un poco por debajo de lo medido: las medias exageran cuando el contenido de los planos es distinto
  return { exposicion: lim((ev / 2) * 0.9), contraste: lim(contraste * 0.7), temperatura: lim(temperatura * 0.85, 2), tinte: lim(tinte * 0.85, 2), saturacion: lim(saturacion * 0.8) };
}

/** Escribe los valores en la corrección del clip (Clip.correccion.p, valores fijos) sin tocar lo demás */
export function ponerBasico(c: Clip, v: ValoresBasico) {
  const p = { ...(c.correccion?.p ?? {}) };
  for (const [k, x] of Object.entries(v)) { if (x) p[k] = [[0, x]]; else delete p[k]; }
  c.correccion = { ...(c.correccion ?? {}), p };
}

// ---- Color automático y cuentagotas ------------------------------------------------------------------------

/** El básico que deja un clip bien sin referencia: balance de blancos por mundo gris, exposición hacia una media de
 *  L* 50 sin quemar lo que ya está alto, contraste hacia una desviación de 20 y saturación solo si se sale de lo normal.
 *  Todo a medias a propósito: una escena de noche o un bosque no tienen que acabar en gris medio. Se usa la misma
 *  cuenta que igualar (un clip ideal como referencia), así los dos dejan valores que se entienden y se retocan */
export function corregirAuto(e: EstadColor): ValoresBasico {
  const L = e.L[0], s = e.L[1];
  let Lobj = L + (50 - L) * 0.6;
  // no subir lo que ya roza el blanco ni bajar lo que ya roza el negro
  if (Lobj > L) Lobj = Math.min(Lobj, L + Math.max(0, 97 - e.alto));
  if (Lobj < L) Lobj = Math.max(Lobj, L - Math.max(0, e.bajo - 2));
  const sObj = s + (20 - s) * 0.5;
  const cObj = e.croma < 12 ? e.croma + (16 - e.croma) * 0.6 : e.croma > 40 ? e.croma + (34 - e.croma) * 0.6 : e.croma;
  // el gris de la referencia con el verde del clip: solo cambia el balance, no la luz
  const g = e.rgb[1], f = 0.75; // balance al 75 %: el mundo gris se pasa con escenas de un solo color
  const rgb: [number, number, number] = [e.rgb[0] + (g - e.rgb[0]) * f, g, e.rgb[2] + (g - e.rgb[2]) * f];
  const ideal: EstadColor = { L: [Lobj, sObj], a: [0, e.a[1]], b: [0, e.b[1]], croma: cObj, bajo: e.bajo, alto: e.alto, rgb };
  const v = igualarColor(ideal, e);
  // el mundo gris no distingue una dominante de una escena de un color (un atardecer, un fondo rosa): el balance
  // automático se queda en lo que corrige una dominante normal. Para más, el cuentagotas (un fondo
  // fucsia pedía tinte 1,87)
  const tope = (x: number, a: number) => Math.round(Math.max(-a, Math.min(a, x)) * 100) / 100;
  return { ...v, temperatura: tope(v.temperatura, 0.5), tinte: tope(v.tinte, 0.35), saturacion: tope(v.saturacion, 0.3) };
}

/** El balance (temperatura y tinte del básico) que deja neutro un color medido antes del básico, con la cuenta del
 *  sombreador: ganancias lineales (1 + 0,22 t, 1 − 0,18 tinte, 1 − 0,22 t). `fuera` dice si hizo falta más de lo
 *  que dan los deslizadores (−2 a 2) y se quedó corto */
export function balanceDe(rgb8: [number, number, number]): { temperatura: number; tinte: number; fuera: boolean } {
  const lin = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = rgb8.map((v) => Math.max(1e-4, lin(v)));
  const A = g / r, B = g / b, k = 2 / (A + B);
  const tinte = (1 - k) / 0.18, temperatura = ((A - B) * k) / 0.44;
  const fuera = Math.abs(tinte) > 2 || Math.abs(temperatura) > 2;
  const r2 = (x: number) => Math.round(Math.max(-2, Math.min(2, x)) * 100) / 100;
  return { temperatura: r2(temperatura), tinte: r2(tinte), fuera };
}
