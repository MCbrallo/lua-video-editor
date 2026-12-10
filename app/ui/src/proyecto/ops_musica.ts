// Lua · operaciones sobre la secuencia, parte «musica»: música, grabación, velocidad y alargar música. Sale de ops.ts, que sigue exportándolo todo.
import { nuevoId, type Clip, type RecursoP, type SecuenciaP } from './modelo';
import { fotogramasFuente, totalFuente, enPista, pistaPrincipal, conIman, clip, pista, libre, desdeF, vel, correrDesde, normalizar, margenFuente, anadirPista, duracionPrincipal, conEnlace } from './ops_base';


// ------------------------------------------------------------------ música
/** La música acaba con su final real a 0,35 s del final del vídeo, como remontaje.py: si acaba justo en el
 *  último fotograma se oye cortada aunque el final sea bueno, y el vídeo no respira. Empieza en un primer
 *  tiempo de compás, entrando hasta 3 s más tarde que ahora si así cae en uno. Si la pieza es más corta que lo que hay
 *  que cubrir, empieza en su principio y entra más tarde. El fundido de salida se quita, porque taparía el final.
 *  Devuelve cómo ha quedado, o por qué no se puede. */
export function acabarConFinal(s: SecuenciaP, id: string, recursos: Record<string, RecursoP>, fps: number):
  { ok: true; entrada: number; desde: number; corta: boolean } | { ok: false; motivo: string } {
  const c = clip(s, id); if (!c || !c.recurso) return { ok: false, motivo: 'Elige un clip de música' };
  const M = recursos[c.recurso]?.musica;
  if (!M || M.final === undefined) return { ok: false, motivo: 'La pieza todavía no está analizada' };
  if (pista(s, c.pista)?.bloqueada) return { ok: false, motivo: 'La pista está bloqueada' };
  const fin = duracionPrincipal(s) - Math.round(0.35 * fps);
  if (fin < 2 * fps) return { ok: false, motivo: 'El vídeo es demasiado corto' };
  // si el clip ya empieza al final del vídeo o después (se acortó el vídeo), cubre el vídeo desde el principio
  if (fin - c.en < fps) c.en = 0;
  const E = M.final, D = (fin - c.en) / fps;
  let S: number, entrada: number, corta = false;
  if (E <= D) { S = 0; entrada = D - E; corta = true; }
  else {
    const db = (M.downbeats ?? []).filter((t) => t >= E - D - 1e-3 && t <= E - D + 3);
    S = db.length ? db[0] : E - D; entrada = S - (E - D);
  }
  c.en = fin - Math.round((E - S) * fps);
  c.dur = fin - c.en;
  c.desde = [Math.round(S * fps), fps];
  if (c.fundidos) c.fundidos = [Math.min(c.fundidos[0], Math.floor(c.dur / 2)), 0];
  normalizar(s);
  return { ok: true, entrada, desde: S, corta };
}

/** El clip de audio que sigue a este en su pista, pegado o con un hueco de un fotograma como mucho. Para el fundido
 *  cruzado. Solo audio suelto (música, efectos, ambiente): el audio enlazado a un vídeo sigue a su vídeo */
export function siguientePegado(s: SecuenciaP, id: string): Clip | null {
  const A = clip(s, id); if (!A || A.enlace || pista(s, A.pista)?.tipo !== 'audio') return null;
  const fin = A.en + A.dur;
  return enPista(s, A.pista).find((c) => c.id !== A.id && !c.enlace && c.en >= fin - 1 && c.en <= fin + 1) ?? null;
}

/** Fundido cruzado entre un clip de audio y el que le sigue pegado, de `seg` segundos. Para no mover lo que suena,
 *  el siguiente se alarga hacia atrás con su propio material si lo tiene. Si no, se alarga el primero hacia delante.
 *  Si ninguno tiene material de sobra, el siguiente se adelanta. El solape cae en otra pista de su papel (normalizar).
 *  Devuelve un aviso si no se puede */
