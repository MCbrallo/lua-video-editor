// Lua · texto con Canvas 2D (que en Chromium es skia, como el texto). Cada clip de texto se dibuja una
// vez por tamaño de lienzo y se guarda. Los estilos se dibujan como la clase `Rotulo` de su compositor
// , con las mismas medidas, para que un estilo salga igual en los dos.
import { lienzosFijos } from './fijas';
import type { AjustesRotulo, ClipTexto, EstiloRotulo, EstiloTexto } from './tipos';
import { valor } from './curvas';

export const nombreFuente = (ruta: string) => ruta.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, '');

function preparar(t: string, E: EstiloRotulo) {
  if (E.mayusculas) t = t.toLocaleUpperCase('es');
  if (E.minusculas) t = t.toLocaleLowerCase('es');
  if (E.sin_puntuacion) t = t.replace(/[.,;:!?¡¿«»"]+/g, '');
  return t;
}

/** Un color entre a y b (k de 0 a 1), en #rrggbb */
function mezclar(a: string, b: string, k: number) {
  const p = (h: string, i: number) => parseInt(h.replace('#', '').slice(i, i + 2), 16);
  return '#' + [0, 2, 4].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * k).toString(16).padStart(2, '0')).join('');
}

function rgba(h: string, a = 1) {
  const x = h.replace('#', '');
  return `rgba(${parseInt(x.slice(0, 2), 16)},${parseInt(x.slice(2, 4), 16)},${parseInt(x.slice(4, 6), 16)},${a})`;
}

export interface Dibujado {
  lienzo: OffscreenCanvas;   // del tamaño del lienzo de la secuencia
  cx: number;                // centro del bloque, para escalar alrededor de él
  cy: number;
  /** lo que ocupa el bloque (con su caja si la lleva), en píxeles del lienzo: izquierda, arriba, derecha, abajo */
  caja: [number, number, number, number];
  /** alto de la letra de la primera línea, en píxeles del lienzo (para escribir el rótulo en el sitio) */
  px: number;
  /** dónde quedó cada línea, para las animaciones que la dibujan por partes (motor/textoAnim.ts): el texto ya
   *  preparado, su x de inicio, su línea base, ancho, letra, tinta de arriba y abajo, la letra en CSS y su color */
  lineas?: LineaDibujada[];
  /** lo que se corrió el bloque al dibujarlo para que cupiera en el lienzo (cy ya lo lleva). Sin él, nada */
  dy?: number;
  /** lo mismo a lo ancho */
  dx?: number;
  /** cabos: con caja de fondo, el texto solo y cómo es la caja, para que las animaciones que recortan el texto
   *  (subir, máquina de escribir, palabra a palabra) dejen la caja entera (motor/textoAnim.ts) */
  soloTexto?: OffscreenCanvas;
  fondo?: { rect: [number, number, number, number]; radio: number; color: string };
}
export interface LineaDibujada { t: string; x: number; base: number; w: number; px: number; arriba: number; abajo: number; fuente: string; color: string;
  /** espaciado entre letras en píxeles, para medir dónde cae cada letra (animación letra a letra) */
  ls?: number }

/** El estilo con lo cambiado encima. La letra cambiada vale para todo el rótulo (activa e inactiva) */
export function conAjustes(E: EstiloRotulo, A?: AjustesRotulo): EstiloRotulo {
  if (!A) return E;
  const x: EstiloRotulo = { ...E };
  if (A.color) x.color = A.color;
  if (A.fuente) { x.fuente = A.fuente; delete x.fuente_activa; delete x.fuente_inactiva; }
  if (A.tam && A.tam !== 1) { x.alto_pct = E.alto_pct * A.tam; if (E.ajustar_ancho) { x.ancho_pct = (E.ancho_pct ?? 85) * A.tam; x.alto_max_pct = (E.alto_max_pct ?? 30) * A.tam; } }
  return x;
}

type Aspecto = { degradado?: string; inclinar?: number; espaciado?: number; contorno?: { px: number; color: string }; sombra?: AjustesRotulo['sombra'];
  contorno2?: AjustesRotulo['contorno2']; extrusion?: AjustesRotulo['extrusion'] };
