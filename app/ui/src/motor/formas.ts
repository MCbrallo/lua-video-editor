// Lua · formas sencillas para explicar: flecha, línea, rectángulo y círculo o elipse. Son clips de una
// pista de rótulos sin texto, con su transformación (se colocan con los manejadores del visor) y su animación de
// entrada y salida (motor/textoAnim.ts), la propia de ellas es el trazo que se dibuja.
//
// Se dibujan con Canvas 2D al tamaño que tienen en pantalla, no se dibujan una vez y se escalan: así el grosor del
// trazo no crece al agrandar la forma y el borde sale nítido. Todo va en proporción al lado corto del lienzo, así una
// forma sale igual en la vista previa, en la exportación y en vertical o en horizontal. Se pintan en pintar().
import type { Clip } from '../proyecto/modelo';
import type { Transform } from './tipos';
import type { Pintor } from './pintor';
import { ease, valor } from './curvas';
import { curvaDe, fase, type AnimTexto } from './textoAnim';
import { pintarMapa } from './mapa';

export type TipoForma = 'flecha' | 'linea' | 'rotulador' | 'rect' | 'elipse' | 'mancha' | 'fondo' | 'progreso' | 'mapa';
export interface Forma {
  tipo: TipoForma;
  /** ancho y alto en fracción del lado corto del lienzo. En la flecha y la línea, ancho es el largo y alto no cuenta */
  ancho: number;
  alto: number;
  /** color del trazo (#rrggbb). Sin él, sin trazo */
  trazo?: string;
  /** grosor del trazo en píxeles con 1080 de lado corto */
  grosor: number;
  /** color del relleno. Sin él, hueca */
  relleno?: string;
  /** opacidad del relleno, de 0 a 1 (1 si no lo dice) */
  rellenoOp?: number;
  /** puntas y esquinas redondeadas */
  redondo?: boolean;
  /** dibujada a mano: la flecha y la línea algo curvas, el círculo que no cierra justo y se pasa, el
   *  rectángulo con lados que no son rectos del todo. La semilla decide el pulso */
  mano?: boolean;
  /** rectángulo: radio de las esquinas en fracción del lado corto */
  radio?: number;
  /** smash. mancha: la semilla que decide su dibujo (otra semilla, otra mancha) */
  semilla?: number;
  /** mancha. pincel: tinta de verdad, hecha de un campo con bordes de pincel seco, huecos, gotas,
   *  esquirlas y un papel debajo. lisa: la de antes, de caminos. densidad multiplica las gotas y esquirlas (1 normal).
   *  papel es el color de la mancha de debajo, más grande y más lisa (sin él, sin papel) */
  tinta?: 'pincel' | 'lisa';
  densidad?: number;
  papel?: string;
  /** hacia dónde se corre el papel, en fracción del ancho de la mancha (negativo, a la izquierda) */
  papelX?: number;
  /** fondo: el segundo color del degradado, su ángulo en grados (0, de izquierda a derecha), la textura que lleva
   *  encima y lo que se mueve (0, quieta; 1, lo normal) */
  relleno2?: string;
  angulo?: number;
  textura?: 'nubes' | 'brillos' | 'galaxia' | 'ninguna';
  mueve?: number;
  /** mapa: el punto al que se acerca, «latitud, longitud», y los km de ancho que se ven al empezar y al
   *  acabar. relleno es la tierra, relleno2 el mar y trazo las fronteras (motor/mapa.ts) */
  lugar?: string;
  desde?: number;
  hasta?: number;
}

/** Una forma ya compilada para el motor */
export interface ClipForma { id: string; en: number; dur: number; forma: Forma; transform?: Transform; z?: number; anim?: AnimTexto }

export const FORMAS: { id: TipoForma; nombre: string; explica: string; forma: Forma }[] = [
  { id: 'flecha', nombre: 'Flecha', explica: 'Para señalar algo. Arrastra sus puntas en el visor', forma: { tipo: 'flecha', ancho: 0.34, alto: 0, trazo: '#FFFFFF', grosor: 11, redondo: true } },
  { id: 'linea', nombre: 'Línea', explica: 'Para subrayar o separar. Arrastra sus puntas en el visor', forma: { tipo: 'linea', ancho: 0.4, alto: 0, trazo: '#FFFFFF', grosor: 10, redondo: true } },
  { id: 'rotulador', nombre: 'Rotulador', explica: 'Una pasada de rotulador fluorescente para subrayar o tapar algo', forma: { tipo: 'rotulador', ancho: 0.42, alto: 0, trazo: '#FFE14D', grosor: 44, rellenoOp: 0.55, semilla: 5 } },
  { id: 'rect', nombre: 'Rectángulo', explica: 'Para enmarcar una zona', forma: { tipo: 'rect', ancho: 0.5, alto: 0.3, trazo: '#FFFFFF', grosor: 9, redondo: true, radio: 0.025 } },
  { id: 'elipse', nombre: 'Círculo', explica: 'Para rodear algo. Con Mayús en una esquina se hace elipse', forma: { tipo: 'elipse', ancho: 0.32, alto: 0.32, trazo: '#FFFFFF', grosor: 9, redondo: true } },
  { id: 'mancha', nombre: 'Mancha de tinta', explica: 'Un manchón de tinta con salpicaduras. Cada semilla da otra mancha', forma: { tipo: 'mancha', ancho: 1.1, alto: 0.95, grosor: 0, relleno: '#000000', semilla: 7, tinta: 'pincel', papel: '#FFFFFF', densidad: 1 } },
  { id: 'progreso', nombre: 'Barra de progreso', explica: 'Una barra fina que avanza mientras dura el clip. Ponla a lo largo de todo el vídeo', forma: { tipo: 'progreso', ancho: 1, alto: 0.011, grosor: 0, relleno: '#FFFFFF', relleno2: '#000000', rellenoOp: 0.9 } },
  { id: 'mapa', nombre: 'Mapa', explica: 'Un mapa que llena el cuadro y se acerca a un punto. Escribe sus coordenadas, «latitud, longitud». Datos de Natural Earth', forma: { tipo: 'mapa', ancho: 1, alto: 1, grosor: 0, relleno: '#ECE6D8', relleno2: '#9DC3D9', trazo: '#6B7A86', lugar: '43.0121, -7.5558', desde: 2500, hasta: 250 } },
  { id: 'fondo', nombre: 'Fondo de color', explica: 'Llena el cuadro con un degradado y nubes que se mueven despacio. Va debajo de lo demás', forma: { tipo: 'fondo', ancho: 1, alto: 1, grosor: 0, relleno: '#FFFFFF', relleno2: '#4FA3E0', angulo: 20, textura: 'nubes', mueve: 1, semilla: 3 } },
];
export const nombreForma = (f: Forma) => (f.tipo === 'elipse' && Math.abs(f.ancho - f.alto) > 0.005 ? 'Elipse' : FORMAS.find((x) => x.id === f.tipo)?.nombre ?? 'Forma');
/** Las que se rellenan siempre y no tienen trazo que dibujar */
export const formaLlena = (t: TipoForma) => t === 'mancha' || t === 'fondo' || t === 'progreso' || t === 'mapa';
/** Las que son un trazo entre dos puntas */
export const formaLineal = (t: TipoForma) => t === 'flecha' || t === 'linea' || t === 'rotulador';

