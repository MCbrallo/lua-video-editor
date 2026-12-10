// Lua · pintar un fotograma de la secuencia. La vista previa y la exportación llaman a esta función y a ninguna
// otra para componer. Lo único que cambia entre las dos es de dónde salen los fotogramas
// (proxy o maestro) y el tamaño del lienzo, y la geometría va en fracciones del lienzo.
import type { VideoSample } from 'mediabunny';
import type { ClipVideo, Secuencia } from './tipos';
import { ease, valor } from './curvas';
import type { Pintor } from './pintor';
import { animTexto, geometriaTexto, type Textos } from './texto';
import { capaTextoAnim, textoEnFotograma } from './textoAnim';
import { pintarForma } from './formas';
import { cargarMapa, mapaListo } from './mapa';
import { efectoEntrada } from './color';
import { capasAjuste, listaColor, lutsPendientes } from './colorClip';
import { DibujoSubtitulos, estadoSub } from './subtitulos';
import { EFECTO, fuenteEfecto, fuentePrevio, type Movimiento2D } from './efectos';
import { TR, fuenteTransicion, paramsTransicion } from './efectosTransiciones';
import { hexDe, uniformesDe, valoresEn } from './efectosParams';
import { animar } from './animaciones';
import type { Geometria } from './pintor';
import type { ValoresParam } from './tipos';
import { conCapaPropia, type CapaPropia } from './mascaras';
import { conFusion } from './fusion';
import { enTabla } from './tiempo_curva';
import { mascarasDe } from './modelos';
import { capaVideoMascara } from './modelosMascara';
import { prepararGrupos } from './compuestos';
import { camara3D, texturas3D } from './foto3d';

// los subtítulos dibujados, uno por cada juego de textos (vista previa y exportación tienen el suyo)
const subsDe = new WeakMap<Textos, DibujoSubtitulos>();

export interface Proveedor {
  /** Fotograma del clip en el segundo t de su fuente. */
  muestra(clip: ClipVideo, t: number): Promise<VideoSample | null>;
  /** true si el pintor tiene que cerrar la muestra al acabar (las de `getSample`), false si es de un lector. */
  readonly cierra: boolean;
}

export function tiempoFuente(sec: Secuencia, clip: ClipVideo, f: number): number {
  // con velocidad en curva, la tabla dice dónde va cada fotograma (tiempo_curva.ts)
  const t = clip.desde + (clip.tabla ? enTabla(clip.tabla, f - clip.en) : (f - clip.en) / sec.fps * (clip.vel ?? 1));
  // una transición puede pedir material antes o después del que tiene la fuente: se queda en el primero o el último
  return Math.max(0, clip.fuenteMax !== undefined ? Math.min(clip.fuenteMax, t) : t);
}

/** Los fotogramas en que se ve un clip, con la mitad de sus transiciones a cada lado del corte */
export function tramoVisible(c: ClipVideo): [number, number] {
  return [c.en - Math.floor((c.entra?.dur ?? 0) / 2), c.en + c.dur + Math.ceil((c.sale?.dur ?? 0) / 2)];
}

/** Cómo se ve un clip en el fotograma f por sus transiciones: desplazamiento (fracción del lienzo), escala, giro y
 *  opacidad, y el color liso que va encima (blanco, negro o el del fundido a color). p va de 0 a 1 a lo largo de la
 *  transición, que está centrada en el corte. fx es el instante (con decimales) para el desenfoque de movimiento: qué
 *  transición se aplica lo decide f, y dónde va, fx, así el movimiento es continuo entre fotogramas */