/** smash: el aspecto de la letra (degradado, inclinación, espaciado, contorno y sombra) encima del estilo. Los
 *  píxeles van con 1080 de lado corto y se pasan al lienzo con S */
function aspecto(E: EstiloRotulo, a: Aspecto | undefined, S: number): EstiloRotulo {
  if (!a) return E;
  const x: EstiloRotulo = { ...E };
  if (a.degradado !== undefined) x.degradado = a.degradado || undefined;
  if (a.inclinar !== undefined) x.inclinar = a.inclinar;
  if (a.espaciado !== undefined) x.espaciado = a.espaciado;
  if (a.contorno) x.contorno = a.contorno.px > 0 ? { px: a.contorno.px * S, color: a.contorno.color } : undefined;
  if (a.sombra) x.sombra = a.sombra.alpha > 0 ? { dx: a.sombra.dx * S, dy: a.sombra.dy * S, blur: a.sombra.blur * S, alpha: a.sombra.alpha, color: a.sombra.color } : undefined;
  if (a.contorno2) x.contorno2 = a.contorno2.px > 0 ? { px: a.contorno2.px * S, color: a.contorno2.color } : undefined;
  if (a.extrusion) x.extrusion = a.extrusion.px > 0 ? { ...a.extrusion, px: a.extrusion.px * S } : undefined;
  return x;
}

/** El estilo de la última línea con lo que cambia `ultima` (otro tamaño, color o letra). Su tamaño va por
 *  escala_segunda, que es lo que mira tamano() en las líneas de después de la primera */
function deUltima(E: EstiloRotulo, A?: AjustesRotulo): EstiloRotulo {
  const u = A?.ultima;
  if (!u) return E;
  const x: EstiloRotulo = { ...E };
  if (u.tam) x.escala_segunda = u.tam;
  if (u.color) x.color = u.color;
  if (u.fuente) { x.fuente = u.fuente; delete x.fuente_activa; delete x.fuente_inactiva; }
  return x;
}

/** Una línea con un estilo, de alto `px`, con la línea base en `y` y el bloque empezando en `x`. */
function linea(ctx: OffscreenCanvasRenderingContext2D, t: string, E: EstiloRotulo, px: number, x: number, y: number, ac?: { rangos: [number, number][]; color: string }) {
  const fam = nombreFuente(E.fuente_inactiva ?? E.fuente);
  ctx.font = `${px}px "${fam}"`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const sh = E.sombra, ct = E.contorno;
  // smash: espaciado entre letras, inclinación alrededor de la línea base y relleno en degradado
  ctx.save();
  ctx.letterSpacing = `${((E.espaciado ?? 0) * px).toFixed(2)}px`;
  const sk = Math.tan(((E.inclinar ?? 0) * Math.PI) / 180);
  if (sk) ctx.transform(1, 0, -sk, 1, sk * y, 0);
  if (sh) {
    ctx.save();
    ctx.filter = `blur(${Math.max(0.1, sh.blur ?? 8)}px)`;   // skia MakeBlur usa sigma y el blur de CSS también
    ctx.fillStyle = rgba(sh.color ?? '#000000', sh.alpha ?? 0.7);
    ctx.fillText(t, x + (sh.dx ?? 0), y + (sh.dy ?? 0));
    ctx.restore();
  }
  // arte de palabra: la extrusión es la letra repetida paso a paso hacia el ángulo, con su contorno, de la más lejana a
  // la más cercana. Con degradado, la de atrás lleva el segundo color (un bloque que se oscurece al fondo)
  const ex = E.extrusion, c2 = E.contorno2, borde = (ct?.px ?? 0) + (c2?.px ?? 0);
  if (ex?.px) {
    const an = (ex.angulo * Math.PI) / 180, n = Math.max(1, Math.ceil(ex.px));
    ctx.lineJoin = 'round';
    for (let i = n; i >= 1; i--) {
      const ox = Math.cos(an) * i, oy = Math.sin(an) * i, k = i / n;
      const col = ex.degradado ? mezclar(ex.color, ex.degradado, k) : ex.color;
      ctx.fillStyle = ctx.strokeStyle = rgba(col, 1);
      if (borde > 0) { ctx.lineWidth = borde * 2; ctx.strokeText(t, x + ox, y + oy); }
      ctx.fillText(t, x + ox, y + oy);
    }
  }
  if (c2?.px) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = borde * 2;
    ctx.strokeStyle = rgba(c2.color ?? '#000000', 1);
    ctx.strokeText(t, x, y);
  }
  if (ct?.px) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = ct.px * 2;
    ctx.strokeStyle = rgba(ct.color ?? '#000000', 1);
    ctx.strokeText(t, x, y);
  }
  if (E.degradado) {
    const g = ctx.createLinearGradient(0, y - px * 0.72, 0, y + px * 0.04);
    g.addColorStop(0, rgba(E.color, 1)); g.addColorStop(1, rgba(E.degradado, 1));
    ctx.fillStyle = g;
  } else ctx.fillStyle = rgba(E.color, 1);
  ctx.fillText(t, x, y);
  // tráiler: las palabras de acento se rellenan encima con su color, con la misma letra, espaciado e inclinación.
  // El contorno y la extrusión son los de todo el rótulo, así la palabra no se descoloca ni cambia de grosor
  if (ac?.rangos.length) {
    ctx.fillStyle = rgba(ac.color, 1);
    for (const [a, b] of ac.rangos) ctx.fillText(t.slice(a, b), x + ctx.measureText(t.slice(0, a)).width, y);
  }
  ctx.restore();
}