/** Las formas de las pistas de rótulos visibles, para el motor */
export function compilarFormas(clips: Clip[], z: (pista: string) => number): ClipForma[] {
  return clips.filter((c) => c.forma && c.texto === undefined).map((c) => ({ id: c.id, en: c.en, dur: c.dur, forma: c.forma!, z: z(c.pista),
    ...(c.transform ? { transform: c.transform } : {}), ...(c.animTexto ? { anim: c.animTexto } : {}) }));
}

/** Medidas de la forma en el fotograma rel: centro, tamaño de la figura, giro y grosor en píxeles del lienzo */
function medidas(c: ClipForma, rel: number, W: number, H: number) {
  const S = Math.min(W, H), tr = c.transform ?? {};
  const k = valor(tr.escala, rel, 1), ka = k * valor(tr.ancho, rel, 1);
  const lw = Math.max(0.5, (c.forma.grosor * S) / 1080), lineal = formaLineal(c.forma.tipo);
  const fondo = c.forma.tipo === 'fondo' || c.forma.tipo === 'mapa', barra = c.forma.tipo === 'progreso';
  // la barra de progreso va en fracción del ancho del lienzo, no del lado corto: a lo ancho del vídeo en vertical y en horizontal
  const w = fondo ? W * k : barra ? Math.max(1, c.forma.ancho * W * ka) : Math.max(1, c.forma.ancho * S * ka), h = fondo ? H * k : lineal ? 0 : Math.max(1, c.forma.alto * S * k);
  // la punta de la flecha crece con el grosor, no con el largo
  const punta = c.forma.tipo === 'flecha' ? { largo: Math.max(lw * 3.4, S * 0.018), ancho: Math.max(lw * 2.4, S * 0.013) } : null;
  return { S, cx: valor(tr.x, rel, 0.5) * W, cy: valor(tr.y, rel, 0.5) * H, w, h, rot: valor(tr.rot, rel, 0), lw, lineal, punta, op: valor(tr.opacidad, rel, 1) };
}

/** Lo que ocupa cada forma del fotograma f, para los manejadores del visor (con aire para poder agarrarla) */
export function cajasFormas(formas: ClipForma[] | undefined, f: number, W: number, H: number) {
  return (formas ?? []).filter((c) => f >= c.en && f < c.en + c.dur).map((c) => {
    const m = medidas(c, f - c.en, W, H), aire = Math.max(6, m.lw);
    const hb = m.lineal ? Math.max(m.lw, (m.punta?.ancho ?? 0) * 2, m.S * 0.04) : m.h + m.lw;
    return { id: c.id, z: c.z ?? 1e6, cx: m.cx, cy: m.cy, w: m.w + m.lw + aire * 2, h: hb + aire * 2, rot: m.rot };
  });
}

/** cabos: las dos puntas de una línea o una flecha en el fotograma rel, en píxeles del lienzo (b es la de la
 *  punta de la flecha), y lo que mide de largo con el estirado en 1, para pasar un largo a estirado. null si no es lineal */
export function puntasForma(c: { forma: Forma; transform?: Transform }, rel: number, W: number, H: number): { a: [number, number]; b: [number, number]; base: number } | null {
  if (!formaLineal(c.forma.tipo)) return null;
  const m = medidas(c as ClipForma, rel, W, H), r = (m.rot * Math.PI) / 180, dx = (Math.cos(r) * m.w) / 2, dy = (Math.sin(r) * m.w) / 2;
  return { a: [m.cx - dx, m.cy - dy], b: [m.cx + dx, m.cy + dy], base: Math.max(1e-6, c.forma.ancho * m.S * valor(c.transform?.escala, rel, 1)) };
}

/** Largo del contorno, para dibujarlo por partes */
function perimetro(tipo: TipoForma, w: number, h: number, r: number) {
  if (tipo === 'elipse') { const a = w / 2, b = h / 2; return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b))); }
  return 2 * (w + h) - (8 - 2 * Math.PI) * r;
}

