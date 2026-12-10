// Lua · animaciones de entrada y salida del texto y de las formas. Ocho sobrias, sin rebotes, olas ni
// bucles. Se guardan como receta (tipo, duración y curva) y se calculan al pintar, como las de
// motor/animaciones.ts, así cambiar la duración del clip no deja nada suelto. Todo pasa por pintar(): el rótulo ya
// dibujado (motor/texto.ts) se recorta, se difumina o se compone en un lienzo de trabajo y sube como una capa más.
//
// La salida es la misma animación al revés: la máquina de escribir borra desde el final, el subrayado se recoge.
// Dos de ellas dejan algo puesto mientras dura el clip (el subrayado y el resaltador): se ven enteros entre la entrada
// y la salida, no solo mientras se dibujan.
import type { ClipTexto, Curva, EstiloRotulo, EstiloTexto } from './tipos';
import { pintarFondo, type Dibujado, type LineaDibujada } from './texto';
import type { Geometria, Pintor } from './pintor';
import { ease } from './curvas';

/** Un paso de la animación. dur en fotogramas. `color` para el subrayado y el resaltador; `palabra`, la palabra que
 *  subrayan o resaltan contando desde 0 en todo el texto (sin ella, la última línea o todas) */
export interface PasoTexto { tipo: string; dur: number; curva?: Curva; color?: string; palabra?: number }
export interface AnimTexto { entra?: PasoTexto; sale?: PasoTexto }

/** id, nombre de entrada, nombre de salida, explicación, si vale para formas */
export const ANIM_TEXTO: { id: string; entrada: string; salida: string; explica: string; forma: boolean; texto: boolean }[] = [
  { id: 'aparecer', entrada: 'Aparecer', salida: 'Desaparecer', explica: 'Aparece poco a poco', forma: true, texto: true },
  { id: 'subir', entrada: 'Subir desde la línea', salida: 'Bajar a la línea', explica: 'Cada línea sube desde debajo de sí misma, como si saliera de una ranura', forma: false, texto: true },
  { id: 'borroso', entrada: 'De borroso a nítido', salida: 'De nítido a borroso', explica: 'Llega desenfocado y se enfoca', forma: true, texto: true },
  { id: 'maquina', entrada: 'Máquina de escribir', salida: 'Borrar letra a letra', explica: 'Las letras salen una a una', forma: false, texto: true },
  { id: 'palabras', entrada: 'Palabra a palabra', salida: 'Palabra a palabra', explica: 'Cada palabra aparece detrás de la anterior', forma: false, texto: true },
  { id: 'deslizar', entrada: 'Deslizar', salida: 'Deslizar', explica: 'Entra un poco desde la izquierda y se va hacia la derecha', forma: true, texto: true },
  { id: 'trazo', entrada: 'Trazo que se dibuja', salida: 'Trazo que se borra', explica: 'En un rótulo, un subrayado que se dibuja. En una forma, su contorno', forma: true, texto: true },
  { id: 'contar', entrada: 'Contar hasta la cifra', salida: 'Contar hacia cero', explica: 'Las cifras del texto suben desde cero hasta la suya, con sus puntos y comas', forma: false, texto: true },
  { id: 'resaltador', entrada: 'Resaltador', salida: 'Resaltador que se recoge', explica: 'Una banda de color pasa por detrás de una palabra o de todo el texto', forma: false, texto: true },
  // tráiler: cuatro de anuncio, también sin rebotes ni bucles. Lo que pedía el tráiler de Lua y antes había que
  // hacer fuera de Lua y meter como vídeo, sin poder tocarlo después
  { id: 'letras', entrada: 'Letra a letra desde la ranura', salida: 'Letra a letra a la ranura', explica: 'Cada letra sube desde debajo de su línea, una detrás de otra', forma: false, texto: true },
  { id: 'golpe', entrada: 'Golpe', salida: 'Golpe al revés', explica: 'Llega grande y desenfocado y se clava en su sitio', forma: false, texto: true },
  { id: 'voltear', entrada: 'Voltear en 3D', salida: 'Tumbarse en 3D', explica: 'El bloque cae desde tumbado, en perspectiva', forma: false, texto: true },
  { id: 'lateral', entrada: 'Entrar de lado', salida: 'Salir de lado', explica: 'Cada línea entra de lado por detrás de una ranura, con estela de movimiento', forma: false, texto: true },
];
export const CURVAS_TEXTO: [Curva, string][] = [['suave', 'Suave'], ['salida_rapida', 'Rápida al empezar'], ['entrada_salida', 'Lenta en los extremos'], ['lineal', 'Constante']];
/** La curva de cada tipo si no se elige: las de letra a letra van a ritmo constante, como quien escribe */
export const curvaDe = (p: PasoTexto): Curva => p.curva ?? (p.tipo === 'maquina' || p.tipo === 'palabras' ? 'lineal' : 'suave');
export const COLOR_DECO = '#2E6E9E';
const DECO = new Set(['trazo', 'resaltador']);