/** Las palabras de acento de cada línea como trozos de letras [desde, hasta). Se cuentan desde 0 en todo el texto */
function rangosAcento(lineas: string[], A?: AjustesRotulo) {
  const quiere = new Set(A?.acento?.palabras ?? []);
  let n = 0;
  return lineas.map((l) => {
    const r: [number, number][] = [];
    for (const m of l.matchAll(/\S+/g)) { if (quiere.has(n)) r.push([m.index ?? 0, (m.index ?? 0) + m[0].length]); n++; }
    return r;
  });
}

function medir(ctx: OffscreenCanvasRenderingContext2D, t: string, E: EstiloRotulo, px: number) {
  ctx.font = `${px}px "${nombreFuente(E.fuente)}"`;
  ctx.letterSpacing = `${((E.espaciado ?? 0) * px).toFixed(2)}px`;
  const m = ctx.measureText(t);
  let w = m.width;
  if (E.fuente_activa) { ctx.font = `${px}px "${nombreFuente(E.fuente_activa)}"`; w = Math.max(w, ctx.measureText(t).width); }
  ctx.letterSpacing = '0px';
  // la inclinación saca la parte de arriba hacia la derecha: cuenta en el ancho para que no se corte ni se descentre
  if (E.inclinar) w += Math.abs(Math.tan((E.inclinar * Math.PI) / 180)) * m.actualBoundingBoxAscent * 0.5;
  return { w, asc: m.fontBoundingBoxAscent, desc: m.fontBoundingBoxDescent, aAsc: m.actualBoundingBoxAscent, aDesc: m.actualBoundingBoxDescent };
}

/** El tamaño de letra de un rótulo. Si el estilo ajusta al ancho, la letra crece hasta ocupar `ancho_pct` sin pasar
 *  de `alto_max_pct` (Rotulo). */
function tamano(ctx: OffscreenCanvasRenderingContext2D, t: string, E: EstiloRotulo, W: number, H: number, segunda = false) {
  let px = (E.alto_pct / 100) * H;
  if (E.ajustar_ancho) {
    const ancho = ((E.ancho_pct ?? 85) / 100) * W;
    px = Math.min((px * ancho) / Math.max(1, medir(ctx, t, E, px).w), ((E.alto_max_pct ?? 30) / 100) * H);
  }
  return segunda ? px * (E.escala_segunda ?? 1) : px;
}

