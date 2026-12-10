// Lua · del proyecto a lo que pinta y suena el motor. Resuelve pistas ocultas y silenciadas, el orden de las capas
// (la pista de más arriba tapa a la de abajo), los estilos y los tiempos de la fuente en segundos.
import type { Clave } from '../motor/tipos';
import type { MezclaBus } from '../motor/tipos';
import type { ClipTexto, ClipVideo, EstiloRotulo, EstiloTexto, Secuencia } from '../motor/tipos';
import { fpsDe, segundosDesde, velocidad, duracionSecuencia, type Clip, type Proyecto, type SecuenciaP } from './modelo';
import { compilarSubtitulos } from './palabras';
import { urlFoto3d, urlImagen } from '../api';
import { entradaDe } from '../motor/color';
import { propioDe } from '../motor/mascaras';
import { conColor } from './color_ops';
import { vocesSecuencia } from './voces';
import { estiloConAnim } from '../motor/textoAnim';
import { compilarFormas } from '../motor/formas';
import { audioConCurva, tablaVel } from './velocidad_curva';
import { aplanarCompuestos, compilarGrupos } from './compuesto';
import { conModelos } from '../motor/modelos';

/** Foto en 3D: si el clip la tiene y su foto ya tiene la geometría, lo que el motor necesita (motor/foto3d.ts) */
function foto3dDe(c: Clip, P: Proyecto) {
  const g = c.recurso ? P.recursos[c.recurso]?.foto3d : undefined;
  if (!c.foto3d || !g) return {};
  const u = (a: string) => urlFoto3d(g.huella, a, g.v);
  return { foto3d: { ...c.foto3d, sujeto: g.sujeto, urls: { prof: u('prof.png'), fondo: u('fondo.jpg'), fondoProf: u('fondo_prof.png') } } };
}