export function fundidoCruzado(s: SecuenciaP, id: string, seg: number, recursos: Record<string, RecursoP>, fps: number): string | null {
  const A = clip(s, id), B = siguientePegado(s, id);
  if (!A || !B) return 'Hace falta otro clip de audio pegado detrás en la misma pista';
  const d = Math.max(1, Math.min(Math.round(seg * fps), Math.floor(Math.min(A.dur, B.dur) / 2)));
  const mA = margenFuente(A, A.recurso ? recursos[A.recurso] : undefined, fps).despues;
  const mB = margenFuente(B, B.recurso ? recursos[B.recurso] : undefined, fps).antes;
  if (mB >= d) { B.en -= d; B.dur += d; correrDesde(B, -d); }
  else if (mA >= d) A.dur += d;
  else B.en -= d;
  A.fundidos = [A.fundidos?.[0] ?? 0, d];
  B.fundidos = [d, B.fundidos?.[1] ?? 0];
  normalizar(s);
  return null;
}

/** Una toma de voz grabada en `en`, justo ahí: en la primera pista de voz libre en ese tramo o en una nueva. A 0 dB,
 *  la sonoridad del máster la iguala con lo demás */
export function ponerGrabacion(s: SecuenciaP, rid: string, r: RecursoP, en: number, fps: number): string {
  const dur = fotogramasFuente(r, fps);
  const A = s.pistas.find((x) => x.tipo === 'audio' && x.papel === 'voz' && !x.bloqueada && libre(s, x.id, en, dur)) ?? anadirPista(s, 'audio', 'voz');
  const c: Clip = { id: nuevoId('c'), pista: A.id, recurso: rid, en: Math.max(0, en), dur, desde: [0, fps], volumen: [[0, 0]], fundidos: [0, 0], por: { autor: 'usuario' } };
  s.clips.push(c);
  normalizar(s);
  return c.id;
}

/** Cambia la velocidad de un clip de vídeo o audio (y la de su enlazado). Lee el mismo tramo de la fuente, así que la
 *  duración cambia: el doble de rápido dura la mitad. Si al ir más lento la fuente no da, se acorta por el final. En la
 *  principal lo de detrás corre (imán). Fuera de ella, si choca con el siguiente, va a otra pista (normalizar) */
export function cambiarVelocidad(s: SecuenciaP, id: string, v: number, recursos: Record<string, RecursoP>, fps: number, cambiarTono?: boolean) {
  const c0 = clip(s, id); if (!c0 || c0.texto !== undefined) return;
  const c = conEnlace(s, c0); if (pista(s, c.pista)?.bloqueada) return;
  const r = c.recurso ? recursos[c.recurso] : undefined; if ((!r && !c.compuesto) || r?.tipo === 'imagen' || c.congelado) return;
  delete c.curvaVel;   // tiempo: una velocidad constante quita la curva
  v = Math.round(Math.max(0.1, Math.min(10, v)) * 100) / 100;
  // cabos: un compuesto tiene lo que dura su secuencia de dentro, y su último fotograma es el anterior a ese
  const leidos = c.dur * vel(c), tot = c.compuesto ? c.compuesto.dur - 1 : totalFuente(r!, fps);
  let dur = Math.max(1, Math.min(Math.round(leidos / v), Math.floor((tot - desdeF(c)) / v + 1e-9) + 1));
  // en la principal sin imán no hay a dónde correr: si no cabe antes del siguiente, se acorta
  if (c.pista === pistaPrincipal(s).id && !conIman(s)) {
    const sig = enPista(s, c.pista).find((x) => x.id !== c.id && x.en >= c.en + c.dur);
    if (sig) dur = Math.min(dur, sig.en - c.en);
  }
  c.dur = dur;
  if (v === 1) delete c.velocidad; else c.velocidad = v;
  if (cambiarTono !== undefined) { if (cambiarTono) c.cambiarTono = true; else delete c.cambiarTono; }
  if (c.fundidos) c.fundidos = [Math.min(c.fundidos[0], c.dur), Math.min(c.fundidos[1], c.dur)];
  normalizar(s);
}

