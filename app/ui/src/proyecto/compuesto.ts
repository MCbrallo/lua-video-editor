// Lua · clips compuestos. Varios clips pasan a una
// secuencia propia, marcada `compuesto` para que no salga en la lista, y en su sitio queda un clip que la enseña: se
// mueve, se corta, se recorta y lleva transformación y efectos como uno solo. Dentro se edita como cualquier secuencia
// (doble clic entra, las migas de la cabecera salen). El motor no sabe nada de esto: al compilar, cada compuesto se
// abre en sus clips de dentro con la ventana que enseña (aplanarCompuestos), así se pinta con la misma pintar() en la
// vista previa y en la exportación. Cabos: lo de fuera (transformación, animación, recorte, volteo, color,
// efectos, máscaras, fusión y croma) ya no se reparte por los clips de dentro: el compuesto sale como un grupo
// (Secuencia.grupos) que pintar() pinta aparte y pone como una capa (motor/compuestos.ts). La velocidad de fuera corre
// los clips de dentro y multiplica la suya. Deshacer el compuesto sí reparte transformación y efectos por los clips.
import type { Clave, Secuencia, Transform } from '../motor/tipos';
import type { ClipGrupo } from '../motor/compuestos';
import { hayCorreccion } from '../motor/colorClip';
import { propioDe } from '../motor/mascaras';
import { valor } from '../motor/curvas';
import { cortarValores } from '../motor/efectosParams';
import { duracionSecuencia, fpsDe, nuevoId, type Clip, type Pista, type Proyecto, type SecuenciaP } from './modelo';
import * as op from './ops';
import { activarSecuencia } from './entrega';

const VISUAL = new Set(['video', 'imagen']);
// el principio de la ventana del compuesto, en fotogramas de su secuencia de dentro (las dos van a la misma cadencia)
const desdeF = (c: Clip) => (c.desde ? c.desde[0] : 0);

/** La secuencia de dentro de un clip compuesto */
export const dentroDe = (P: Proyecto, c: Clip | undefined) => (c?.compuesto ? P.secuencias.find((x) => x.id === c.compuesto!.sec) : undefined);
/** El nombre que enseña el clip en la línea de tiempo ('' si no es compuesto) */
export const nombreCompuesto = (P: Proyecto, c: Clip) => (c.compuesto ? dentroDe(P, c)?.nombre ?? 'Compuesto' : '');

// ------------------------------------------------------------ transformación de un compuesto sobre lo de dentro

const PROPS: [keyof Transform, number][] = [['escala', 1], ['x', 0.5], ['y', 0.5], ['rot', 0], ['opacidad', 1], ['ancho', 1]];

/** La transformación de fuera (con su tiempo corrido `off` fotogramas) puesta encima de la de dentro. El compuesto
 *  mueve el lienzo entero alrededor de su centro: escala, gira y desplaza, como hace pintar() con una capa */
function componer(fuera: Transform | undefined, dentro: Transform | undefined, off: number, dur: number, W: number, H: number): Transform | undefined {
  if (!fuera || !Object.keys(fuera).length) return dentro;
  const mueve = [...PROPS.map(([k]) => fuera[k]), ...PROPS.map(([k]) => dentro?.[k])].some((cl) => (cl?.length ?? 0) > 1);
  const en = (k: number) => {
    const g = (t: Transform | undefined, p: keyof Transform, d: number, r: number) => valor(t?.[p], r, d);
    const so = g(fuera, 'escala', 1, off + k), si = g(dentro, 'escala', 1, k), ro = g(fuera, 'rot', 0, off + k), ri = g(dentro, 'rot', 0, k);
    const dx = (g(dentro, 'x', 0.5, k) - 0.5) * W * so, dy = (g(dentro, 'y', 0.5, k) - 0.5) * H * so, a = (ro * Math.PI) / 180;
    return {
      escala: so * si, rot: ro + ri, opacidad: g(fuera, 'opacidad', 1, off + k) * g(dentro, 'opacidad', 1, k), ancho: g(fuera, 'ancho', 1, off + k) * g(dentro, 'ancho', 1, k),
      x: g(fuera, 'x', 0.5, off + k) + (dx * Math.cos(a) - dy * Math.sin(a)) / W,
      y: g(fuera, 'y', 0.5, off + k) + (dx * Math.sin(a) + dy * Math.cos(a)) / H,
    } as Record<keyof Transform, number>;
  };
  // sin claves, un valor por propiedad. Con claves, una clave cada pocos fotogramas (como mucho unas 300)
  const paso = mueve ? Math.max(1, Math.ceil(dur / 300)) : Math.max(1, dur);
  const ks: number[] = []; for (let k = 0; k < Math.max(1, dur); k += paso) ks.push(k);
  if (mueve && ks[ks.length - 1] !== dur - 1 && dur > 1) ks.push(dur - 1);
  const vals = ks.map(en), o: Transform = {};
  for (const [p, d] of PROPS) {
    if (vals.every((v) => Math.abs(v[p] - d) < 1e-6)) continue;
    o[p] = mueve ? ks.map((k, i) => [k, vals[i][p]] as Clave) : [[0, vals[0][p]] as Clave];
  }
  return Object.keys(o).length ? o : undefined;
}

