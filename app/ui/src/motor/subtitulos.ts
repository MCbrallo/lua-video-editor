// Lua · subtítulos ligados a las palabras. Port de `bloques()` y `sprite()` y
// de la clase `Subtitulos` del compositor, con las mismas reglas:
//   SUB.07   bloques de 2 a 4 palabras según el estilo, cortando en pausas, finales de frase y comas
//   SUB.15   un bloque que empieza hasta 0,5 s después de un corte se adelanta al corte (el texto no cambia al lado)
//   lec. 60  un ajuste estético nunca quita contenido. Ningún bloque se borra: el que se queda corto se une a otro
//   lec. 9   el subtítulo de la primera y la última palabra de cada tramo sale con la voz real (lo hace compilar)
// El dibujo usa Canvas 2D (skia en Chromium), igual que los rótulos (texto.ts).
import type { BloqueSub, CapaSubtitulos, EstiloRotulo, PalabraSub } from './tipos';
import { nombreFuente, soltarLienzo } from './texto';

const DEBILES = new Set(['el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'a', 'al', 'en', 'y', 'e', 'o', 'u', 'ni', 'que',
  'por', 'para', 'con', 'sin', 'se', 'lo', 'le', 'les', 'me', 'te', 'nos', 'os', 'mi', 'mis', 'tu', 'tus', 'su', 'sus', 'he', 'ha', 'has', 'han',
  'hemos', 'muy', 'como', 'si', 'pero', 'the', 'of', 'to', 'and', 'in', 'do', 'da', 'na', 'unha']);

export interface OpcionesBloques {
  enfasis?: Set<number>;
  cortes?: number[];                 // fotogramas de los cortes de la pista de voz
  ocultar?: [number, number][];      // tramos con un rótulo encima (un bloque no cruza su borde)
  partir?: Set<number>;              // índices que empiezan bloque por mano del usuario
  unir?: Set<number>;                // índices que nunca empiezan bloque
}