/** Alarga una pieza más corta que el vídeo repitiendo un tramo, como remontaje.alargar: al llegar a `b`
 *  sigue en `a` (los dos en primer tiempo de compás, elegidos por parecido en music-env) tantas vueltas como haga
 *  falta, y acaba con su final real 0,35 s antes que el vídeo. Sin escribir audio nuevo: son clips de la misma
 *  fuente, alternando entre dos pistas de música para cruzarse 2 fotogramas en cada empalme. El ajuste bajo la voz se
 *  quita (los tramos repetidos llevan otra voz debajo) y se deja el volumen base */
export function alargarMusica(s: SecuenciaP, id: string, recursos: Record<string, RecursoP>, fps: number, salto: { a: number; b: number }):
  { ok: true; vueltas: number; entrada: number; ids: string[] } | { ok: false; motivo: string } {
  const c = clip(s, id); if (!c || !c.recurso) return { ok: false, motivo: 'Elige un clip de música' };
  const M = recursos[c.recurso]?.musica, p = pista(s, c.pista);
  if (!M || M.final === undefined) return { ok: false, motivo: 'La pieza todavía no está analizada' };
  if (!p || p.bloqueada) return { ok: false, motivo: 'La pista está bloqueada' };
  const fin = duracionPrincipal(s) - Math.round(0.35 * fps);
  const en0 = fin - c.en < 2 * fps ? 0 : c.en;
  const E = M.final, D = (fin - en0) / fps, { a, b } = salto, G = b - a;
  if (G < 1) return { ok: false, motivo: 'No hay un tramo que se pueda repetir sin que se note' };
  if (E >= D) return { ok: false, motivo: 'La pieza ya llega al final del vídeo' };
  const k = Math.ceil((D - E) / G), total = E + k * G, lo = total - D;
  // empieza en un primer tiempo antes del final del tramo que se repite (puede caer dentro de él)
  const db = (M.downbeats ?? []).filter((t) => t >= lo - 1e-3 && t <= lo + 3 && t < b - 0.5);
  const S = db.length ? db[0] : Math.max(0, lo), entrada = S - lo;
  if (S >= b - 0.5 || entrada < -1e-3) return { ok: false, motivo: 'La pieza es demasiado corta para repetirla' };
  const trozos: [number, number][] = [[S, b], ...Array.from({ length: k - 1 }, () => [a, b] as [number, number]), [a, E]];
  const X = 2;
  const base = c.rider?.base ?? (c.volumen?.length === 1 ? c.volumen[0][1] : -14);
  const otra = s.pistas.find((x) => x.id !== p.id && x.tipo === 'audio' && x.papel === p.papel && !x.bloqueada && libre(s, x.id, en0, fin - en0))
    ?? anadirPista(s, 'audio', p.papel);
  const molde: Clip = structuredClone(c);
  delete molde.rider; delete molde.velocidad; delete molde.cambiarTono;
  s.clips = s.clips.filter((x) => x.id !== c.id);
  let t = en0 + Math.round(entrada * fps); const ids: string[] = [];
  trozos.forEach(([t0, t1], i) => {
    const ultimo = i === trozos.length - 1, pre = i ? X : 0;
    const en = t - pre, desde = Math.round(t0 * fps) - pre;
    const dur = ultimo ? fin - en : Math.round((t1 - t0) * fps) + pre;
    const x: Clip = { ...structuredClone(molde), id: i ? nuevoId('c') : c.id, pista: i % 2 ? otra.id : p.id, en, dur, desde: [desde, fps],
      volumen: [[0, base]], fundidos: [i ? X : (molde.fundidos?.[0] ?? 0), ultimo ? 0 : X] };
    s.clips.push(x); ids.push(x.id);
    t = en + dur;
  });
  normalizar(s);
  return { ok: true, vueltas: k, entrada, ids };
}
