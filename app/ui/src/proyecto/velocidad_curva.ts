// Lua · velocidad en curva. La curva son puntos [u, velocidad] a lo largo del
// clip, con u de 0 a 1 en el tiempo de la secuencia, y entre puntos la velocidad pasa suave. El clip lee el mismo
// tramo de la fuente que antes, así que la duración cambia. `velocidad` guarda la media: el último fotograma que lee
// el clip es desde + (dur − 1)·media, como con una constante, y la regla del último fotograma (que exista en la fuente) se cumple igual. Cortar
// parte la curva en dos que leen los mismos sitios.
import type { Clip, CurvaVel, SecuenciaP, RecursoP } from './modelo';
import * as op from './ops';

export const VEL_MIN = 0.1, VEL_MAX = 10;

/** Los preajustes de CapCut con nombres en español. Velocidades absolutas, la media decide la duración */
export const PREAJUSTES_VEL: { id: string; nombre: string; puntos: [number, number][]; tip: string }[] = [
  { id: 'montaje', nombre: 'Montaje', tip: 'Rápido y lento dos veces, para un resumen con ritmo', puntos: [[0, 1], [0.2, 2.6], [0.42, 0.55], [0.62, 2.6], [0.85, 0.6], [1, 1]] },
  { id: 'heroe', nombre: 'Héroe', tip: 'Va rápido, se para casi en el centro y vuelve a correr', puntos: [[0, 2.4], [0.32, 2.4], [0.5, 0.3], [0.68, 2.4], [1, 2.4]] },
  { id: 'bala', nombre: 'Bala', tip: 'Entra rápido, un tramo largo a cámara lenta y sale rápido', puntos: [[0, 3], [0.22, 0.3], [0.78, 0.3], [1, 3]] },
  { id: 'salto', nombre: 'Salto', tip: 'Normal con un acelerón corto en medio', puntos: [[0, 1], [0.4, 1], [0.5, 5], [0.6, 1], [1, 1]] },
  { id: 'destello_entrada', nombre: 'Destello de entrada', tip: 'Empieza muy rápido y se queda en normal', puntos: [[0, 5], [0.3, 1], [1, 1]] },
  { id: 'destello_salida', nombre: 'Destello de salida', tip: 'Normal y acaba muy rápido', puntos: [[0, 1], [0.7, 1], [1, 5]] },
  // tráiler: el corte de una canción como un tocadiscos que se apaga. Se corta la canción donde empieza el frenazo
  // y se pone en el trozo final (medio segundo o uno suele bastar). El tono baja con la velocidad, como una cinta
  { id: 'frenazo', nombre: 'Frenazo de cinta', tip: 'Se va frenando hasta pararse, con el tono cayendo como un disco que se apaga', puntos: [[0, 1], [0.25, 0.8], [1, 0.1]] },
];

/** La marca de velocidad del clip en la línea de tiempo: «Curva» con curva, y si no la velocidad con coma */
export const velCorta = (c: Clip) => (c.curvaVel ? 'Curva' : `${String(c.velocidad ?? 1).replace('.', ',')}×`);
export const velTip = (c: Clip) => (c.curvaVel ? `Velocidad en curva, ${PREAJUSTES_VEL.find((x) => x.id === c.curvaVel!.tipo)?.nombre.toLowerCase() ?? 'a mano'}. Mayús+B para cambiarla` : `A ${velCorta(c)}`);

const suave = (u: number) => u * u * (3 - 2 * u);
/** La velocidad en u (de 0 a 1), suave entre puntos */
export function velEn(puntos: [number, number][], u: number): number {
  const p = puntos;
  if (!p.length) return 1;
  if (u <= p[0][0]) return p[0][1];
  for (let i = 0; i < p.length - 1; i++) {
    const [a, va] = p[i], [b, vb] = p[i + 1];
    if (u <= b) return va + (vb - va) * suave(b > a ? (u - a) / (b - a) : 1);
  }
  return p[p.length - 1][1];
}