// ------------------------------------------------------------ abrir un compuesto en sus clips

/** Los clips de dentro que enseña el compuesto X, ya en el tiempo de fuera: partidos en los bordes de su ventana y, si
 *  `repartir`, con la transformación de X compuesta y sus efectos detrás de los propios (al deshacerlo). `id` da el id
 *  de cada clip y de cada pista. `grupos`: los compuestos de dentro de D, ya en el tiempo de fuera */
function ventana(P: Proyecto, X: Clip, s: SecuenciaP, prof: number, id: (x: string) => string, pistaDe: (q: Pista) => string, repartir = true) {
  const D = dentroDe(P, X); if (!D) return null;
  const T0 = aplanarCompuestos(P, D, prof + 1, repartir), sub = gruposAplanados.get(T0) ?? [];
  const T = structuredClone(T0);
  // cabos: con velocidad, X lee dur·v fotogramas de dentro y cada uno va a (t − wa)/v de fuera
  const v = X.velocidad && X.velocidad > 0 ? X.velocidad : 1;
  const wa = desdeF(X), wb = wa + Math.ceil(X.dur * v - 1e-9);
  const aFuera = (t: number) => X.en + Math.round((t - wa) / v);
  // partir en los bordes: cortar() lleva el tramo de la fuente, la curva de velocidad y las claves a cada mitad
  for (const f of [wa, wb]) { const ids = T.clips.filter((c) => c.en < f && c.en + c.dur > f).map((c) => c.id); if (ids.length) op.cortar(T, ids, f); }
  const dentro = T.clips.filter((c) => c.en >= wa && c.en + c.dur <= wb);
  const quedan = new Set(dentro.map((c) => c.id)), tipo = new Map(T.pistas.map((q) => [q.id, q]));
  const W = s.formato.ancho, H = s.formato.alto;
  const clips: Clip[] = [];
  for (const c0 of dentro) {
    const q = tipo.get(c0.pista); if (!q || q.oculta) continue;
    const c = structuredClone(c0);
    c.en = aFuera(c0.en); c.dur = Math.max(1, aFuera(c0.en + c0.dur) - c.en); c.id = id(c.id); c.pista = pistaDe(q);
    if (v !== 1) acelerar(c, v);
    if (c.enlace && quedan.has(c.enlace)) c.enlace = id(c.enlace); else delete c.enlace;
    delete c.ancla; delete c.desfase;
    if (q.tipo !== 'audio' && repartir) {
      const t = componer(X.transform, c.transform, c.en - X.en, c.dur, W, H);
      if (t) c.transform = t; else delete c.transform;
      // los efectos del compuesto van detrás de los del clip, con sus claves desde el principio de este clip
      if (VISUAL.has(q.tipo) && X.efectos?.length) c.efectos = [...(c.efectos ?? []), ...X.efectos.map((e) => (e.p ? { ...e, p: cortarValores(e.p, c.en - X.en) } : e))];
    }
    if (X.desactivado) c.desactivado = true;
    clips.push(c);
  }
  // los compuestos de dentro de D, con su tiempo de fuera, para pintarlos como grupos dentro de este
  const grupos = sub.filter((g) => g.en < wb && g.en + g.dur > wa).map((g) => {
    const x = structuredClone(g), a = aFuera(g.en);
    x.dur = Math.max(1, aFuera(g.en + g.dur) - a); x.en = a; x.id = id(g.id); x.pista = pistaDe(tipo.get(g.pista) ?? { id: g.pista } as Pista);
    return x;
  });
  return { clips, pistas: T.pistas, grupos };
}

