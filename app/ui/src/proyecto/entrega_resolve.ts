// Lua · la secuencia como línea de tiempo para DaVinci Resolve. FCPXML 1.9, que Resolve importa
// desde la 17.4 y en la 18, 19 y 20, con su velocidad (timeMap), y que lleva fundidos y volumen de audio dentro del
// clip. OpenTimelineIO no tiene ni fundidos de audio ni una velocidad que Resolve lea seguro, por eso no.
// Los clips apuntan a los ORIGINALES (RecursoP.ruta), nunca a las copias ligeras, y empiezan en el código de tiempo de
// cada medio, que es como Resolve los enlaza. Lo que Resolve no puede recibir (rótulos, efectos, transiciones,
// animaciones, recortes…) va en unas notas con su tiempo, para rehacerlo allí.
import { cadenciaCercana, cadenciaTexto, formatoDe } from './entrega';
import { fpsDe, duracionSecuencia, type Clip, type Proyecto, type RecursoP, type SecuenciaP } from './modelo';

// ------------------------------------------------------------ tiempos exactos (fracciones de segundo)
type Fr = [number, number];
const mcd = (a: number, b: number): number => (b ? mcd(b, a % b) : Math.abs(a));
const fr = (n: number, d: number): Fr => { if (!n) return [0, 1]; const g = mcd(n, d); return [n / g, d / g]; };
const mas = (a: Fr, b: Fr): Fr => fr(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
/** Segundos con decimales a fracción, en la rejilla de 1/(base) s (base = la cadencia por mil, para no perder nada) */
const deSeg = (s: number, base: number): Fr => fr(Math.round(s * base), base);
const t = (x: Fr) => (x[0] === 0 ? '0s' : x[1] === 1 ? `${x[0]}s` : `${x[0]}/${x[1]}s`);

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
/** La ruta de Windows (o de Linux, en la maqueta) como URL de archivo, con los espacios y las tildes codificados */
export function urlArchivo(ruta: string) {
  const p = ruta.replace(/\\/g, '/');
  const abs = /^[A-Za-z]:\//.test(p) ? `/${p}` : p.startsWith('/') ? p : `/${p}`;
  return `file://${encodeURI(abs).replace(/#/g, '%23').replace(/\?/g, '%3F')}`;
}
const db = (x: number) => `${Math.round(x * 100) / 100}dB`;

export interface ResultadoResolve { xml: string; notas: string; clips: number; pendientes: number; medios: string[] }

/** La secuencia sid del proyecto como FCPXML 1.9 y sus notas. `tc` da, por ruta, los fotogramas del código de tiempo
 *  con que empieza cada medio (servidor, /api/codigos_tiempo); sin él, 0 */
export function aFcpxml(P: Proyecto, sid: string, tc: Map<string, number | null>, archivo: string): ResultadoResolve {
  const s = P.secuencias.find((x) => x.id === sid) ?? P.secuencias[0];
  const q = s.formato.fps, fps = fpsDe(s), base = q[0] * 1000;
  const F = (f: number): Fr => fr(Math.round(f) * q[1], q[0]);               // fotogramas de la secuencia
  const fotograma = F(1);
  const total = Math.max(1, duracionSecuencia(s));
  const pist = new Map(s.pistas.map((p, i) => [p.id, { p, i }]));
  const prin = s.pistas.find((p) => p.principal)!;
  const iPrin = pist.get(prin.id)!.i;
  const pendientes: [number, string][] = [];
  const apuntar = (f: number, texto: string) => pendientes.push([f, texto]);
  const tcTxt = (f: number) => {
    const n = Math.round(fps), sg = Math.floor(f / fps), d = (x: number) => String(x).padStart(2, '0');
    return `${d(Math.floor(sg / 3600))}:${d(Math.floor(sg / 60) % 60)}:${d(sg % 60)}:${d(Math.round(f - sg * fps) % n)}`;
  };

  // ---------------------------------------------------------- recursos: formatos y medios
  const res: string[] = [];
  let nId = 1;
  const id = () => `r${nId++}`;
  const fmtSec = id();
  res.push(`<format id="${fmtSec}" frameDuration="${t(fotograma)}" width="${s.formato.ancho}" height="${s.formato.alto}" colorSpace="1-1-1 (Rec. 709)"/>`);
  const formatos = new Map<string, string>();
  const formatoDeMedio = (r: RecursoP) => {
    const clave = r.tipo === 'imagen' ? `i${r.medidas.ancho}x${r.medidas.alto}` : `${r.medidas.ancho}x${r.medidas.alto}@${r.medidas.fps}`;
    let f = formatos.get(clave);
    if (!f) {
      f = id(); formatos.set(clave, f);
      const qm = cadenciaCercana(r.medidas.fps);
      res.push(r.tipo === 'imagen'
        // una imagen fija no tiene cadencia, pero algunos lectores de FCPXML la piden: la de la secuencia no molesta
        ? `<format id="${f}" frameDuration="${t(fotograma)}" width="${r.medidas.ancho}" height="${r.medidas.alto}"/>`
        : `<format id="${f}" frameDuration="${t(fr(qm[1], qm[0]))}" width="${r.medidas.ancho}" height="${r.medidas.alto}"/>`);
    }
    return f;
  };
  interface Medio { id: string; r: RecursoP; inicio: Fr; dur: Fr }
  const medios = new Map<string, Medio>();
  const medio = (rid: string): Medio | null => {
    const r = P.recursos[rid]; if (!r) return null;
    let m = medios.get(rid);
    if (m) return m;
    const qm = cadenciaCercana(r.medidas.fps || fps);
    const tcf = r.tipo === 'imagen' ? null : tc.get(r.ruta) ?? null;
    const inicio: Fr = tcf ? fr(tcf * qm[1], qm[0]) : [0, 1];
    const dur: Fr = r.tipo === 'imagen' ? [0, 1] : r.tipo === 'audio' ? fr(Math.round(r.medidas.duracion * 48000), 48000)
      : fr(Math.floor(r.medidas.duracion * (qm[0] / qm[1]) + 1e-6) * qm[1], qm[0]);
    m = { id: id(), r, inicio, dur };
    medios.set(rid, m);
    const video = r.tipo !== 'audio', audio = r.medidas.tiene_audio && r.tipo !== 'imagen';
    res.push(`<asset id="${m.id}" name="${esc(r.nombre.replace(/\.[^.]+$/, ''))}" uid="${esc(r.huella)}" start="${t(inicio)}" duration="${t(dur)}"`
      + `${video ? ` hasVideo="1" videoSources="1" format="${formatoDeMedio(r)}"` : ''}${audio ? ' hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000"' : ''}>`
      + `<media-rep kind="original-media" src="${esc(urlArchivo(r.ruta))}"/></asset>`);
    return m;
  };

  // ---------------------------------------------------------- un clip como asset-clip
  const v = (c: Clip) => (c.congelado ? 0 : c.velocidad ?? 1);
  const desdeSeg = (c: Clip) => (c.desde ? c.desde[0] / c.desde[1] : 0);
  /** El tiempo local del clip donde empieza (la rejilla del medio con la velocidad) y su timeMap si cambia la velocidad */
  const local = (c: Clip, m: Medio) => {
    const vel = v(c), d = deSeg(desdeSeg(c), base);
    if (vel === 1 || m.r.tipo === 'imagen') return { inicio: mas(m.inicio, d), mapa: '' };
    const fuente = mas(m.inicio, d);
    if (vel === 0) {
      // congelado: todo el clip enseña el mismo instante de la fuente
      apuntar(c.en, `Fotograma congelado en ${m.r.nombre}. Si Resolve no lo congela, usa Retime > Congelar fotograma`);
      return { inicio: m.inicio, mapa: `<timeMap><timept time="${t(m.inicio)}" value="${t(fuente)}" interp="linear"/><timept time="${t(mas(m.inicio, F(c.dur)))}" value="${t(fuente)}" interp="linear"/></timeMap>` };
    }
    // velocidad fija: el tiempo local L va a la fuente A + (L − A)·v
    const k = deSeg(vel, 1000), largo = deSeg((m.r.medidas.duracion || 3600) / vel, base);
    const fin = mas(m.inicio, largo), finFuente = mas(m.inicio, fr(largo[0] * k[0], largo[1] * k[1]));
    const inicio = mas(m.inicio, fr(d[0] * k[1], d[1] * k[0]));
    return { inicio, mapa: `<timeMap${c.cambiarTono ? '' : ' preservesPitch="1"'}><timept time="${t(m.inicio)}" value="${t(m.inicio)}" interp="linear"/><timept time="${t(fin)}" value="${t(finFuente)}" interp="linear"/></timeMap>` };
  };
  /** Volumen, claves de volumen y fundidos de un clip de audio, dentro de su asset-clip */
  const volumen = (a: Clip, m: Medio) => {
    const vel = v(a) || 1, claves = a.volumen ?? [];
    const fijo = claves.length === 1 ? claves[0][1] : 0, [fi, fo] = a.fundidos ?? [0, 0];
    const anim = claves.length > 1
      ? `<keyframeAnimation>${claves.map(([f, x]) => `<keyframe time="${t(mas(m.inicio, deSeg(f / fps / vel, base)))}" value="${db(x)}"/>`).join('')}</keyframeAnimation>` : '';
    if (!fijo && !fi && !fo && !anim) return '';
    const dentro = `${fi ? `<fadeIn type="easeIn" duration="${t(F(fi))}"/>` : ''}${fo ? `<fadeOut type="easeOut" duration="${t(F(fo))}"/>` : ''}${anim}`;
    return dentro ? `<adjust-volume amount="${db(fijo)}"><param name="amount">${dentro}</param></adjust-volume>` : `<adjust-volume amount="${db(fijo)}"/>`;
  };
  const valorFijo = (k?: [number, number, ...unknown[]][]) => (k && k.length === 1 ? k[0][1] : undefined);
  /** Lo de imagen que Resolve lee: llenar el cuadro (lo que hace Lua), la escala fija y la opacidad fija */
  const imagen = (c: Clip) => {
    const tr = c.transform ?? {};
    const k = valorFijo(tr.escala as any), op = valorFijo(tr.opacidad as any);
    const mueve = (['x', 'y', 'rot'] as const).some((x) => tr[x]?.length && (tr[x]!.length > 1 || Math.abs(tr[x]![0][1] - (x === 'rot' ? 0 : 0.5)) > 1e-4));
    const anima = (['escala', 'opacidad'] as const).some((x) => (tr[x]?.length ?? 0) > 1);
    if (mueve || anima) apuntar(c.en, `Posición, giro o claves de ${c.recurso ? P.recursos[c.recurso]?.nombre : 'un clip'}. Rehazlo en el inspector de Resolve`);
    return `<adjust-conform type="fill"/>${k !== undefined && Math.abs(k - 1) > 1e-4 ? `<adjust-transform scale="${k} ${k}"/>` : ''}${op !== undefined && op < 1 ? `<adjust-blend amount="${op}"/>` : ''}`;
  };
  /** Lo del clip que no pasa a Resolve, apuntado con su tiempo */
  const noPasa = (c: Clip) => {
    const n = c.recurso ? P.recursos[c.recurso]?.nombre ?? 'un clip' : 'un clip';
    if (c.efectos?.length) apuntar(c.en, `Efectos en ${n}: ${c.efectos.map((e) => e.tipo).join(', ')}`);
    if (c.animacion) apuntar(c.en, `Animación en ${n}${c.animacion.entra ? `, entra ${c.animacion.entra.tipo}` : ''}${c.animacion.sale ? `, sale ${c.animacion.sale.tipo}` : ''}${c.animacion.durante ? `, durante ${c.animacion.durante}` : ''}`);
    if (c.recorte?.some((x) => x > 0)) apuntar(c.en, `Recorte de ${n} (${c.recorte.map((x) => Math.round(x * 100)).join(', ')} % por los lados). En Resolve, Recortar en el inspector`);
    if (c.voltear?.h || c.voltear?.v) apuntar(c.en, `${n} volteado ${c.voltear.h ? 'en horizontal' : ''}${c.voltear.h && c.voltear.v ? ' y ' : ''}${c.voltear.v ? 'en vertical' : ''}`);
    if (c.transicion) apuntar(c.en - Math.floor(c.transicion.dur / 2), `Transición ${c.transicion.tipo} de ${(c.transicion.dur / fps).toFixed(2).replace('.', ',')} s en el corte de ${tcTxt(c.en)}. En Resolve, elige el corte y pulsa Ctrl+T para un fundido`);
    if (c.eq) apuntar(c.en, `Ecualizador en el audio de ${n}`);
    if (c.canales && c.canales !== 'ambos') apuntar(c.en, `En ${n} suena solo un canal (${c.canales}). En Resolve, Atributos del clip > Audio`);
    if (c.tono) apuntar(c.en, `Tono de sala en ${n}`);
    if (c.multicam) apuntar(c.en, `${n} es un ángulo de un multicámara. Va como un clip normal`);
    const r = c.recurso ? P.recursos[c.recurso] : undefined;
    if (r?.mejoraVoz) apuntar(c.en, `La voz de ${n} está mejorada en Lua. Resolve recibe el sonido original`);
    if (r?.color?.entrada && r.color.entrada !== 'normal') apuntar(c.en, `Entrada de color ${r.color.entrada} en ${n}. Ponla en Resolve con un LUT o la gestión de color`);
  };

  // ---------------------------------------------------------- qué va en cada sitio
  const visible = (c: Clip) => { const x = pist.get(c.pista); return !!x && !c.desactivado && !x.p.oculta && !(x.p.tipo === 'audio' && x.p.silenciada); };
  const enlazadoIgual = (vc: Clip) => {
    // el audio va dentro del clip de vídeo solo si es su propio sonido, en el mismo sitio y al mismo paso
    const a = vc.enlace ? s.clips.find((x) => x.id === vc.enlace) : undefined;
    if (!a || a.recurso !== vc.recurso || a.en !== vc.en || a.dur !== vc.dur || desdeSeg(a) !== desdeSeg(vc) || v(a) !== v(vc) || a.desfase || a.fuenteDesfase) return undefined;
    return a;
  };
  // carriles: las pistas de vídeo e imagen por encima de la principal suben (1, 2…), las de audio bajan (−1, −2…)
  const carril = new Map<string, number>();
  let arriba = 0, abajo = 0;
  for (let i = iPrin - 1; i >= 0; i--) { const p = s.pistas[i]; if (p.tipo === 'video' || p.tipo === 'imagen') carril.set(p.id, ++arriba); }
  for (let i = iPrin + 1; i < s.pistas.length; i++) { const p = s.pistas[i]; if (p.tipo === 'video' || p.tipo === 'imagen') { carril.set(p.id, ++arriba); apuntar(0, `La pista ${p.nombre} estaba debajo de la principal. En Resolve queda encima: bájala si tapa`); } }
  for (const p of s.pistas) if (p.tipo === 'audio') carril.set(p.id, -(++abajo));

  const assetClip = (c: Clip, extra: { lane?: number; offset: Fr; soloVideo?: boolean; soloAudio?: boolean; audio?: Clip; hijos?: string }) => {
    const m = medio(c.recurso!); if (!m) return '';
    const l = local(c, m);
    const esVideo = m.r.tipo !== 'audio' && !extra.soloAudio;
    const conAudio = m.r.medidas.tiene_audio && m.r.tipo !== 'imagen' && !extra.soloVideo;
    const src = m.r.tipo === 'video' && extra.soloVideo && m.r.medidas.tiene_audio ? ' srcEnable="video"' : extra.soloAudio && m.r.tipo === 'video' ? ' srcEnable="audio"' : '';
    const vol = conAudio ? volumen(extra.audio ?? c, m) : '';
    return `<asset-clip ref="${m.id}"${extra.lane ? ` lane="${extra.lane}"` : ''} offset="${t(extra.offset)}" name="${esc(m.r.nombre.replace(/\.[^.]+$/, ''))}" start="${t(l.inicio)}" duration="${t(F(c.dur))}"${src}${c.desactivado ? ' enabled="0"' : ''} tcFormat="NDF">`
      + `${l.mapa}${esVideo ? imagen(c) : ''}${vol}${extra.hijos ?? ''}</asset-clip>`;
  };

  // la principal y sus huecos forman el hilo (spine) que cubre toda la secuencia
  const principales = s.clips.filter((c) => c.pista === prin.id && c.recurso && P.recursos[c.recurso]).sort((a, b) => a.en - b.en);
  type Tramo = { en: number; dur: number; c?: Clip; hijos: string[]; marcas: string[] };
  const hilo: Tramo[] = [];
  let tiempo = 0;
  for (const c of principales) {
    if (c.en > tiempo) hilo.push({ en: tiempo, dur: c.en - tiempo, hijos: [], marcas: [] });
    if (c.en < tiempo) continue;   // un solape en la principal sin imán no debería existir
    hilo.push({ en: c.en, dur: c.dur, c, hijos: [], marcas: [] });
    tiempo = c.en + c.dur;
  }
  if (tiempo < total) hilo.push({ en: tiempo, dur: total - tiempo, hijos: [], marcas: [] });
  /** El tramo del hilo donde cae el fotograma f, y el tiempo local de ese tramo en f (los conectados van en él) */
  const tramo = (f: number) => hilo.find((x) => f >= x.en && f < x.en + x.dur) ?? hilo[hilo.length - 1];
  const inicioTramo = (x: Tramo): Fr => (x.c ? local(x.c, medio(x.c.recurso!)!).inicio : [0, 1]);
  const enTramo = (x: Tramo, f: number): Fr => mas(inicioTramo(x), F(f - x.en));

  let nClips = 0;
  for (const c of s.clips) {
    const x = pist.get(c.pista); if (!x) continue;
    const p = x.p;
    if (p.tipo === 'texto') { if (c.texto !== undefined) apuntar(c.en, `Rótulo «${c.texto.replace(/\s+/g, ' ').slice(0, 60)}»${c.estilo ? ` (estilo ${c.estilo})` : ''}, ${(c.dur / fps).toFixed(1).replace('.', ',')} s`); continue; }
    if (p.tipo === 'subtitulos') continue;
    if (!c.recurso || !P.recursos[c.recurso]) continue;
    noPasa(c);
    if (!visible(c) && !c.desactivado) { if (p.tipo !== 'audio') apuntar(c.en, `${P.recursos[c.recurso].nombre} estaba en una pista oculta. Va desactivado`); }
    if (p.id === prin.id) { nClips++; continue; }   // la principal va en el hilo
    const lane = carril.get(p.id); if (lane === undefined) continue;
    const tr = tramo(c.en);
    // un audio enlazado que viaja dentro de su vídeo no se repite
    if (p.tipo === 'audio' && c.enlace) {
      const vc = s.clips.find((y) => y.id === c.enlace);
      if (vc && enlazadoIgual(vc) === c && pist.get(vc.pista)?.p.tipo === 'video') continue;
    }
    const a = p.tipo === 'audio' ? undefined : enlazadoIgual(c);
    const xml = assetClip({ ...c, desactivado: c.desactivado || !visible(c) }, { lane, offset: enTramo(tr, c.en), soloAudio: p.tipo === 'audio', soloVideo: p.tipo !== 'audio' && !a, audio: a });
    tr.hijos.push(xml); nClips++;
  }

  // marcadores, en el tramo del hilo donde caen
  for (const mk of [...(s.marcadores ?? [])].sort((a, b) => a.f - b.f)) {
    if (mk.f >= total) continue;
    const tr = tramo(mk.f);
    tr.marcas.push(`<marker start="${t(enTramo(tr, mk.f))}" duration="${t(F(Math.max(1, mk.dur ?? 1)))}" value="${esc(mk.texto?.trim() || 'Marcador')}"/>`);
  }

  // el hilo, con los conectados y los marcadores dentro de cada tramo
  const spine = hilo.map((x) => {
    const dentroXml = `${x.hijos.join('')}${x.marcas.join('')}`;
    if (!x.c) return `<gap name="Hueco" offset="${t(F(x.en))}" start="0s" duration="${t(F(x.dur))}">${dentroXml}</gap>`;
    const a = enlazadoIgual(x.c);
    return assetClip({ ...x.c, desactivado: x.c.desactivado || !visible(x.c) }, { offset: F(x.en), audio: a, soloVideo: !a, hijos: dentroXml });
  }).join('');

  const nombreSec = esc(s.nombre), nombreP = esc(P.nombre);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n<fcpxml version="1.9">\n<resources>\n${res.join('\n')}\n</resources>\n`
    + `<library>\n<event name="${nombreP}">\n<project name="${nombreSec}">\n`
    + `<sequence format="${fmtSec}" duration="${t(F(total))}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">\n<spine>\n${spine}\n</spine>\n</sequence>\n</project>\n</event>\n</library>\n</fcpxml>\n`;

  // ---------------------------------------------------------- las notas
  if (s.cierre?.negro) apuntar(0, `La secuencia acaba con un fundido a negro de ${(s.cierre.negro / fpsDe(s)).toFixed(1).replace('.', ',')} s, imagen y sonido. En Resolve ponlo a mano al final (Fade to black y fundido del máster)`);
  if (s.fondo && s.fondo !== '#000000') apuntar(0, `El fondo de la secuencia es ${s.fondo}. En Resolve el fondo es negro: pon un sólido de ese color debajo`);
  if ((s.subtitulos ?? []).length) apuntar(0, 'Subtítulos de la transcripción. Exporta un SRT desde Lua e impórtalo en Resolve (Archivo > Importar > Subtítulos)');
  for (const p of s.pistas) if (p.dinamica) apuntar(0, `Compresor en la pista ${p.nombre}`);
  const fm = formatoDe(s.formato);
  const notas = [
    'Línea de tiempo para DaVinci Resolve',
    '',
    `Proyecto «${P.nombre}», secuencia «${s.nombre}». ${fm.id}, ${s.formato.ancho}×${s.formato.alto}, ${cadenciaTexto(q)} f/s, ${tcTxt(total)}.`,
    `Archivo ${archivo}.fcpxml (FCPXML 1.9). Resolve lo abre desde la versión 17.4.`,
    '',
    'Cómo abrirla',
    'En Resolve, Archivo > Importar > Línea de tiempo y elige el .fcpxml. Antes, crea el proyecto con la misma cadencia',
    `(${cadenciaTexto(q)} f/s), porque Resolve no la cambia después. Si pregunta, deja que importe los medios.`,
    'Los clips apuntan a los archivos originales, no a las copias ligeras de Lua.',
    '',
    'Lo que va dentro',
    `${nClips} ${nClips === 1 ? 'clip' : 'clips'} con sus cortes, recortes y velocidad, las pistas, el volumen, los fundidos de audio${(s.marcadores ?? []).length ? ` y ${(s.marcadores ?? []).length === 1 ? 'el marcador' : `${(s.marcadores ?? []).length} marcadores`} con su nombre` : ''}.`,
    'El volumen final de Lua (igualado a −14 LUFS) no va: en Resolve, mídelo en Fairlight y ajusta el bus principal.',
    '',
    pendientes.length ? 'Lo que no pasa a Resolve y hay que rehacer allí' : 'No hay nada que rehacer en Resolve.',
    ...pendientes.sort((a, b) => a[0] - b[0]).filter((x, i, l) => i === 0 || x[1] !== l[i - 1][1]).map(([f, x]) => `${tcTxt(f)}  ${x}`),
    '',
    'Medios',
    ...[...medios.values()].map((m) => `${m.r.nombre}  ${m.r.ruta}`),
  ].join('\n');
  return { xml, notas, clips: nClips, pendientes: pendientes.length, medios: [...medios.values()].map((m) => m.r.ruta) };
}

/** Las rutas de los medios que usa la secuencia, para pedir sus códigos de tiempo antes de construir el FCPXML */
export function rutasDeSecuencia(P: Proyecto, sid: string): string[] {
  const s: SecuenciaP = P.secuencias.find((x) => x.id === sid) ?? P.secuencias[0];
  return [...new Set(s.clips.map((c) => (c.recurso ? P.recursos[c.recurso] : undefined)).filter((r): r is RecursoP => !!r && r.tipo !== 'imagen').map((r) => r.ruta))];
}