/** Dibuja la forma centrada en (0, 0). kd es lo dibujado del trazo (0 a 1) y kr lo que se ve del relleno */
function dibujar(ctx: OffscreenCanvasRenderingContext2D, F: Forma, m: ReturnType<typeof medidas>, kd: number, kr: number) {
  const { w, h, lw } = m;
  ctx.lineCap = F.redondo ? 'round' : 'butt';
  ctx.lineJoin = F.redondo ? 'round' : 'miter';
  ctx.lineWidth = lw;
  if (F.trazo) ctx.strokeStyle = F.trazo;
  if (m.lineal) {
    if (!F.trazo || kd <= 0) return;
    const x0 = -w / 2, x1 = w / 2;
    if (F.tipo === 'rotulador') { rotulador(ctx, F, w, lw, kd); return; }
    if (F.mano) { lineaMano(ctx, F, w, lw, kd, m.punta); return; }
    if (m.punta) {
      // el palo llega a la punta en el 80 % y en el último 20 % se abren los dos lados de la punta
      const kp = Math.min(1, kd / 0.8), ka = Math.max(0, (kd - 0.8) / 0.2);
      ctx.beginPath(); ctx.moveTo(x0, 0); ctx.lineTo(x0 + (x1 - lw * 0.5 - x0) * kp, 0); ctx.stroke();
      if (ka > 0) {
        const pl = m.punta.largo * ka, pa = m.punta.ancho * ka, xt = x1 - lw * 0.5;
        ctx.beginPath(); ctx.moveTo(xt - pl, -pa); ctx.lineTo(xt, 0); ctx.lineTo(xt - pl, pa); ctx.stroke();
      }
    } else { ctx.beginPath(); ctx.moveTo(x0, 0); ctx.lineTo(x0 + (x1 - x0) * kd, 0); ctx.stroke(); }
    return;
  }
  if (F.tipo === 'mancha') {
    if (kr <= 0) return;
    ctx.globalAlpha = (F.rellenoOp ?? 1) * kr;
    if ((F.tinta ?? 'lisa') === 'pincel') ctx.drawImage(lienzoTinta(F, Math.round(w), Math.round(h)), -Math.round(w) / 2, -Math.round(h) / 2);
    else {
      ctx.fillStyle = F.relleno ?? '#000000';
      for (const P of caminoMancha(F.semilla ?? 1, w * 0.48, h * 0.48)) ctx.fill(P);   // lo más lejano llega a 1,05 del radio: cabe en su caja
    }
    ctx.globalAlpha = 1;
    return;
  }
  const r = F.tipo === 'rect' ? Math.min((F.radio ?? 0) * m.S, w / 2, h / 2) : 0;
  const camino = () => {
    ctx.beginPath();
    if (F.tipo === 'elipse') ctx.ellipse(0, 0, w / 2, h / 2, 0, -Math.PI / 2, (Math.PI * 3) / 2);
    else ctx.roundRect(-w / 2, -h / 2, w, h, r);
  };
  if (F.relleno && kr > 0) {
    camino();
    ctx.globalAlpha = (F.rellenoOp ?? 1) * kr;
    ctx.fillStyle = F.relleno; ctx.fill();
    ctx.globalAlpha = 1;
  }
  if (F.trazo && kd > 0) {
    if (F.mano) { trazoPuntos(ctx, contornoMano(F, w, h, r), kd); return; }
    camino();
    if (kd < 1) { const P = perimetro(F.tipo, w, h, r); ctx.setLineDash([P * kd, P + lw * 4]); }
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

// ---- a mano y rotulador -------------------------------------------------------------------------------------

type Pt = [number, number];
/** Dibuja una polilínea hasta la fracción kd de su largo */
function trazoPuntos(ctx: OffscreenCanvasRenderingContext2D, P: Pt[], kd: number) {
  const L = [0]; for (let i = 1; i < P.length; i++) L.push(L[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const hasta = L[L.length - 1] * Math.max(0, Math.min(1, kd));
  ctx.beginPath(); ctx.moveTo(P[0][0], P[0][1]);
  for (let i = 1; i < P.length; i++) {
    if (L[i] <= hasta) { ctx.lineTo(P[i][0], P[i][1]); continue; }
    const u = (hasta - L[i - 1]) / Math.max(1e-6, L[i] - L[i - 1]);
    ctx.lineTo(P[i - 1][0] + (P[i][0] - P[i - 1][0]) * u, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * u); break;
  }
  ctx.stroke();
}
/** El contorno de un círculo o un rectángulo a mano: el círculo empieza arriba a la izquierda, da la vuelta y se pasa
 *  un poco abriéndose hacia fuera; el rectángulo tiene lados algo torcidos y las esquinas que se cruzan */
function contornoMano(F: Forma, w: number, h: number, r: number): Pt[] {
  const az = azar((F.semilla ?? 3) * 7 + 1), P: Pt[] = [];
  if (F.tipo === 'elipse') {
    const a0 = -Math.PI * 0.62, vuelta = Math.PI * 2 * 1.12, fa = az() * 6, fb = az() * 6, N = 140;
    for (let i = 0; i <= N; i++) {
      const u = i / N, t = a0 + vuelta * u;
      const k = 1 + 0.035 * Math.sin(2 * t + fa) + 0.02 * Math.sin(3 * t + fb) + 0.06 * Math.max(0, u - 0.85) / 0.15;
      P.push([Math.cos(t) * (w / 2) * k, Math.sin(t) * (h / 2) * k]);
    }
    return P;
  }
  const j = Math.min(w, h) * 0.025, sale = Math.min(w, h) * 0.04;
  const esq: Pt[] = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => [x + (az() - 0.5) * j * 2, y + (az() - 0.5) * j * 2]);
  for (let s = 0; s < 4; s++) {
    const A = esq[s], B = esq[(s + 1) % 4], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
    const ini: Pt = s === 0 ? [A[0] - ux * sale * 0.3, A[1] - uy * sale * 0.3] : A, fin: Pt = [B[0] + ux * sale * (s === 3 ? 0.6 : 0.25), B[1] + uy * sale * (s === 3 ? 0.6 : 0.25)];
    const curva = (az() - 0.5) * j * 2.4;
    for (let i = 0; i <= 24; i++) { const u = i / 24; P.push([ini[0] + (fin[0] - ini[0]) * u - uy * curva * Math.sin(Math.PI * u), ini[1] + (fin[1] - ini[1]) * u + ux * curva * Math.sin(Math.PI * u)]); }
  }
  void r;
  return P;
}
/** Una flecha o una línea a mano: algo combada y con la punta de dos trazos que no son iguales */
function lineaMano(ctx: OffscreenCanvasRenderingContext2D, F: Forma, w: number, lw: number, kd: number, punta: { largo: number; ancho: number } | null) {
  const az = azar((F.semilla ?? 3) * 13 + 5), comba = w * (0.03 + az() * 0.03) * (az() < 0.5 ? -1 : 1), P: Pt[] = [];
  const x0 = -w / 2, x1 = w / 2 - (punta ? lw * 0.5 : 0);
  for (let i = 0; i <= 60; i++) { const u = i / 60; P.push([x0 + (x1 - x0) * u, -comba * Math.sin(Math.PI * u) + (az() - 0.5) * lw * 0.06]); }
  trazoPuntos(ctx, P, punta ? Math.min(1, kd / 0.8) : kd);
  const ka = punta ? Math.max(0, (kd - 0.8) / 0.2) : 0;
  if (!punta || ka <= 0) return;
  // la punta sigue la dirección del final de la curva
  const [ax, ay] = P[P.length - 4], [bx, by] = P[P.length - 1], ang = Math.atan2(by - ay, bx - ax);
  const pl = punta.largo * ka * 1.1, pa = punta.ancho * ka, giro = (ab: number, l: number, a: number) => [bx - Math.cos(ang + ab) * l + 0 * a, by - Math.sin(ang + ab) * l] as Pt;
  const a1 = giro(Math.atan2(pa, pl) * 1.05, Math.hypot(pl, pa), 0), a2 = giro(-Math.atan2(pa, pl) * 0.9, Math.hypot(pl, pa) * 0.9, 0);
  ctx.beginPath(); ctx.moveTo(a1[0], a1[1]); ctx.lineTo(bx, by); ctx.lineTo(a2[0], a2[1]); ctx.stroke();
}
/** Una pasada de rotulador: banda ancha, translúcida, con los extremos cortados en bisel y el borde que tiembla un poco */
function rotulador(ctx: OffscreenCanvasRenderingContext2D, F: Forma, w: number, lw: number, kd: number) {
  const az = azar((F.semilla ?? 5) * 29 + 3), x0 = -w / 2, x1 = x0 + w * Math.max(0, Math.min(1, kd)), b = lw * 0.28, N = 40;
  if (x1 - x0 < 1) return;
  ctx.globalAlpha = F.rellenoOp ?? 0.55;
  ctx.fillStyle = F.trazo ?? '#FFE14D';
  const arriba: Pt[] = [], abajo: Pt[] = [];
  for (let i = 0; i <= N; i++) { const x = x0 + (x1 - x0) * (i / N); arriba.push([x, -lw / 2 + (az() - 0.5) * lw * 0.05]); abajo.push([x, lw / 2 + (az() - 0.5) * lw * 0.05]); }
  ctx.beginPath(); ctx.moveTo(x0 + b, arriba[0][1]);
  for (const p of arriba.slice(1)) ctx.lineTo(p[0], p[1]);
  ctx.lineTo(x1 - b * 0.4, abajo[N][1]);
  for (const p of abajo.reverse().slice(1)) ctx.lineTo(p[0], p[1]);
  ctx.lineTo(x0 - b * 0.2, abajo[N][1]); ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 1;
}

/** La barra de progreso: el fondo entero y lo avanzado encima, de izquierda a derecha */
function barraProgreso(ctx: OffscreenCanvasRenderingContext2D, F: Forma, w: number, h: number, p: number) {
  const r = h / 2;
  if (F.relleno2) { ctx.globalAlpha = 0.35 * (F.rellenoOp ?? 1); ctx.fillStyle = F.relleno2; ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, r); ctx.fill(); }
  ctx.globalAlpha = F.rellenoOp ?? 1; ctx.fillStyle = F.relleno ?? '#FFFFFF';
  ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, Math.max(h, w * p), h, r); ctx.fill();
  ctx.globalAlpha = 1;
}

const quietas = new Map<string, OffscreenCanvas>(), barras = new Map<string, OffscreenCanvas>();

/** Una forma como capa, en el fotograma f (pintar() la llama con el resto de capas en su orden) */
export function pintarForma(pintor: Pintor, c: ClipForma, f: number, fps = 30) {
  const W = pintor.ancho, H = pintor.alto, rel = f - c.en;
  const m = medidas(c, rel, W, H);
  if (m.op <= 0) return;
  if (c.forma.tipo === 'fondo') { pintarFondo(pintor, c, m, rel / fps); return; }
  if (c.forma.tipo === 'mapa') { pintarMapa(pintor, c.forma, rel / Math.max(1, c.dur - 1), m); return; }
  if (c.forma.tipo === 'progreso') {
    const p = Math.max(0, Math.min(1, (rel + 1) / Math.max(1, c.dur))), cw = Math.ceil(m.w + 4), ch = Math.ceil(m.h + 4);
    // un lienzo por tamaño, que la barra cambia en cada fotograma
    const kz = `${cw}x${ch}`; let lz = barras.get(kz); if (!lz) { lz = new OffscreenCanvas(cw, ch); barras.set(kz, lz); }
    const ctx = lz.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cw, ch);
    ctx.translate(cw / 2, ch / 2); barraProgreso(ctx, c.forma, m.w, m.h, p);
    pintor.capa(lz, { cx: m.cx, cy: m.cy, w: cw, h: ch, rot: m.rot }, m.op);
    return;
  }
  const fz = fase(c.anim, rel, c.dur), e = fz ? ease(curvaDe(fz.paso), fz.u) : 1;
  let kd = 1, kr = 1, op = m.op, blur = 0, dx = 0;
  switch (fz?.paso.tipo) {
    case 'aparecer': op *= e; break;
    case 'deslizar': op *= e; dx = m.S * 0.05 * (1 - e) * (fz.sale ? 1 : -1); break;
    case 'borroso': blur = (1 - e) * m.S * 0.012; op *= Math.min(1, e * 1.6); break;
    // el contorno se dibuja y el relleno llega en el último tramo
    case 'trazo': kd = e; kr = Math.max(0, (e - 0.6) / 0.4); if (!c.forma.trazo) op *= e; break;
    // las de letra no valen en una forma: aparece
    case undefined: break;
    default: op *= e;
  }
  if (op <= 0) return;
  // el lienzo justo para la forma con su trazo, la punta y el desenfoque
  // a mano, el círculo se pasa de su radio y las esquinas del rectángulo se cruzan: más margen
  const marg = Math.ceil(m.lw * 1.5 + blur * 3 + 2 + (c.forma.mano ? Math.max(m.w, m.h) * 0.07 : 0));
  const altoF = m.lineal ? Math.max(m.lw, (m.punta?.ancho ?? 0) * 2) : m.h;
  const cw = Math.ceil(m.w + marg * 2), ch = Math.ceil(altoF + marg * 2);
  const clave = kd === 1 && kr === 1 && blur === 0 ? `${JSON.stringify(c.forma)}|${cw}x${ch}|${m.w.toFixed(2)}|${m.h.toFixed(2)}|${m.lw.toFixed(2)}` : '';
  let lz = clave ? quietas.get(clave) : undefined;
  if (!lz) {
    lz = new OffscreenCanvas(cw, ch);
    const ctx = lz.getContext('2d')!;
    ctx.translate(cw / 2, ch / 2);
    if (blur > 0.05) ctx.filter = `blur(${blur.toFixed(2)}px)`;
    dibujar(ctx, c.forma, m, kd, kr);
    if (clave) { if (quietas.size > 24) quietas.delete(quietas.keys().next().value!); quietas.set(clave, lz); }
  }
  const r = (m.rot * Math.PI) / 180;
  pintor.capa(lz, { cx: m.cx + dx * Math.cos(r), cy: m.cy + dx * Math.sin(r), w: cw, h: ch, rot: m.rot }, op);
}