/** Un clip de dentro a la velocidad v de fuera: lee lo mismo en menos tiempo */
function acelerar(c: Clip, v: number) {
  if (c.texto !== undefined || c.forma || c.ajuste || !c.recurso) return;
  if (!c.congelado) c.velocidad = Math.round((c.velocidad ?? 1) * v * 1e4) / 1e4;
  if (c.curvaVel) c.curvaVel = { ...c.curvaVel, puntos: c.curvaVel.puntos.map(([u, x]) => [u, x * v] as [number, number]) };
  if (c.fundidos) c.fundidos = [Math.round(c.fundidos[0] / v), Math.round(c.fundidos[1] / v)];
  if (c.transicion) c.transicion = { ...c.transicion, dur: Math.max(1, Math.round(c.transicion.dur / v)) };
}

// cabos: los compuestos de cada secuencia aplanada, como clips (con id y pista de fuera), para compilarGrupos
const gruposAplanados = new WeakMap<SecuenciaP, Clip[]>();

/** Los compuestos de la secuencia aplanada s pasados al motor como grupos (motor/compuestos.ts). Lo llama compilar()
 *  con la secuencia ya hecha y el orden de capa de cada pista */
export function compilarGrupos(s: SecuenciaP, sec: Secuencia, z: (pid: string) => number): Secuencia {
  const gs = gruposAplanados.get(s);
  if (!gs?.length) return sec;
  const grupos: ClipGrupo[] = gs.map((X) => ({ id: X.id, en: X.en, dur: X.dur, z: z(X.pista),
    ...(X.transform && Object.keys(X.transform).length ? { transform: X.transform } : {}), ...(X.recorte ? { recorte: X.recorte } : {}), ...(X.voltear ? { voltear: X.voltear } : {}),
    ...(X.efectos?.length ? { efectos: X.efectos } : {}), ...(X.animacion ? { animacion: X.animacion } : {}),
    ...(X.correccion && hayCorreccion(X.correccion) ? { correccion: X.correccion } : {}), ...propioDe(X) }));
  return { ...sec, grupos };
}

/** La secuencia con cada clip compuesto abierto en sus clips de dentro, con sus pistas metidas justo encima de la pista
 *  del compuesto (así tapan y quedan tapados como él). Sin compuestos, la misma secuencia. Lo llama compilar() */
export function aplanarCompuestos(P: Proyecto, s: SecuenciaP, prof = 0, repartir = false): SecuenciaP {
  if (prof > 4 || !s.clips.some((c) => c.compuesto)) return s;
  const pistas: Pista[] = [], clips = s.clips.filter((c) => !c.compuesto), grupos: Clip[] = [];
  for (const p of s.pistas) {
    for (const X of s.clips.filter((c) => c.pista === p.id && c.compuesto)) {
      if (p.oculta || X.desactivado) continue;
      const v = ventana(P, X, s, prof, (x) => `${X.id}/${x}`, (q) => `${X.id}/${q.id}`, repartir);
      if (!v) continue;
      // las pistas de los grupos de dentro también, aunque no tengan clips propios: dan su orden de capa
      const usadas = new Set([...v.clips.map((c) => c.pista), ...v.grupos.map((g) => g.pista)]);
      for (const q of v.pistas) if (usadas.has(`${X.id}/${q.id}`)) pistas.push({ ...q, id: `${X.id}/${q.id}`, principal: false });
      clips.push(...v.clips);
      grupos.push(structuredClone(X), ...v.grupos);
    }
    pistas.push(p);
  }
  const o = { ...s, pistas, clips };
  // repartido (al deshacer), lo de fuera ya va en cada clip y no hay grupos
  if (!repartir) gruposAplanados.set(o, grupos);
  return o;
}

// ------------------------------------------------------------ crear y deshacer