function rotuloConEstilo(texto: string, E0: EstiloRotulo, W: number, H: number, A?: AjustesRotulo): Dibujado {
  // smash: con ancho máximo, si el bloque no cabe se dibuja otra vez con la letra más pequeña en proporción
  if (A?.anchoMax) {
    const sin = { ...A, anchoMax: undefined }, d = rotuloConEstilo(texto, E0, W, H, sin), w = d.caja[2] - d.caja[0], lim = A.anchoMax * W;
    if (w <= lim) return d;
    const k = (lim / w) * 0.99;
    return rotuloConEstilo(texto, { ...E0, alto_pct: E0.alto_pct * k, ...(E0.ancho_pct ? { ancho_pct: E0.ancho_pct * k } : {}), ...(E0.alto_max_pct ? { alto_max_pct: E0.alto_max_pct * k } : {}) }, W, H, sin);
  }
  const S = Math.min(W, H) / 1080;
  const E = aspecto(conAjustes(E0, A), A, S);
  const c = new OffscreenCanvas(W, H);
  const ctx = c.getContext('2d')!;
  const cx = W / 2, cy = ((E.posicion_y_pct ?? 40) / 100) * H;
  const lineas = texto.split('\n').map((l) => preparar(l, E));
  // primero se maqueta (dónde va cada línea) y después se pinta, para poner la caja debajo
  let L: { l: string; px: number; w: number; base: number; arriba: number; abajo: number; E?: EstiloRotulo }[];
  // la última línea puede ir con otro tamaño, color o letra (nombre y cargo, cita y autor)
  // smash: la última línea con su color propio no hereda el degradado de las demás, salvo que lo pida
  const Eu = lineas.length > 1 ? aspecto(A?.ultima?.color && A.ultima.degradado === undefined ? { ...deUltima(E, A), degradado: undefined } : deUltima(E, A), A?.ultima, S) : E, Ek = (k: number) => (k === lineas.length - 1 ? Eu : E);
  if (lineas.length === 1) {
    // maquetar() con una sola palabra (una_linea): la base a asc·0,82 y el alto del bloque asc·0,82 + desc·0,6
    const px = tamano(ctx, lineas[0], E, W, H);
    const m = medir(ctx, lineas[0], E, px);
    const bh = m.asc * 0.82 + m.desc * 0.6, base = cy - bh / 2 + m.asc * 0.82;
    L = [{ l: lineas[0], px, w: m.w, base, arriba: base - m.aAsc, abajo: base + m.aDesc }];
  } else {
    // Varias líneas, apiladas por la caja de la letra y solapadas un 30 % de la altura de la siguiente
    // la última con su tamaño propio: en tamano() la escala de la segunda sale de su estilo (deUltima)
    const M = lineas.map((l, k) => { const Ex = Ek(k), px = tamano(ctx, l, Ex, W, H, k > 0); return { l, px, m: medir(ctx, l, Ex, px), E: Ex }; });
    // el aire entre líneas: el pedido o el solape del 30 %. Con aire pedido, una línea vacía cuenta con el alto de
    // la letra (sin él, como siempre)
    const sep = A?.separacion;
    const altoT = (x: typeof M[number]) => (x.l.trim() || sep === undefined ? x.m.aAsc + x.m.aDesc : x.px * 0.7);
    const tops: number[] = [0];
    for (let k = 1; k < M.length; k++) {
      const a = M[k - 1], b = M[k];
      tops.push(tops[k - 1] + altoT(a) + (sep !== undefined ? sep : -0.3) * altoT(b));
    }
    const alto = tops[M.length - 1] + altoT(M[M.length - 1]);
    L = M.map((x, k) => { const base = cy - alto / 2 + tops[k] + (x.l.trim() || sep === undefined ? x.m.aAsc : x.px * 0.7); return { l: x.l, px: x.px, w: x.m.w, base, arriba: base - x.m.aAsc, abajo: base + x.m.aDesc, E: x.E }; });
  }
  // un bloque alto con su estilo cerca de un borde (la etiqueta va al 7 %) se saldría del lienzo y saldría cortado. Se
  // dibuja corrido dentro del lienzo y geometriaTexto lo devuelve a su sitio con dy, así no se ve ningún cambio
  const marg = L[0].px * 0.6, arr = Math.min(...L.map((x) => x.arriba)) - marg, aba = Math.max(...L.map((x) => x.abajo)) + marg;
  const dy = aba - arr > H ? 0 : arr < 0 ? -arr : aba > H ? H - aba : 0;
  if (dy) L = L.map((x) => ({ ...x, base: x.base + dy, arriba: x.arriba + dy, abajo: x.abajo + dy }));
  // alineación dentro del bloque, que va centrado en cx y mide lo que la línea más larga. Anclado a un lado, ese borde
  // del bloque se queda en cx y el texto crece hacia el otro (el giro y la escala siguen siendo alrededor de cx)
  const ancho = Math.max(...L.map((x) => x.w)), al = A?.alinear ?? 'centro';
  let bx = A?.anclar && al === 'izquierda' ? cx + ancho / 2 : A?.anclar && al === 'derecha' ? cx - ancho / 2 : cx;
  // lo mismo a lo ancho: anclado a un lado, el bloque empieza en el centro del lienzo y una línea larga se saldría
  const mx = L[0].px * 0.6, izq = bx - ancho / 2 - mx, der = bx + ancho / 2 + mx;
  const dx = der - izq > W ? 0 : izq < 0 ? -izq : der > W ? W - der : 0;
  bx += dx;
  const xDe = (w: number) => (al === 'izquierda' ? bx - ancho / 2 : al === 'derecha' ? bx + ancho / 2 - w : bx - w / 2);
  let caja: [number, number, number, number] = [bx - ancho / 2, Math.min(...L.map((x) => x.arriba)), bx + ancho / 2, Math.max(...L.map((x) => x.abajo))];
  let fondo: Dibujado['fondo'], solo: OffscreenCanvas | undefined;
  if (A?.caja && A.caja.opacidad > 0) {
    // la caja deja aire proporcional a la letra: medio cuerpo a los lados y un tercio arriba y abajo
    const px = L[0].px, pw = px * 0.45, ph = px * 0.28;
    caja = [caja[0] - pw, caja[1] - ph, caja[2] + pw, caja[3] + ph];
    fondo = { rect: [...caja], radio: px * 0.18, color: rgba(A.caja.color, A.caja.opacidad) };
    pintarFondo(ctx, fondo);
    // el texto aparte, y encima de la caja (cabos)
    solo = new OffscreenCanvas(W, H);
  }
  const ct = solo ? solo.getContext('2d')! : ctx;
  const RA = A?.acento?.palabras.length ? rangosAcento(L.map((x) => x.l), A) : null;
  L.forEach((x, k) => linea(ct, x.l, x.E ?? E, x.px, xDe(x.w), x.base, RA ? { rangos: RA[k], color: A!.acento!.color } : undefined));
  if (solo) ctx.drawImage(solo, 0, 0);
  const lineasD = L.map((x) => { const Ex = x.E ?? E; return { t: x.l, x: xDe(x.w), base: x.base, w: x.w, px: x.px, arriba: x.arriba, abajo: x.abajo,
    fuente: `${x.px}px "${nombreFuente(Ex.fuente_inactiva ?? Ex.fuente)}"`, color: Ex.color, ls: (Ex.espaciado ?? 0) * x.px }; });
  return { lienzo: c, cx: cx + dx, cy: cy + dy, caja, px: L[0].px, lineas: lineasD, ...(dy ? { dy } : {}), ...(dx ? { dx } : {}), ...(solo ? { soloTexto: solo, fondo } : {}) };
}

