// Lua · operaciones sobre la secuencia. Funciones que cambian la secuencia que reciben, que
// siempre es una copia hecha por el almacén al abrir la transacción. El editor, las pruebas y más adelante la IA usan
// estas mismas. Reglas que se cumplen después de cada una: la pista principal no tiene huecos (imán) y el audio
// enlazado a un vídeo de la principal va con él.
import type { Clave, TipoTransicion, Transform } from '../motor/tipos';
import { valor } from '../motor/curvas';
import { cortarValores } from '../motor/efectosParams';
import { cortarCapa } from '../motor/mascaras';
import { cortarCorreccion } from '../motor/colorClip';
import { partirCurva } from './velocidad_curva';
import { nuevoId, segundosDesde, type Clip, type Pista, type RecursoP, type SecuenciaP, type TipoPista, type Papel } from './modelo';
import { fotogramasFuente, totalFuente, enPista, pistaPrincipal, conIman, imanEn, clip, pista, libre, desdeF, vel, aFuente, correrDesde, copiarVel, normalizar, sigue, primeraPista, hueco, margenFuente, anadirPista, vecinos, conEnlace, fuenteDe } from './ops_base';
export * from './ops_base';
export * from './ops_marcas';
export * from './ops_musica';
export * from './ops_atributos';

/** Pone un vídeo en la principal en el corte más cercano a `f` (o al final) con su audio enlazado en la voz. */
export function ponerVideo(s: SecuenciaP, rid: string, r: RecursoP, f: number, fps: number, pid?: string): string {
  // soltado sobre otra pista de imagen: va a esa pista, no a la principal
  const T = pid ? pista(s, pid) : undefined;
  if (T && !T.principal && !T.bloqueada && (T.tipo === 'video' || T.tipo === 'imagen')) return ponerEnPista(s, rid, r, f, fps, T.id);
  const P = pistaPrincipal(s);
  const dur = fotogramasFuente(r, fps);
  const lista = enPista(s, P.id);
  // el clip entra delante del primero cuyo centro queda después de f
  const idx = lista.findIndex((c) => c.en + c.dur / 2 > f);
  const en = !conIman(s) ? hueco(s, P.id, Math.max(0, Math.round(f)), dur)
    : idx < 0 ? (lista.length ? lista[lista.length - 1].en + lista[lista.length - 1].dur : 0) : lista[idx].en - 0.5;
  const v: Clip = { id: nuevoId('c'), pista: P.id, recurso: rid, en, dur, desde: [0, fps], por: { autor: 'usuario' } };
  s.clips.push(v);
  if (r.medidas.tiene_audio) {
    const A = primeraPista(s, 'audio', 'voz');
    const a: Clip = { id: nuevoId('c'), pista: A.id, recurso: rid, en, dur, desde: [0, fps], enlace: v.id, por: { autor: 'usuario' } };
    v.enlace = a.id;
    s.clips.push(a);
  }
  normalizar(s);
  return v.id;
}

export function ponerAudio(s: SecuenciaP, rid: string, r: RecursoP, f: number, fps: number, papel: Papel = 'musica', pid?: string): string {
  const T = pid ? pista(s, pid) : undefined;
  if (T && T.tipo === 'audio' && !T.bloqueada) return ponerEnPista(s, rid, r, f, fps, T.id);
  const A = primeraPista(s, 'audio', papel);
  const dur = fotogramasFuente(r, fps);
  const c: Clip = { id: nuevoId('c'), pista: A.id, recurso: rid, en: hueco(s, A.id, Math.max(0, f), dur), dur, desde: [0, fps],
    volumen: [[0, papel === 'musica' ? -14 : 0]], fundidos: [0, 0], por: { autor: 'usuario' } };
  s.clips.push(c);
  normalizar(s);
  return c.id;
}

/** La escala de pegatina de una imagen (como en el motor de antes, a lo sumo el 74 % del ancho y el 30 % del alto), relativa a la
 *  que cubre el lienzo, y si vale a pantalla completa: que su forma se parezca a la del lienzo (se recorta menos de
 *  un 20 %) y que no haya que ampliarla más de un 30 %. Si no, de pegatina. Rellenar con un desenfoque queda fatal */
export function encajeImagen(r: RecursoP, W: number, H: number) {
  const w = r.medidas.ancho || 1, h = r.medidas.alto || 1, cubrir = Math.max(W / w, H / h);
  const recorte = 1 - Math.min(W / w, H / h) / cubrir;
  return { pegatina: Math.min(0.74 * W / w, 0.3 * H / h) / cubrir, llena: recorte < 0.2 && cubrir <= 1.3, ampliar: cubrir };
}

/** Pone una imagen en la primera pista de imagen (encima de la principal) donde quepa en `f`, 3 s. Si no cabe en
 *  ninguna, en una nueva: la imagen va con lo que se dice en ese momento */
export function ponerImagen(s: SecuenciaP, rid: string, f: number, fps: number, r?: RecursoP, pid?: string, segundos = 3): string {
  // segundos: la duración por defecto de una imagen (Preferencias, Edición)
  const dur = Math.max(1, Math.round(segundos * fps)), en = Math.max(0, f);
  const T = pid ? pista(s, pid) : undefined;
  let I = T && !T.principal && !T.bloqueada && (T.tipo === 'video' || T.tipo === 'imagen') && libre(s, T.id, en, dur) ? T : undefined;
  I ??= s.pistas.find((x) => x.tipo === 'imagen' && !x.bloqueada && libre(s, x.id, en, dur));
  if (!I) I = anadirPista(s, 'imagen');
  const c: Clip = { id: nuevoId('c'), pista: I.id, recurso: rid, en, dur, desde: [0, fps], por: { autor: 'usuario' } };
  if (r) { const e = encajeImagen(r, s.formato.ancho, s.formato.alto); if (!e.llena) c.transform = { escala: [[0, e.pegatina]], y: [[0, 0.2]] }; }
  s.clips.push(c);
  normalizar(s);
  return c.id;
}

/** Pone un sonido del banco con su punto de sincronía en `f` (el fotograma donde tiene que pegar, un corte por
 *  ejemplo) y el volumen del kit. Va a la primera pista de efectos donde quepa sin moverse, y si no cabe en ninguna,
 *  en una nueva: un sonido fuera de su sitio no sirve. */
export function ponerSonido(s: SecuenciaP, rid: string, r: RecursoP, f: number, sync: number, vol: number, fps: number): string {
  const dur = Math.max(1, Math.ceil(r.medidas.duracion * fps));
  const en = Math.max(0, f - Math.round(sync * fps));
  let A = s.pistas.find((x) => x.tipo === 'audio' && x.papel === 'efectos' && !x.bloqueada && libre(s, x.id, en, dur));
  if (!A) A = anadirPista(s, 'audio', 'efectos');
  const c: Clip = { id: nuevoId('c'), pista: A.id, recurso: rid, en, dur, desde: [0, fps], volumen: [[0, vol]], fundidos: [0, 0], por: { autor: 'usuario' } };
  s.clips.push(c);
  normalizar(s);
  return c.id;
}