/** Junta los clips ids (con sus enlazados) en un clip compuesto en el sitio del primero. Devuelve su id o un aviso */
export function crearCompuesto(P: Proyecto, s: SecuenciaP, ids: string[]): string | { error: string } {
  const fps = fpsDe(s), pista = (id: string) => s.pistas.find((p) => p.id === id);
  const todos = new Set<string>();
  for (const id of ids) {
    const c = op.clip(s, id), t = c && pista(c.pista);
    if (!c || !t || t.bloqueada || t.tipo === 'subtitulos') continue;
    todos.add(c.id); if (c.enlace) todos.add(c.enlace);
  }
  const cs = s.clips.filter((c) => todos.has(c.id));
  const vis = cs.filter((c) => VISUAL.has(pista(c.pista)!.tipo));
  if (!vis.length) return { error: 'Elige al menos un vídeo o una imagen para el clip compuesto' };
  const t0 = Math.min(...cs.map((c) => c.en)), t1 = Math.max(...cs.map((c) => c.en + c.dur));
  const P0 = op.pistaPrincipal(s), prin = cs.filter((c) => c.pista === P0.id);
  if (prin.length) {
    const a = Math.min(...prin.map((c) => c.en)), b = Math.max(...prin.map((c) => c.en + c.dur));
    if (s.clips.some((c) => c.pista === P0.id && !todos.has(c.id) && c.en < b && c.en + c.dur > a)) return { error: 'En la principal, elige clips seguidos, sin saltarte ninguno' };
    // en la principal el compuesto ocupa el sitio de sus clips: lo demás no puede salirse de ese tramo
    if (t0 < a || t1 > b) return { error: 'Lo elegido se sale del tramo de los clips de la principal. Elige también los de la principal que lo cubren' };
  }
  const usadas = new Set(cs.map((c) => c.pista));
  const D: SecuenciaP = {
    id: nuevoId('sc'), nombre: nombreLibre(P), formato: structuredClone(s.formato), compuesto: true,
    pistas: s.pistas.filter((p) => usadas.has(p.id) || p.principal).map((p) => structuredClone(p)),
    clips: cs.map((c) => { const x = structuredClone(c); x.en -= t0; delete x.ancla; return x; }),
    mezcla: { master: structuredClone(s.mezcla.master) }, marcadores: [], ...(s.fondo ? { fondo: s.fondo } : {}),
  };
  op.normalizar(D);
  P.secuencias.push(D);
  s.clips = s.clips.filter((c) => !todos.has(c.id));
  // va a la principal si había clips de ella, y si no a la pista del primero de vídeo o imagen (o a otra libre)
  let destino = prin.length ? P0 : pista(vis.sort((a, b) => s.pistas.indexOf(pista(a.pista)!) - s.pistas.indexOf(pista(b.pista)!))[0].pista)!;
  const libre = (pid: string) => !s.clips.some((c) => c.pista === pid && c.en < t1 && t0 < c.en + c.dur);
  if (!prin.length && !libre(destino.id)) destino = s.pistas.find((p) => VISUAL.has(p.tipo) && !p.principal && !p.bloqueada && libre(p.id)) ?? op.anadirPista(s, 'video');
  const X: Clip = { id: nuevoId('c'), pista: destino.id, en: t0, dur: t1 - t0, desde: [0, fps], compuesto: { sec: D.id, dur: t1 - t0 }, por: { autor: 'usuario' } };
  s.clips.push(X);
  op.normalizar(s);
  return X.id;
}

function nombreLibre(P: Proyecto) {
  const ya = new Set(P.secuencias.map((x) => x.nombre));
  let i = 1; while (ya.has(`Compuesto ${i}`)) i++;
  return `Compuesto ${i}`;
}

/** Deshace el compuesto id: sus clips vuelven a la secuencia tal como se veían (con su transformación y sus efectos
 *  puestos en cada uno). La secuencia de dentro se borra si ningún otro clip la usa */
