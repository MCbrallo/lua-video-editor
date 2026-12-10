// Lua · máscaras de un clip de vídeo o de imagen. Lineal, espejo (una banda),
// círculo o elipse, rectángulo con esquinas redondeadas y pluma (curva a mano con puntos y tiradores). Varias por clip,
// que se juntan de arriba abajo sumando, restando o quedándose con lo común. Cada una con borde suave, invertir y
// opacidad, y sus parámetros con claves como los de los efectos (motor/efectosParams.ts).
//
// Se pintan como un efecto más al final de la cadena del clip (pintor.conEfectos), así van antes del desenfoque de
// movimiento y se mueven con el clip. Todo se mide en píxeles del lienzo dentro de la capa (desde su centro, sin girar),
// con las mismas cuentas en el sombreador y en los manejadores del visor, y en fracciones del clip en el proyecto: la
// vista previa y la exportación salen iguales aunque el lienzo mida otra cosa.
import { CABECERA_EF } from './efectos';
import { cortarValores, valoresEn, type Param } from './efectosParams';
import type { Curva, ValoresParam } from './tipos';
import { ease } from './curvas';
import { efectoCroma, type Croma } from './croma';

export type FormaMascara = 'lineal' | 'espejo' | 'elipse' | 'rect' | 'pluma';
/** Cómo se junta con las de antes. La primera manda sola */
export type JuntaMascara = 'suma' | 'resta' | 'comun';
/** Un punto de la pluma en fracciones del clip (0 a 1, la y hacia abajo) y sus dos tiradores, relativos al punto:
 *  [x, y, entra x, entra y, sale x, sale y]. Sin tiradores (ceros) es una esquina */
export type PuntoPluma = [number, number, number, number, number, number];

export interface Mascara {
  id: string;
  forma: FormaMascara;
  junta?: JuntaMascara;
  /** true: se ve lo de fuera */
  invertir?: boolean;
  /** parámetros con claves (PARAMS_MASCARA): lo que no está vale su defecto */
  p?: ValoresParam;
  /** solo la pluma: sus puntos, cerrados siempre (el último se une con el primero) */
  puntos?: PuntoPluma[];
  /** cabos: claves de la forma de la pluma, en fotogramas desde el principio del clip. Con alguna, mandan ellas y
   *  `puntos` queda como la forma de partida. Todas tienen los mismos puntos, así cada punto va de una a otra */
  formas?: ClaveForma[];
}
/** Una clave de la forma de la pluma: el fotograma, los puntos y la curva del tramo que llega a ella */
export interface ClaveForma { f: number; puntos: PuntoPluma[]; c?: Curva }

/** Los puntos de la pluma en rel: los fijos, o los de sus claves con cada punto y tirador de una a otra */
export function puntosEn(m: Mascara, rel: number): PuntoPluma[] {
  const fs = m.formas;
  if (!fs?.length) return m.puntos ?? [];
  if (fs.length === 1 || rel <= fs[0].f) return fs[0].puntos;
  for (let i = 0; i < fs.length - 1; i++) {
    const a = fs[i], b = fs[i + 1];
    if (rel > b.f) continue;
    // si no casan (no debería: las operaciones que cambian el número de puntos tocan todas), salta a la siguiente
    if (a.puntos.length !== b.puntos.length) return rel < b.f ? a.puntos : b.puntos;
    const u = ease(b.c, (rel - a.f) / Math.max(1e-9, b.f - a.f));
    return a.puntos.map((p, k) => p.map((x, j) => x + (b.puntos[k][j] - x) * u) as PuntoPluma);
  }
  return fs[fs.length - 1].puntos;
}
const copiaPuntos = (l: PuntoPluma[]) => l.map((q) => [...q] as PuntoPluma);
/** Cambia la forma de la pluma en rel: sin claves, la fija; con claves, la del cabezal (la pone si no hay) */
export function cambiarForma(m: Mascara, rel: number, fn: (l: PuntoPluma[]) => PuntoPluma[]) {
  if (!m.formas?.length) { m.puntos = fn(copiaPuntos(m.puntos ?? [])); return; }
  const fs = m.formas.map((k) => ({ ...k, puntos: copiaPuntos(k.puntos) }));
  let k = fs.find((x) => x.f === rel);
  if (!k) { k = { f: rel, puntos: copiaPuntos(puntosEn(m, rel)) }; fs.push(k); fs.sort((a, b) => a.f - b.f); }
  k.puntos = fn(k.puntos);
  m.formas = fs;
}
/** Cambia cuántos puntos tiene la pluma (poner o quitar uno): en la forma fija y en todas las claves. fn recibe si es la
 *  forma que se ve en el cabezal, para poner el punto nuevo donde se pulsó y en las demás a mitad de su tramo */