// ---- smash: mancha de tinta y fondo de color --------------------------------------------------------------

/** Azar con semilla (mulberry32): la misma semilla da siempre la misma mancha, en la vista previa y en el MP4 */
function azar(semilla: number) {
  let a = (semilla * 2654435761) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const manchas = new Map<string, Path2D[]>();
/** El dibujo de una mancha de tinta en una elipse de semiejes rx y ry: varias masas de borde irregular que se juntan
 *  en una grande, puntas cortas alrededor, trazos que salen disparados en diagonal y muchas gotas que menguan al
 *  alejarse. Todo en el círculo unidad y estirado a la elipse, así cambiar el ancho o el alto no cambia el dibujo.
 *  Cada trozo es su propio camino y se rellenan todos: así los que se cruzan no se vacían entre sí */
export function caminoMancha(semilla: number, rx: number, ry: number): Path2D[] {
  const clave = `${semilla}|${rx.toFixed(1)}|${ry.toFixed(1)}`;
  const hecho = manchas.get(clave); if (hecho) return hecho;
  const r = azar(semilla), out: Path2D[] = [];
  const X = (u: number) => u * rx, Y = (v: number) => v * ry, m = Math.min(rx, ry);
  // una masa: un borde que ondula con puntas estrechas, centrada en (cx, cy) con radio R
  const masa = (cx: number, cy: number, R: number, nPuntas: number) => {
    const armon = [2, 3, 5, 7, 11].map((k) => ({ k, a: (r() - 0.5) * (0.3 / Math.sqrt(k)), f: r() * Math.PI * 2 }));
    const puntas = Array.from({ length: nPuntas }, () => ({ ang: r() * Math.PI * 2, largo: 0.06 + r() ** 2.5 * 0.4, ancho: 0.015 + r() * 0.04 }));
    const rad = (t: number) => {
      let x = 1 + armon.reduce((q, h) => q + h.a * Math.sin(h.k * t + h.f), 0);
      for (const pq of puntas) { const d = Math.abs(((t - pq.ang + Math.PI * 3) % (Math.PI * 2)) - Math.PI); x += pq.largo * Math.exp(-(d * d) / (2 * pq.ancho * pq.ancho)); }
      return x * R;
    };
    const N = 140, pts: [number, number][] = [];
    for (let i = 0; i < N; i++) { const t = (i / N) * Math.PI * 2, q = rad(t) * (0.96 + r() * 0.08); pts.push([cx + Math.cos(t) * q, cy + Math.sin(t) * q]); }
    const P = new Path2D();
    P.moveTo(X((pts[N - 1][0] + pts[0][0]) / 2), Y((pts[N - 1][1] + pts[0][1]) / 2));
    for (let i = 0; i < N; i++) { const a = pts[i], b = pts[(i + 1) % N]; P.quadraticCurveTo(X(a[0]), Y(a[1]), X((a[0] + b[0]) / 2), Y((a[1] + b[1]) / 2)); }
    P.closePath(); out.push(P);
    return rad;
  };
  // la masa grande y otras que la abultan
  const radio0 = masa(0, 0, 0.36, 26);
  for (let i = 0, n = 5 + Math.floor(r() * 4); i < n; i++) {
    const t = r() * Math.PI * 2, d = 0.2 + r() * 0.32;
    masa(Math.cos(t) * d, Math.sin(t) * d, 0.1 + r() * 0.17, 8 + Math.floor(r() * 8));
  }
  const gota = (u: number, v: number, q: number) => { const P = new Path2D(); P.ellipse(X(u), Y(v), q * m, q * m * (0.7 + r() * 0.5), r() * Math.PI, 0, Math.PI * 2); out.push(P); };
  // trazos disparados: una cuña fina que se afina hacia fuera, más o menos hacia fuera del centro
  const trazo = (u: number, v: number, ang: number, largo: number, g: number) => {
    const ux = Math.cos(ang), uy = Math.sin(ang), nx = -uy, ny = ux, P = new Path2D();
    P.moveTo(X(u + nx * g), Y(v + ny * g));
    P.quadraticCurveTo(X(u + ux * largo * 0.5 + nx * g * 0.5), Y(v + uy * largo * 0.5 + ny * g * 0.5), X(u + ux * largo), Y(v + uy * largo));
    P.quadraticCurveTo(X(u + ux * largo * 0.5 - nx * g * 0.5), Y(v + uy * largo * 0.5 - ny * g * 0.5), X(u - nx * g), Y(v - ny * g));
    P.closePath(); out.push(P);
  };
  for (let i = 0, n = 8 + Math.floor(r() * 6); i < n; i++) {
    const t = r() * Math.PI * 2, d0 = radio0(t) * 0.85, largo = Math.max(0.05, Math.min(0.95 - d0, 0.15 + r() * 0.4)), g0 = 0.02 + r() * 0.03;
    trazo(Math.cos(t) * d0, Math.sin(t) * d0, t + (r() - 0.5) * 0.3, largo, g0);
    gota(Math.cos(t) * (d0 + largo + 0.04), Math.sin(t) * (d0 + largo + 0.04), g0 * (0.6 + r() * 0.6));
  }
  // rayas cortas sueltas alrededor, inclinadas casi todas igual (la tinta salió en una dirección)
  const dir = r() * Math.PI;
  for (let i = 0, n = 30 + Math.floor(r() * 20); i < n; i++) {
    const t = r() * Math.PI * 2, d = 0.45 + r() * 0.55;
    trazo(Math.cos(t) * d, Math.sin(t) * d, dir + (r() - 0.5) * 0.6 + (r() < 0.5 ? Math.PI : 0), 0.03 + r() * 0.1, 0.006 + r() * 0.012);
  }
  // gotas: más y más pequeñas cuanto más lejos
  for (let i = 0, n = 140 + Math.floor(r() * 80); i < n; i++) {
    const t = r() * Math.PI * 2, d = 0.35 + r() ** 1.3 * 0.65, q = 0.003 + (1.05 - d) * 0.035 * r() ** 2 + (r() < 0.06 ? 0.025 : 0);
    gota(Math.cos(t) * d, Math.sin(t) * d, q);
  }
  if (manchas.size > 32) manchas.delete(manchas.keys().next().value!);
  manchas.set(clave, out);
  return out;
}

// ---- la tinta de pincel -------------------------------------------------------------------------------------
// La mancha lisa se dibujaba con caminos y parecía de catálogo. La de pincel sale de un campo, como las metabolas: cada
// masa suma R²/d² y la tinta está donde la suma pasa de 1. El campo se tuerce con ruido (bordes que no son curvas
// limpias), se rompe con ruido fino y con rayas en una dirección (pincel seco), se le abren huecos dentro y se apaga
// antes del borde de su caja. Debajo va el papel, otro campo con las mismas masas algo mayores y más lisas. Encima,
// gotas estiradas hacia fuera en rayos, esquirlas con aristas y polvo. Se calcula a medio tamaño (lo caro) y se umbrala
// a tamaño completo (lo barato, con interpolación), una vez por semilla y tamaño.

/** Ruido de valor con semilla, de 0 a 1 (hash entero, sin tablas) */
function hashI(i: number, j: number, s: number) { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function ruidoV(x: number, y: number, s: number, lineal = false) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, ux = lineal ? fx : fx * fx * (3 - 2 * fx), uy = lineal ? fy : fy * fy * (3 - 2 * fy);
  const a = hashI(i, j, s), b = hashI(i + 1, j, s), c = hashI(i, j + 1, s), d = hashI(i + 1, j + 1, s);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm(x: number, y: number, s: number, oct: number, lineal = false) { let v = 0, w = 0.5, t = 0; for (let o = 0; o < oct; o++) { v += w * ruidoV(x, y, s + o * 31, lineal); t += w; x *= 2.03; y *= 2.03; w *= 0.5; } return v / t; }

type Masa = { x: number; y: number; R2: number; lejos: number };
/** Las masas de una mancha: una grande, otras que la abultan y brazos que salen y menguan */
function masasTinta(semilla: number): { masas: Masa[]; dir: number } {
  const r = azar(semilla), M: Masa[] = [], pon = (x: number, y: number, R: number) => M.push({ x, y, R2: R * R, lejos: (3.2 * R) ** 2 });
  pon((r() - 0.5) * 0.06, (r() - 0.5) * 0.06, 0.3);
  for (let i = 0, n = 7 + Math.floor(r() * 5); i < n; i++) { const t = r() * Math.PI * 2, d = 0.15 + r() * 0.4; pon(Math.cos(t) * d, Math.sin(t) * d, 0.07 + r() * 0.12); }
  for (let b = 0, nb = 5 + Math.floor(r() * 4); b < nb; b++) {
    let t = r() * Math.PI * 2, d = 0.25 + r() * 0.1, R = 0.06 + r() * 0.05;
    while (d < 0.92 && R > 0.012) { pon(Math.cos(t) * d, Math.sin(t) * d, R); d += R * (1.1 + r() * 0.8); R *= 0.72 + r() * 0.15; t += (r() - 0.5) * 0.18; }
  }
  return { masas: M, dir: r() * Math.PI };
}
function campo(M: Masa[], x: number, y: number, k: number) {
  let f = 0;
  for (const m of M) { const dx = x - m.x * k, dy = y - m.y * k, d2 = dx * dx + dy * dy; if (d2 < m.lejos * k * k) f += (m.R2 * k * k) / (d2 + 1e-4); }
  return f;
}

const tintas = new Map<string, OffscreenCanvas>();
/** La mancha de pincel a w × h píxeles, ya con su papel y sus gotas */
export function lienzoTinta(F: Forma, w: number, h: number): OffscreenCanvas {
  w = Math.max(8, w); h = Math.max(8, h);
  const sem = F.semilla ?? 1, den = F.densidad ?? 1, tinta = F.relleno ?? '#000000', papel = F.papel;
  const clave = `${sem}|${w}x${h}|${tinta}|${papel ?? ''}|${den}|${F.papelX ?? ''}`;
  const hecho = tintas.get(clave); if (hecho) return hecho;
  const { masas, dir } = masasTinta(sem), papelM = masasTinta(sem + 101).masas;
  const gw = Math.ceil(w / 2) + 1, gh = Math.ceil(h / 2) + 1, fI = new Float32Array(gw * gh), fP = papel ? new Float32Array(gw * gh) : null;
  const cs = Math.cos(dir), sn = Math.sin(dir), px0 = F.papelX ?? -0.14;
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const u = (i / (gw - 1)) * 2 - 1, v = (j / (gh - 1)) * 2 - 1, rr = Math.sqrt(u * u + v * v);
    if (rr > 1.02) continue;
    const borde = rr < 0.82 ? 1 : Math.max(0, (1.0 - rr) / 0.18);
    // el campo torcido dos veces: una ancha que deforma la masa y otra fina que le saca picos
    let wx = u + 0.12 * (fbm(u * 2.2 + 5.3, v * 2.2 + 1.7, sem, 3) - 0.5) * 2, wy = v + 0.12 * (fbm(u * 2.2 + 9.1, v * 2.2 + 3.9, sem + 7, 3) - 0.5) * 2;
    wx += 0.035 * (ruidoV(u * 9, v * 9, sem + 61, true) - 0.5) * 2; wy += 0.035 * (ruidoV(u * 9 + 4, v * 9 + 4, sem + 67, true) - 0.5) * 2;
    let f = campo(masas, wx, wy, 1);
    // borde rasgado: ruido de aristas (sin suavizar, deja esquinas), picos en rayos desde el centro y rayas de pincel seco
    const ar = fbm(u * 16 + 2.1, v * 16 + 8.4, sem + 13, 3, true), an = Math.atan2(v, u);
    const pico = ruidoV(an * 13 + 40, rr * 1.4, sem + 71), ra = ruidoV((u * cs + v * sn) * 3, (-u * sn + v * cs) * 34, sem + 29);
    const cerca = f > 0.45 && f < 3 ? 1 : 0.3;
    f *= 1 + 0.5 * (ar - 0.5) * 2 + cerca * (0.85 * (pico - 0.5) * 2 * Math.min(1, rr * 1.6) + 0.4 * (ra - 0.55));
    // huecos dentro, pocos, pequeños y con aristas
    const hu = fbm(u * 13 + 3.3, v * 13 + 6.6, sem + 41, 2, true);
    if (hu > 0.72 && f > 1.4) { const k = Math.min(1, (hu - 0.72) / 0.04); f = f * (1 - k) + 0.6 * k; }
    fI[j * gw + i] = f * borde;
    if (fP) {
      // el papel: otras masas, más grandes, corridas hacia un lado. Asoma entre la tinta y lo de al lado, no la rodea
      const qx = u - px0 + 0.07 * (fbm(u * 1.6 + 1.1, v * 1.6 + 4.2, sem + 3, 2) - 0.5) * 2, qy = v + 0.07 * (fbm(u * 1.6 + 7.7, v * 1.6 + 2.2, sem + 5, 2) - 0.5) * 2;
      fP[j * gw + i] = campo(papelM, qx, qy, 1.12) * 0.95 * (1 + 0.3 * (ar - 0.5) * 2) * borde;
    }
  }
  const c = new OffscreenCanvas(w, h), ctx = c.getContext('2d')!, img = ctx.createImageData(w, h), D = img.data;
  const hx = (x: string, k: number) => parseInt(x.replace('#', '').slice(k, k + 2), 16);
  const ti = [hx(tinta, 0), hx(tinta, 2), hx(tinta, 4)], pa = papel ? [hx(papel, 0), hx(papel, 2), hx(papel, 4)] : [0, 0, 0];
  const muestra = (G: Float32Array, x: number, y: number) => {
    const gx = (x / (w - 1)) * (gw - 1), gy = (y / (h - 1)) * (gh - 1), i = Math.min(gw - 2, Math.floor(gx)), j = Math.min(gh - 2, Math.floor(gy)), a = gx - i, b = gy - j;
    const p = j * gw + i; return (G[p] * (1 - a) + G[p + 1] * a) * (1 - b) + (G[p + gw] * (1 - a) + G[p + gw + 1] * a) * b;
  };
  // el ancho del filo: unos 1,2 píxeles, medido con lo que cambia el campo de un píxel al siguiente
  const filo = (G: Float32Array, x: number, y: number, f: number) => {
    const g = Math.abs(muestra(G, Math.min(w - 1, x + 1), y) - f) + Math.abs(muestra(G, x, Math.min(h - 1, y + 1)) - f);
    return Math.max(1e-3, g * 0.9);
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fi = muestra(fI, x, y), ai = Math.min(1, Math.max(0, (fi - 1) / filo(fI, x, y, fi) + 0.5));
    let ap = 0;
    if (fP) { const fp = muestra(fP, x, y); ap = Math.min(1, Math.max(0, (fp - 1) / filo(fP, x, y, fp) + 0.5)); }
    const A = ai + ap * (1 - ai); if (A <= 0) continue;
    const o = (y * w + x) * 4;
    for (let k = 0; k < 3; k++) D[o + k] = Math.round((ti[k] * ai + pa[k] * ap * (1 - ai)) / A);
    D[o + 3] = Math.round(A * 255);
  }
  ctx.putImageData(img, 0, 0);
  // gotas, esquirlas y polvo, en tinta, por encima
  const r = azar(sem * 7 + 3), rx = w / 2, ry = h / 2, m = Math.min(rx, ry);
  ctx.translate(rx, ry); ctx.fillStyle = tinta;
  // una gota es un borde que ondula, estirada hacia fuera; una esquirla, un trozo con aristas, como de roca rota
  const trozo = (cx: number, cy: number, q: number, estira: number, giro: number, aristas: boolean) => {
    const n = aristas ? 6 + Math.floor(r() * 4) : 12, R = q * m, f0 = r() * 6.283, a1 = 0.18 + r() * 0.2;
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + (aristas ? (r() - 0.5) * 0.7 : 0);
      const rad = R * (aristas ? 0.55 + r() * 0.7 : 1 + a1 * Math.sin(3 * a + f0) * 0.6 + (r() - 0.5) * 0.18);
      const lx = Math.cos(a) * rad * estira, ly = Math.sin(a) * rad, X = cx + lx * Math.cos(giro) - ly * Math.sin(giro), Y = cy + lx * Math.sin(giro) + ly * Math.cos(giro);
      if (k) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
    }
    ctx.closePath(); ctx.fill();
  };
  const en = (d: number, t: number) => [Math.cos(t) * d * rx, Math.sin(t) * d * ry] as const;
  for (let i = 0, n = Math.round((14 + r() * 8) * den); i < n; i++) {
    const t = r() * Math.PI * 2; let d = 0.52 + r() * 0.15, q = 0.018 + r() * 0.026;
    while (d < 0.99 && q > 0.003) { const [x, y] = en(d, t + (r() - 0.5) * 0.05); trozo(x, y, q, 1.2 + r() * 1.2, t, false); d += q * (2.5 + r() * 4); q *= 0.62 + r() * 0.2; }
  }
  for (let i = 0, n = Math.round((120 + r() * 50) * den); i < n; i++) { const d = 0.4 + r() ** 0.9 * 0.55, t = r() * Math.PI * 2, [x, y] = en(d, t); trozo(x, y, 0.004 + r() ** 2 * 0.055 * (1.2 - d), 0.7 + r() * 0.8, r() * 6.283, true); }
  for (let i = 0, n = Math.round((200 + r() * 120) * den); i < n; i++) { const d = 0.4 + r() ** 0.8 * 0.6, t = r() * Math.PI * 2, [x, y] = en(d, t); trozo(x, y, 0.0018 + (1 - d) * 0.01 * r() ** 2, 1 + r(), t, r() < 0.5); }
  if (tintas.size > 12) tintas.delete(tintas.keys().next().value!);
  tintas.set(clave, c);
  return c;
}