/** La caja de fondo de un rótulo */
export function pintarFondo(ctx: OffscreenCanvasRenderingContext2D, f: NonNullable<Dibujado['fondo']>) {
  ctx.fillStyle = f.color;
  ctx.beginPath();
  ctx.roundRect(f.rect[0], f.rect[1], f.rect[2] - f.rect[0], f.rect[3] - f.rect[1], f.radio);
  ctx.fill();
}

function textoSimple(clip: ClipTexto, st: EstiloTexto, W: number, H: number): Dibujado {
  const k = W / 1080;
  const c = new OffscreenCanvas(W, H);
  const ctx = c.getContext('2d')!;
  const px = (st.alto_pct / 100) * H;
  ctx.font = `${px.toFixed(2)}px "${st.fuente}"`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const texto = st.mayusculas ? clip.texto.toLocaleUpperCase('es') : clip.texto;
  const maxW = (st.max_ancho_pct / 100) * W;
  const lineas: string[] = [];
  let actual = '';
  for (const p of texto.split(/\s+/)) {
    const prueba = actual ? `${actual} ${p}` : p;
    if (ctx.measureText(prueba).width > maxW && actual) { lineas.push(actual); actual = p; } else actual = prueba;
  }
  if (actual) lineas.push(actual);
  const lh = px * 1.05, y0 = (st.y_pct / 100) * H - ((lineas.length - 1) * lh) / 2, x = W / 2;
  ctx.lineJoin = 'round';
  ctx.lineWidth = st.contorno_px * 2 * k;
  ctx.strokeStyle = st.contorno_color;
  ctx.shadowColor = `rgba(0,0,0,${st.sombra_alpha})`;
  ctx.shadowBlur = st.sombra_blur * k;
  ctx.shadowOffsetY = st.sombra_dy * k;
  lineas.forEach((l, i) => (st.contorno_px > 0 ? ctx.strokeText(l, x, y0 + i * lh) : ctx.fillText(l, x, y0 + i * lh)));
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = st.color;
  lineas.forEach((l, i) => ctx.fillText(l, x, y0 + i * lh));
  const ancho = Math.max(0, ...lineas.map((l) => ctx.measureText(l).width));
  return { lienzo: c, cx: W / 2, cy: (st.y_pct / 100) * H, caja: [x - ancho / 2, y0 - px / 2, x + ancho / 2, y0 + (lineas.length - 1) * lh + px / 2], px };
}