export function efectoTransicion(c: ClipVideo, f: number, fx = f): { dx: number; dy: number; k: number; rot: number; op: number; blanco: number; negro: number; color?: string; colorA: number } {
  const r: ReturnType<typeof efectoTransicion> = { dx: 0, dy: 0, k: 1, rot: 0, op: 1, blanco: 0, negro: 0, colorA: 0 };
  const aplicar = (t: { tipo: string; dur: number; p?: ValoresParam }, corte: number, entra: boolean) => {
    const a = corte - Math.floor(t.dur / 2);
    if (f < a || f >= a + t.dur) return;
    const p = Math.max(0, Math.min(1, (fx - a + 0.5) / Math.max(1, t.dur)));
    const e = p * p * (3 - 2 * p);   // suave al empezar y al acabar
    switch (t.tipo) {
      case 'fundido': if (entra) r.op *= e; break;
      // por negro va a negro de verdad, aunque el fondo del lienzo sea de otro color
      case 'negro': r.negro = Math.max(r.negro, 1 - Math.abs(2 * p - 1)); if (entra ? p < 0.5 : p >= 0.5) r.op = 0; break;
      case 'blanco': r.blanco = Math.max(r.blanco, 1 - Math.abs(2 * p - 1)); if (entra ? p < 0.5 : p >= 0.5) r.op = 0; break;
      // fundido a color: como por negro, con el color elegido
      case 'color': {
        const v = valoresEn(paramsTransicion('color'), t.p, f - a);
        r.color = hexDe(v.color); r.colorA = Math.max(r.colorA, 1 - Math.abs(2 * p - 1)); if (entra ? p < 0.5 : p >= 0.5) r.op = 0; break;
      }
      case 'izquierda': r.dx += entra ? 1 - e : -e; break;
      case 'derecha': r.dx += entra ? e - 1 : e; break;
      case 'arriba': r.dy += entra ? 1 - e : -e; break;
      case 'abajo': r.dy += entra ? e - 1 : e; break;
      case 'zoom': if (entra) { r.op *= e; r.k *= 0.85 + 0.15 * e; } else r.k *= 1 + 0.35 * e; break;
      // «giro» vuelve a estar en la lista
      case 'giro': if (entra) { r.op *= e; r.rot += (1 - e) * -12; r.k *= 1.15 - 0.15 * e; } else { r.rot += e * 12; r.k *= 1 + 0.15 * e; } break;
    }
  };
  if (c.entra) aplicar(c.entra, c.en, true);
  if (c.sale) aplicar(c.sale, c.en + c.dur, false);
  return r;
}

type EfectosDeClip = { tipo: string; intensidad: number; p?: ValoresParam }[] | undefined;
/** La intensidad de un efecto en rel: la fija o la de sus claves */
export const intensidadEn = (e: { intensidad: number; p?: ValoresParam }, rel: number) =>
  e.p?.intensidad && e.p.intensidad.length > 1 ? valor(e.p.intensidad, rel, e.intensidad) : e.intensidad;

/** Los efectos de sombreador de un clip en rel, como los pide pintor.conEfectos() */
export function listaEfectos(efs: EfectosDeClip, rel: number) {
  const o: { clave: string; fs: string; u: Record<string, number | number[]>; borrosa?: number; previo?: string }[] = [];
  for (const e of efs ?? []) {
    const d = EFECTO.get(e.tipo), i = intensidadEn(e, rel);
    if (!d || d.clase || !(i > 0)) continue;
    const v = valoresEn(d.params, e.p, rel);
    o.push({ clave: d.id, fs: fuenteEfecto(d), u: { intensidad: i, ...uniformesDe(d.params, v) },
      ...(d.borrosa ? { borrosa: d.borrosa(v, i) } : {}), ...(d.previo ? { previo: fuentePrevio(d) } : {}) });
  }
  return o;
}

/** Lo que mueven los efectos de clase «mover» (cámara en mano, zoom a una zona) en rel (con decimales) */
export function movimientoEfectos(efs: EfectosDeClip, rel: number, fps: number, durF: number): Movimiento2D {
  const m: Movimiento2D = { dx: 0, dy: 0, k: 1, rot: 0 };
  for (const e of efs ?? []) {
    const d = EFECTO.get(e.tipo), i = intensidadEn(e, rel);
    if (!d?.mover || !(i > 0)) continue;
    const x = d.mover(valoresEn(d.params, e.p, rel), i, rel / fps, durF / fps);
    m.dx += x.dx; m.dy += x.dy; m.k *= x.k; m.rot += x.rot;
  }
  return m;
}

/** El obturador del clip en grados: 180 sin el efecto Desenfoque de movimiento, y con él de 0 (apagado) a 360 */
export function obturador(efs: EfectosDeClip, rel: number): number {
  const e = efs?.find((x) => x.tipo === 'rastro');
  return e ? Math.max(0, Math.min(1, intensidadEn(e, rel))) * 360 : 180;
}

/** La matriz afín (dos filas de tres) que lleva un punto de la capa (de −0,5 a 0,5) al píxel del lienzo */
function afin(g: Geometria): number[] {
  const r = (g.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [g.w * c, -g.h * s, g.cx, g.w * s, g.h * c, g.cy];
}
function esquinas(g: Geometria): number[][] {
  const m = afin(g);
  return [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]].map(([u, v]) => [m[0] * u + m[1] * v + m[2], m[3] * u + m[4] * v + m[5]]);
}