/** Ruido de valor con varias octavas, en gris sobre transparente: las nubes del fondo. Se hace una vez por semilla y
 *  se repite en mosaico sin costuras (la rejilla da la vuelta) */
const nubes = new Map<number, OffscreenCanvas>();
function texturaNubes(semilla: number): OffscreenCanvas {
  const hecho = nubes.get(semilla); if (hecho) return hecho;
  const T = 256, c = new OffscreenCanvas(T, T), ctx = c.getContext('2d')!, img = ctx.createImageData(T, T), r = azar(semilla);
  const octavas = [8, 16, 32, 64].map((n) => ({ n, g: Float32Array.from({ length: n * n }, () => r()) }));
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    let v = 0, peso = 0, w = 1;
    for (const o of octavas) {
      const fx = (x / T) * o.n, fy = (y / T) * o.n, ix = Math.floor(fx), iy = Math.floor(fy);
      const sx = fx - ix, sy = fy - iy, ux = sx * sx * (3 - 2 * sx), uy = sy * sy * (3 - 2 * sy);
      const g = (a: number, b: number) => o.g[((b + o.n) % o.n) * o.n + ((a + o.n) % o.n)];
      v += w * ((g(ix, iy) * (1 - ux) + g(ix + 1, iy) * ux) * (1 - uy) + (g(ix, iy + 1) * (1 - ux) + g(ix + 1, iy + 1) * ux) * uy);
      peso += w; w *= 0.5;
    }
    v /= peso; const a = Math.max(0, Math.min(1, (v - 0.42) * 2.4));
    const i = (y * T + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(a * 255);
  }
  ctx.putImageData(img, 0, 0);
  nubes.set(semilla, c);
  return c;
}