/** Compila la secuencia sid, o la activa (la primera) si no se dice cuál */
export function compilar(P: Proyecto, estilos: Map<string, EstiloRotulo>, sid?: string): Secuencia {
  // tiempo: los clips compuestos se abren en sus clips de dentro (proyecto/compuesto.ts)
  const s = aplanarCompuestos(P, (sid && P.secuencias.find((x) => x.id === sid)) || P.secuencias[0]);
  const fps = fpsDe(s);
  const pistas = new Map(s.pistas.map((p, i) => [p.id, { p, orden: i }]));
  // la pista de más arriba en pantalla es la capa de más arriba
  const z = (pid: string) => s.pistas.length - (pistas.get(pid)?.orden ?? 0);
  const visibles = (tipo: string) => [...s.clips].filter((c) => {
    const x = pistas.get(c.pista);
    return x && x.p.tipo === tipo && !x.p.oculta && !c.desactivado;
  });
  // si alguna pista de audio tiene solo, suenan solo esas
  const haySolo = s.pistas.some((p) => p.tipo === 'audio' && p.solo && !p.oculta);
  // las capas se pintan de abajo arriba, y las pistas están guardadas de arriba abajo
  // la entrada de color de la cámara (S-Log3 elegido a mano o por sus metadatos) pasa a Rec. 709 en pintar()
  const colorDe = (rid: string) => { const r = P.recursos[rid], e = entradaDe(r); return e ? { color: { entrada: e, intensidad: r.color?.intensidad ?? 1 } } : {}; };
  const porId = new Map(s.clips.map((c) => [c.id, c]));
  const video = visibles('video').filter((c) => c.recurso && P.recursos[c.recurso]?.tipo === 'video')
    .sort((a, b) => pistas.get(b.pista)!.orden - pistas.get(a.pista)!.orden || a.en - b.en)
    .map((c) => ({ id: c.id, recurso: c.recurso!, en: c.en, dur: c.dur, desde: segundosDesde(c), ...(c.congelado ? { vel: 0 } : c.velocidad ? { vel: c.velocidad } : {}),
      transform: c.transform, z: z(c.pista), fuenteMax: Math.max(0, P.recursos[c.recurso!].medidas.duracion - 1 / fps),
      ...(c.recorte ? { recorte: c.recorte } : {}), ...(c.voltear ? { voltear: c.voltear } : {}), ...(c.efectos?.length ? { efectos: c.efectos } : {}), ...(c.animacion ? { animacion: c.animacion } : {}), ...colorDe(c.recurso!), ...propioDe(c), ...tablaVel(c, fps) }) as ClipVideo)
    // la variante preparada y la máscara de persona, si están en la caché (modelos, motor/modelos.ts)
    .map((v) => conModelos(v, porId.get(v.id), fps));
  // transiciones: la de un clip está en su principio y la comparte con el que acaba justo ahí en su pista
  // (cierre: por id y por dónde acaban, no buscando en la lista; con 300 clips eran millones de comparaciones)
  const acaban = new Map<string, ClipVideo>();
  for (const x of video) { const k = `${porId.get(x.id)!.pista}|${x.en + x.dur}`; if (!acaban.has(k)) acaban.set(k, x); }
  for (const v of video) {
    const c = porId.get(v.id)!;
    if (!c.transicion) continue;
    const ant0 = acaban.get(`${c.pista}|${v.en}`);
    const ant = ant0 && ant0.id !== v.id ? ant0 : undefined;
    if (!ant) continue;
    v.entra = { tipo: c.transicion.tipo, dur: c.transicion.dur, ...(c.transicion.p ? { p: c.transicion.p } : {}) };
    ant.sale = { tipo: c.transicion.tipo, dur: c.transicion.dur, ...(c.transicion.p ? { p: c.transicion.p } : {}) };
  }
  // las imágenes, en pistas de imagen o de vídeo, como capas con su orden
  const imagenes = [...visibles('imagen'), ...visibles('video')].filter((c) => c.recurso && P.recursos[c.recurso]?.tipo === 'imagen')
    .sort((a, b) => pistas.get(b.pista)!.orden - pistas.get(a.pista)!.orden || a.en - b.en)
    .map((c) => ({ id: c.id, url: urlImagen(P.recursos[c.recurso!].ruta), en: c.en, dur: c.dur, transform: c.transform, z: z(c.pista), ...foto3dDe(c, P), ...(c.efectos?.length ? { efectos: c.efectos } : {}), ...(c.animacion ? { animacion: c.animacion } : {}), ...propioDe(c) }));
  const primero = estilos.values().next().value as EstiloRotulo | undefined;
  const textos = visibles('texto').filter((c) => c.texto !== undefined && (c.estilo ? estilos.get(c.estilo) : primero))
    .sort((a, b) => pistas.get(b.pista)!.orden - pistas.get(a.pista)!.orden || a.en - b.en)
    .map((c) => ({ id: c.id, en: c.en, dur: c.dur, texto: c.texto!, estilo: estiloConAnim((c.estilo && estilos.get(c.estilo)) || primero!, c.animTexto), z: z(c.pista),
      ...(c.transform ? { transform: c.transform } : {}), ...(c.rotulo ? { ajustes: c.rotulo } : {}), ...(c.animTexto ? { anim: c.animTexto } : {}) }));
  // texto: las formas para explicar de las pistas de rótulos (motor/formas.ts)
  const formas = compilarFormas(visibles('texto'), z);
  const audio = s.clips.filter((c) => {
    const x = pistas.get(c.pista);
    return x && x.p.tipo === 'audio' && !x.p.silenciada && !x.p.oculta && (!haySolo || x.p.solo) && !c.desactivado && c.recurso;
  }).map((c) => {
    // con velocidad, las claves de volumen (en fotogramas de la fuente) pasan a fotogramas del clip dividiendo por ella.
    // Conservando el tono suena un búfer ya estirado (rid@v) desde desde/v. Cambiándolo, el original a v
    const v = velocidad(c), d = segundosDesde(c), estirado = v !== 1 && !c.cambiarTono;
    const k = (f: number) => (f - d * fps) / v;
    // la voz mejorada con la mejora de voz es otro búfer del mismo medio («rid~estudio»), con la misma duración
    const vl = P.recursos[c.recurso!]?.mejoraVoz, base = vl ? `${c.recurso}~${vl}` : c.recurso!;
    return { id: c.id, recurso: estirado ? `${base}@${v}` : base, en: c.en, dur: c.dur, desde: estirado ? d / v : d, ...(v !== 1 && !estirado ? { vel: v } : {}),
      volumen_db: c.volumen?.[0]?.[1] ?? 0, ...(c.volumen && c.volumen.length > 1 ? { volumen: c.volumen.map(([f, x, q]) => (q ? [k(f), x, q] : [k(f), x]) as Clave) } : {}),
      fundidos: c.fundidos ?? [0, 0] as [number, number], ...(c.eq ? { eq: c.eq } : {}),
      // la pista, su bus (el papel), los canales y el tono de sala, para la mezcla (motor/audio.ts)
      pista: c.pista, bus: pistas.get(c.pista)!.p.papel ?? 'efectos', ...(c.canales && c.canales !== 'ambos' ? { canales: c.canales } : {}), ...(c.tono ? { tono: true } : {}) };
  });
  audioConCurva(audio, s, fps);   // tiempo: el audio de la velocidad en curva (proyecto/velocidad_curva.ts)
  vocesSecuencia(audio, s.clips, P);   // voces: voz y fondo separados y voz de teléfono o radio (proyecto/voces.ts)
  const subtitulos = compilarSubtitulos(s, P, estilos, z);
  // la corrección de color de los clips y las capas de ajuste (proyecto/color_ops.ts)
  // y los compuestos como grupos que se pintan aparte (cabos, proyecto/compuesto.ts)
  return compilarGrupos(s, conColor(s, { ancho: s.formato.ancho, alto: s.formato.alto, fps, duracion_f: Math.max(1, duracionSecuencia(s)), video, imagenes, textos, audio, subtitulos, ...(formas.length ? { formas } : {}), ...(s.fondo ? { fondo: s.fondo } : {}), ...(s.cierre?.negro ? { cierre: s.cierre.negro } : {}),
    ...mezclaDe(s) }), z);
}