/** El corte de la principal más cercano a `f` a menos de `radio` fotogramas, para que un sonido pegue en él. */
export function corteCerca(s: SecuenciaP, f: number, radio: number): number | null {
  const P = pistaPrincipal(s); let mejor: number | null = null;
  for (const c of enPista(s, P.id)) for (const k of [c.en, c.en + c.dur]) if (k > 0 && Math.abs(k - f) <= radio && (mejor === null || Math.abs(k - f) < Math.abs(mejor - f))) mejor = k;
  return mejor;
}

export function ponerTexto(s: SecuenciaP, estilo: string, texto: string, f: number, fps: number, pid?: string): string {
  const Tp = pid ? pista(s, pid) : undefined;
  const T = Tp && Tp.tipo === 'texto' && !Tp.bloqueada ? Tp : primeraPista(s, 'texto');
  const dur = Math.round(3 * fps);
  const c: Clip = { id: nuevoId('c'), pista: T.id, en: hueco(s, T.id, Math.max(0, f), dur), dur, texto, estilo, por: { autor: 'usuario' } };
  s.clips.push(c);
  normalizar(s);
  return c.id;
}

/** Corta en el fotograma f los clips dados (y sus enlazados). Devuelve los ids de las mitades derechas. */
export function cortar(s: SecuenciaP, ids: string[], f: number): string[] {
  const hechos = new Map<string, string>();
  const partir = (c: Clip) => {
    if (hechos.has(c.id) || f <= c.en || f >= c.en + c.dur) return;
    // un audio con corte J o L solo se parte por donde también se parte su vídeo
    const vj = c.desfase && c.enlace ? clip(s, c.enlace) : undefined;
    if (vj && !hechos.has(vj.id) && (f <= vj.en || f >= vj.en + vj.dur)) return;
    const d = f - c.en;
    const der: Clip = structuredClone(c);
    if (c.desfase) { der.desfase = [0, c.desfase[1]]; c.desfase = [c.desfase[0], 0]; }
    der.id = nuevoId('c'); der.en = f; der.dur = c.dur - d;
    if (c.desde) der.desde = [c.desde[0] + aFuente(c, d), c.desde[1]];
    if (c.fundidos) { der.fundidos = [0, c.fundidos[1]]; c.fundidos = [c.fundidos[0], 0]; }
    delete der.transicion;          // la transición es del principio del clip, se queda en la mitad izquierda
    // la animación de entrada se queda a la izquierda y la de salida pasa a la derecha
    if (c.animacion) {
      const { entra, sale, durante } = c.animacion;
      c.animacion = { ...(entra ? { entra } : {}), ...(durante ? { durante } : {}) };
      der.animacion = { ...(sale ? { sale } : {}), ...(durante ? { durante } : {}) };
      if (!Object.keys(c.animacion).length) delete c.animacion;
      if (!Object.keys(der.animacion).length) delete der.animacion;
    }
    // las claves son relativas al principio del clip: en la mitad derecha empiezan en el valor que había en el corte
    if (der.transform) for (const k of Object.keys(der.transform) as (keyof Transform)[]) {
      const cl = der.transform[k]; if (!cl || cl.length < 2) continue;
      der.transform[k] = [[0, valor(cl, d, cl[0][1])] as Clave, ...cl.filter((x) => x[0] > d).map((x) => [x[0] - d, ...x.slice(1)] as Clave)];
    }
    // lo mismo con las claves de los parámetros de los efectos (efectos)
    if (der.efectos) der.efectos = der.efectos.map((e) => (e.p ? { ...e, p: cortarValores(e.p, d) } : e));
    cortarCapa(der, d);   // y las de las máscaras y el croma (motor/mascaras.ts)
    // y con las del color (color)
    if (der.correccion) der.correccion = cortarCorreccion(der.correccion, d);   // también curvas, LUT y zona con claves (cabos)
    if (c.curvaVel) partirCurva(c, der, d);   // tiempo: cada mitad con su trozo de curva (velocidad_curva.ts)
    c.dur = d;
    s.clips.push(der);
    hechos.set(c.id, der.id);
  };
  for (const id of ids) {
    const c = clip(s, id); if (!c) continue;
    partir(c);
    const e = c.enlace ? clip(s, c.enlace) : undefined;
    if (e) partir(e);
  }
  // las mitades derechas quedan enlazadas entre ellas
  for (const [a, da] of hechos) {
    const c = clip(s, a)!;
    if (c.enlace && hechos.has(c.enlace)) clip(s, da)!.enlace = hechos.get(c.enlace);
    else delete clip(s, da)!.enlace;
  }
  normalizar(s);
  return [...hechos.values()];
}

/** Los clips que hay en f, sin contar pistas bloqueadas. Si se pide solo la principal, lo de la principal. */
export function bajoCabezal(s: SecuenciaP, f: number, soloPrincipal = false) {
  const P = pistaPrincipal(s);
  return s.clips.filter((c) => f > c.en && f < c.en + c.dur && !pista(s, c.pista)?.bloqueada && (!soloPrincipal || c.pista === P.id)).map((c) => c.id);
}

/** Mueve el borde de un clip. Lo quitado no se pierde: está en la fuente y vuelve tirando del borde. */
export function recortar(s: SecuenciaP, id: string, borde: 'ini' | 'fin', delta: number, recursos: Record<string, RecursoP>, fps: number) {
  const c0 = clip(s, id); if (!c0) return;
  // recortar el audio enlazado es recortar su vídeo (el audio lo sigue), así los choques se miran en la pista del vídeo
  const c = conEnlace(s, c0);
  const m = margenFuente(c, c.recurso ? recursos[c.recurso] : undefined, fps);
  const principal = imanEn(s, c.pista);
  if (borde === 'ini') {
    // delta > 0 quita por la izquierda, delta < 0 devuelve material
    delta = Math.max(-m.antes, Math.min(c.dur - 1, delta));
    if (!principal) delta = Math.max(delta, -c.en);
    if (!principal && delta < 0 && !libre(s, c.pista, c.en + delta, -delta, new Set([c.id]))) return;
    c.en += delta; c.dur -= delta;
    correrDesde(c, delta);
  } else {
    delta = Math.max(1 - c.dur, Math.min(m.despues, delta));
    if (!principal && delta > 0 && !libre(s, c.pista, c.en + c.dur, delta, new Set([c.id]))) return;
    c.dur += delta;
  }
  if (c.fundidos) c.fundidos = [Math.min(c.fundidos[0], c.dur), Math.min(c.fundidos[1], c.dur)];
  const e = c.enlace ? clip(s, c.enlace) : undefined;
  if (e && pista(s, e.pista)?.tipo === 'video') { e.en = c.en; e.dur = c.dur; e.desde = c.desde ? [...c.desde] as [number, number] : e.desde; copiarVel(c, e); }
  normalizar(s);
}