const N = 512;
/** La integral de la velocidad de 0 a x, en una tabla de N tramos (regla del trapecio) */
function acumulada(puntos: [number, number][]) {
  const C = new Float64Array(N + 1);
  let prev = velEn(puntos, 0);
  for (let i = 1; i <= N; i++) { const v = velEn(puntos, i / N); C[i] = C[i - 1] + (prev + v) / 2 / N; prev = v; }
  return (x: number) => { const t = Math.max(0, Math.min(1, x)) * N, i = Math.min(N - 1, Math.floor(t)); return C[i] + (C[i + 1] - C[i]) * (t - i); };
}

/** La velocidad media de una forma (la integral de 0 a 1) */
export const mediaDe = (puntos: [number, number][]) => acumulada(puntos)(1);

/** Para cada fotograma k del clip, cuántos fotogramas de la fuente (a la cadencia de la secuencia) lleva leídos desde
 *  `desde`. Empieza en 0 y acaba justo en (dur − 1)·media, el mismo último fotograma que con una velocidad constante */
export function posiciones(c: Clip): number[] {
  const cv = c.curvaVel, n = c.dur, v = c.velocidad ?? 1;
  if (!cv || n < 2) return Array.from({ length: Math.max(1, n) }, (_, k) => k * v);
  const C = acumulada(cv.puntos), total = C(1) || 1, fin = (n - 1) * v;
  return Array.from({ length: n }, (_, k) => (fin * C(k / (n - 1))) / total);
}

/** Lo que compila el vídeo de un clip con curva: la tabla en segundos de la fuente desde su principio (motor/tiempo_curva.ts) */
export function tablaVel(c: Clip, fps: number): { tabla?: number[] } {
  if (!c.curvaVel || c.congelado || c.dur < 2) return {};
  return { tabla: posiciones(c).map((p) => p / fps) };
}

/** El audio compilado de los clips con curva: suena con el tono cambiado siguiendo la misma tabla, o no suena. Cambia la
 *  lista que recibe (compilar.ts) */
export function audioConCurva(audio: { id: string; recurso: string; desde: number; vel?: number; curva?: number[] }[], s: SecuenciaP, fps: number) {
  // Casi nunca hay curvas; si no hay, nada que buscar (antes, un find por cada audio en cada compilado)
  if (!s.clips.some((c) => c.curvaVel)) return;
  const porId = new Map(s.clips.map((c) => [c.id, c]));
  for (let i = audio.length - 1; i >= 0; i--) {
    const a = audio[i], c = porId.get(a.id);
    if (!c?.curvaVel || c.dur < 2) continue;
    if (c.curvaVel.audio === 'silencio') { audio.splice(i, 1); continue; }
    // el búfer original (sin el estirado que conserva el tono) y la velocidad que diga la tabla en cada fotograma
    a.recurso = a.recurso.split('@')[0];
    a.desde = c.desde ? c.desde[0] / c.desde[1] : 0;
    delete a.vel;
    a.curva = posiciones(c).map((p) => p / fps);
  }
  return audio;
}

const conEnlace = (s: SecuenciaP, c: Clip) => {
  const e = c.enlace ? op.clip(s, c.enlace) : undefined, p = (id: string) => s.pistas.find((x) => x.id === id)?.tipo;
  return e && p(c.pista) === 'audio' && p(e.pista) === 'video' ? e : c;
};

/** Pone (o quita, con null) la curva en el clip id y en su audio. Lee el mismo tramo: la duración pasa a ser la que da la
 *  media. Quitarla deja la velocidad constante con esa media redondeada */