/** M3. Las matrices del desenfoque de movimiento de una capa, o null si no se mueve lo bastante para notarse. geo da
 *  su colocación en un instante con decimales. El obturador abre medio fotograma (180°) centrado en f, y el número de
 *  muestras depende del recorrido en fracción del lienzo, igual en la vista previa y en la exportación */
export function matricesRastro(geo: (t: number) => Geometria, f: number, grados: number, W: number, H: number): number[][] | null {
  const a = grados / 360;
  if (a <= 0) return null;
  const gf = geo(f), e0 = esquinas(geo(f - a / 2)), e1 = esquinas(geo(f + a / 2)), ef = esquinas(gf);
  let d = 0;
  for (let k = 0; k < 4; k++) d = Math.max(d, Math.hypot(e0[k][0] - ef[k][0], e0[k][1] - ef[k][1]), Math.hypot(e1[k][0] - ef[k][0], e1[k][1] - ef[k][1]));
  const dn = (2 * d) / Math.max(W, H);
  if (dn < 0.0008 || Math.abs(gf.w) < 1e-6 || Math.abs(gf.h) < 1e-6) return null;
  const n = Math.max(3, Math.min(32, Math.ceil(dn * 400))), F = afin(gf), out: number[][] = [];
  for (let k = 0; k <= n; k++) {
    const g = geo(f - a / 2 + (a * k) / n);
    if (Math.abs(g.w) < 1e-6 || Math.abs(g.h) < 1e-6) return null;
    // inversa de la afín de t y luego la de f: M(f)·M(t)⁻¹
    const [a0, b0, c0, d0, e0_, f0] = afin(g), det = a0 * e0_ - b0 * d0;
    const ia = e0_ / det, ib = -b0 / det, id = -d0 / det, ie = a0 / det, ic = -(ia * c0 + ib * f0), iff = -(id * c0 + ie * f0);
    out.push([F[0] * ia + F[1] * id, F[0] * ib + F[1] * ie, F[0] * ic + F[1] * iff + F[2], F[3] * ia + F[4] * id, F[3] * ib + F[4] * ie, F[3] * ic + F[4] * iff + F[5]]);
  }
  return out;
}

// las imágenes ya cargadas, por dirección. Se cargan una vez y se quedan (son pocas y pequeñas frente a un vídeo)
const bitmaps = new Map<string, Promise<ImageBitmap | null>>();
export function imagen(url: string) {
  let b = bitmaps.get(url);
  if (!b) { b = fetch(url).then((r) => r.blob()).then((x) => createImageBitmap(x)).catch(() => null); bitmaps.set(url, b); }
  return b;
}