/** Mueve un clip a `en` y a otra pista del mismo tipo. En la principal cambia el orden. Si choca, no se mueve. */
export function mover(s: SecuenciaP, id: string, en: number, pid?: string): boolean {
  let c = clip(s, id); if (!c) return false;
  // mover el audio enlazado es mover su imagen
  if (c.enlace && pista(s, c.pista)?.tipo === 'audio') { const v = clip(s, c.enlace); if (v && v.pista === pistaPrincipal(s).id) { c = v; pid = undefined; } }
  const destino = pista(s, pid ?? c.pista);
  if (!destino || destino.bloqueada) return false;
  const origen = pista(s, c.pista)!;
  const visual = (t: TipoPista) => (t === 'video' || t === 'imagen' ? 'visual' : t);
  if (visual(destino.tipo) !== visual(origen.tipo)) return false;
  en = Math.max(0, Math.round(en));
  if (destino.principal && conIman(s)) {
    // posición entre los demás clips de la principal según su centro
    c.pista = destino.id;
    const otros = enPista(s, destino.id).filter((x) => x.id !== c!.id);
    const idx = otros.findIndex((x) => x.en + x.dur / 2 > en);
    c.en = idx < 0 ? Infinity : otros[idx].en - 0.5;
  } else {
    if (!libre(s, destino.id, en, c.dur, new Set([c.id]))) return false;
    c.pista = destino.id; c.en = en;
  }
  normalizar(s);
  return true;
}

/** Borra clips. En la principal el hueco se cierra; su audio enlazado se va con ellos. */
export function borrar(s: SecuenciaP, ids: string[]) {
  const fuera = new Set<string>();
  for (const id of ids) {
    const c = clip(s, id); if (!c || pista(s, c.pista)?.bloqueada) continue;
    fuera.add(id);
    if (c.enlace) fuera.add(c.enlace);
  }
  s.clips = s.clips.filter((c) => !fuera.has(c.id));
  normalizar(s);
}


/** Quita una pista con sus clips. Los clips enlazados de otras pistas se quedan, ya sin enlace (quitar la pista de la
 *  voz no se lleva los vídeos). Una pista bloqueada o la principal no se quitan. */
export function quitarPista(s: SecuenciaP, id: string) {
  const p = pista(s, id); if (!p || p.principal || p.bloqueada) return;
  const fuera = new Set(s.clips.filter((c) => c.pista === id).map((c) => c.id));
  for (const c of s.clips) if (c.enlace && fuera.has(c.enlace) && !fuera.has(c.id)) delete c.enlace;
  s.clips = s.clips.filter((c) => !fuera.has(c.id));
  s.pistas = s.pistas.filter((x) => x.id !== id);
  if (s.subtitulos) { s.subtitulos = s.subtitulos.filter((x) => x.pista !== id); if (!s.subtitulos.length) delete s.subtitulos; }
  normalizar(s);
}

export function moverPista(s: SecuenciaP, id: string, paso: -1 | 1) {
  const i = s.pistas.findIndex((p) => p.id === id), j = i + paso;
  if (i < 0 || j < 0 || j >= s.pistas.length) return;
  [s.pistas[i], s.pistas[j]] = [s.pistas[j], s.pistas[i]];
}


/** Copia de los clips justo detrás de cada original (en la principal se mete entre él y el siguiente). El audio
 *  enlazado se copia con su vídeo. Devuelve los ids nuevos de los clips pedidos. */
export function duplicar(s: SecuenciaP, ids: string[]): string[] {
  const P = pistaPrincipal(s), nuevos: string[] = [];
  // duplicar el audio enlazado de un vídeo es duplicar el vídeo (el audio va con él), y cada uno una sola vez
  const pedidos = [...new Set(ids.map((id) => clip(s, id)).filter((c): c is Clip => !!c)
    .map((c) => (c.enlace && pista(s, c.pista)?.tipo === 'audio' && pista(s, clip(s, c.enlace)?.pista ?? '')?.tipo === 'video' ? clip(s, c.enlace)! : c)))];
  for (const c of pedidos) {
    const n: Clip = structuredClone(c); n.id = nuevoId('c'); delete n.enlace;
    if (c.pista === P.id && conIman(s)) n.en = c.en + c.dur - 0.5;
    else n.en = hueco(s, c.pista, c.en + c.dur, c.dur);
    s.clips.push(n); nuevos.push(n.id);
    const e = c.enlace ? clip(s, c.enlace) : undefined;
    if (e) { const m: Clip = structuredClone(e); m.id = nuevoId('c'); m.enlace = n.id; n.enlace = m.id; s.clips.push(m); }
  }
  normalizar(s);
  return nuevos;
}

/** Pega copias de clips (de cualquier proyecto abierto) con el primero en f, cada uno en su pista si existe. */
export function pegar(s: SecuenciaP, copias: Clip[], f: number): string[] {
  if (!copias.length) return [];
  const P = pistaPrincipal(s), t0 = Math.min(...copias.map((c) => c.en)), nuevos: string[] = [], ids = new Map<string, string>();
  const solos = copias.filter((c) => !(c.enlace && copias.some((x) => x.id === c.enlace) && pista(s, c.pista)?.tipo === 'audio'));
  for (const c of solos) {
    const n: Clip = structuredClone(c); n.id = nuevoId('c'); ids.set(c.id, n.id); delete n.enlace;
    if (!pista(s, n.pista)) n.pista = c.texto !== undefined || c.forma ? primeraPista(s, 'texto').id : P.id;
    const en = f + (c.en - t0);
    if (n.pista === P.id && conIman(s)) {
      const lista = enPista(s, P.id), idx = lista.findIndex((x) => x.en + x.dur / 2 > en);
      n.en = idx < 0 ? Infinity : lista[idx].en - 0.5;
    } else n.en = hueco(s, n.pista, en, n.dur);
    s.clips.push(n); nuevos.push(n.id);
    const e = copias.find((x) => x.id === c.enlace);
    if (e) { const m: Clip = structuredClone(e); m.id = nuevoId('c'); m.enlace = n.id; n.enlace = m.id; if (!pista(s, m.pista)) m.pista = primeraPista(s, 'audio', 'voz').id; s.clips.push(m); }
  }
  normalizar(s);
  return nuevos;
}