const lienzosFondo = new Map<string, OffscreenCanvas>();
/** El fondo de color: el degradado en el ángulo pedido, nubes blancas que se desplazan y una franja de luz que cruza
 *  despacio. Se pinta a medio tamaño (es blando) y se estira al lienzo. t en segundos desde el principio del clip */
function pintarFondo(pintor: Pintor, c: ClipForma, m: ReturnType<typeof medidas>, t: number) {
  const F = c.forma, W = pintor.ancho, H = pintor.alto;
  const w = Math.max(2, Math.round(W / 2)), h = Math.max(2, Math.round(H / 2));
  const mueve = F.mueve ?? 1, quieto = !mueve || F.textura === 'ninguna';
  const clave = quieto ? `${JSON.stringify(F)}|${w}x${h}` : c.id;
  let lz = lienzosFondo.get(clave);
  if (lz && quieto) { pintor.capa(lz, { cx: m.cx, cy: m.cy, w: m.w, h: m.h, rot: m.rot }, m.op * (F.rellenoOp ?? 1)); return; }
  if (!lz || lz.width !== w || lz.height !== h) { lz = new OffscreenCanvas(w, h); if (lienzosFondo.size > 16) lienzosFondo.delete(lienzosFondo.keys().next().value!); lienzosFondo.set(clave, lz); }
  const ctx = lz.getContext('2d')!;
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  if (F.textura === 'galaxia') { pintarGalaxia(ctx, F, w, h, t * mueve); pintor.capa(lz, { cx: m.cx, cy: m.cy, w: m.w, h: m.h, rot: m.rot }, m.op * (F.rellenoOp ?? 1)); return; }
  const a = ((F.angulo ?? 0) * Math.PI) / 180, dx = (Math.cos(a) * w) / 2, dy = (Math.sin(a) * h) / 2;
  const g = ctx.createLinearGradient(w / 2 - dx, h / 2 - dy, w / 2 + dx, h / 2 + dy);
  g.addColorStop(0, F.relleno ?? '#FFFFFF'); g.addColorStop(1, F.relleno2 ?? F.relleno ?? '#FFFFFF');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  if (F.textura !== 'ninguna') {
    const tx = texturaNubes(F.semilla ?? 1), esc = h / 140, tw = tx.width * esc, th = tx.height * esc;
    // dos capas de nubes a distinta escala y velocidad: más grandes y lentas detrás
    for (const [k, v, op] of [[1.6, 0.012, 0.32], [1, 0.03, 0.26]] as const) {
      const ox = ((t * v * mueve * w) % (tw * k) + tw * k) % (tw * k), oy = ((t * v * 0.35 * mueve * h) % (th * k) + th * k) % (th * k);
      ctx.globalAlpha = op; ctx.globalCompositeOperation = 'screen';
      for (let y = -oy; y < h; y += th * k) for (let x = -ox; x < w; x += tw * k) ctx.drawImage(tx, x, y, tw * k, th * k);
    }
    // brillos: puntos de luz que titilan y suben despacio, como chispas delante de un fuego
    if (F.textura === 'brillos') {
      const r = azar((F.semilla ?? 1) * 7919);
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 70; i++) {
        const x0 = r() * w, y0 = r() * h, vel = 0.02 + r() * 0.05, fase = r() * 6.283, tam = (0.002 + r() ** 3 * 0.012) * h;
        const y = ((y0 - t * vel * mueve * h) % h + h) % h, a = Math.max(0, 0.35 + 0.65 * Math.sin(t * (1.5 + r() * 2) + fase));
        const g = ctx.createRadialGradient(x0, y, 0, x0, y, tam * 4);
        g.addColorStop(0, `rgba(255,255,240,${(0.9 * a).toFixed(3)})`); g.addColorStop(0.25, `rgba(255,240,200,${(0.35 * a).toFixed(3)})`); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(x0 - tam * 4, y - tam * 4, tam * 8, tam * 8);
      }
    }
    // una franja de luz en diagonal que cruza el cuadro cada pocos segundos
    const per = 6 / Math.max(0.1, mueve), u = ((t % per) / per) * 1.6 - 0.3;
    const lx = u * w, luz = ctx.createLinearGradient(lx - w * 0.12, 0, lx + w * 0.12, h * 0.35);
    luz.addColorStop(0, 'rgba(255,255,255,0)'); luz.addColorStop(0.5, 'rgba(255,255,255,0.22)'); luz.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalAlpha = 1; ctx.fillStyle = luz; ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
  }
  pintor.capa(lz, { cx: m.cx, cy: m.cy, w: m.w, h: m.h, rot: m.rot }, m.op * (F.rellenoOp ?? 1));
}