/** Agrupa palabras (tiempos de la secuencia en segundos) en bloques en fotogramas, como `bloques()`. */
export function bloques(P: PalabraSub[], E: EstiloRotulo, fps: number, o: OpcionesBloques = {}): BloqueSub[] {
  const A = E.agrupar ?? {}, mp = A.max_palabras ?? 3, mc = A.max_car ?? 16;
  const pausa = (A.pausa_corte_ms ?? 250) / 1000, abre = A.enfasis_abre ?? true;
  const enf = o.enfasis ?? new Set<number>(), ocultar = o.ocultar ?? [], partir = o.partir ?? new Set<number>(), unir = o.unir ?? new Set<number>();
  const limpia = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const deb = (j: number) => DEBILES.has(limpia(P[j].t)) && !/[.,;:!?»]$/.test(P[j].t);
  const tapa = (j: number) => { const f = Math.round(P[j].start * fps); const k = ocultar.findIndex(([a, z]) => a <= f && f < z); return k < 0 ? null : k; };
  const out: number[][] = []; let cur: number[] = [];
  P.forEach((w, i) => {
    let corta = false;
    if (cur.length && ocultar.length && tapa(i) !== tapa(cur[cur.length - 1])) { out.push(cur); cur = []; }
    if (cur.length && partir.has(i)) { out.push(cur); cur = []; }
    if (cur.length && !unir.has(i)) {
      const txt = [...cur, i].map((j) => P[j].t).join(' ');
      const ult = P[cur[cur.length - 1]];
      if (cur.length >= mp || txt.length > mc) corta = true;
      else if (w.start - ult.end > pausa) corta = true;
      else if (/[.!?;:»]$/.test(ult.t)) corta = true;
      else if ((A.cortar_en_coma ?? true) && ult.t.endsWith(',')) corta = true;
      else if (abre && enf.has(i)) corta = true;
    }
    if (corta) {
      if (cur.length > 1 && deb(cur[cur.length - 1]) && w.start - P[cur[cur.length - 1]].end <= pausa) {
        const d = cur.pop()!; out.push(cur); cur = [d];
        const txt = [...cur, i].map((j) => P[j].t).join(' ');
        if (txt.length > mc || (abre && enf.has(i))) { out.push(cur); cur = []; }
      } else { out.push(cur); cur = []; }
    }
    cur.push(i);
  });
  if (cur.length) out.push(cur);
  // Una palabra débil («y», «de», «que») que se queda sola porque lo que sigue está lejos (una pausa o
  // palabras que no se escriben, como las de un rótulo gigante) salía como un subtítulo de una letra. Se une al bloque
  // de antes si está cerca, y se lee «MÁS CERCA, Y». Sigue escrita
  for (let k = 1; k < out.length; k++) {
    const b = out[k]; if (b.length !== 1 || !deb(b[0])) continue;
    const sig = out[k + 1], lejos = !sig || P[sig[0]].start - P[b[0]].end > pausa;
    const prev = out[k - 1], u = prev[prev.length - 1];
    if (lejos && !partir.has(b[0]) && P[b[0]].start - P[u].end <= 1.5) { prev.push(b[0]); out.splice(k, 1); k--; }
  }
  const ant = (E.anticipo_ms ?? 40) / 1000, cola = (A.cola_ms ?? 400) / 1000, mind = (A.min_ms ?? 300) / 1000;
  const B: BloqueSub[] = out.map((ix, k) => {
    const t0 = P[ix[0]].start - ant;
    let t1 = P[ix[ix.length - 1]].end + cola;
    if (k + 1 < out.length) t1 = Math.min(t1, P[out[k + 1][0]].start - ant);
    t1 = Math.max(t1, t0 + mind);
    return { i: ix, f0: Math.round(t0 * fps), f1: Math.round(t1 * fps) };
  });
  for (let k = 0; k < B.length - 1; k++) B[k].f1 = Math.min(B[k].f1, B[k + 1].f0);
  const C = [...(o.cortes ?? [])].sort((a, b) => a - b), mf = Math.floor(0.5 * fps), MINF = Math.max(4, Math.round(0.2 * fps));
  if (C.length) {
    B.forEach((b, k) => {
      const antes = C.filter((c) => c <= b.f0), desp = C.filter((c) => c > b.f0);
      const previo = k ? B[k - 1].f0 : -1e9, siguiente = k + 1 < B.length ? B[k + 1].f0 : 1e9;
      const a = antes[antes.length - 1];
      if (antes.length && b.f0 - a > 0 && b.f0 - a <= mf && a >= previo + MINF) b.f0 = a;
      else if (desp.length && desp[0] - b.f0 <= 8 && b.f0 + 8 < b.f1 && desp[0] <= siguiente - MINF) b.f0 = desp[0];
    });
    for (let k = 0; k < B.length - 1; k++) {
      B[k].f1 = Math.min(B[k].f1, B[k + 1].f0);
      if (B[k + 1].f0 - B[k].f1 > 0 && B[k + 1].f0 - B[k].f1 < Math.floor(0.4 * fps)) B[k].f1 = B[k + 1].f0;   // sin parpadeo
    }
  }
  // ningún bloque se pierde. El que dura menos de MINF fotogramas se une al anterior (o al siguiente)
  let k = 0;
  while (k < B.length && B.length > 1) {
    const b = B[k];
    if (b.f1 - b.f0 >= MINF) { k++; continue; }
    if (k > 0) { const a = B[k - 1]; a.i = [...a.i, ...b.i]; a.f1 = Math.max(a.f1, b.f1); B.splice(k, 1); }
    else { const c = B[1]; c.i = [...b.i, ...c.i]; c.f0 = Math.min(b.f0, c.f0); B.splice(0, 1); }
  }
  return B;
}

/** SUB.TODAS: cada palabra dicha sale en pantalla al menos 4 fotogramas. Devuelve las que no. */
export function sinPantalla(capa: CapaSubtitulos): number[] {
  const dentro = new Set<number>();
  for (const b of capa.bloques) if (b.f1 - b.f0 >= 4) b.i.forEach((i) => dentro.add(i));
  return capa.palabras.map((_, i) => i).filter((i) => !dentro.has(i));
}