/** Separa el audio de su vídeo. Desde ahí se mueven y se cortan por su cuenta. */
export function separarAudio(s: SecuenciaP, id: string) {
  const c = clip(s, id), e = c?.enlace ? clip(s, c.enlace) : undefined;
  if (c) delete c.enlace;
  if (e) delete e.enlace;
  // separado, el audio se queda donde suena ahora y el corte J o L deja de tener sentido
  if (c) delete c.desfase;
  if (e) delete e.desfase;
}

// ------------------------------------------------------------------ Núcleo del editor


/** Rodillo: mueve el corte entre `id` y el clip pegado a su derecha sin cambiar la duración total. */
export function rodillo(s: SecuenciaP, id: string, delta: number, recursos: Record<string, RecursoP>, fps: number) {
  const a = clip(s, id); if (!a) return;
  const A = conEnlace(s, a), B = vecinos(s, A).despues; if (!B || pista(s, A.pista)?.bloqueada) return;
  const ma = margenFuente(A, A.recurso ? recursos[A.recurso] : undefined, fps), mb = margenFuente(B, B.recurso ? recursos[B.recurso] : undefined, fps);
  delta = Math.round(Math.max(-(A.dur - 1), -mb.antes, Math.min(B.dur - 1, ma.despues, delta)));
  if (!delta) return;
  A.dur += delta; B.en += delta; B.dur -= delta;
  correrDesde(B, delta);
  normalizar(s);
}

/** Desplazar: cambia qué parte de la fuente se ve sin mover el clip ni cambiar su duración. */
export function desplazar(s: SecuenciaP, id: string, delta: number, recursos: Record<string, RecursoP>, fps: number) {
  const c0 = clip(s, id); if (!c0 || !c0.desde) return;
  const c = conEnlace(s, c0); if (!c.desde || pista(s, c.pista)?.bloqueada) return;
  const tot = fuenteDe(c, recursos, fps);
  const d = Math.max(0, Math.min(Math.floor(tot - (c.dur - 1) * vel(c) + 1e-9), c.desde[0] + aFuente(c, Math.round(delta))));
  c.desde = [d, c.desde[1]];
  normalizar(s);
}

/** Deslizar: mueve un clip entre sus vecinos pegados. El de antes crece o encoge por el final y el de después por el
 *  principio, así que la duración total no cambia. */
export function deslizar(s: SecuenciaP, id: string, delta: number, recursos: Record<string, RecursoP>, fps: number) {
  const c0 = clip(s, id); if (!c0) return;
  const c = conEnlace(s, c0), { antes: A, despues: B } = vecinos(s, c);
  if (!A || !B || pista(s, c.pista)?.bloqueada) return;
  const ma = margenFuente(A, A.recurso ? recursos[A.recurso] : undefined, fps), mb = margenFuente(B, B.recurso ? recursos[B.recurso] : undefined, fps);
  delta = Math.round(Math.max(-(A.dur - 1), -mb.antes, Math.min(B.dur - 1, ma.despues, delta)));
  if (!delta) return;
  A.dur += delta; c.en += delta; B.en += delta; B.dur -= delta;
  correrDesde(B, delta);
  normalizar(s);
}

/** Activa o desactiva clips (con su enlazado). Sin valor, alterna según el primero. */
export function activar(s: SecuenciaP, ids: string[], valor?: boolean) {
  const cs = ids.map((id) => clip(s, id)).filter((c): c is Clip => !!c && !pista(s, c.pista)?.bloqueada);
  if (!cs.length) return;
  const desactivar = valor === undefined ? !cs[0].desactivado : !valor;
  for (const c of cs) for (const x of [c, c.enlace ? clip(s, c.enlace) : undefined]) {
    if (!x) continue;
    if (desactivar) x.desactivado = true; else delete x.desactivado;
  }
}

/** Borra dejando que lo de detrás en cada pista corra hacia la izquierda para cerrar el hueco (Mayús+Supr). */
export function borrarConRizo(s: SecuenciaP, ids: string[]) {
  const cs = ids.map((id) => clip(s, id)).filter((c): c is Clip => !!c && !pista(s, c.pista)?.bloqueada);
  const huecos = new Map<string, { en: number; dur: number }[]>();
  for (const c of cs) for (const x of [c, c.enlace ? clip(s, c.enlace) : undefined]) {
    if (!x || imanEn(s, x.pista)) continue;
    if (x.enlace && pista(s, x.pista)?.tipo === 'audio' && imanEn(s, clip(s, x.enlace)?.pista ?? '')) continue;  // sigue a su vídeo
    const l = huecos.get(x.pista) ?? []; if (!l.some((h) => h.en === x.en)) l.push({ en: x.en, dur: x.dur }); huecos.set(x.pista, l);
  }
  borrar(s, cs.map((c) => c.id));
  for (const [pid, hs] of huecos) {
    for (const c of enPista(s, pid)) {
      if (c.enlace && imanEn(s, clip(s, c.enlace)?.pista ?? '')) continue;
      const corre = hs.filter((h) => h.en + h.dur <= c.en).reduce((a, h) => a + h.dur, 0);
      c.en -= corre;
    }
  }
  normalizar(s);
}

/** Corta todas las pistas (sin las bloqueadas) en el fotograma f (Ctrl+Mayús+B). */
export const dividirTodas = (s: SecuenciaP, f: number) => cortar(s, bajoCabezal(s, f), f);

/** Los clips a un lado del cabezal, para [ y ]. Los de las pistas bloqueadas no. */
export function deUnLado(s: SecuenciaP, f: number, lado: 'izq' | 'der') {
  return s.clips.filter((c) => !pista(s, c.pista)?.bloqueada && (lado === 'izq' ? c.en < f : c.en + c.dur > f)).map((c) => c.id);
}

/** Cambia el medio de un clip por otro conservando su sitio y su duración (si el nuevo es más corto, se acorta). */
export function reemplazar(s: SecuenciaP, id: string, rid: string, r: RecursoP, fps: number) {
  const c0 = clip(s, id); if (!c0 || c0.texto !== undefined) return;
  const c = conEnlace(s, c0);
  const video = pista(s, c.pista)?.tipo === 'video';
  if (video !== (r.tipo === 'video')) return;
  c.recurso = rid; c.desde = [0, fps];
  c.dur = Math.max(1, Math.min(c.dur, Math.floor(totalFuente(r, fps) / vel(c) + 1e-9) + 1));
  const e = c.enlace ? clip(s, c.enlace) : undefined;
  if (video) {
    if (e && r.medidas.tiene_audio) e.recurso = rid;
    else if (e) { s.clips = s.clips.filter((x) => x.id !== e.id); delete c.enlace; }
    else if (r.medidas.tiene_audio) {
      const A = primeraPista(s, 'audio', 'voz');
      const a: Clip = { id: nuevoId('c'), pista: A.id, recurso: rid, en: c.en, dur: c.dur, desde: [0, fps], enlace: c.id, por: { autor: 'usuario' } };
      copiarVel(c, a); c.enlace = a.id; s.clips.push(a);
    }
  }
  normalizar(s);
}