export function cambiarPuntos(m: Mascara, rel: number, fn: (l: PuntoPluma[], actual: boolean) => PuntoPluma[]) {
  const enRel = m.formas?.find((x) => x.f === rel);
  m.puntos = fn(copiaPuntos(m.puntos ?? []), !m.formas?.length);
  if (m.formas?.length) {
    // sin clave en el cabezal se pone una, para que el punto quede donde se pulsó
    if (!enRel) cambiarForma(m, rel, (l) => l);
    m.formas = m.formas!.map((k) => ({ ...k, puntos: fn(copiaPuntos(k.puntos), k.f === rel) }));
  }
}
/** El punto a mitad del tramo i de la pluma (de i a i+1), sin tiradores */
export function mitadTramo(l: PuntoPluma[], i: number): PuntoPluma {
  const a = l[i], b = l[(i + 1) % l.length];
  if (!a || !b) return [0.5, 0.5, 0, 0, 0, 0];
  const out: number[][] = [];
  cubica([a[0], a[1]], [a[0] + a[4], a[1] + a[5]], [b[0] + b[2], b[1] + b[3]], [b[0], b[1]], 2, out);
  return [out[1][0], out[1][1], 0, 0, 0, 0];
}
/** Pone o quita la clave de la forma en rel */
export function alternarForma(m: Mascara, rel: number) {
  const fs = m.formas ?? [];
  if (fs.some((x) => x.f === rel)) {
    const quedan = fs.filter((x) => x.f !== rel);
    // la forma que se veía se queda como la fija
    if (!quedan.length) m.puntos = copiaPuntos(puntosEn(m, rel));
    if (quedan.length) m.formas = quedan; else delete m.formas;
  } else m.formas = [...fs, { f: rel, puntos: copiaPuntos(puntosEn(m, rel)) }].sort((a, b) => a.f - b.f);
}

/** Lo propio de un clip que pinta este módulo, fusion.ts y croma.ts */
export interface CapaPropia { mascaras?: Mascara[]; fusion?: string; croma?: Croma }

export const FORMAS: [FormaMascara, string, string][] = [
  ['lineal', 'Lineal', 'Una línea que deja ver un lado. Gírala para cambiar el lado'],
  ['espejo', 'Espejo', 'Una banda que deja ver lo de dentro'],
  ['elipse', 'Círculo', 'Un círculo o una elipse'],
  ['rect', 'Rectángulo', 'Un rectángulo, con las esquinas redondeadas si quieres'],
  ['pluma', 'Pluma', 'Una forma a mano. Pulsa en el visor para poner puntos, arrastra al pulsar para curvarla'],
];
export const JUNTAS: [JuntaMascara, string, string][] = [
  ['suma', 'Sumar', 'Se ve lo de esta y lo de las de antes'],
  ['resta', 'Restar', 'Quita lo de esta a lo de las de antes'],
  ['comun', 'Solo lo común', 'Se ve solo lo que esta y las de antes tienen en común'],
];
export const nombreForma = (f: FormaMascara) => FORMAS.find((x) => x[0] === f)?.[1] ?? 'Máscara';
/** Como mucho, para que todo quepa en los uniformes del sombreador */
export const MAX_MASCARAS = 8;
const MAX_PUNTOS = 192;

const pct = (id: string, nombre: string, defecto: number, extra: Partial<Param> = {}): Param =>
  ({ id, nombre, defecto, min: 0, max: 1, paso: 0.01, escala: 100, unidad: '%', ...extra });
// la posición en fracción del clip desde su centro (0,5 es el borde), los tamaños y el borde en fracción del lado corto
const X = pct('x', 'Horizontal', 0, { min: -1, max: 1, grupo: 'Posición', explica: 'Desde el centro del clip' });
const Y = pct('y', 'Vertical', 0, { min: -1, max: 1, grupo: 'Posición', explica: 'Desde el centro del clip' });
const GIRO: Param = { id: 'giro', nombre: 'Giro', defecto: 0, min: -180, max: 180, paso: 1, unidad: '°', grupo: 'Posición' };
const BORDE = pct('pluma', 'Borde suave', 0, { max: 0.5, escala: 200, grupo: 'Borde', explica: 'Difumina el borde de la máscara' });
const OPAC = pct('opacidad', 'Opacidad', 1, { grupo: 'Borde', explica: 'Cuánto cuenta esta máscara' });
const ANCHO = (d: number) => pct('ancho', 'Ancho', d, { min: 0.01, max: 2, grupo: 'Tamaño' });
const ALTO = pct('alto', 'Alto', 0.6, { min: 0.01, max: 2, grupo: 'Tamaño' });