/** El estilo sin la entrada o la salida cuando el clip trae la suya, para que no se sumen */
export function estiloConAnim<T extends EstiloRotulo | EstiloTexto>(E: T, a?: AnimTexto): T {
  if (!a || !('rotulo' in E)) return E;
  const x = { ...E } as EstiloRotulo;
  if (a.entra) delete x.entrada;
  if (a.sale) delete x.salida;
  return x as T;
}

const lim = (u: number) => Math.max(0, Math.min(1, u));

/** En qué tramo está el fotograma rel de un clip de dur fotogramas: entrando, saliendo o quieto (null). u va de 0 (sin
 *  entrar o ya ido) a 1 (colocado). El primer fotograma de la entrada aún no se ve, como en animaciones.ts */
export function fase(a: AnimTexto | undefined, rel: number, dur: number): { paso: PasoTexto; u: number; sale: boolean } | null {
  if (!a) return null;
  if (a.sale && dur - 1 - rel < a.sale.dur) return { paso: a.sale, u: lim((dur - 1 - rel) / Math.max(1, a.sale.dur)), sale: true };
  if (a.entra && rel < a.entra.dur) return { paso: a.entra, u: lim(rel / Math.max(1, a.entra.dur)), sale: false };
  return null;
}

/** Fotogramas hasta que el clip ha entrado del todo (para llevar el cabezal ahí al ponerlo) */
export const finEntrada = (a?: AnimTexto) => a?.entra?.dur ?? 0;

// un lienzo de trabajo por tamaño. pintor.capa() lo sube a la GPU en el momento, así que se puede reutilizar
let trabajo: OffscreenCanvas | null = null;
export function lienzoTrabajo(W: number, H: number) {
  if (!trabajo || trabajo.width !== W || trabajo.height !== H) trabajo = new OffscreenCanvas(W, H);
  const ctx = trabajo.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.filter = 'none';
  ctx.clearRect(0, 0, W, H);
  return { c: trabajo, ctx };
}

/** Las franjas de cada línea: de la mitad del hueco con la de arriba a la mitad del hueco con la de abajo (la primera
 *  desde arriba del todo y la última hasta abajo, para no cortar sombras) */
function franjas(L: LineaDibujada[], H: number): [number, number][] {
  return L.map((x, i) => [i === 0 ? 0 : (L[i - 1].abajo + x.arriba) / 2, i === L.length - 1 ? H : (x.abajo + L[i + 1].arriba) / 2]);
}

/** Las palabras de cada línea con su principio y su final en x */
function palabras(ctx: OffscreenCanvasRenderingContext2D, L: LineaDibujada[]) {
  const out: { i: number; x0: number; x1: number }[] = [];
  L.forEach((x, i) => {
    ctx.font = x.fuente;
    for (const m of x.t.matchAll(/\S+/g)) {
      const a = m.index ?? 0;
      out.push({ i, x0: x.x + ctx.measureText(x.t.slice(0, a)).width, x1: x.x + ctx.measureText(x.t.slice(0, a + m[0].length)).width });
    }
  });
  return out;
}

/** Los tramos que subraya o resalta un paso: una palabra elegida o, sin ella, la última línea (subrayado) o todas */
function tramos(ctx: OffscreenCanvasRenderingContext2D, L: LineaDibujada[], p: PasoTexto) {
  const P = palabras(ctx, L);
  if (p.palabra !== undefined && p.palabra >= 0 && P[p.palabra]) return [P[p.palabra]];
  const ls = p.tipo === 'trazo' ? [L.length - 1] : L.map((_, i) => i);
  return ls.filter((i) => L[i].t.trim()).map((i) => ({ i, x0: L[i].x, x1: L[i].x + L[i].w }));
}