/** Recortar con rizo (herramienta de rizo): el clip cambia de duración y lo que hay detrás en su pista corre con él,
 *  sin dejar hueco ni pisar nada. En la principal es lo mismo que recortar, que ya cierra los huecos. */
export function recortarRizo(s: SecuenciaP, id: string, borde: 'ini' | 'fin', delta: number, recursos: Record<string, RecursoP>, fps: number) {
  const c0 = clip(s, id); if (!c0) return;
  const c = conEnlace(s, c0);
  if (imanEn(s, c.pista) || pista(s, c.pista)?.bloqueada) { recortar(s, c.id, borde, delta, recursos, fps); return; }
  const en0 = c.en, fin0 = c.en + c.dur;
  const detras = enPista(s, c.pista).filter((x) => x.id !== c.id && x.en >= fin0);
  // al alargar, lo de detrás se aparta antes para dejar sitio
  const m = margenFuente(c, c.recurso ? recursos[c.recurso] : undefined, fps);
  const crece = borde === 'fin' ? Math.max(0, Math.min(m.despues, delta)) : Math.max(0, Math.min(m.antes, -delta));
  for (const x of detras) x.en += crece;
  recortar(s, c.id, borde, delta, recursos, fps);
  const k = clip(s, c.id); if (!k) return;
  if (borde === 'ini') { k.en = en0; }                  // el principio se queda donde estaba
  const corre = k.en + k.dur - (fin0 + crece);
  for (const x of detras) x.en += corre;
  normalizar(s);
}


// ------------------------------------------------------------------ vídeo completo

/** El clip que acaba justo donde empieza este, en su pista (con el que comparte la transición) */
export function anteriorPegado(s: SecuenciaP, id: string): Clip | null {
  const B = clip(s, id); if (!B) return null;
  return enPista(s, B.pista).find((c) => c.id !== B.id && c.en + c.dur === B.en && !c.texto) ?? null;
}

/** Los ids de todos los clips que tienen otro pegado delante (lo mismo que anteriorPegado, pero de una vez). La
 *  línea de tiempo llamaba a anteriorPegado por cada clip con transición y cada llamada buscaba el clip y recorría y
 *  ordenaba su pista. Con 4.000 clips eran unos 550 ms de ventana bloqueada en cada edición. Aquí es
 *  una sola pasada, proporcional a los clips */
export function conPegadoAntes(s: SecuenciaP): Set<string> {
  const fines = new Map<string, string[]>();      // pista y fotograma donde acaba un clip (no de texto) -> sus ids
  for (const c of s.clips) { if (c.texto) continue; const k = `${c.pista}|${c.en + c.dur}`; const l = fines.get(k); if (l) l.push(c.id); else fines.set(k, [c.id]); }
  const out = new Set<string>();
  for (const c of s.clips) { const l = fines.get(`${c.pista}|${c.en}`); if (l && l.some((id) => id !== c.id)) out.add(c.id); }
  return out;
}

/** Pone (o quita, con tipo null) la transición entre un clip y el de antes, centrada en el corte. La duración se
 *  queda en lo que cabe: como mucho lo que dura el más corto de los dos */
export function ponerTransicion(s: SecuenciaP, id: string, tipo: TipoTransicion | null, durF: number): string | null {
  const B = clip(s, id), A = anteriorPegado(s, id);
  if (!B) return 'Elige un clip';
  if (!tipo) { delete B.transicion; return null; }
  if (!A) return 'Hace falta otro clip pegado antes, en la misma pista';
  if (pista(s, B.pista)?.tipo !== 'video' || B.texto !== undefined) return 'Las transiciones van entre clips de vídeo';
  // si es la misma transición, sus parámetros se quedan (cambiar solo la duración no los borra)
  const p = B.transicion?.tipo === tipo ? B.transicion.p : undefined;
  B.transicion = { tipo, dur: Math.max(2, Math.min(Math.round(durF), A.dur, B.dur)), ...(p ? { p } : {}) };
  return null;
}

/** Los cortes de la principal, cada uno con el clip que empieza en él */
export function cortesPrincipal(s: SecuenciaP): { f: number; id: string }[] {
  const peg = conPegadoAntes(s);
  return enPista(s, pistaPrincipal(s).id).filter((c) => peg.has(c.id)).map((c) => ({ f: c.en, id: c.id }));
}

/** El corte de la principal más cercano a f, a menos de `radio` fotogramas */
export function corteDeTransicion(s: SecuenciaP, f: number, radio = Infinity): string | null {
  let mejor: { d: number; id: string } | null = null;
  for (const c of cortesPrincipal(s)) { const d = Math.abs(c.f - f); if (d <= radio && (!mejor || d < mejor.d)) mejor = { d, id: c.id }; }
  return mejor?.id ?? null;
}

/** Congela el fotograma del clip de vídeo que hay en f durante `durF`: parte el clip ahí y mete un clip congelado
 *  (sin audio). Lo de detrás en su pista se corre lo mismo, como en CapCut */
export function congelar(s: SecuenciaP, id: string, f: number, durF: number): string | null {
  const c0 = clip(s, id); if (!c0) return null;
  const c = pista(s, c0.pista)?.tipo === 'video' ? c0 : c0.enlace ? clip(s, c0.enlace) ?? c0 : c0;
  if (pista(s, c.pista)?.tipo !== 'video' || !c.recurso || f < c.en || f >= c.en + c.dur || pista(s, c.pista)?.bloqueada) return null;
  if (f > c.en) cortar(s, [c.id], f);
  const R = enPista(s, c.pista).find((x) => x.en === f && x.recurso === c.recurso) ?? c;
  const desdeF = R.desde ? R.desde[0] : 0;
  for (const x of enPista(s, c.pista)) if (x.en >= f) x.en += durF;
  const F: Clip = { id: nuevoId('c'), pista: c.pista, recurso: c.recurso, en: f, dur: durF, desde: [desdeF, R.desde?.[1] ?? 30], congelado: true,
    ...(R.transform ? { transform: structuredClone(R.transform) } : {}), ...(R.recorte ? { recorte: [...R.recorte] as Clip['recorte'] } : {}),
    ...(R.voltear ? { voltear: { ...R.voltear } } : {}), por: { autor: 'usuario' } };
  s.clips.push(F);
  normalizar(s);
  return F.id;
}