export const PARAMS_MASCARA: Record<FormaMascara, Param[]> = {
  lineal: [X, Y, GIRO, BORDE, OPAC],
  espejo: [X, Y, GIRO, { ...ANCHO(0.3), grupo: 'Posición' }, BORDE, OPAC],
  elipse: [X, Y, GIRO, ANCHO(0.6), ALTO, BORDE, OPAC],
  rect: [X, Y, GIRO, ANCHO(0.6), ALTO, pct('redondeo', 'Esquinas', 0, { grupo: 'Tamaño', explica: 'Redondea las esquinas' }), BORDE, OPAC],
  pluma: [X, Y, GIRO, pct('escala', 'Escala', 1, { min: 0.1, max: 4, grupo: 'Tamaño' }), BORDE, OPAC],
};

/** Una máscara nueva, centrada en el clip */
export function nuevaMascara(forma: FormaMascara, id: string, junta?: JuntaMascara): Mascara {
  return { id, forma, ...(junta && junta !== 'suma' ? { junta } : {}), ...(forma === 'pluma' ? { puntos: [] } : {}) };
}

/** Una curva cúbica de a a b con los tiradores, en n trozos (sin el punto final) */
function cubica(a: number[], c1: number[], c2: number[], b: number[], n: number, out: number[][]) {
  for (let i = 0; i < n; i++) {
    const t = i / n, u = 1 - t;
    out.push([0, 1].map((k) => u * u * u * a[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * b[k]));
  }
}

/** Los puntos de la pluma pasados a un polígono en píxeles de la capa (desde su centro), con su posición, escala y
 *  giro. por: cuántos trozos por tramo curvo */
export function poligonoPluma(pts: PuntoPluma[], v: Record<string, number>, w: number, h: number, por = 16): number[][] {
  if (pts.length < 2) return [];
  const raw: number[][] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const recto = a[4] === 0 && a[5] === 0 && b[2] === 0 && b[3] === 0;
    cubica([a[0], a[1]], [a[0] + a[4], a[1] + a[5]], [b[0] + b[2], b[1] + b[3]], [b[0], b[1]], recto ? 1 : por, raw);
  }
  return transformarPluma(raw, pts, v, w, h);
}
/** El centro de la pluma (el de su caja) en fracciones del clip, alrededor del que gira y escala */
export function centroPluma(pts: PuntoPluma[]): [number, number] {
  if (!pts.length) return [0.5, 0.5];
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}
/** De fracciones del clip a píxeles de la capa con la posición, la escala y el giro de la pluma */
export function transformarPluma(raw: number[][], pts: PuntoPluma[], v: Record<string, number>, w: number, h: number): number[][] {
  const [ox, oy] = centroPluma(pts), g = (v.giro * Math.PI) / 180, c = Math.cos(g), s = Math.sin(g), k = v.escala ?? 1;
  const cx = (ox - 0.5 + v.x) * w, cy = (oy - 0.5 + v.y) * h;
  return raw.map(([x, y]) => { const dx = (x - ox) * w * k, dy = (y - oy) * h * k; return [cx + c * dx - s * dy, cy + s * dx + c * dy]; });
}

/** Lo que el visor y el sombreador necesitan de una máscara en rel, en píxeles de la capa de w por h */
export function geometriaMascara(m: Mascara, rel: number, w: number, h: number) {
  const v = valoresEn(PARAMS_MASCARA[m.forma], m.p, rel), S = Math.min(w, h);
  return {
    v, cx: v.x * w, cy: v.y * h, hw: ((v.ancho ?? 0.6) * S) / 2, hh: ((v.alto ?? 0.6) * S) / 2, giro: (v.giro * Math.PI) / 180,
    redondeo: (v.redondeo ?? 0) * Math.min((v.ancho ?? 0.6) * S, (v.alto ?? 0.6) * S) / 2, pluma: v.pluma * S, opacidad: v.opacidad,
  };
}

const CODIGO: Record<FormaMascara, number> = { lineal: 0, espejo: 1, elipse: 2, rect: 3, pluma: 4 };
const JUNTA: Record<JuntaMascara, number> = { suma: 0, resta: 1, comun: 2 };