export function ponerCurva(s: SecuenciaP, id: string, curva: CurvaVel | null, recursos: Record<string, RecursoP>, fps: number) {
  const c0 = op.clip(s, id); if (!c0) return;
  const c = conEnlace(s, c0);
  const r = c.recurso ? recursos[c.recurso] : undefined;
  // tráiler: también en un audio suelto (una canción), para el frenazo de cinta. El tono baja con la velocidad
  if (!r || (r.tipo !== 'video' && r.tipo !== 'audio') || c.congelado || c.dur < 2 || s.pistas.find((x) => x.id === c.pista)?.bloqueada) return;
  if (!curva) {
    const media = c.velocidad ?? 1;
    delete c.curvaVel;
    op.cambiarVelocidad(s, c.id, Math.round(media * 100) / 100 || 1, recursos, fps);
    return;
  }
  const puntos = curva.puntos.map(([u, v]) => [Math.max(0, Math.min(1, u)), Math.max(VEL_MIN, Math.min(VEL_MAX, v))] as [number, number]).sort((a, b) => a[0] - b[0]);
  // el tramo que se lee no cambia: de desde a desde + (dur − 1)·v
  const tramo = Math.max(0, (c.dur - 1) * (c.congelado ? 0 : c.velocidad ?? 1));
  let dur = Math.max(2, Math.round(tramo / Math.max(0.01, mediaDe(puntos))) + 1);
  // en la principal sin imán no hay a dónde correr: si no cabe, se acorta (lee menos, nunca más)
  if (c.pista === op.pistaPrincipal(s).id && !op.conIman(s)) {
    const sig = s.clips.filter((x) => x.pista === c.pista && x.id !== c.id && x.en >= c.en + c.dur).sort((a, b) => a.en - b.en)[0];
    if (sig) dur = Math.max(2, Math.min(dur, sig.en - c.en));
  }
  const media = tramo / (Math.round(tramo / Math.max(0.01, mediaDe(puntos))) || 1);
  c.dur = dur;
  c.velocidad = Math.max(VEL_MIN / 2, media) || 1;
  c.curvaVel = { tipo: curva.tipo, puntos, ...(curva.audio ? { audio: curva.audio } : {}) };
  if (c.fundidos) c.fundidos = [Math.min(c.fundidos[0], c.dur), Math.min(c.fundidos[1], c.dur)];
  op.normalizar(s);
}

/** La parte de la forma entre u0 y u1, llevada de 0 a 1 */
function trozo(puntos: [number, number][], u0: number, u1: number): [number, number][] {
  const d = Math.max(1e-9, u1 - u0);
  const dentro = puntos.filter(([u]) => u > u0 + 1e-6 && u < u1 - 1e-6).map(([u, v]) => [(u - u0) / d, v] as [number, number]);
  return [[0, velEn(puntos, u0)], ...dentro, [1, velEn(puntos, u1)]];
}

/** Al cortar en d (fotogramas desde el principio del clip): cada mitad se queda con su trozo de curva y su media, y la de
 *  la derecha empieza en la fuente donde iba la curva en d (hacia abajo). Lo llama cortar() en ops.ts */
export function partirCurva(izq: Clip, der: Clip, d: number) {
  const cv = izq.curvaVel; if (!cv) return;
  const n = izq.dur, p = posiciones(izq), u = (k: number) => k / Math.max(1, n - 1);
  const fin = p[n - 1], pd = p[Math.min(n - 1, d)];
  if (izq.desde) der.desde = [izq.desde[0] + Math.floor(pd + 1e-9), izq.desde[1]];
  const ponerMedia = (c: Clip, tramo: number, dur: number, puntos: [number, number][]) => {
    if (dur < 2) { delete c.curvaVel; return; }
    c.velocidad = Math.max(1e-3, tramo / (dur - 1));
    c.curvaVel = { ...cv, puntos };
  };
  ponerMedia(izq, p[d - 1] ?? 0, d, trozo(cv.puntos, 0, u(d - 1)));
  // la derecha lee lo mismo que leía esa parte, contado desde su principio: acaba como mucho donde acababa el clip
  ponerMedia(der, fin - pd, n - d, trozo(cv.puntos, u(d), 1));
}