// ------------------------------------------------------------------ línea de tiempo


/** El audio que va con su vídeo (se mueve, se corta y se borra con él) */
const sigueASuVideo = (s: SecuenciaP, c: Clip) => !!c.enlace && pista(s, c.pista)?.tipo === 'audio' && pista(s, clip(s, c.enlace)?.pista ?? '')?.tipo === 'video';
const esVisual = (t?: TipoPista) => t === 'video' || t === 'imagen';

/** Lo que se mueve de verdad al mover unos clips: el audio enlazado de un vídeo cuenta como su vídeo, y una sola vez */
function unidades(s: SecuenciaP, ids: string[]): Clip[] {
  return [...new Set(ids.map((id) => clip(s, id)).filter((c): c is Clip => !!c && !pista(s, c.pista)?.bloqueada).map((c) => conEnlace(s, c)))]
    .filter((c) => !pista(s, c.pista)?.bloqueada);
}

/** Coloca juntos, en su orden, unos clips de la principal con imán: delante del primer clip cuyo centro queda después de `t` */
function colocarBloque(s: SecuenciaP, bloque: Clip[], t: number) {
  const ids = new Set(bloque.map((c) => c.id));
  const otros = enPista(s, pistaPrincipal(s).id).filter((x) => !ids.has(x.id));
  const idx = otros.findIndex((x) => x.en + x.dur / 2 > t);
  const base = idx < 0 ? 1e9 : otros[idx].en - 0.5;
  bloque.forEach((c, i) => { c.en = base + i * 1e-3; });
}

/** Mueve varios clips a la vez d fotogramas, cada uno en su pista (arrastrar una selección). Los de la principal con
 *  imán van juntos, como un bloque, al sitio que les toca. Lo que va enganchado a un clip del bloque lo sigue. Si
 *  algo choca con un clip que no se mueve, no se mueve nada y devuelve false */
export function moverVarios(s: SecuenciaP, ids: string[], d: number): boolean {
  const us = unidades(s, ids); if (!us.length) return false;
  d = Math.round(Math.max(d, -Math.min(...us.map((c) => c.en))));
  if (!d) return false;
  const P = pistaPrincipal(s);
  const bloque = conIman(s) ? us.filter((c) => c.pista === P.id).sort((a, b) => a.en - b.en) : [];
  const enBloque = new Set(bloque.map((c) => c.id));
  // lo enganchado a un clip del bloque no se mueve a mano: lo lleva su clip (enganchar en normalizar)
  const sueltos = us.filter((c) => !enBloque.has(c.id) && !(s.enganche !== false && c.ancla && enBloque.has(c.ancla[0]) && sigue(s, c)));
  const mueven = new Set(us.flatMap((c) => [c.id, ...(c.enlace ? [c.enlace] : [])]));
  for (const c of sueltos) if (!libre(s, c.pista, c.en + d, c.dur, mueven)) return false;
  for (const c of sueltos) c.en += d;
  if (bloque.length) colocarBloque(s, bloque, bloque[0].en + d);
  normalizar(s);
  return true;
}

/** Alt al arrastrar: copias de los clips d fotogramas más allá, y los originales se quedan. Una copia que choca en su
 *  pista va a otra de su tipo donde quepa, o a una nueva. Con pid, la copia de un solo clip va a esa pista. Devuelve
 *  los ids de las copias */
export function duplicarMovido(s: SecuenciaP, ids: string[], d: number, pid?: string): string[] {
  const us = unidades(s, ids); if (!us.length) return [];
  d = Math.round(Math.max(d, -Math.min(...us.map((c) => c.en))));
  const nuevos: Clip[] = [];
  for (const c of us) {
    const n: Clip = structuredClone(c); n.id = nuevoId('c'); delete n.enlace; delete n.ancla; n.en = c.en + d;
    if (pid && us.length === 1) { const T = pista(s, pid); if (T && !T.bloqueada && (esVisual(T.tipo) ? esVisual(pista(s, c.pista)?.tipo) : T.tipo === pista(s, c.pista)?.tipo)) n.pista = T.id; }
    s.clips.push(n); nuevos.push(n);
    const e = c.enlace ? clip(s, c.enlace) : undefined;
    if (e) { const m: Clip = structuredClone(e); m.id = nuevoId('c'); m.enlace = n.id; n.enlace = m.id; delete m.ancla; s.clips.push(m); }
  }
  const P = pistaPrincipal(s);
  const bloque = conIman(s) ? nuevos.filter((n) => n.pista === P.id).sort((a, b) => a.en - b.en) : [];
  if (bloque.length) colocarBloque(s, bloque, bloque[0].en);
  for (const n of nuevos) {
    if (bloque.includes(n)) continue;
    const T = pista(s, n.pista)!;
    if (libre(s, T.id, n.en, n.dur, new Set([n.id]))) continue;
    const otra = s.pistas.find((x) => x.tipo === T.tipo && !x.principal && x.papel === T.papel && !x.bloqueada && libre(s, x.id, n.en, n.dur, new Set([n.id])))
      ?? anadirPista(s, T.tipo, T.papel);
    n.pista = otra.id;
  }
  normalizar(s);
  return nuevos.map((n) => n.id);
}

/** Un vídeo o una imagen en una pista que no es la principal (soltado sobre ella). En f si cabe; si no, en otra pista
 *  de imagen libre en f, o en una nueva. El vídeo con sonido lleva su audio a la voz */
function ponerEnPista(s: SecuenciaP, rid: string, r: RecursoP, f: number, fps: number, pid: string, tramo?: Tramo): string {
  const T = pista(s, pid)!, en = Math.max(0, Math.round(f)), dur = tramo?.dur ?? durMedio(r, fps);
  const cabe = (x: Pista) => !x.bloqueada && libre(s, x.id, en, dur);
  const D = cabe(T) ? T : r.tipo === 'audio'
    ? s.pistas.find((x) => x.tipo === 'audio' && x.papel === T.papel && cabe(x)) ?? anadirPista(s, 'audio', T.papel)
    : s.pistas.find((x) => esVisual(x.tipo) && !x.principal && cabe(x)) ?? anadirPista(s, 'video');
  const c = clipNuevo(s, rid, r, D.id, en, fps, tramo);
  normalizar(s);
  return c.id;
}

/** Un tramo guardado soltado sobre una pista que no es la principal: en esa pista si le vale y cabe (si no, en otra
 *  de su tipo). null si la pista no le vale, y entonces va por el camino de siempre (medios.ts) */