// cabos: la cuenta de la máscara va en alfaMascaras() aparte, para que la corrección de color limitada a una
// zona (colorClip.ts) use la misma
export const GLSL_ALFA_MASCARAS = `
uniform float mn; uniform vec4 mk[${MAX_MASCARAS * 4}]; uniform vec4 mp[${MAX_PUNTOS / 2}];
vec2 pto(int k) { vec4 v = mp[k / 2]; return (k % 2 == 0) ? v.xy : v.zw; }
// distancia con signo a un polígono cerrado (negativa dentro)
float poli(vec2 p, int a, int n) {
  vec2 v0 = pto(a); float d = dot(p - v0, p - v0), s = 1.0;
  for (int i = 0; i < ${MAX_PUNTOS}; i++) {
    if (i >= n) break;
    int j = i == 0 ? n - 1 : i - 1;
    vec2 vi = pto(a + i), vj = pto(a + j), e = vj - vi, w = p - vi;
    vec2 b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-9), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= vi.y, p.y < vj.y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s = -s;
  }
  return s * sqrt(d);
}
// la elipse, con la distancia aproximada de Íñigo Quílez
float elipse(vec2 q, vec2 r) { r = max(r, vec2(0.5)); float k0 = length(q / r), k1 = length(q / (r * r)); return k1 > 0.0 ? k0 * (k0 - 1.0) / k1 : -min(r.x, r.y); }
float alfaMascaras(vec2 p) {
  int n = int(mn + 0.5);
  float m = mk[0].y < 0.5 ? 0.0 : 1.0;
  for (int i = 0; i < ${MAX_MASCARAS}; i++) {
    if (i >= n) break;
    vec4 A = mk[i * 4], B = mk[i * 4 + 1], C = mk[i * 4 + 2], D = mk[i * 4 + 3];
    int forma = int(A.x + 0.5);
    float d;
    if (forma == 4) {
      // la caja primero: lejos de ella no hace falta recorrer el polígono
      float fuera = rectRed(p - B.xy, B.zw, 0.0);
      d = fuera > C.z + 2.0 ? fuera : poli(p, int(D.x + 0.5), int(D.y + 0.5));
    } else {
      vec2 e = p - B.xy; float cg = cos(C.x), sg = sin(C.x);
      vec2 q = vec2(cg * e.x + sg * e.y, -sg * e.x + cg * e.y);
      if (forma == 0) d = q.y;
      else if (forma == 1) d = abs(q.y) - B.z;
      else if (forma == 2) d = elipse(q, B.zw);
      else d = rectRed(q, B.zw, min(C.y, min(B.z, B.w)));
    }
    // borde: el difuminado va a los dos lados de la línea, y sin él queda un píxel suave para que no se vean dientes
    float f = max(C.z, 1.0), a = 1.0 - smoothstep(-f * 0.5, f * 0.5, d);
    if (A.z > 0.5) a = 1.0 - a;
    a *= A.w;
    if (A.y < 0.5) m = max(m, a); else if (A.y < 1.5) m *= 1.0 - a; else m *= 1.0 - A.w + a;
  }
  return clamp(m, 0.0, 1.0);
}`;
const GLSL = `${GLSL_ALFA_MASCARAS}
vec4 efecto(vec2 uv) {
  vec4 c = leer(uv);
  if (c.a <= 0.0) return c;
  return c * alfaMascaras(enCapaPx(uv));
}`;
const FUENTE = `${CABECERA_EF}\n${GLSL}\nvoid main() { lua_color = efecto(v_uv); }`;

/** El efecto de las máscaras de un clip en rel, con la forma que pide pintor.conEfectos, o null si no tiene. capa: el
 *  centro y el tamaño de la capa en píxeles del lienzo, como lo recibe el sombreador */
export function efectoMascaras(ms: Mascara[] | undefined, rel: number, capa: number[]) {
  const u = uniformesMascaras(ms, rel, capa);
  return u ? { clave: 'mascaras', fs: FUENTE, u } : null;
}