// ------------------------------------------------------------------ dibujo
const preparar = (t: string, E: EstiloRotulo) => {
  if (E.mayusculas) t = t.toLocaleUpperCase('es');
  if (E.minusculas) t = t.toLocaleLowerCase('es');
  if (E.sin_puntuacion) t = t.replace(/[.,;:!?¡¿«»"]+/g, '');
  return t;
};
const rgba = (h: string, a = 1) => {
  const x = h.replace('#', '');
  return `rgba(${parseInt(x.slice(0, 2), 16)},${parseInt(x.slice(2, 4), 16)},${parseInt(x.slice(4, 6), 16)},${a})`;
};
const fuente = (ruta: string, px: number) => `${px}px "${nombreFuente(ruta)}"`;

/** maquetar(): las palabras en líneas dentro del ancho máximo, centradas por línea */
function maquetar(ctx: OffscreenCanvasRenderingContext2D, palabras: string[], E: EstiloRotulo, W: number, H: number) {
  const px = (E.alto_pct / 100) * H;
  ctx.font = fuente(E.fuente, px); const esp = ctx.measureText(' ').width * (E.espacio ?? 1);
  const ws = palabras.map((p) => preparar(p, E));
  const anchos = ws.map((w) => {
    ctx.font = fuente(E.fuente, px); const a = ctx.measureText(w).width;
    ctx.font = fuente(E.fuente_activa ?? E.fuente, px); return Math.max(a, ctx.measureText(w).width);
  });
  const maxw = ((E.max_ancho_pct ?? 80) / 100) * W;
  const lineas: number[][] = [[]]; let lw = 0;
  ws.forEach((_, i) => {
    const L = lineas[lineas.length - 1];
    if (L.length && lw + esp + anchos[i] > maxw) { lineas.push([]); lw = 0; }
    lw += (lineas[lineas.length - 1].length ? esp : 0) + anchos[i]; lineas[lineas.length - 1].push(i);
  });
  ctx.font = fuente(E.fuente, px); const m = ctx.measureText('Hg');
  const asc = m.fontBoundingBoxAscent, desc = m.fontBoundingBoxDescent, alto = px * (E.interlinea ?? 1.02);
  const pos: { w: string; x: number; y: number; a: number }[] = [];
  const anchosL = lineas.map((L) => L.reduce((s, i) => s + anchos[i], 0) + esp * (L.length - 1));
  const bw = Math.max(...anchosL, 0);
  lineas.forEach((L, k) => {
    let x = (bw - anchosL[k]) / 2;
    for (const i of L) { pos.push({ w: ws[i], x, y: k * alto + asc * 0.82, a: anchos[i] }); x += anchos[i] + esp; }
  });
  const bh = (lineas.length - 1) * alto + asc * 0.82 + desc * 0.6;
  return { pos, bw, bh, px };
}

/** El bloque dibujado en un lienzo del tamaño de la secuencia, centrado en la posición del estilo (sprite()) */
export function dibujarBloque(palabras: string[], E: EstiloRotulo, W: number, H: number, activo: number | null, visibles: number | null, enfasis: Set<number>) {
  const c = new OffscreenCanvas(W, H), ctx = c.getContext('2d')!;
  const { pos, bw, bh, px } = maquetar(ctx, palabras, E, W, H);
  const cx = (W * (E.posicion_x_pct ?? 50)) / 100, cy = (H * (E.posicion_y_pct ?? 62)) / 100;
  const x0 = cx - bw / 2, y0 = cy - bh / 2;
  const sh = E.sombra, ct = E.contorno, cj = E.caja_activa, escAct = E.escala_activa ?? 1;
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  pos.forEach((p, i) => {
    if (visibles !== null && i >= visibles) return;
    const act = i === activo, enf = enfasis.has(i);
    ctx.font = fuente(act ? E.fuente_activa ?? E.fuente : E.fuente_inactiva ?? E.fuente, px);
    const X = x0 + p.x, Y = y0 + p.y;
    const col = act && E.color_activo ? E.color_activo : enf && E.color_enfasis ? E.color_enfasis
      : activo !== null && !act && E.color_inactivo ? E.color_inactivo : E.color;
    const op = activo !== null && !act ? E.opacidad_inactiva ?? 1 : 1;
    ctx.save();
    const s = act ? escAct : enf ? E.escala_enfasis ?? 1 : 1;
    if (s !== 1) { const ax = X + p.a / 2, ay = Y - px * 0.35; ctx.translate(ax, ay); ctx.scale(s, s); ctx.translate(-ax, -ay); }
    if (act && cj) {
      const [p0, p1] = cj.pad ?? [16, 8], r = cj.radio ?? 14;
      ctx.fillStyle = rgba(cj.color, cj.opacidad ?? 1);
      ctx.beginPath(); ctx.roundRect(X - p0, Y - px * 0.78 - p1, p.a + 2 * p0, px * 0.9 + 2 * p1, r); ctx.fill();
    }
    if (sh) {
      ctx.save(); ctx.filter = `blur(${Math.max(0.1, sh.blur ?? 8)}px)`;
      ctx.fillStyle = rgba(sh.color ?? '#000000', sh.alpha ?? 0.7); ctx.fillText(p.w, X + (sh.dx ?? 0), Y + (sh.dy ?? 0)); ctx.restore();
    }
    if (ct?.px) { ctx.lineJoin = 'round'; ctx.lineWidth = ct.px * 2; ctx.strokeStyle = rgba(ct.color ?? '#000000', op); ctx.strokeText(p.w, X, Y); }
    ctx.fillStyle = rgba(col, op); ctx.fillText(p.w, X, Y);
    ctx.restore();
  });
  return { lienzo: c, cx, cy };
}

/** La caja que ocupa un bloque en un cuadro de W×H, con la misma maquetación con la que se pinta: centro, ancho y alto.
 *  Para avisar cuando un rótulo lo tapa */
let medidor: OffscreenCanvasRenderingContext2D | null = null;
export function cajaBloque(palabras: string[], E: EstiloRotulo, W: number, H: number) {
  medidor ??= new OffscreenCanvas(8, 8).getContext('2d')!;
  const { bw, bh } = maquetar(medidor, palabras, E, W, H);
  return { cx: (W * (E.posicion_x_pct ?? 50)) / 100, cy: (H * (E.posicion_y_pct ?? 62)) / 100, w: bw, h: bh };
}

/** Lo que se pinta de una capa de subtítulos en el fotograma f: el bloque, la palabra activa y la de antes (para el
 *  fundido de peso de `transicion_ms`) */
export function estadoSub(capa: CapaSubtitulos, f: number, fps: number) {
  const B = capa.bloques.find((b) => b.f0 <= f && f < b.f1);
  if (!B) return null;
  const E = capa.estilo, t = f / fps, ant = (E.anticipo_ms ?? 40) / 1000, modo = E.modo ?? 'palabra_activa';
  let act = 0;
  B.i.forEach((i, j) => { if (t >= capa.palabras[i].start - ant) act = j; });
  const visibles = modo === 'revelado' ? act + 1 : null, activo = modo === 'frase' ? null : act;
  const tr = (E.transicion_ms ?? 80) / 1000;
  const u = activo !== null && act > 0 && modo === 'palabra_activa' ? (t - (capa.palabras[B.i[act]].start - ant)) / Math.max(1e-3, tr) : 1;
  return { B, k: capa.bloques.indexOf(B), activo, visibles, mezcla: u >= 0 && u < 1 ? u : 1 };
}

export class DibujoSubtitulos {
  private cache = new Map<string, ReturnType<typeof dibujarBloque>>();
  bloque(capa: CapaSubtitulos, k: number, activo: number | null, visibles: number | null, W: number, H: number) {
    const B = capa.bloques[k];
    const textos = B.i.map((i) => capa.palabras[i].t);
    const enf = new Set(B.i.map((i, j) => (capa.enfasis.includes(i) ? j : -1)).filter((j) => j >= 0));
    const clave = `${capa.estilo.id}|${W}x${H}|${textos.join(' ')}|${activo}|${visibles}|${[...enf].join(',')}`;
    let d = this.cache.get(clave);
    if (!d) {
      d = dibujarBloque(textos, capa.estilo, W, H, activo, visibles, enf);
      // El que sale se suelta ya (texto.ts, soltarLienzo): al reproducir, cada palabra activa es un dibujo nuevo
      if (this.cache.size > 64) { const k = this.cache.keys().next().value!; soltarLienzo(this.cache.get(k)?.lienzo); this.cache.delete(k); }
      this.cache.set(clave, d);
    } else { this.cache.delete(clave); this.cache.set(clave, d); }
    return d;
  }
}