export function ponerTramoEnPista(s: SecuenciaP, rid: string, r: RecursoP, f: number, fps: number, pid: string, tramo: Tramo): string | null {
  const T = pista(s, pid);
  if (!T || T.principal || T.bloqueada || (r.tipo === 'audio' ? T.tipo !== 'audio' : !esVisual(T.tipo))) return null;
  return ponerEnPista(s, rid, r, f, fps, T.id, tramo);
}

/** Un tramo de la fuente en fotogramas (el visor de fuente marca entrada y salida) */
export type Tramo = { desde: number; dur: number };
const durMedio = (r: RecursoP, fps: number) => (r.tipo === 'imagen' ? Math.round(3 * fps) : fotogramasFuente(r, fps));

/** Un clip nuevo del medio en la pista pid, con su audio enlazado si es un vídeo con sonido. Sin normalizar */
function clipNuevo(s: SecuenciaP, rid: string, r: RecursoP, pid: string, en: number, fps: number, tramo?: Tramo): Clip {
  const c: Clip = { id: nuevoId('c'), pista: pid, recurso: rid, en, dur: tramo?.dur ?? durMedio(r, fps), desde: [tramo?.desde ?? 0, fps], por: { autor: 'usuario' } };
  if (r.tipo === 'audio') { c.volumen = [[0, pista(s, pid)?.papel === 'musica' ? -14 : 0]]; c.fundidos = [0, 0]; }
  if (r.tipo === 'imagen') { const e = encajeImagen(r, s.formato.ancho, s.formato.alto); if (!e.llena) c.transform = { escala: [[0, e.pegatina]], y: [[0, 0.2]] }; }
  s.clips.push(c);
  if (r.tipo === 'video' && r.medidas.tiene_audio) {
    const A = primeraPista(s, 'audio', 'voz');
    const a: Clip = { id: nuevoId('c'), pista: A.id, recurso: rid, en, dur: c.dur, desde: [c.desde![0], fps], enlace: c.id, por: { autor: 'usuario' } };
    c.enlace = a.id; s.clips.push(a);
  }
  return c;
}

/** La pista donde entra un medio al insertar o sobrescribir: la de destino si le vale, y si no la de siempre (la
 *  principal para el vídeo, la primera de imagen o de música). null si está bloqueada */
export function pistaPara(s: SecuenciaP, r: RecursoP, pid?: string | null): Pista | null {
  const T = pid ? pista(s, pid) : undefined;
  if (T && !T.bloqueada && (r.tipo === 'audio' ? T.tipo === 'audio' : esVisual(T.tipo))) return T;
  const D = r.tipo === 'audio' ? primeraPista(s, 'audio', 'musica')
    : r.tipo === 'imagen' ? s.pistas.find((x) => x.tipo === 'imagen' && !x.bloqueada) ?? anadirPista(s, 'imagen') : pistaPrincipal(s);
  return D.bloqueada ? null : D;
}

/** Insertar (coma, como en Premiere): el medio entra entero en f en la pista de destino y lo que hay detrás en esa
 *  pista corre para dejarle sitio. Lo que queda a caballo de f se parte. Devuelve el id del clip nuevo */
export function insertarMedio(s: SecuenciaP, rid: string, r: RecursoP, f: number, fps: number, pid?: string | null, tramo?: Tramo): string | null {
  const T = pistaPara(s, r, pid); if (!T) return null;
  f = Math.max(0, Math.round(f));
  const partir = s.clips.filter((c) => c.pista === T.id && f > c.en && f < c.en + c.dur && !sigueASuVideo(s, c)).map((c) => c.id);
  if (partir.length) cortar(s, partir, f);
  const dur = tramo?.dur ?? durMedio(r, fps);
  // en la principal con imán basta con meterlo entre los dos lados del corte: lo de detrás corre solo
  if (!imanEn(s, T.id)) for (const x of s.clips) if (x.pista === T.id && x.en >= f && !sigueASuVideo(s, x)) x.en += dur;
  // y como en Premiere, las demás pistas no bloqueadas corren también, para que nada se desfase
  empujarResto(s, f, dur, T.id);
  const c = clipNuevo(s, rid, r, T.id, f, fps, tramo);
  if (imanEn(s, T.id)) c.en = f - 0.5;
  normalizar(s);
  return c.id;
}

/** Sobrescribir (punto, como en Premiere): el medio entra en f y tapa lo que hubiera en su pista durante lo que dura.
 *  Lo de antes y lo de después no se mueve. Devuelve el id del clip nuevo */
export function sobrescribirMedio(s: SecuenciaP, rid: string, r: RecursoP, f: number, fps: number, pid?: string | null, tramo?: Tramo): string | null {
  const T = pistaPara(s, r, pid); if (!T) return null;
  f = Math.max(0, Math.round(f));
  const g = f + (tramo?.dur ?? durMedio(r, fps));
  for (const k of [f, g]) {
    const ids = s.clips.filter((c) => c.pista === T.id && k > c.en && k < c.en + c.dur && !sigueASuVideo(s, c)).map((c) => c.id);
    if (ids.length) cortar(s, ids, k);
  }
  const tapados = s.clips.filter((c) => c.pista === T.id && c.en >= f && c.en + c.dur <= g && !sigueASuVideo(s, c)).map((c) => c.id);
  if (tapados.length) borrar(s, tapados);
  const c = clipNuevo(s, rid, r, T.id, f, fps, tramo);
  if (imanEn(s, T.id)) c.en = f - 0.5;
  normalizar(s);
  return c.id;
}

/** Rodillo solo del audio (cortes J y L). Mueve el corte entre el audio del clip id (o de su vídeo) y el del vídeo
 *  pegado detrás, sin tocar la imagen. Hacia la izquierda el audio de detrás entra antes (corte J); hacia la derecha
 *  el de delante sigue sonando sobre la imagen siguiente (corte L). Devuelve si ha cambiado algo */
export function rodilloAudio(s: SecuenciaP, id: string, delta: number, recursos: Record<string, RecursoP>, fps: number): boolean {
  const L = limitesRodilloAudio(s, id, recursos, fps); if (!L) return false;
  delta = Math.round(Math.max(L.min, Math.min(L.max, delta)));
  if (!delta) return false;
  const [ai, af] = L.A.desfase ?? [0, 0], [bi, bf] = L.B.desfase ?? [0, 0];
  L.A.desfase = [ai, af + delta]; L.B.desfase = [bi + delta, bf];
  normalizar(s);
  return true;
}

/** Cuánto se puede mover el corte del audio tras el clip id (para el rodillo del audio y para enseñarlo al arrastrar):
 *  cada audio dura al menos un fotograma, el de detrás no lee antes del principio de su fuente y el de delante no pasa
 *  del final de la suya. null si ahí no hay corte entre dos vídeos con audio */