/** Los uniformes de alfaMascaras() para unas máscaras en rel, o null si no hay ninguna que pintar */
export function uniformesMascaras(ms: Mascara[] | undefined, rel: number, capa: number[]): Record<string, number | number[]> | null {
  const lista = (ms ?? []).filter((m) => m.forma !== 'pluma' || puntosEn(m, rel).length >= 3).slice(0, MAX_MASCARAS);
  if (!lista.length) return null;
  const w = capa[2], h = capa[3], u: Record<string, number | number[]> = { mn: lista.length };
  // los tramos curvos de todas las plumas se reparten los puntos que caben
  const tramos = lista.reduce((t, m) => t + (m.forma === 'pluma' ? puntosEn(m, rel).length : 0), 0);
  const por = Math.max(2, Math.min(16, Math.floor(MAX_PUNTOS / Math.max(1, tramos))));
  const pts: number[] = [];
  lista.forEach((m, i) => {
    const g = geometriaMascara(m, rel, w, h);
    // la primera manda sola: si resta o se queda con lo común, parte de todo visible (mk[0].y lo dice)
    u[`mk[${i * 4}]`] = [CODIGO[m.forma], JUNTA[m.junta ?? 'suma'], m.invertir ? 1 : 0, Math.max(0, Math.min(1, g.opacidad))];
    u[`mk[${i * 4 + 2}]`] = [g.giro, g.redondeo, g.pluma, 0];
    if (m.forma === 'pluma') {
      const pol = poligonoPluma(puntosEn(m, rel), g.v, w, h, por).slice(0, MAX_PUNTOS - pts.length / 2);
      const xs = pol.map((q) => q[0]), ys = pol.map((q) => q[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      u[`mk[${i * 4 + 1}]`] = [(x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2];
      u[`mk[${i * 4 + 3}]`] = [pts.length / 2, pol.length, 0, 0];
      for (const q of pol) pts.push(q[0], q[1]);
    } else {
      u[`mk[${i * 4 + 1}]`] = [g.cx, g.cy, g.hw, g.hh];
      u[`mk[${i * 4 + 3}]`] = [0, 0, 0, 0];
    }
  });
  for (let k = 0; k < pts.length; k += 4) u[`mp[${k / 4}]`] = [pts[k], pts[k + 1], pts[k + 2] ?? 0, pts[k + 3] ?? 0];
  return u;
}

/** cabos: las pasadas de color limitadas a una zona (colorClip.ts) llevan sus máscaras en `zona` y aquí, que ya
 *  se conoce la capa, reciben sus uniformes. Sin capa (dentro de la zona no cabe nada) la pasada se queda entera */
export function completarZonas<T>(lista: T[], rel: number, capa: number[]): T[] {
  for (const e of lista as { zona?: Mascara[]; u: Record<string, number | number[]> }[]) {
    if (e && e.zona) Object.assign(e.u, uniformesMascaras(e.zona, rel, capa) ?? { mn: 0 });
  }
  return lista;
}

/** Al cortar un clip, las claves de la mitad derecha empiezan donde se cortó (como las de los efectos) */
export function cortarCapa(der: CapaPropia, d: number) {
  if (der.mascaras) der.mascaras = der.mascaras.map((m) => ({ ...m, ...(m.p ? { p: cortarValores(m.p, d) } : {}), ...(m.formas ? { formas: cortarFormas(m, d) } : {}) }));
  if (der.croma?.p) der.croma = { ...der.croma, p: cortarValores(der.croma.p, d) };
}

/** Las claves de forma de la mitad derecha: una en 0 con la forma de donde se cortó y las de después, corridas */
function cortarFormas(m: Mascara, d: number): ClaveForma[] {
  return [{ f: 0, puntos: puntosEn(m, d) }, ...(m.formas ?? []).filter((k) => k.f > d).map((k) => ({ ...k, f: k.f - d }))];
}

type Pasada = { clave: string; fs: string; u: Record<string, number | number[]> };
/** La cadena de efectos de un clip con lo propio puesto en su sitio: la entrada de color de la cámara, el croma, los
 *  efectos y al final las máscaras. Viendo la máscara del croma no se aplican los efectos, para verla limpia */
export function conCapaPropia<T>(x: CapaPropia | undefined, antes: T[], efectos: T[], rel: number, capa: number[], lienzo: unknown): (T | Pasada)[] {
  completarZonas(antes, rel, capa);
  if (!x || (!x.croma && !x.mascaras?.length)) return [...antes, ...efectos];
  const cr = efectoCroma(x.croma, rel, lienzo), mk = efectoMascaras(x.mascaras, rel, capa);
  return [...antes, ...(cr ? [cr] : []), ...(cr?.u.ver ? [] : efectos), ...(mk ? [mk] : [])];
}

/** Lo propio de un clip del proyecto que pasa a la secuencia compilada (solo lo que tiene) */
export function propioDe(c: CapaPropia): CapaPropia {
  return { ...(c.mascaras?.length ? { mascaras: c.mascaras } : {}), ...(c.fusion && c.fusion !== 'normal' ? { fusion: c.fusion } : {}), ...(c.croma ? { croma: c.croma } : {}) };
}