/** Suelta ya la memoria de un lienzo que no se va a usar más. Un OffscreenCanvas de 1920x1080 ocupa 8 MB en la gráfica
 *  y para JavaScript pesa casi nada, así que el recolector no corre por él: sin esto se iban acumulando gigas hasta
 *  que algo forzaba una recogida */
export function soltarLienzo(c?: OffscreenCanvas | null) { if (c) { c.width = 0; c.height = 0; } }

const claveTexto = (clip: ClipTexto, W: number, H: number) => {
  const E = clip.estilo;
  return `${clip.texto}|${'rotulo' in E ? E.id : JSON.stringify(E)}|${clip.ajustes ? JSON.stringify(clip.ajustes) : ''}|${W}x${H}`;
};
const dibujarTexto = (clip: ClipTexto, W: number, H: number): Dibujado =>
  'rotulo' in clip.estilo ? rotuloConEstilo(clip.texto, clip.estilo, W, H, clip.ajustes) : textoSimple(clip, clip.estilo, W, H);

export class Textos {
  private cache = new Map<string, Dibujado>();

  dibujado(clip: ClipTexto, W: number, H: number): Dibujado {
    const clave = claveTexto(clip, W, H);
    let d = this.cache.get(clave);
    if (!d) {
      d = dibujarTexto(clip, W, H);
      // ya dibujado no cambia: el pintor lo sube a la gráfica una vez (fijas.ts). La caja de fondo aparte, igual
      lienzosFijos.add(d.lienzo); if (d.soloTexto) lienzosFijos.add(d.soloTexto);
      if (this.cache.size > 64) { const k = this.cache.keys().next().value!; soltarLienzo(this.cache.get(k)?.lienzo); this.cache.delete(k); }
      this.cache.set(clave, d);
    } else { this.cache.delete(clave); this.cache.set(clave, d); }      // el más usado, al final
    return d;
  }
}

/** Lo que mide un rótulo (su caja, su centro, su letra) sin quedarse con el dibujo. Para la revisión, que mira todos
 *  los rótulos un segundo después de cada cambio: antes los dibujaba todos a tamaño completo cada vez (con 250
 *  rótulos, 500 lienzos de 8 MB por revisión, y la gráfica llegaba a 6 GB). Se mide una vez por texto y estilo */
const medidas = new Map<string, Omit<Dibujado, 'lienzo'>>();
export function medidaTexto(clip: ClipTexto, W: number, H: number): Dibujado {
  const clave = claveTexto(clip, W, H);
  let m = medidas.get(clave);
  if (!m) {
    const d = dibujarTexto(clip, W, H);
    soltarLienzo(d.lienzo);
    const { lienzo: _l, ...resto } = d; m = resto;
    if (medidas.size > 4000) medidas.delete(medidas.keys().next().value!);
    medidas.set(clave, m);
  }
  return m as Dibujado;
}