export function limitesRodilloAudio(s: SecuenciaP, id: string, recursos: Record<string, RecursoP>, fps: number) {
  const c0 = clip(s, id); if (!c0) return null;
  const V = conEnlace(s, c0); if (pista(s, V.pista)?.tipo !== 'video') return null;
  const W = vecinos(s, V).despues; if (!W) return null;
  const A = V.enlace ? clip(s, V.enlace) : undefined, B = W.enlace ? clip(s, W.enlace) : undefined;
  if (!A || !B || pista(s, A.pista)?.bloqueada || pista(s, B.pista)?.bloqueada) return null;
  const [ai, af] = A.desfase ?? [0, 0], [bi, bf] = B.desfase ?? [0, 0];
  const va = vel(V) || 1, vb = vel(W) || 1;
  const desdeA = desdeF(V) + Math.floor(ai * va + 1e-9), tot = fuenteDe(V, recursos, fps);
  const min = Math.max(1 - V.dur + ai - af, -Math.floor(desdeF(W) / vb + 1e-9) - bi);
  const max = Math.min(W.dur + bf - bi - 1, Math.floor((tot - desdeA) / va + 1e-9) + 1 - V.dur + ai - af);
  return min > max ? null : { min, max, A, B };
}

/** El vídeo pegado delante del clip id en su pista (para el rodillo del audio desde el borde de entrada) */
export function videoDelante(s: SecuenciaP, id: string): string | null {
  const c0 = clip(s, id); if (!c0) return null;
  return vecinos(s, conEnlace(s, c0)).antes?.id ?? null;
}

// ------------------------------------------------------------ audio: claves de volumen a mano
// Las claves van en fotogramas de la fuente (modelo.ts, Clip.volumen), así recortar o partir el clip no las mueve.
// Una sola clave es un volumen fijo, esté donde esté.
export const VOL_MIN = -40, VOL_MAX = 12;
const vlim = (x: number) => Math.round(Math.max(VOL_MIN, Math.min(VOL_MAX, x)) * 10) / 10;

/** Pone una clave en el fotograma de la fuente k con el valor que ya tiene la curva ahí (no cambia cómo suena).
 *  Devuelve su índice */
export function ponerClaveVolumen(s: SecuenciaP, id: string, k: number): number {
  const c = clip(s, id); if (!c) return -1;
  const v = vlim(valor(c.volumen, k, 0));
  // la primera a mano sustituye al volumen fijo de siempre (la clave en 0): con una sola clave el volumen sigue fijo
  if (!c.volumen?.length || (c.volumen.length === 1 && c.volumen[0][0] === 0)) { c.volumen = [[k, v]]; return 0; }
  if (c.volumen.some((x) => Math.abs(x[0] - k) < 0.5)) return c.volumen.findIndex((x) => Math.abs(x[0] - k) < 0.5);
  c.volumen = [...c.volumen, [k, v] as Clave].sort((a, b) => a[0] - b[0]);
  return c.volumen.findIndex((x) => x[0] === k);
}

/** Mueve la clave i a k (sin pasar a sus vecinas) y a db. Devuelve el índice, que no cambia */
export function moverClaveVolumen(s: SecuenciaP, id: string, i: number, k: number, db: number) {
  const c = clip(s, id); if (!c?.volumen?.[i]) return;
  const a = c.volumen[i - 1]?.[0] ?? -Infinity, b = c.volumen[i + 1]?.[0] ?? Infinity;
  const x = Math.max(a + 0.5, Math.min(b - 0.5, k)), q = c.volumen[i][2];
  c.volumen[i] = (q ? [x, vlim(db), q] : [x, vlim(db)]) as Clave;
}

/** Sube o baja el tramo entre las claves i e i + 1 (o toda la línea si hay una sola), d dB */
export function moverTramoVolumen(s: SecuenciaP, id: string, i: number, d: number) {
  const c = clip(s, id); if (!c) return;
  if (!c.volumen || c.volumen.length <= 1) { c.volumen = [[c.volumen?.[0]?.[0] ?? 0, vlim((c.volumen?.[0]?.[1] ?? 0) + d)]]; return; }
  for (const j of [i, i + 1]) { const x = c.volumen[j]; if (x) c.volumen[j] = (x[2] ? [x[0], vlim(x[1] + d), x[2]] : [x[0], vlim(x[1] + d)]) as Clave; }
}

/** Quita la clave i. Si era la única, el clip se queda con ese volumen fijo */
export function quitarClaveVolumen(s: SecuenciaP, id: string, i: number) {
  const c = clip(s, id); if (!c?.volumen?.[i]) return;
  if (c.volumen.length <= 1) { c.volumen = [[0, c.volumen[0][1]]]; return; }
  c.volumen = c.volumen.filter((_, j) => j !== i);
}
/** Los audios a los dos lados del corte que hay tras el vídeo id (o el vídeo de un audio enlazado), para enseñar el
 *  rodillo del audio mientras se arrastra: a, el de delante, y b, el de detrás. null si no hay corte con audio */
export function audiosDelCorte(s: SecuenciaP, id: string): { a: string; b: string } | null {
  const c0 = clip(s, id); if (!c0) return null;
  const V = conEnlace(s, c0); if (pista(s, V.pista)?.tipo !== 'video') return null;
  const W = vecinos(s, V).despues;
  const a = V.enlace, b = W?.enlace;
  return a && b ? { a, b } : null;
}

/** Insertar empuja todas las pistas, no solo la de destino (como Premiere con la sincronía puesta). Lo que hay en f o
 *  después en cada pista no bloqueada corre dur fotogramas, y lo que queda a caballo de f se parte. No se tocan: la
 *  pista de destino (la hace quien inserta), la principal con imán (no admite huecos, y lo enganchado a ella la sigue
 *  solo), lo enganchado a la principal y el audio que va con su vídeo */
export function empujarResto(s: SecuenciaP, f: number, dur: number, destino: string) {
  f = Math.max(0, Math.round(f)); if (dur <= 0) return;
  const P = pistaPrincipal(s);
  const vale = (c: Clip) => {
    const p = pista(s, c.pista);
    if (!p || p.bloqueada || p.id === destino || sigueASuVideo(s, c)) return false;
    if (p.id === P.id && conIman(s)) return false;
    return !(s.enganche !== false && c.ancla && sigue(s, c));
  };
  const corre = new Set(s.clips.filter((c) => vale(c) && c.en + c.dur > f).map((c) => c.id));
  const partir = s.clips.filter((c) => corre.has(c.id) && c.en < f).map((c) => c.id);
  if (partir.length) for (const id of cortar(s, partir, f)) corre.add(id);
  for (const c of s.clips) if (corre.has(c.id) && c.en >= f) { c.en += dur; delete c.ancla; }
  normalizar(s);
}