export function deshacerCompuesto(P: Proyecto, s: SecuenciaP, id: string): boolean {
  const X = op.clip(s, id); if (!X?.compuesto) return false;
  const nuevos = new Map<string, string>(), pistas = new Map<string, string>();
  const idDe = (x: string) => { let n = nuevos.get(x); if (!n) { n = nuevoId('c'); nuevos.set(x, n); } return n; };
  const pistaDe = (q: Pista) => {
    let k = pistas.get(q.id);
    if (k) return k;
    // la principal de dentro va a la pista del compuesto; las demás a la de fuera del mismo nombre y tipo, o a una nueva
    const igual = s.pistas.find((p) => p.id === q.id && p.tipo === q.tipo && !p.principal && !p.bloqueada);
    k = q.principal ? X.pista : igual ? igual.id : op.anadirPista(s, q.tipo, q.papel).id;
    pistas.set(q.id, k); return k;
  };
  const v = ventana(P, X, s, 0, idDe, pistaDe);
  if (!v) return false;
  const D = dentroDe(P, X)!;
  s.clips = s.clips.filter((c) => c.id !== X.id);
  s.clips.push(...v.clips);
  op.normalizar(s);
  const usada = P.secuencias.some((q) => q.clips.some((c) => c.compuesto?.sec === D.id));
  if (!usada && P.secuencias[0] !== D) P.secuencias = P.secuencias.filter((q) => q !== D);
  return true;
}

// ------------------------------------------------------------ entrar y salir

/** Las secuencias por las que se ha entrado, de fuera adentro (para las migas). Si se pierde (al abrir el proyecto otra
 *  vez estando dentro), se busca quién usa la de dentro */
const pila: string[] = [];

export function padreDe(P: Proyecto, sid: string): SecuenciaP | undefined {
  const usan = P.secuencias.filter((q) => q.id !== sid && q.clips.some((c) => c.compuesto?.sec === sid));
  return usan.find((q) => !q.compuesto) ?? usan[0];
}

/** Las migas: de la secuencia de fuera del todo a la de dentro, que es la activa */
export function migas(P: Proyecto): SecuenciaP[] {
  const a = P.secuencias[0];
  if (!a.compuesto) return [a];
  const ids = pila.filter((x) => P.secuencias.some((q) => q.id === x));
  let ruta = ids.map((x) => P.secuencias.find((q) => q.id === x)!);
  if (!ruta.length || !ruta[ruta.length - 1].clips.some((c) => c.compuesto?.sec === a.id)) {
    // sin la pila, se sube por quien la usa
    ruta = []; let x: SecuenciaP | undefined = a;
    for (let i = 0; i < 5 && x?.compuesto; i++) { x = padreDe(P, x.id); if (x) ruta.unshift(x); }
  }
  return [...ruta, a];
}

/** Entra en el compuesto cid de la secuencia activa. Su lienzo toma el formato de fuera */
export function entrar(P: Proyecto, cid: string): boolean {
  const s = P.secuencias[0], D = dentroDe(P, op.clip(s, cid));
  if (!D) return false;
  D.formato = { ...D.formato, ancho: s.formato.ancho, alto: s.formato.alto };
  pila.splice(0, pila.length, ...migas(P).map((x) => x.id));
  activarSecuencia(P, D.id);
  return true;
}

/** Sale de la secuencia de dentro hasta la sid (una de sus migas). Los compuestos que la usan se ponen al día con lo
 *  que dura ahora: si dura menos, se acortan */
export function salirA(P: Proyecto, sid: string): boolean {
  const ruta = migas(P), i = ruta.findIndex((x) => x.id === sid);
  if (i < 0 || i === ruta.length - 1) return false;
  for (let k = ruta.length - 1; k > i; k--) {
    const D = ruta[k], d = Math.max(1, duracionSecuencia(D));
    for (const q of P.secuencias) {
      let cambia = false;
      for (const c of q.clips) {
        if (c.compuesto?.sec !== D.id) continue;
        c.compuesto = { ...c.compuesto, dur: d };
        const a = c.desde ? c.desde[0] : 0;
        if (a >= d) c.desde = [0, c.desde?.[1] ?? fpsDe(q)];
        const a2 = c.desde ? c.desde[0] : 0;
        if (a2 + c.dur > d) { c.dur = Math.max(1, d - a2); cambia = true; }
      }
      if (cambia) op.normalizar(q);
    }
  }
  pila.splice(0, pila.length, ...ruta.slice(0, i + 1).map((x) => x.id));
  activarSecuencia(P, sid);
  return true;
}