/** Dónde va el lienzo del rótulo en el fotograma rel del clip: el bloque se mueve con x e y (desde donde lo pone el
 *  estilo), se escala con la escala del clip y la de su animación de entrada, y gira alrededor de su centro. La
 *  usan pintar() y los manejadores del visor, así el recuadro cae justo sobre lo pintado */
export function geometriaTexto(clip: ClipTexto, d: Dibujado, rel: number, W: number, H: number, kAnim = 1) {
  const tr = clip.transform ?? {};
  const k = valor(tr.escala, rel, 1) * kAnim, ka = k * valor(tr.ancho, rel, 1), rot = valor(tr.rot, rel, 0);
  const bx = d.cx - (d.dx ?? 0) + (valor(tr.x, rel, 0.5) - 0.5) * W, by = d.cy - (d.dy ?? 0) + (valor(tr.y, rel, 0.5) - 0.5) * H;
  // el centro del lienzo visto desde el centro del bloque, escalado y girado
  const ox = (W / 2 - d.cx) * ka, oy = (H / 2 - d.cy) * k, r = (rot * Math.PI) / 180;
  return {
    geo: { cx: bx + ox * Math.cos(r) - oy * Math.sin(r), cy: by + ox * Math.sin(r) + oy * Math.cos(r), w: W * ka, h: H * k, rot,
      // tráiler: la inclinación en perspectiva gira alrededor del bloque, no del centro del lienzo
      rx: valor(tr.rx, rel, 0), ry: valor(tr.ry, rel, 0),
      piv: [((d.caja[0] + d.caja[2]) / 2 - W / 2) * ka, ((d.caja[1] + d.caja[3]) / 2 - H / 2) * k] as [number, number] },
    /** el recuadro del bloque: centro, tamaño y giro, en píxeles del lienzo */
    bloque: { cx: bx + ((d.caja[0] + d.caja[2]) / 2 - d.cx) * ka * Math.cos(r) - ((d.caja[1] + d.caja[3]) / 2 - d.cy) * k * Math.sin(r),
      cy: by + ((d.caja[0] + d.caja[2]) / 2 - d.cx) * ka * Math.sin(r) + ((d.caja[1] + d.caja[3]) / 2 - d.cy) * k * Math.cos(r),
      w: (d.caja[2] - d.caja[0]) * ka, h: (d.caja[3] - d.caja[1]) * k, rot },
    opacidad: valor(tr.opacidad, rel, 1),
  };
}

/** Escala y opacidad del rótulo a `df` fotogramas de su entrada y `dfFin` de su final (anim_entrada). */
export function animTexto(E: EstiloRotulo | EstiloTexto, df: number, dfFin: number, fps: number, ease: (c: any, u: number) => number) {
  if (!('rotulo' in E)) return { escala: 1, opacidad: 1 };
  const en = E.entrada ?? {}, t = (df / fps) * 1000, ms = en.ms ?? 160;
  let escala = 1, opacidad = 1;
  if (en.tipo === 'pop' && t < ms) {
    const de = en.de ?? 0.85, pico = en.pico ?? 1.04, u = t / ms;
    escala = u < 0.65 ? de + (pico - de) * ease('ease_out_cubic', u / 0.65) : pico + (1 - pico) * ease('ease_in_out', (u - 0.65) / 0.35);
    opacidad = Math.min(1, t / Math.max(1, ms * 0.35));
  } else if (en.tipo === 'fundido') opacidad = Math.min(1, t / Math.max(1, ms));
  else if (en.tipo === 'escala') {
    const de = en.de ?? 1.15;
    escala = de + (1 - de) * ease('ease_out_cubic', t / ms);
    opacidad = Math.min(1, t / Math.max(1, ms * 0.5));
  }
  const sal = ((E.salida?.ms ?? 0) / 1000) * fps;
  if (sal && dfFin < sal) opacidad *= dfFin / sal;
  return { escala, opacidad: opacidad * (E.opacidad ?? 1) };
}