/** La copia de revisión: «Borrador» y el tiempo del vídeo abajo, discreto, encima de todo. Son rótulos de un segundo
 *  cada uno dentro de la secuencia, así se pintan con pintar() como todo lo demás (lo que se ve es lo que sale).
 *  `desde` es el primer fotograma exportado, para que el tiempo empiece en 0:00 como en el archivo */
export function marcaBorrador(sec: Secuencia, desde = 0, hasta = sec.duracion_f): Secuencia {
  const E: EstiloTexto = { fuente: 'Onest Variable', alto_pct: (3.4 * Math.min(sec.ancho, sec.alto)) / sec.alto,   // igual de grande en vertical y en horizontal
    color: 'rgba(255,255,255,0.78)', contorno_px: 0,
    contorno_color: '#000000', sombra_blur: 6, sombra_dy: 1, sombra_alpha: 0.55, y_pct: 95, max_ancho_pct: 90, mayusculas: false };
  const marcas: ClipTexto[] = [];
  // un rótulo por segundo de verdad (con 29,97 un segundo no son 30 fotogramas justos)
  for (let k = 0; desde + Math.round(k * sec.fps) < hasta; k++) {
    const f = desde + Math.round(k * sec.fps), g = Math.min(hasta, desde + Math.round((k + 1) * sec.fps));
    const h = Math.floor(k / 3600), m = Math.floor(k / 60) % 60, dd = (x: number) => String(x).padStart(2, '0');
    const t = h ? `${h}:${dd(m)}:${dd(k % 60)}` : `${m}:${dd(k % 60)}`;
    marcas.push({ id: `borrador${k}`, en: f, dur: g - f, texto: `Borrador  ·  ${t}`, estilo: E, z: 2e6 });
  }
  return { ...sec, textos: [...sec.textos, ...marcas] };
}

/** Buses y compresores de pista para el motor. Nada si todo está como por defecto, así un proyecto viejo compila igual */
function mezclaDe(s: SecuenciaP): { mezcla?: Secuencia['mezcla'] } {
  const buses = s.mezcla?.buses && Object.keys(s.mezcla.buses).length ? s.mezcla.buses as Record<string, MezclaBus> : undefined;
  const pistas: Record<string, MezclaBus> = {};
  for (const p of s.pistas) if (p.tipo === 'audio' && p.dinamica) pistas[p.id] = { dinamica: p.dinamica };
  if (!buses && !Object.keys(pistas).length) return {};
  return { mezcla: { ...(buses ? { buses } : {}), ...(Object.keys(pistas).length ? { pistas } : {}) } };
}