// ---- galaxia: el fondo de las tarjetas de «Everyone Joins The Battle». Luz en el centro (relleno) que se
// oscurece hacia los bordes (relleno2), una nebulosa en diagonal hecha de ruido y estrellas que titilan. La nebulosa se
// calcula una vez por tamaño y semilla; las estrellas se pintan en cada fotograma

const nebulosas = new Map<string, OffscreenCanvas>();
function nebulosa(semilla: number, w: number, h: number): OffscreenCanvas {
  const clave = `${semilla}|${w}x${h}`, hecho = nebulosas.get(clave); if (hecho) return hecho;
  const q = 4, gw = Math.ceil(w / q), gh = Math.ceil(h / q), c = new OffscreenCanvas(gw, gh), ctx = c.getContext('2d')!, img = ctx.createImageData(gw, gh), r = azar(semilla * 13 + 5);
  const ang = -0.35 + (r() - 0.5) * 0.5, cs = Math.cos(ang), sn = Math.sin(ang), off = (r() - 0.5) * 0.3;
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const u = x / gw - 0.5, v = (y / gh - 0.5) * (h / w);
    const a = u * cs + v * sn, b = -u * sn + v * cs - off;
    const nb = fbm(a * 5 + 3, b * 9 + 1, semilla + 17, 5), banda = Math.exp(-((b + (nb - 0.5) * 0.12) ** 2) / 0.006);
    const k = Math.max(0, Math.min(1, banda * (0.2 + 1.8 * (fbm(a * 14, b * 14, semilla + 23, 4) - 0.38))));
    const o = (y * gw + x) * 4; img.data[o] = 255; img.data[o + 1] = 236; img.data[o + 2] = 250; img.data[o + 3] = Math.round(k * 200);
  }
  ctx.putImageData(img, 0, 0);
  if (nebulosas.size > 6) nebulosas.delete(nebulosas.keys().next().value!);
  nebulosas.set(clave, c);
  return c;
}