export async function pintar(sec: Secuencia, f: number, prov: Proveedor, pintor: Pintor, textos: Textos): Promise<void> {
  const W = pintor.ancho, H = pintor.alto;
  // cabos: lo de dentro de cada clip compuesto se pinta antes aparte y el compuesto entra como un vídeo (motor/compuestos.ts)
  const grp = await prepararGrupos(sec, f, prov, pintor, textos, pintar); if (grp) { sec = grp.sec; prov = grp.prov; }
  // Pide primero todas las muestras y después pinta, para que el lienzo no quede a medias entre dos esperas
  const activos = sec.video.filter((c) => { const [a, b] = tramoVisible(c); return f >= a && f < b; });
  const imgs = (sec.imagenes ?? []).filter((c) => f >= c.en && f < c.en + c.dur);
  // con la máscara de persona de los clips que quitan el fondo (modelos, motor/modelos.ts)
  const [muestras, bms, mascaras] = await Promise.all([Promise.all(activos.map((c) => prov.muestra(c, tiempoFuente(sec, c, f)))), Promise.all(imgs.map((c) => imagen(c.url))), mascarasDe(sec, activos, f, prov)]);
  // foto en 3D: la geometría de las fotos que la llevan, cargada una vez (motor/foto3d.ts)
  const geo3d = await Promise.all(imgs.map((c) => (c.foto3d ? texturas3D(c.foto3d) : null)));
  // los LUTs del disco que falten, antes de pintar nada (color, motor/colorClip.ts)
  const luts = lutsPendientes(sec); if (luts) await luts;
  pintor.limpiar(sec.fondo);
  let blanco = 0, negro = 0, tinte: { color: string; a: number } | null = null;
  // Una sola lista de capas de abajo arriba por `z` (el orden de las pistas), vídeo y rótulos mezclados. Sin `z`, el
  // orden de llegada (las pruebas)
  const capas: { z: number; pintar: () => void }[] = [];
  /** Una capa con sus efectos y, si se mueve, con su desenfoque de movimiento. geo da su colocación en cualquier
   *  instante; los efectos que van dentro del clip reciben la del fotograma f */
  // `antes`: lo que va antes que los efectos del clip (la entrada de color de la cámara, S-Log3 a Rec. 709, motor/color.ts)
  const conTodo = (efs: EfectosDeClip, en: number, dur: number, geo: (t: number) => Geometria, giroArchivo: number, dibujar: () => void, antes: ReturnType<typeof listaEfectos> = [], propio?: CapaPropia) => {
    const rel = f - en, g = geo(f), gira = giroArchivo % 180 !== 0;
    const comun = { tiempo: rel / sec.fps, duracion: dur / sec.fps,
      // la capa como se ve: con el giro del archivo quitado (un iPhone de lado es un rectángulo de pie)
      capa: [g.cx, g.cy, gira ? g.h : g.w, gira ? g.w : g.h], capa_giro: ((g.rot - giroArchivo) * Math.PI) / 180 };
    // croma y máscaras del clip, en su sitio de la cadena (motor/mascaras.ts)
    const capa = () => pintor.conEfectos(conCapaPropia(propio, antes, listaEfectos(efs, rel), rel, comun.capa, pintor.lienzo), comun, dibujar);
    const m = matricesRastro(geo, f, obturador(efs, rel), W, H);
    conFusion(pintor, propio?.fusion, () => { if (m) pintor.conRastro(m, capa); else capa(); });
  };
  // un plano de vídeo con su encuadre, recorte, volteo y transición geométrica, y sus efectos
  const dibujar = (clip: ClipVideo, i: number) => {
    const s = muestras[i];
    if (!s) return;
    const ef = efectoTransicion(clip, f);
    blanco = Math.max(blanco, ef.blanco); negro = Math.max(negro, ef.negro);
    if (ef.color && ef.colorA > (tinte?.a ?? 0)) tinte = { color: ef.color, a: ef.colorA };
    // El fotograma llega sin girar y el giro del archivo va aparte (un iPhone graba en horizontal y marca 90°). Se
    // cubre el lienzo con el tamaño ya girado y se dibuja el fotograma sin girar con el giro sumado al del clip
    const frame = s.toVideoFrame();
    const fw = frame.displayWidth, fh = frame.displayHeight, giro = s.rotation % 180 !== 0;
    const [l, t, rr, b] = clip.recorte ?? [0, 0, 0, 0], vh = clip.voltear?.h, vv = clip.voltear?.v;
    const tr = clip.transform ?? {};
    /** dónde va el plano en el instante x (con decimales): transformación, transición, animación y efectos que mueven */
    const geo = (x: number): Geometria & { op: number } => {
      const rel = x - clip.en, e = x === f ? ef : efectoTransicion(clip, f, x), an = animar(clip.animacion, rel, clip.dur, sec.fps), mv = movimientoEfectos(clip.efectos, rel, sec.fps, clip.dur);
      const k = e.k * an.k * mv.k, cubrir = Math.max(W / (giro ? fh : fw), H / (giro ? fw : fh)) * valor(tr.escala, rel, 1) * k;
      // recorte y volteo, sobre el fotograma sin girar: el trozo que se dibuja (uv) y el rectángulo que ocupa, que se
      // encoge y se corre lo mismo que el trozo, así lo que queda no cambia de tamaño ni de sitio
      const rot = valor(tr.rot, rel, 0) + s.rotation + e.rot + an.rot + mv.rot, ang = (rot * Math.PI) / 180;
      // estirado a lo ancho de la pantalla (escalar libre en el visor): con el archivo girado, lo ancho es su alto
      const est = valor(tr.ancho, rel, 1), ax = giro ? 1 : est, ay = giro ? est : 1;
      const ox = ((l - rr) / 2) * fw * cubrir * ax * (vh ? -1 : 1), oy = ((t - b) / 2) * fh * cubrir * ay * (vv ? -1 : 1);
      return {
        cx: (valor(tr.x, rel, 0.5) + e.dx + an.dx + mv.dx) * W + ox * Math.cos(ang) - oy * Math.sin(ang),
        cy: (valor(tr.y, rel, 0.5) + e.dy + an.dy + mv.dy) * H + ox * Math.sin(ang) + oy * Math.cos(ang),
        w: fw * cubrir * ax * (1 - l - rr), h: fh * cubrir * ay * (1 - t - b), rot, op: valor(tr.opacidad, rel, 1) * e.op * an.op,
        rx: valor(tr.rx, rel, 0), ry: valor(tr.ry, rel, 0),
      };
    };
    const g = geo(f);
    if (g.op <= 0) { frame.close(); if (prov.cierra) s.close(); return; }
    const u0 = vh ? 1 - rr : l, u1 = vh ? l : 1 - rr, v0 = vv ? 1 - b : t, v1 = vv ? t : 1 - b;
    conTodo(clip.efectos, clip.en, clip.dur, geo, s.rotation, () => capaVideoMascara(pintor, frame, mascaras[i], clip, {
      cx: g.cx, cy: g.cy, w: g.w, h: g.h, rot: g.rot, rx: g.rx, ry: g.ry,
      ...(clip.recorte || vh || vv ? { uv: [u0, v0, u1, v1] as [number, number, number, number] } : {}),
    }, g.op), [...efectoEntrada(clip), ...listaColor(clip.correccion, f - clip.en, pintor, sec.fps)], clip);
    frame.close();
    if (prov.cierra) s.close();
  };
  // Las transiciones con sombreador juntan dos planos en una sola capa: el que sale y el que entra se pintan aparte y
  // se mezclan. Se busca la pareja por el corte (el que sale acaba donde empieza el que entra, en la misma pista)
  const enPareja = new Set<number>();
  activos.forEach((B, j) => {
    const t = B.entra, g = t && TR.get(t.tipo);
    if (!t || !g) return;
    const a = B.en - Math.floor(t.dur / 2);
    if (f < a || f >= a + t.dur) return;
    const i = activos.findIndex((A) => A !== B && A.sale?.tipo === t.tipo && A.en + A.dur === B.en && (A.z ?? 0) === (B.z ?? 0));
    const p = (f - a + 0.5) / Math.max(1, t.dur);
    enPareja.add(j); if (i >= 0) enPareja.add(i);
    const v = valoresEn(g.params, t.p, f - a);
    const enteros = new Set([...g.params.filter((x) => x.entero).map((x) => x.id), ...Object.entries(g.tipos).filter(([k, x]) => (x === 'bool' || x === 'int') && k in g.fijos).map(([k]) => k)]);
    capas.push({ z: B.z ?? 0, pintar: () => {
      pintor.aparteEmpezar(0); if (i >= 0) dibujar(activos[i], i);
      pintor.aparteEmpezar(1); dibujar(B, j);
      pintor.mezclar(g.id, fuenteTransicion(g), { ...g.fijos, ...uniformesDe(g.params, v) }, enteros, p, 1 / Math.max(1, t.dur), g.borroso?.(Math.max(0, Math.min(1, p)), v) ?? 0);
    } });
  });
  activos.forEach((clip, i) => { if (!enPareja.has(i)) capas.push({ z: clip.z ?? 0, pintar: () => dibujar(clip, i) }); });
  imgs.forEach((clip, i) => capas.push({ z: clip.z ?? 0, pintar: () => {
    const b = bms[i]; if (!b) return;
    const tr = clip.transform ?? {};
    const geo = (x: number): Geometria & { op: number } => {
      const rel = x - clip.en, an = animar(clip.animacion, rel, clip.dur, sec.fps), mv = movimientoEfectos(clip.efectos, rel, sec.fps, clip.dur);
      const cubrir = Math.max(W / b.width, H / b.height) * valor(tr.escala, rel, 1) * an.k * mv.k;
      return { cx: (valor(tr.x, rel, 0.5) + an.dx + mv.dx) * W, cy: (valor(tr.y, rel, 0.5) + an.dy + mv.dy) * H, w: b.width * cubrir * valor(tr.ancho, rel, 1), h: b.height * cubrir,
        rot: valor(tr.rot, rel, 0) + an.rot + mv.rot, op: valor(tr.opacidad, rel, 1) * an.op, rx: valor(tr.rx, rel, 0), ry: valor(tr.ry, rel, 0) };
    };
    const g = geo(f);
    if (g.op <= 0) return;
    const t3 = geo3d[i], f3 = clip.foto3d;
    const plano = t3 && f3 && b instanceof ImageBitmap
      ? () => pintor.capa3D({ color: b, ...t3 }, g, g.op, camara3D(f3, f - clip.en, clip.dur))
      : () => pintor.capa(b, g, g.op);
    conTodo(clip.efectos, clip.en, clip.dur, geo, 0, plano, listaColor(clip.correccion, f - clip.en, pintor, sec.fps), clip);
  } }));
  for (const t of sec.textos) {
    if (f < t.en || f >= t.en + t.dur) continue;
    capas.push({ z: t.z ?? 1e6, pintar: () => {
      // El rótulo ocupa todo el lienzo con su bloque centrado en (cx, cy). Escalar alrededor del bloque es mover el
      // centro del lienzo hacia él. Su posición, escala y giro propios van en geometriaTexto, que usa también el visor
      // contar: las cifras van subiendo mientras entra; fuera de ahí el texto es el suyo y se dibuja una vez
      const tv = textoEnFotograma(t, f - t.en);
      const d = textos.dibujado(tv === t.texto ? t : { ...t, texto: tv }, W, H);
      const a = animTexto(t.estilo, f - t.en, t.en + t.dur - f, sec.fps, ease);
      const g = geometriaTexto(t, d, f - t.en, W, H, a.escala);
      // texto: con su animación propia, si la tiene (motor/textoAnim.ts); sin ella, la capa de siempre
      capaTextoAnim(pintor, t, d, g.geo, a.opacidad * g.opacidad, f - t.en);
    } });
  }
  // texto: las formas para explicar, en su orden de capa (motor/formas.ts)
  // el mapa de documental: sus datos se cargan la primera vez que sale uno, antes de pintar
  if (!mapaListo() && (sec.formas ?? []).some((fo) => fo.forma.tipo === 'mapa' && f >= fo.en && f < fo.en + fo.dur)) await cargarMapa().catch(() => {});
  for (const fo of sec.formas ?? []) if (f >= fo.en && f < fo.en + fo.dur) capas.push({ z: fo.z ?? 1e6, pintar: () => pintarForma(pintor, fo, f, sec.fps) });
  for (const capa of sec.subtitulos ?? []) {
    const st = estadoSub(capa, f, sec.fps);
    if (!st) continue;
    capas.push({ z: capa.z ?? 1e6 - 1, pintar: () => {
      let ds = subsDe.get(textos); if (!ds) { ds = new DibujoSubtitulos(); subsDe.set(textos, ds); }
      const a = animTexto(capa.estilo, f - st.B.f0, st.B.f1 - f, sec.fps, ease);
      const k = a.escala;
      const pon = (activo: number | null, op: number) => {
        const d = ds!.bloque(capa, st.k, activo, st.visibles, W, H);
        pintor.capa(d.lienzo, { cx: d.cx + (W / 2 - d.cx) * k, cy: d.cy + (H / 2 - d.cy) * k, w: W * k, h: H * k, rot: 0 }, op);
      };
      // el peso pasa de fino a negrita en transicion_ms en vez de saltar (cv2.addWeighted en el motor de antes)
      if (st.mezcla < 1 && st.activo !== null) { pon(st.activo - 1, a.opacidad * (1 - st.mezcla)); pon(st.activo, a.opacidad * st.mezcla); }
      else pon(st.activo, a.opacidad);
    } });
  }
  capas.push(...capasAjuste(sec, f, pintor, listaEfectos, movimientoEfectos));   // capas de ajuste (color, motor/colorClip.ts)
  capas.sort((a, b) => a.z - b.z).forEach((c) => c.pintar());
  if (blanco > 0) pintor.liso('#ffffff', blanco);
  // el cierre: a negro del todo en el último fotograma, por encima de todo (rótulos y subtítulos también)
  if (sec.cierre && sec.cierre > 0) {
    const p = Math.max(0, Math.min(1, (f - (sec.duracion_f - sec.cierre) + 1) / sec.cierre));
    if (p > 0) negro = Math.max(negro, p * p * (3 - 2 * p));
  }
  if (negro > 0) pintor.liso('#000000', negro);
  const tt = tinte as { color: string; a: number } | null;
  if (tt && tt.a > 0) pintor.liso(tt.color, tt.a);
  if (prov.cierra) mascaras.forEach((x) => x?.close());
  grp?.cerrar();
}