/** Dibuja una parte k (0 a 1) de los tramos, uno detrás de otro por su largo */
function porLargo<T extends { x0: number; x1: number }>(ts: T[], k: number, dibujar: (t: T, hasta: number) => void) {
  const total = ts.reduce((s, t) => s + (t.x1 - t.x0), 0);
  let queda = k * total;
  for (const t of ts) {
    if (queda <= 0) break;
    const l = Math.min(queda, t.x1 - t.x0);
    dibujar(t, t.x0 + l);
    queda -= l;
  }
}

/** El rótulo de un clip con su animación de texto, como capa. Sin animación propia (o fuera de sus tramos y sin
 *  subrayado ni resaltador), es la capa de siempre. pintar() lo llama en lugar de pintor.capa() para los rótulos */
export function capaTextoAnim(pintor: Pintor, t: ClipTexto, d: Dibujado, geo: Geometria, op: number, rel: number) {
  const a = t.anim, fz = fase(a, rel, t.dur);
  // lo que se queda puesto: el subrayado o el resaltador de la entrada o, si no hay, de la salida
  const deco = a?.entra && DECO.has(a.entra.tipo) ? a.entra : a?.sale && DECO.has(a.sale.tipo) ? a.sale : null;
  if ((!fz && !deco) || op <= 0) { pintor.capa(d.lienzo, geo, op); return; }
  const W = d.lienzo.width, H = d.lienzo.height, L = d.lineas;
  const tipo = fz?.paso.tipo ?? '', u = fz?.u ?? 1, e = fz ? ease(curvaDe(fz.paso), u) : 1;
  // sin maqueta de líneas (el texto simple de la marca de borrador) lo que dibuja por partes se queda en un fundido
  const porPartes = new Set(['subir', 'maquina', 'palabras', 'trazo', 'resaltador', 'letras', 'lateral']);
  if (!L?.length && porPartes.has(tipo)) { pintor.capa(d.lienzo, geo, op * e); return; }
  if (!L?.length) {
    if (tipo === 'aparecer') pintor.capa(d.lienzo, geo, op * e);
    else if (tipo === 'deslizar') pintor.capa(d.lienzo, desplazar(geo, d.px * 1.2 * (1 - e) * (fz!.sale ? 1 : -1), H), op * e);
    else pintor.capa(d.lienzo, geo, op);
    return;
  }
  const { c, ctx } = lienzoTrabajo(W, H);
  // cabos: con caja de fondo, la caja va entera debajo y lo que se recorta, se difumina o se compone es solo el
  // texto. Así subir y la máquina de escribir no cortan la caja, y el resaltador queda entre la caja y la letra
  const src = d.fondo && d.soloTexto ? d.soloTexto : d.lienzo;
  if (d.fondo && d.soloTexto) pintarFondo(ctx, d.fondo);
  // el progreso del subrayado o del resaltador: el de su tramo si está en él, y si no entero
  const pd = deco ? (fz && fz.paso.tipo === deco.tipo ? fz.paso : deco) : null;
  const kd = !pd ? 0 : fz && fz.paso.tipo === pd.tipo ? (pd.tipo === 'trazo' ? ease(curvaDe(pd), lim((u - 0.25) / 0.75)) : e) : 1;
  if (pd?.tipo === 'resaltador') {
    // la banda pasa por detrás: de un poco por encima de la altura de las mayúsculas a un poco bajo la línea base
    ctx.fillStyle = pd.color ?? COLOR_DECO;
    ctx.globalAlpha = 0.9;
    porLargo(tramos(ctx, L, pd), kd, (x, hasta) => {
      const l = L[x.i], pad = l.px * 0.14;
      ctx.beginPath();
      ctx.roundRect(x.x0 - pad, l.base - l.px * 0.8, Math.max(0, hasta - x.x0) + pad * (hasta >= x.x1 - 0.5 ? 2 : 1), l.px * 1.02, l.px * 0.1);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }
  let opF = op, g = geo;
  const fr = franjas(L, H);
  switch (fz && !DECO.has(tipo) ? tipo : '') {
    case 'aparecer': ctx.drawImage(src, 0, 0); opF *= e; break;
    case 'deslizar': ctx.drawImage(src, 0, 0); opF *= e; g = desplazar(geo, d.px * 1.2 * (1 - e) * (fz!.sale ? 1 : -1), H); break;
    case 'borroso': {
      // el desenfoque crece con la letra, así se ve igual en la vista previa y en la exportación
      const r = (1 - e) * L[0].px * 0.22;
      ctx.filter = r > 0.05 ? `blur(${r.toFixed(2)}px)` : 'none';
      ctx.drawImage(src, 0, 0);
      ctx.filter = 'none';
      opF *= Math.min(1, e * 1.6);
      break;
    }
    case 'subir': {
      // cada línea sube desde debajo de su propia línea base, que hace de ranura, y empieza un poco después que la de
      // arriba. Fuera de la ranura no se ve
      const s = 0.2, total = 1 + s * (L.length - 1);
      L.forEach((l, i) => {
        const ei = ease(curvaDe(fz!.paso), lim(u * total - s * i));
        if (ei <= 0) return;
        const top = fr[i][0], bot = Math.min(H, l.abajo + l.px * 0.08), alto = bot - top;
        if (alto <= 0) return;
        const off = (1 - ei) * (bot - l.arriba + l.px * 0.1);
        ctx.save();
        ctx.beginPath(); ctx.rect(0, top, W, alto); ctx.clip();
        ctx.drawImage(src, 0, top, W, alto, 0, top + off, W, alto);
        ctx.restore();
      });
      break;
    }
    case 'maquina': {
      // letras enteras: la cuenta de letras visibles se reparte línea a línea y cada línea se recorta tras la última
      const n = L.map((l) => Array.from(l.t).length), N = n.reduce((s2, x) => s2 + x, 0);
      let k = Math.floor(e * N + 1e-6);
      L.forEach((l, i) => {
        const m = Math.max(0, Math.min(n[i], k)); k -= n[i];
        if (m <= 0) return;
        ctx.font = l.fuente;
        const x1 = m >= n[i] ? W : l.x + ctx.measureText(Array.from(l.t).slice(0, m).join('')).width;
        ctx.save();
        ctx.beginPath(); ctx.rect(0, fr[i][0], x1, fr[i][1] - fr[i][0]); ctx.clip();
        ctx.drawImage(src, 0, 0);
        ctx.restore();
      });
      break;
    }
    case 'palabras': {
      // cada palabra se funde en lo que dura una y media, una detrás de otra. Los cortes van a mitad del espacio
      const P = palabras(ctx, L), p = e * (P.length + 0.5);
      P.forEach((w, j) => {
        const al = lim((p - j) / 1.5);
        if (al <= 0) return;
        const ant = P[j - 1], sig = P[j + 1];
        const x0 = ant && ant.i === w.i ? (ant.x1 + w.x0) / 2 : 0, x1 = sig && sig.i === w.i ? (w.x1 + sig.x0) / 2 : W;
        ctx.save();
        ctx.globalAlpha = al;
        ctx.beginPath(); ctx.rect(x0, fr[w.i][0], x1 - x0, fr[w.i][1] - fr[w.i][0]); ctx.clip();
        ctx.drawImage(src, 0, 0);
        ctx.restore();
      });
      break;
    }
    case 'letras': {
      // tráiler: cada letra sube desde la ranura de su línea, una detrás de otra. Los cortes caen en el borde de
      // cada letra medido con su espaciado; la primera y la última llegan al borde del lienzo para no cortar sombras
      const N = L.reduce((s2, l) => s2 + Array.from(l.t).length, 0);
      let j = 0;
      L.forEach((l, i) => {
        ctx.font = l.fuente; ctx.letterSpacing = `${(l.ls ?? 0).toFixed(2)}px`;
        const ch = Array.from(l.t), xs = [l.x];
        let acc = '';
        for (const x of ch) { acc += x; xs.push(l.x + ctx.measureText(acc).width); }
        ctx.letterSpacing = '0px';
        // la ranura deja por debajo de la letra sitio para un contorno grueso (anton_impacto lleva uno negro)
        const top = fr[i][0], bot = Math.min(fr[i][1], l.abajo + l.px * 0.3), alto = bot - top;
        if (alto <= 0) { j += ch.length; return; }
        ch.forEach((x, k) => {
          const idx = j++;
          if (!x.trim()) return;
          const ei = ease(curvaDe(fz!.paso), lim((u - (0.45 * idx) / Math.max(1, N - 1)) / 0.55));
          if (ei <= 0) return;
          const x0 = k === 0 ? 0 : xs[k], x1 = k === ch.length - 1 ? W : xs[k + 1];
          // ya en su sitio, la letra va entera con su contorno y su sombra (la ranura solo recorta mientras sube)
          if (ei >= 0.999) { ctx.save(); ctx.beginPath(); ctx.rect(x0, top, x1 - x0, fr[i][1] - top); ctx.clip(); ctx.drawImage(src, 0, 0); ctx.restore(); return; }
          const off = (1 - ei) * (bot - l.arriba + l.px * 0.1);
          ctx.save();
          ctx.beginPath(); ctx.rect(x0, top, x1 - x0, alto); ctx.clip();
          ctx.drawImage(src, x0, top, x1 - x0, alto, x0, top + off, x1 - x0, alto);
          ctx.restore();
        });
      });
      break;
    }
    case 'golpe': {
      // tráiler: llega grande y desenfocado y se clava en su sitio, sin rebote. El desenfoque hace de estela
      ctx.filter = e < 0.999 ? `blur(${((1 - e) * L[0].px * 0.12).toFixed(2)}px)` : 'none';
      ctx.drawImage(src, 0, 0);
      ctx.filter = 'none';
      opF *= Math.min(1, e * 2.5);
      g = escalarEnBloque(geo, 1 + 0.35 * (1 - e), d, W, H);
      break;
    }
    case 'voltear': {
      // tráiler: el bloque cae desde tumbado en perspectiva alrededor de su centro (Geometria.rx). Al salir se
      // tumba hacia el otro lado
      ctx.drawImage(src, 0, 0);
      opF *= Math.min(1, e * 3);
      g = { ...geo, rx: (geo.rx ?? 0) + (1 - e) * 80 * (fz!.sale ? -1 : 1) };
      break;
    }
    case 'lateral': {
      // tráiler: cada línea entra de lado por detrás de una ranura vertical en el borde izquierdo del bloque, con
      // una estela de tres copias que se apagan detrás (desenfoque de movimiento hecho a mano, solo mientras se mueve)
      const s = 0.15, total = 1 + s * (L.length - 1), x0 = Math.min(...L.map((l) => l.x)) - L[0].px * 0.04;
      L.forEach((l, i) => {
        const dist = l.w + l.px * 0.4, offEn = (uu: number) => (1 - ease(curvaDe(fz!.paso), lim(uu * total - s * i))) * dist;
        const off = offEn(u);
        if (off >= dist) return;
        const top = fr[i][0], alto = fr[i][1] - fr[i][0];
        ctx.save();
        ctx.beginPath(); ctx.rect(x0, top, W - x0, alto); ctx.clip();
        [0.12, 0.06, 0.03].forEach((du, k) => {
          const o = offEn(u - du);
          if (Math.abs(o - off) < 1) return;
          ctx.globalAlpha = [0.22, 0.12, 0.06][k];
          ctx.drawImage(src, 0, top, W, alto, -o, top, W, alto);
        });
        ctx.globalAlpha = 1;
        ctx.drawImage(src, 0, top, W, alto, -off, top, W, alto);
        ctx.restore();
      });
      break;
    }
    default:
      // el subrayado en su tramo: el texto aparece en el primer tercio mientras el trazo empieza a dibujarse
      ctx.globalAlpha = fz && fz.paso.tipo === 'trazo' ? ease('suave', lim(u / 0.35)) : 1;
      ctx.drawImage(src, 0, 0);
      ctx.globalAlpha = 1;
  }
  if (pd?.tipo === 'trazo' && kd > 0) {
    ctx.lineCap = 'round';
    porLargo(tramos(ctx, L, pd), kd, (x, hasta) => {
      const l = L[x.i];
      ctx.strokeStyle = pd.color ?? l.color;
      ctx.lineWidth = Math.max(1.5, l.px * 0.07);
      const y = l.base + l.px * 0.15;
      ctx.beginPath(); ctx.moveTo(x.x0, y); ctx.lineTo(Math.max(x.x0 + 0.01, hasta), y); ctx.stroke();
    });
  }
  pintor.capa(c, g, opF);
}

/** La capa de un rótulo escalada k veces alrededor del centro de su bloque (no del lienzo entero) */
export function escalarEnBloque(g: Geometria, k: number, d: Dibujado, W: number, H: number): Geometria {
  const r = (g.rot * Math.PI) / 180;
  const lx = (((d.caja[0] + d.caja[2]) / 2 - W / 2) / W) * g.w, ly = (((d.caja[1] + d.caja[3]) / 2 - H / 2) / H) * g.h;
  const px = g.cx + lx * Math.cos(r) - ly * Math.sin(r), py = g.cy + lx * Math.sin(r) + ly * Math.cos(r);
  return { ...g, cx: px + (g.cx - px) * k, cy: py + (g.cy - py) * k, w: g.w * k, h: g.h * k, ...(g.piv ? { piv: [g.piv[0] * k, g.piv[1] * k] as [number, number] } : {}) };
}

/** La capa corrida dx píxeles en la dirección de su giro (y escalada con ella) */
export function desplazar(g: Geometria, dx: number, H: number): Geometria {
  const r = (g.rot * Math.PI) / 180, k = g.h / H;
  return { ...g, cx: g.cx + dx * k * Math.cos(r), cy: g.cy + dx * k * Math.sin(r) };
}

// ---- contar -------------------------------------------------------------------------------------------------

/** Cifras en español o en inglés: 1.250, 3,5, 1.250,75, 0,0072, 1,250.75 o 0.0072. Cada cifra conserva sus propios
 *  separadores de miles y decimales al contar.
 *  Solo entendía el español. «$0.0072» tomaba «0.007» por miles y en el tráiler inglés salía «$62» */
const CIFRA = /\d(?:[\d.,]*\d)?/g;
function separadores(m: string): { dec: string; mil: string } {
  const ip = m.lastIndexOf('.'), ic = m.lastIndexOf(',');
  if (ip >= 0 && ic >= 0) return ip > ic ? { dec: '.', mil: ',' } : { dec: ',', mil: '.' };
  const s = ip >= 0 ? '.' : ic >= 0 ? ',' : '';
  if (!s) return { dec: '', mil: '' };
  const partes = m.split(s);
  if (partes.length > 2) return { dec: '', mil: s };                                    // 1.250.000 o 1,250,000
  if (partes[1].length !== 3 || /^0+$/.test(partes[0])) return { dec: s, mil: '' };      // 3,5 0.0072 0,250
  return s === ',' ? { dec: ',', mil: '' } : { dec: '', mil: '.' };                     // dudoso: como en español
}
function formato(v: number, dec: number, sep: { dec: string; mil: string }) {
  const [e, d] = v.toFixed(dec).split('.');
  const ent = sep.mil ? e.replace(/\B(?=(\d{3})+(?!\d))/g, sep.mil) : e;
  return d ? `${ent}${sep.dec}${d}` : ent;
}
/** El texto con sus cifras a la fracción u (0 a 1) de su valor. Lo de alrededor (km, %, €, $) se queda */
export function textoContado(t: string, u: number) {
  if (u >= 1) return t;
  return t.replace(CIFRA, (m) => {
    const sep = separadores(m);
    const dec = sep.dec ? m.length - m.lastIndexOf(sep.dec) - 1 : 0;
    const limpio = sep.mil ? m.split(sep.mil).join('') : m;
    const v = Number(sep.dec ? limpio.replace(sep.dec, '.') : limpio);
    return formato(v * Math.max(0, u), dec, sep);
  });
}
/** Lo que se ve del texto de un clip en el fotograma rel si cuenta al entrar o al salir */
export function textoEnFotograma(t: ClipTexto, rel: number): string {
  const fz = fase(t.anim, rel, t.dur);
  if (!fz || fz.paso.tipo !== 'contar') return t.texto;
  return textoContado(t.texto, ease(curvaDe(fz.paso), fz.u));
}