function pintarGalaxia(ctx: OffscreenCanvasRenderingContext2D, F: Forma, w: number, h: number, t: number) {
  const g = ctx.createRadialGradient(w * 0.42, h * 0.45, 0, w * 0.42, h * 0.45, Math.hypot(w, h) * 0.62);
  g.addColorStop(0, F.relleno ?? '#B8F5C0'); g.addColorStop(1, F.relleno2 ?? '#1E7A2E');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 1; ctx.drawImage(nebulosa(F.semilla ?? 1, w, h), 0, 0, w, h);
  const r = azar((F.semilla ?? 1) * 31 + 7);
  ctx.globalAlpha = 1;
  for (let i = 0; i < 1400; i++) {
    const x = r() * w, y = r() * h, tam = (0.0005 + r() ** 5 * 0.0045) * h, fase = r() * 6.283, vel = 1 + r() * 3;
    const a = Math.max(0, 0.55 + 0.45 * Math.sin(t * vel + fase)) * (0.55 + r() * 0.45);
    ctx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
    ctx.fillRect(x - tam, y - tam, tam * 2, tam * 2);
    if (tam > 0.0026 * h) {   // las grandes, con cruz de luz
      ctx.fillStyle = `rgba(255,255,255,${(a * 0.45).toFixed(3)})`;
      ctx.fillRect(x - tam * 5, y - tam * 0.3, tam * 10, tam * 0.6); ctx.fillRect(x - tam * 0.3, y - tam * 5, tam * 0.6, tam * 10);
    }
  }
  ctx.globalCompositeOperation = 'source-over';
}
