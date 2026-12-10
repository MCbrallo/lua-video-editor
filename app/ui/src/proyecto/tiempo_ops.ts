// Lua · invertir, separar escenas y seguir a la persona, la parte del proyecto. Lo que tarda
// (dar la vuelta al tramo, buscar los cortes o la cara) lo hace el servidor (servidor/tiempo_srv.py); aquí va lo que se
// cambia en la secuencia, que es lo que se deshace.
import type { Clave } from '../motor/tipos';
import type { RecursoServidor } from '../api';
import { segundosDesde, type Clip, type Proyecto, type RecursoP, type SecuenciaP } from './modelo';
import * as op from './ops';
import { posiciones } from './velocidad_curva';

const pistaDe = (s: SecuenciaP, c: Clip) => s.pistas.find((p) => p.id === c.pista);
/** El clip de vídeo que manda (si se eligió su audio enlazado, su vídeo) */
export function videoDe(s: SecuenciaP, P: Proyecto, id: string): Clip | null {
  let c = op.clip(s, id); if (!c) return null;
  if (pistaDe(s, c)?.tipo === 'audio' && c.enlace) c = op.clip(s, c.enlace) ?? c;
  const r = c.recurso ? P.recursos[c.recurso] : undefined;
  return r?.tipo === 'video' && !c.congelado ? c : null;
}

// ------------------------------------------------------------ invertir

/** El tramo de la fuente que lee el clip, en segundos: del primer fotograma al último leído más uno */
export function tramoDe(c: Clip, fps: number): [number, number] {
  const a = segundosDesde(c), v = c.velocidad ?? 1;
  return [a, a + ((c.dur - 1) * v + 1) / fps];
}

/** El clip leído al revés de la copia invertida `rid` (hecha por el servidor del tramo de su fuente). Su audio enlazado
 *  va con él. Lo de la copia empieza por el último fotograma que leía el clip */
export function ponerInvertido(s: SecuenciaP, P: Proyecto, id: string, rs: RecursoServidor, de: string, tramo: [number, number], fps: number) {
  const c = videoDe(s, P, id); if (!c) return;
  const orig = P.recursos[de];
  const r: RecursoP = { tipo: 'video', nombre: `${orig?.nombre ?? 'Vídeo'} al revés`, ruta: rs.ruta, huella: rs.id,
    medidas: { ancho: rs.medidas.ancho, alto: rs.medidas.alto, fps: rs.medidas.fps, duracion: rs.medidas.duracion, tiene_audio: rs.medidas.tiene_audio, hdr: rs.medidas.hdr, rotacion: rs.medidas.rotacion },
    ...(orig?.color ? { color: orig.color } : {}), invertido: { de, a: tramo[0], b: tramo[1] } };
  P.recursos[rs.id] = r;
  cambiarFuente(s, c, rs.id, r, 0, fps);
}

/** Devuelve al derecho un clip que lee una copia invertida: vuelve a su medio con el tramo que se ve */
export function quitarInvertido(s: SecuenciaP, P: Proyecto, id: string, fps: number): boolean {
  const c = videoDe(s, P, id); if (!c) return false;
  const inv = c.recurso ? P.recursos[c.recurso]?.invertido : undefined;
  const orig = inv ? P.recursos[inv.de] : undefined;
  if (!inv || !orig) return false;
  // el fotograma r de la copia es el del original en b − 1/fps − r: el último que lee ahora es el primero al derecho
  const v = c.velocidad ?? 1, r1 = segundosDesde(c) + ((c.dur - 1) * v) / fps;
  const desde = Math.max(0, Math.floor((inv.b - 1 / fps - r1) * fps + 1e-6));
  cambiarFuente(s, c, inv.de, orig, desde, fps);
  return true;
}

/** Cambia el medio del clip (y de su audio enlazado) sin moverlo, y lo acorta si el medio nuevo no da */
function cambiarFuente(s: SecuenciaP, c: Clip, rid: string, r: RecursoP, desde: number, fps: number) {
  const tot = op.fotogramasFuente(r, fps) - 1, v = c.velocidad ?? 1;
  c.recurso = rid; c.desde = [Math.min(desde, Math.max(0, tot)), fps];
  c.dur = Math.max(1, Math.min(c.dur, Math.floor((tot - c.desde[0]) / v + 1e-9) + 1));
  const e = c.enlace ? op.clip(s, c.enlace) : undefined;
  if (e) { if (r.medidas.tiene_audio) e.recurso = rid; else { s.clips = s.clips.filter((x) => x.id !== e.id); delete c.enlace; } }
  op.normalizar(s);
}

// ------------------------------------------------------------ separar escenas

/** Corta el clip en cada cambio de plano que cae dentro de lo que enseña. `cortes` en segundos de su fuente. Devuelve
 *  cuántos cortes hizo */
export function cortarEscenas(s: SecuenciaP, P: Proyecto, id: string, cortes: number[], fps: number): number {
  const c = videoDe(s, P, id) ?? op.clip(s, id); if (!c || !c.desde) return 0;
  const d = segundosDesde(c);
  // el fotograma del clip que lee primero el plano nuevo: con velocidad en curva, por su tabla
  const pos = c.curvaVel ? posiciones(c) : null;
  const fotograma = (t: number) => {
    const x = (t - d) * fps;
    if (!pos) return Math.round(x / (c.velocidad ?? 1));
    const k = pos.findIndex((p) => p >= x - 0.5);
    return k < 0 ? c.dur : k;
  };
  const fs = [...new Set(cortes.map(fotograma).filter((k) => k > 0 && k < c.dur))].sort((a, b) => a - b);
  let actual = c.id, n = 0;
  for (const k of fs) {
    const der = op.cortar(s, [actual], c.en + k);
    if (!der.length) continue;
    // cortar devuelve las mitades derechas del vídeo y de su audio: se sigue por la del vídeo
    actual = der.find((x) => pistaDe(s, op.clip(s, x)!)?.tipo !== 'audio') ?? der[0];
    n++;
  }
  return n;
}

// ------------------------------------------------------------ seguir a la persona

export type Muestra = [number, [number, number, number, number] | null];

/** Claves suaves de posición para que la cara quede encuadrada en el lienzo W×H. `muestras` son la cara en segundos de
 *  la fuente (fracción de la imagen como se ve). La cámara se queda quieta mientras la cara no se sale de un margen y,
 *  cuando se sale, va hacia ella con una curva suave. Sin cara en ninguna muestra, null */
export function clavesSeguir(c: Clip, r: RecursoP, muestras: Muestra[], W: number, H: number, fps: number): { x: Clave[]; y: Clave[]; escala?: number } | null {
  const validas = muestras.filter((m) => m[1]);
  if (!validas.length) return null;
  // ancho y alto como se ve (medidas ya viene girado), y lo que sobra del lienzo al llenarlo
  const fw = r.medidas.ancho || 16, fh = r.medidas.alto || 9;
  const esc = Math.max(1, c.transform?.escala?.length === 1 ? c.transform.escala[0][1] : 1);
  const cubrir = Math.max(W / fw, H / fh) * esc, kx = (fw * cubrir) / W, ky = (fh * cubrir) / H;
  const mx = Math.max(0, (kx - 1) / 2), my = Math.max(0, (ky - 1) / 2);
  // dónde va el centro del clip para que la cara quede en el centro (y un poco por encima en vertical)
  const objetivo = (b: [number, number, number, number]) => {
    const fx = b[0] + b[2] / 2, fy = b[1] + b[3] / 2;
    return [Math.max(0.5 - mx, Math.min(0.5 + mx, 0.5 - (fx - 0.5) * kx)), Math.max(0.5 - my, Math.min(0.5 + my, 0.42 - (fy - 0.5) * ky))];
  };
  // los huecos sin cara se quedan con la última vista (al principio, con la primera)
  let ult = validas[0][1]!;
  const crudo = muestras.map(([t, b]) => { if (b) ult = b; return [t, ...objetivo(ult)] as [number, number, number]; });
  // media móvil de un segundo, para que un parpadeo de la detección no mueva la cámara
  const media = crudo.map(([t], i) => {
    const cerca = crudo.filter(([u]) => Math.abs(u - t) <= 0.5);
    return [t, cerca.reduce((a, x) => a + x[1], 0) / cerca.length, cerca.reduce((a, x) => a + x[2], 0) / cerca.length] as [number, number, number];
  });
  const d = segundosDesde(c), v = c.velocidad ?? 1;
  const kDe = (t: number) => Math.round(((t - d) * fps) / v);
  const claves = (j: 1 | 2, tol: number): Clave[] => {
    const out: Clave[] = [];
    let quieta = media[0][j];
    out.push([0, quieta]);
    for (let i = 1; i < media.length; i++) {
      const k = Math.max(0, Math.min(c.dur - 1, kDe(media[i][0]))), x = media[i][j];
      if (Math.abs(x - quieta) <= tol) continue;
      // se sale del margen: la cámara estaba quieta hasta la muestra de antes y llega aquí con una curva suave
      const kAnt = Math.max(0, Math.min(c.dur - 1, kDe(media[i - 1][0])));
      if (kAnt > out[out.length - 1][0]) out.push([kAnt, quieta]);
      if (k > out[out.length - 1][0]) out.push([k, x, 'ease_in_out']);
      quieta = x;
    }
    if (c.dur - 1 > out[out.length - 1][0]) out.push([c.dur - 1, quieta]);
    // si nunca se mueve, una sola clave
    if (out.every((k) => Math.abs(k[1] - out[0][1]) < 1e-4)) return [[0, out[0][1]]];
    return suavizar(out, Math.round(0.5 * fps));
  };
  return { x: claves(1, 0.04), y: claves(2, 0.05), ...(esc > 1 ? { escala: esc } : {}) };
}

/** Un movimiento seguido sale de muchas claves: se deja una cada medio segundo como poco, y la curva arranca suave en
 *  la primera, va recta en las de en medio y frena suave en la última. Con suave en todas, la cámara iría a tirones */
function suavizar(cl: Clave[], minimo: number): Clave[] {
  const mueve = (k: Clave) => k.length > 2;
  const out: Clave[] = [];
  for (let i = 0; i < cl.length; i++) {
    const k = cl[i], sig = cl[i + 1];
    // una clave en medio de un movimiento, demasiado cerca de la anterior, sobra
    if (mueve(k) && sig && mueve(sig) && out.length && k[0] - out[out.length - 1][0] < minimo) continue;
    out.push(k);
  }
  return out.map((k, i) => {
    if (!mueve(k)) return k;
    const antes = i > 0 && mueve(out[i - 1]), despues = i < out.length - 1 && mueve(out[i + 1]);
    return [k[0], k[1], antes && despues ? 'lineal' : antes ? 'ease_out' : despues ? 'ease_in' : 'ease_in_out'] as Clave;
  });
}

/** Pone las claves de seguir a la persona en el clip: llena el cuadro (quita el encajar con bandas) y mueve */
export function ponerSeguir(s: SecuenciaP, id: string, k: { x: Clave[]; y: Clave[]; escala?: number }) {
  const c = op.clip(s, id); if (!c) return;
  const t = { ...(c.transform ?? {}) };
  if (k.escala) t.escala = [[0, k.escala]]; else delete t.escala;
  t.x = k.x; t.y = k.y;
  c.transform = t;
}
