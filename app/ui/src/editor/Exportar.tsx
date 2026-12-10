// Lua · exportar. Diálogo de 560: el destino en una fila de
// cuatro, que sale en el formato y la cadencia de la secuencia, la secuencia y el nombre del archivo, lo que va junto
// al vídeo (capítulos y créditos), lo que conviene mirar antes (huecos negros y fotogramas sueltos) y el resumen
// técnico en gris. Exportar lo pone en la cola (ColaExportar.tsx) y el diálogo enseña su progreso, pero se puede
// cerrar y seguir editando. Al final, la comprobación del archivo y su sonoridad medida por ffmpeg.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, puente } from '../api';
import { OBJETIVO_LUFS, TECHO_DBTP } from '../motor/sonoridad';
import type { Reproductor } from '../motor/reproductor';
import type { EstiloRotulo } from '../motor/tipos';
import { compilar, marcaBorrador } from '../proyecto/compilar';
import { acabarConLaImagen, cadenciaTexto, capitulos, duplicarSecuencia, recursosUsados, revisarAntes, textoCreditos, type Origen } from '../proyecto/entrega';
import { duracionSecuencia, fpsDe, type Proyecto, type SecuenciaP } from '../proyecto/modelo';
import { migas } from '../proyecto/compuesto';
import Dialogo from '../ui/Dialogo';
import { ErrorExplicado, textoError } from '../ui/explicar';
import { aFcpxml, rutasDeSecuencia } from '../proyecto/entrega_resolve';
import Desplegable from '../ui/Desplegable';
import { Ic } from './iconos';
import { cola, coma, megas, queda, resto, useTrabajo, activo, type Pedido, type Trabajo } from './ColaExportar';
import { extDe, otraSalida, puedeHevc, puedeHevcServidor } from './salidas_cola';
import { AjustesFila, BloqueAudio, BloqueGif, BloqueSubs, FilaSubs, KitPie, OpcionesPortada, TilesPortada, useKits, type KitLista, type Portada } from './SalidasPartes';
import {
  AJUSTES_BASE, AUDIOS, CALIDADES, EXT, GIF_MAX_S, QUE_SALE, archivosSubs, conLado, cuantizadorDe, esManual, estilosDeSecuencia, faltanEstilosKit, gifBytes, idiomasSubs,
  mbpsAprox, medidasPortada, nombreIdioma, ponerEstilosKit, type AjustesManual, type Bilingue, type FormatoAudio, type KitSerie, type ModoSubs, type QueSale,
} from '../proyecto/salidas';
import '../estilos/entrega.css';

type Icono = (t?: number) => ReactNode;
interface Destino { id: string; nombre: string; sufijo: string; ico: Icono; ayuda: string }
const DESTINOS: Destino[] = [
  { id: 'redes', nombre: 'Reels y TikTok', sufijo: 'redes', ico: Ic.formato, ayuda: 'Vertical a 1080 de ancho, como lo piden Instagram, TikTok y también YouTube Shorts' },
  { id: 'youtube', nombre: 'YouTube', sufijo: 'youtube', ico: Ic.monitor, ayuda: 'Al tamaño de la secuencia, en su formato. También en 4K si la secuencia es 4K' },
  { id: 'publicacion', nombre: 'Publicación', sufijo: 'publicacion', ico: Ic.imagenes, ayuda: 'Para el muro de Instagram, Facebook o LinkedIn: cuadrado, 4:5, 3:4 o 16:9 a 1080 de ancho' },
  { id: 'revision', nombre: 'Revisión', sufijo: 'revision', ico: Ic.ojo, ayuda: 'Una copia ligera para que la vean antes de publicar, con «Borrador» y el tiempo abajo para pedir cambios por minuto' },
  { id: 'resolve', nombre: 'DaVinci Resolve', sufijo: 'resolve', ico: Ic.editar, ayuda: 'La línea de tiempo para seguir en Resolve (FCPXML 1.9), con los originales, los cortes, la velocidad, los fundidos de audio y los marcadores. Lo que Resolve no entiende va en unas notas al lado' },
];
const par = (x: number) => Math.max(2, Math.round(x / 2) * 2);
/** Qué sale con un destino desde una secuencia de W×H. Nunca se añaden bandas: si el destino no admite la forma de la
 *  secuencia, no se ofrece y se dice cómo hacer el corte para él */
export function medidasDestino(id: string, W: number, H: number): { ok: true; ancho: number; alto: number; nota?: string } | { ok: false; motivo: string; tip: string } {
  const a = W / H;
  switch (id) {
    case 'redes':
      if (a > 0.95) return { ok: false, motivo: 'Solo en vertical', tip: `Tu secuencia es ${a > 1.05 ? 'horizontal' : 'cuadrada'}. Para Reels, TikTok o Shorts, duplícala en 9:16 desde el menú de secuencias, arriba a la izquierda. Se reencuadra por el centro.` };
      return { ok: true, ancho: 1080, alto: par((1080 * H) / W), ...(Math.abs(a - 9 / 16) > 0.01 ? { nota: 'No es 9:16. Instagram y TikTok le pondrán bandas' } : {}) };
    case 'publicacion':
      if (a < 0.74 || a > 1.92) return { ok: false, motivo: a < 0.74 ? 'No en 9:16' : 'Demasiado ancho', tip: `En el muro se ve de 3:4 a 16:9. Duplica la secuencia en ${a < 0.74 ? '4:5' : '16:9'} desde el menú de secuencias para hacer el corte.` };
      return { ok: true, ancho: 1080, alto: par((1080 * H) / W) };
    case 'resolve': return { ok: true, ancho: W, alto: H };
    case 'revision': { const k = 540 / Math.min(W, H); return { ok: true, ancho: par(W * k), alto: par(H * k) }; }
    default: return { ok: true, ancho: par(Math.min(W, 4096)), alto: par((Math.min(W, 4096) * H) / W), ...(a < 0.95 ? { nota: 'Vertical: YouTube lo publica como Short si dura 3 min o menos' } : {}) };
  }
}
const AAC_KBPS = 192;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const limpiar = (t: string) => t.replace(/[^\p{L}\p{N} _-]/gu, '').trim();
type Estado = 'ok' | 'aviso' | 'mal' | 'nada';

export function Exportar({ P, estilos, rep, cerrar, ver, ir, cabezal, hacer }: {
  P: Proyecto; estilos: Map<string, EstiloRotulo>; rep: () => Reproductor | null; cerrar: () => void;
  /** un trabajo de la cola que enseñar (su progreso o su comprobación) en vez del formulario */
  ver?: string | null;
  /** ir a un fotograma de una secuencia (y elegir un clip), para los avisos de antes de exportar */
  ir: (sid: string, f: number, clip?: string) => void;
  /** el cabezal (GIF y portada) y cambiar el proyecto (el kit de serie y sus estilos) */
  cabezal: () => number;
  hacer: Hacer;
}) {
  const [trabajo, setTrabajo] = useState<string | null>(ver ?? null);
  const t = useTrabajo(trabajo);
  const [resolve, setResolve] = useState<HechoResolve | null>(null);
  if (resolve) return <ResolveHecho h={resolve} cerrar={cerrar} otra={() => setResolve(null)} />;
  if (trabajo && t) return <Progreso t={t} cerrar={cerrar} otra={() => setTrabajo(null)} />;
  return <Formulario P={P} estilos={estilos} rep={rep} cerrar={cerrar} ir={ir} empezado={setTrabajo} resolve={setResolve} cabezal={cabezal} hacer={hacer} />;
}

// ------------------------------------------------------------ elegir y poner en la cola
type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void) => void;
function Formulario({ P, estilos, rep, cerrar, ir, empezado, resolve, cabezal, hacer }: {
  P: Proyecto; estilos: Map<string, EstiloRotulo>; rep: () => Reproductor | null; cerrar: () => void;
  ir: (sid: string, f: number, clip?: string) => void; empezado: (id: string) => void; resolve: (h: HechoResolve) => void;
  cabezal: () => number; hacer: Hacer;
}) {
  // cabos: las de dentro de un clip compuesto no se exportan solas. Estando dentro de uno, se parte de la de fuera
  const exportables = P.secuencias.filter((x) => !x.compuesto);
  const [sid, setSid] = useState((P.secuencias[0].compuesto ? migas(P)[0] : P.secuencias[0]).id);
  const s: SecuenciaP = P.secuencias.find((x) => x.id === sid) ?? P.secuencias[0];
  const W = s.formato.ancho, H = s.formato.alto, fps = fpsDe(s);
  const primero = (sq: SecuenciaP) => DESTINOS.find((d) => d.id !== 'revision' && d.id !== 'resolve' && medidasDestino(d.id, sq.formato.ancho, sq.formato.alto).ok && (d.id !== 'youtube' || sq.formato.ancho > sq.formato.alto)) ?? DESTINOS[1];
  const [que, setQue] = useState<QueSale>('video');
  const [dest, setDest] = useState<Destino>(() => primero(s));
  // varios destinos a la vez (salidas 6): cada uno va a la cola con su nombre
  const [varios, setVarios] = useState(false);
  const [marcados, setMarcados] = useState<string[]>(() => [primero(s).id]);
  const [nombreMano, setNombreMano] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mirando, setMirando] = useState(false);
  // ajustes a mano, plegados (salidas 1)
  const [aj, setAj] = useState<AjustesManual>(AJUSTES_BASE);
  const [verAj, setVerAj] = useState(false);
  const [hevcOk, setHevcOk] = useState<boolean | null>(null);
  const [hevcSrv, setHevcSrv] = useState<boolean | null>(null);
  useEffect(() => { void puedeHevc().then(setHevcOk); void puedeHevcServidor().then(setHevcSrv); }, []);
  const sinHevc = hevcSrv === false && (hevcOk === false || aj.calidad === 'tasa');
  useEffect(() => { if (sinHevc && aj.codec === 'hevc') setAj({ ...aj, codec: 'h264' }); }, [sinHevc, aj]);
  // subtítulos (salidas 4), GIF (2), audio (3) y portada (5)
  const [subsModo, setSubsModo] = useState<ModoSubs>('quemados');
  const [bil, setBil] = useState<Bilingue>('pistas');
  const [gif, setGif] = useState({ lado: 320, fps: 15, dur: 5 });
  const [fa, setFa] = useState<FormatoAudio>('wav');
  const rotulos = useMemo(() => [...estilos.values()].filter((E) => !E.agrupar), [estilos]);
  const [por, setPor] = useState<Portada>(() => ({
    red: W < H * 0.95 ? 'reels' : W > H * 1.05 ? 'youtube' : 'publicacion', formato: 'jpg', texto: '', sitio: 'estilo',
    estilo: estilosDeSecuencia(s).texto ?? rotulos[0]?.id ?? '', f: Math.max(0, Math.min(duracionSecuencia(s) - 1, Math.round(cabezal()))),
  }));
  // kit de serie (salidas 7): el del proyecto, si lo tiene (viene también de su plantilla)
  const { kits, cargar: cargarKits } = useKits();
  const [kit, setKit] = useState<KitSerie | null>(P.kit ?? null);
  const [conCap, setConCap] = useState<boolean | null>(null);
  const [conCred, setConCred] = useState(true);

  const sufijo = que === 'video' ? (varios ? '' : dest.sufijo) : que;
  const base = `${P.nombre}${exportables.length > 1 ? `_${s.nombre}` : ''}${sufijo ? `_${sufijo}` : ''}`;
  const nombre = nombreMano ?? base;
  // al cambiar de secuencia, el destino que le va
  const cambiarSec = (id: string) => {
    const sq = P.secuencias.find((x) => x.id === id); if (!sq) return;
    const d = medidasDestino(dest.id, sq.formato.ancho, sq.formato.alto).ok ? dest : primero(sq);
    setSid(id); setDest(d); setMarcados((m) => m.filter((x) => medidasDestino(x, sq.formato.ancho, sq.formato.alto).ok)); setNombreMano(null);
  };

  // entrada y salida de la secuencia (I y O). La salida es el primer fotograma que ya no entra
  const rango = s.rango, durSec = Math.max(1, duracionSecuencia(s));
  const hayRango = !!rango && (rango.en !== undefined || rango.sal !== undefined);
  const [tramo, setTramo] = useState(hayRango);
  let desde = tramo && hayRango ? Math.max(0, rango!.en ?? 0) : 0;
  let hasta = tramo && hayRango ? Math.min(durSec, rango!.sal ?? durSec) : durSec;
  if (que === 'gif') {
    // el GIF siempre es un tramo: el marcado, o unos segundos desde el cabezal
    if (hayRango) { desde = Math.max(0, rango!.en ?? 0); hasta = Math.min(durSec, rango!.sal ?? durSec); }
    else { desde = Math.max(0, Math.min(durSec - 1, Math.round(cabezal()))); hasta = Math.min(durSec, desde + Math.round(gif.dur * fps)); }
  }
  const total = Math.max(0, hasta - desde), dur = total / fps;

  const lista = que === 'video' ? (varios ? DESTINOS.filter((d) => marcados.includes(d.id) && d.id !== 'resolve') : [dest]) : [];
  const m = medidasDestino(dest.id, W, H);
  const revision = que === 'video' && !varios && dest.id === 'revision', aResolve = que === 'video' && !varios && dest.id === 'resolve';
  const med = m.ok ? conLado(m.ancho, m.alto, aj.lado) : { ancho: W, alto: H };
  // lo que llevará la línea de tiempo, para el resumen (sin códigos de tiempo: solo se cuentan clips y notas)
  const previaResolve = useMemo(() => (aResolve ? aFcpxml(P, s.id, new Map(), '') : null), [aResolve, P, s.id]);
  const cap = useMemo(() => capitulos(s, desde, hasta), [s, desde, hasta]);
  const capOn = cap.n > 0 && (conCap ?? (dest.id === 'youtube' || (varios && marcados.includes('youtube'))));
  const avisos = useMemo(() => (que === 'video' || que === 'gif' ? revisarAntes(s, desde, hasta) : []), [s, desde, hasta, que]);
  // créditos: lo que sabe el servidor de cada medio que se ve o se oye
  const rids = useMemo(() => recursosUsados(s, desde, hasta), [s, desde, hasta]);
  const [origenes, setOrigenes] = useState<Origen[] | null>(null);
  useEffect(() => {
    let vivo = true;
    const rutas = rids.map((r) => P.recursos[r]?.ruta).filter(Boolean);
    if (!rutas.length) { setOrigenes([]); return; }
    api<{ origenes: Origen[] }>('/api/creditos', { rutas }).then((x) => vivo && setOrigenes(x.origenes)).catch(() => vivo && setOrigenes([]));
    return () => { vivo = false; };
  }, [rids, P.recursos]);
  const cred = useMemo(() => (origenes ? textoCreditos(P, rids, origenes) : null), [origenes, P, rids]);
  const credOn = !!cred?.n && conCred && !revision;

  // subtítulos: cuántas pistas hay y de qué idioma
  const nSubs = s.subtitulos?.filter((x) => !s.pistas.find((p) => p.id === x.pista)?.oculta).length ?? 0;
  const idiomas = useMemo(() => idiomasSubs(P, s), [P, s]);
  const idiomasTxt = [...idiomas.values()].map((x, i) => (x ? nombreIdioma(x) : `pista ${i + 1}`)).join(' y ');
  const secPortada = useMemo(() => (que === 'portada' ? { ...compilar(P, estilos, s.id), subtitulos: [] } : null), [que, P, estilos, s.id]);
  const mp = medidasPortada(por.red, W, H);

  const limpio = limpiar(nombre);
  const hayAudio = s.clips.some((c) => c.recurso && s.pistas.find((p) => p.id === c.pista)?.tipo === 'audio');
  const fpsOut = aj.fps || fps;
  const mbps = mbpsAprox(aj, med.ancho, med.alto, fpsOut, revision);
  const enCola = cola.lista().filter(activo).length;
  const gifMed = conLado(W, H, gif.lado), gifLargo = que === 'gif' && dur > GIF_MAX_S;
  const puede = !mirando && !!limpio && (que === 'video' ? (aResolve || (lista.length > 0 && lista.every((d) => medidasDestino(d.id, W, H).ok) && total > 0))
    : que === 'gif' ? total > 0 && !gifLargo : que === 'audio' ? hayAudio && total > 0 : que === 'portada' ? mp.ok : nSubs > 0 && total > 0);

  // ---------------------------------------------------------- kit de serie
  const aplicarKit = (k: KitSerie | null) => {
    setKit(k);
    hacer(k ? `Kit de serie ${k.nombre}` : 'Sin kit de serie', (_sq, PP) => { if (k) PP.kit = k; else delete PP.kit; });
    if (k) ponerKit(k);
  };
  // al abrir, los ajustes del kit del proyecto (el de su serie, o el que trajo su plantilla)
  useEffect(() => { if (P.kit) ponerKit(P.kit); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  function ponerKit(k: KitSerie) {
    setQue(k.que ?? 'video'); setNombreMano(null);
    const ok = (k.destinos ?? []).filter((id) => DESTINOS.some((d) => d.id === id) && medidasDestino(id, W, H).ok);
    if (ok.length > 1) { setVarios(true); setMarcados(ok); }
    else if (ok.length === 1) { setVarios(false); setDest(DESTINOS.find((d) => d.id === ok[0])!); setMarcados(ok); }
    const a = { ...AJUSTES_BASE, ...(k.ajustes ?? {}) };
    setAj(a); setVerAj(esManual(a));
    setSubsModo(k.subs?.modo ?? 'quemados'); setBil(k.subs?.bilingue ?? 'pistas');
    if (k.capitulos !== undefined) setConCap(k.capitulos);
    if (k.creditos !== undefined) setConCred(k.creditos);
    if (k.gif) setGif(k.gif);
    if (k.audio) setFa(k.audio);
    const kp = k.portada;
    if (kp) setPor((p) => ({ ...p, red: medidasPortada(kp.red, W, H).ok ? kp.red : p.red, formato: kp.formato, texto: kp.texto, sitio: kp.sitio,
      estilo: estilos.has(kp.estilo) ? kp.estilo : k.rotulos?.texto && estilos.has(k.rotulos.texto) ? k.rotulos.texto : p.estilo }));
  }
  const guardarKit = async (n: string) => {
    const k: KitSerie = {
      id: '', nombre: n, que, destinos: que === 'video' ? (varios ? marcados : [dest.id]) : [dest.id], ajustes: aj, subs: { modo: subsModo, bilingue: bil },
      ...(conCap !== null ? { capitulos: conCap } : {}), creditos: conCred, gif, audio: fa,
      portada: { red: por.red, formato: por.formato, texto: por.texto, estilo: por.estilo, sitio: por.sitio }, rotulos: estilosDeSecuencia(s),
    };
    const r = await api<KitSerie>('/api/salidas/kits', { kit: k });
    setKit(r); hacer(`Kit de serie ${r.nombre}`, (_sq, PP) => { PP.kit = r; });
    await cargarKits();
  };
  const borrarKit = async (k: KitLista) => {
    await api(`/api/salidas/kits/${encodeURIComponent(k.id)}`, undefined, 'DELETE').catch(() => {});
    if (kit?.nombre === k.nombre) { setKit(null); hacer('Sin kit de serie', (_sq, PP) => { delete PP.kit; }); }
    await cargarKits();
  };
  const faltanEstilos = !!kit?.rotulos && faltanEstilosKit(s, kit.rotulos);

  /** DaVinci Resolve: no hay vídeo que codificar. Se piden los códigos de tiempo de los medios, se escribe el FCPXML
   *  con sus notas en la carpeta exportado y se dice qué medios no están donde apunta */
  async function aDavinci() {
    setError(null); setMirando(true);
    try {
      const rutas = rutasDeSecuencia(P, s.id);
      const c = rutas.length ? await api<{ codigos: { ruta: string; fotogramas: number | null }[] }>('/api/codigos_tiempo', { rutas }) : { codigos: [] };
      const r = aFcpxml(P, s.id, new Map(c.codigos.map((x) => [x.ruta, x.fotogramas])), limpio);
      const g = await api<{ ruta: string; notas: string }>(`/api/proyecto/${P.id}/exportado_resolve`, { nombre: limpio, fcpxml: r.xml, notas: r.notas });
      let faltan: string[] = [];
      try { faltan = (await api<{ faltan: { ruta: string }[] }>(`/api/proyecto/${P.id}/antes_de_exportar?segundos=1`)).faltan.map((x) => x.ruta).filter((x) => r.medios.includes(x)); } catch { /* sin comprobar */ }
      resolve({ ruta: g.ruta, notas: g.notas, clips: r.clips, pendientes: r.pendientes, medios: r.medios.length, faltan, secuencia: s.nombre, fps: cadenciaTexto(s.formato.fps) });
    } catch (e: any) { setError(textoError(e, 'crear la línea de tiempo para Resolve')); }
    setMirando(false);
  }

  async function empezar() {
    if (!puede) return;
    if (aResolve) { void aDavinci(); return; }
    setError(null); setMirando(true);
    // antes de nada, que estén los medios y quepa en el disco (QUEJAS.md: en CapCut se queda en el 1 % sin decir por qué)
    if (que !== 'subtitulos') try {
      const k = await api<{ faltan: { nombre: string; ruta: string }[]; libre: number | null; necesario: number; cabe: boolean }>(
        `/api/proyecto/${P.id}/antes_de_exportar?segundos=${(dur * Math.max(1, lista.length)).toFixed(1)}`);
      if (k.faltan.length) {
        setError(`No encuentro ${k.faltan.length === 1 ? 'este archivo' : 'estos archivos'}: ${k.faltan.map((x) => x.ruta).join(', ')}. Si los has movido, vuelve a ponerlos donde estaban.`);
        setMirando(false); return;
      }
      if (!k.cabe && k.libre !== null) {
        const gb = (b: number) => `${(b / 2 ** 30).toFixed(1).replace('.', ',')} GB`;
        setError(`No cabe en el disco. Hacen falta unos ${gb(k.necesario)} y quedan ${gb(k.libre)}.`);
        setMirando(false); return;
      }
    } catch { /* si la comprobación falla, se intenta exportar igual */ }
    const sec0 = compilar(P, estilos, s.id);
    const archivos = que === 'subtitulos' || (que === 'video' && (subsModo === 'ambos' || subsModo === 'archivo')) ? archivosSubs(sec0, idiomas, desde, hasta, bil) : undefined;
    if (que === 'subtitulos' && !archivos?.length) { setError('No hay subtítulos en este tramo.'); setMirando(false); return; }
    // sin quemar: la secuencia sin sus subtítulos, pintada igual por pintar()
    const secV = que === 'video' && (subsModo === 'archivo' || subsModo === 'nada') ? { ...sec0, subtitulos: [] } : sec0;
    const comun = { pid: P.id, secuencia: s.nombre, sid: s.id, rep, desde, hasta, tramo: desde > 0 || hasta < durSec };
    let id0: string | null = null;
    const poner = (p: Pedido) => { const id = cola.encolar(p); id0 ??= id; };
    if (que === 'video') {
      for (const d of lista) {
        const m0 = medidasDestino(d.id, W, H); if (!m0.ok) continue;
        const md = conLado(m0.ancho, m0.alto, aj.lado), rev = d.id === 'revision', lado = Math.min(md.ancho, md.alto);
        // el servidor codifica (HEVC sin WebCodecs, o una tasa a medida) desde un H.264 de mucha calidad
        const servidor = aj.calidad === 'tasa' || (aj.codec === 'hevc' && !hevcOk);
        poner({
          ...comun, nombre: varios ? `${limpio}_${d.sufijo}` : limpio, destino: { id: d.id, nombre: d.nombre }, sec: rev ? marcaBorrador(secV, desde, hasta) : secV,
          ancho: md.ancho, alto: md.alto, cuantizador: servidor ? 14 : cuantizadorDe(aj.calidad, aj.codec, lado, rev),
          capitulos: capOn && !rev ? cap.texto : undefined, creditos: credOn && !rev ? cred!.texto : undefined,
          salida: { que: 'video', fps: aj.fps || undefined, codec: aj.codec, hevcDirecto: aj.codec === 'hevc' && !!hevcOk && aj.calidad !== 'tasa',
            mbps: aj.calidad === 'tasa' ? aj.mbps : undefined, q: cuantizadorDe(aj.calidad, aj.codec, lado, rev), contenedor: aj.contenedor, subs: archivos },
        });
      }
    } else if (que === 'gif') {
      poner({ ...comun, nombre: limpio, destino: { id: 'gif', nombre: 'GIF' }, sec: sec0, ancho: gifMed.ancho, alto: gifMed.alto, cuantizador: 12, tramo: hayRango,
        salida: { que: 'gif', fps: gif.fps, gifFps: gif.fps } });
    } else if (que === 'audio') {
      poner({ ...comun, nombre: limpio, destino: { id: 'audio', nombre: 'Solo el audio' }, sec: sec0, ancho: W, alto: H, cuantizador: 0, salida: { que: 'audio', audio: fa } });
    } else if (que === 'portada' && mp.ok) {
      const E = estilos.get(por.estilo);
      poner({ ...comun, desde: por.f, hasta: por.f + 1, tramo: false, nombre: limpio, destino: { id: 'portada', nombre: 'Portada' }, sec: { ...sec0, subtitulos: [] },
        ancho: mp.ancho, alto: mp.alto, cuantizador: 0,
        salida: { que: 'portada', portada: { f: por.f, formato: por.formato, rotulo: por.texto.trim() && E ? { texto: por.texto, estilo: E, sitio: por.sitio } : null } } });
    } else if (que === 'subtitulos') {
      poner({ ...comun, nombre: limpio, destino: { id: 'subtitulos', nombre: 'Subtítulos' }, sec: sec0, ancho: W, alto: H, cuantizador: 0, salida: { que: 'subtitulos', subs: archivos } });
    }
    setMirando(false);
    if (id0) empezado(id0);
  }

  const copiar = (texto: string) => { void navigator.clipboard?.writeText(texto).catch(() => {}); };
  const ext = aResolve ? '.fcpxml' : EXT[que](aj, fa, por.formato);
  const nAvisos = verAj && que === 'video' ? 1 : que === 'portada' ? 0 : 2;
  const tramoCasilla = (
    <label className={`casilla${hayRango ? '' : ' apagada'}`} data-tip={hayRango ? undefined : 'Marca una entrada y una salida con I y O en la línea de tiempo'}>
      <input type="checkbox" checked={tramo && hayRango} disabled={!hayRango} onChange={(e) => setTramo(e.target.checked)} data-prueba="exportar-tramo" />
      <span>Solo el tramo marcado</span>
      <span className="etq num">{hayRango ? `${mmss((rango!.en ?? 0) / fps)} a ${mmss(Math.min(durSec, rango!.sal ?? durSec) / fps)}` : 'sin marcar'}</span>
    </label>
  );
  const textoBoton = aResolve ? 'Crear la línea de tiempo' : enCola ? 'Añadir a la cola' : que === 'video' && lista.length > 1 ? `Exportar ${lista.length}` : 'Exportar';
  return (
    <Dialogo titulo="Exportar" onCerrar={cerrar} prueba="dialogo-exportar" foco="[data-prueba=empezar-exportar]" className="exp-dialogo sal-dialogo"
      pie={<>
        <KitPie kits={kits} actual={kit} elegir={aplicarKit} guardar={guardarKit} borrar={borrarKit} />
        <button className="btn alto" data-prueba="cancelar-exportar" onClick={cerrar}>Cancelar</button>
        <button className="btn alto principal" data-prueba="empezar-exportar" onClick={() => void empezar()} disabled={!puede}
          data-tip={aResolve ? 'Es al momento: no hay vídeo que codificar' : enCola ? `${enCola === 1 ? 'Hay una exportación' : `Hay ${enCola} exportaciones`} en marcha. Esta va detrás` : 'Puedes seguir editando mientras exporta'}>
          {Ic.exportar(16)} {textoBoton}</button>
      </>}>
      <div className="sal-arriba">
        <label className="sal-que">
          <span className="etq fuerte">Qué sale</span>
          <Desplegable aria-label="Qué sale" data-prueba="exportar-que" value={que} onChange={(e) => { setQue(e.target.value as QueSale); setNombreMano(null); setError(null); }}>
            {QUE_SALE.map((q) => <option key={q.id} value={q.id}>{q.nombre}</option>)}
          </Desplegable>
        </label>
        {exportables.length > 1 && (
          <label className="sal-que">
            <span className="etq fuerte">Secuencia</span>
            <Desplegable aria-label="Secuencia" data-prueba="exportar-secuencia" value={sid} onChange={(e) => cambiarSec(e.target.value)}>
              {exportables.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </Desplegable>
          </label>
        )}
        <span className="sal-ayuda etq">{QUE_SALE.find((q) => q.id === que)?.ayuda}</span>
        {que === 'video' && (
          <label className="casilla sal-varios" data-tip="Marca varios destinos y van todos a la cola, cada uno con su nombre">
            <input type="checkbox" checked={varios} data-prueba="exportar-varios" onChange={(e) => {
              const v = e.target.checked; setVarios(v); setNombreMano(null);
              if (v) setMarcados((mm) => (mm.includes(dest.id) || dest.id === 'resolve' ? mm.filter((x) => x !== 'resolve') : [...mm.filter((x) => x !== 'resolve'), dest.id]));
            }} />
            <span>Varios a la vez</span>
          </label>
        )}
      </div>

      {que === 'video' && (
        <div className="exp-destinos" role={varios ? 'group' : 'radiogroup'} aria-label="Destino">
          {DESTINOS.map((d) => {
            const x = medidasDestino(d.id, W, H);
            const no = !x.ok || (varios && d.id === 'resolve');
            const on = varios ? marcados.includes(d.id) && !no : dest.id === d.id;
            const xm = x.ok ? conLado(x.ancho, x.alto, d.id === 'resolve' ? 0 : aj.lado) : null;
            return (
              <button key={d.id} role={varios ? 'checkbox' : 'radio'} aria-checked={on} className={`destino${on ? ' sel' : ''}`} disabled={no}
                data-prueba={`destino-${d.id}`} data-tip={!x.ok ? x.tip : varios && d.id === 'resolve' ? 'DaVinci Resolve va aparte: es una línea de tiempo, no un vídeo' : `${d.ayuda}${x.nota ? `. ${x.nota}` : ''}`}
                onClick={() => {
                  if (varios) setMarcados((mm) => (mm.includes(d.id) ? mm.filter((y) => y !== d.id) : [...mm, d.id]));
                  else { setDest(d); setNombreMano((n0) => (n0 === null ? null : n0.replace(new RegExp(`_${dest.sufijo}$`), `_${d.sufijo}`))); }
                }}>
                {varios && !no && <span className="sal-marca" aria-hidden="true">{on ? Ic.ok(12) : null}</span>}
                <span className="destino-ico">{d.ico(20)}</span>
                <span className="destino-nombre">{d.nombre}</span>
                <span className="etq num">{xm ? `${xm.ancho}×${xm.alto}` : (x as { motivo: string }).motivo}</span>
              </button>
            );
          })}
        </div>
      )}
      {/* en horizontal, Reels sale gris: el siguiente paso, aquí mismo. La copia queda activa y el diálogo pasa a ella */}
      {que === 'video' && W > H * 1.05 && !s.compuesto && (
        <button className="btn bajo claro exp-duplicar" data-prueba="exp-duplicar-vertical"
          onClick={() => hacer('Duplicar en 9:16', (_sq, PP) => { duplicarSecuencia(PP, s.id, { ancho: 1080, alto: 1920, nombre: 'Vertical' }); })}>
          {Ic.duplicar(14)} Para Reels, TikTok y Shorts: duplicar en 9:16
        </button>
      )}
      {que === 'portada' && <TilesPortada red={por.red} set={(r) => setPor({ ...por, red: r })} W={W} H={H} />}
      {que === 'gif' && <BloqueGif g={gif} set={setGif} W={W} H={H} hayRango={hayRango} largo={gifLargo}
        tramoTexto={`${mmss(desde / fps)} a ${mmss(hasta / fps)}, ${coma(dur, 1)} s${gifLargo ? `. Más de ${GIF_MAX_S} s` : ''}`} />}
      {que === 'audio' && <BloqueAudio f={fa} set={setFa} lufs={coma(OBJETIVO_LUFS, 0)} dbtp={coma(TECHO_DBTP, 1)} />}
      {que === 'subtitulos' && <BloqueSubs n={nSubs} idiomas={idiomasTxt} bil={bil} setBil={setBil} />}

      <div className="exp-fila">
        <label className="exp-campo exp-nombre">
          <span className="etq fuerte">{que === 'video' && varios ? 'Nombre de los archivos' : 'Nombre del archivo'}</span>
          <span className="campo">
            <input aria-label="Nombre del archivo" value={nombre} spellCheck={false} onChange={(e) => setNombreMano(e.target.value)} data-prueba="nombre-archivo"
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void empezar(); } }} />
            <span className="ext">{que === 'video' && varios ? `_destino${ext}` : ext}{que === 'subtitulos' ? ' y .vtt' : ''}</span>
          </span>
        </label>
      </div>

      {aResolve && (
        <div className="exp-resolve">
          {Ic.info(14)}
          <span>La secuencia entera como línea de tiempo, con los originales, los cortes, la velocidad, el volumen, los fundidos de audio y los marcadores. Los rótulos, los efectos y las transiciones van en una nota al lado, con su tiempo, para rehacerlos en Resolve.</span>
        </div>
      )}
      {que === 'video' && !aResolve && <div className="sal-opciones">
        <div className="exp-opciones">
          {tramoCasilla}
          <span className={`casilla${cap.n && !revision ? '' : ' apagada'}`} data-tip={cap.n ? `${cap.texto.split('\n').slice(0, 4).join(' · ')}${cap.n > 4 ? ' …' : ''}${cap.avisos.length ? `. ${cap.avisos.join('. ')}` : ''}` : 'Salen de los marcadores con nombre. Pon nombre a un marcador con doble clic'}>
            <input type="checkbox" id="exp-cap" checked={capOn && !revision} disabled={!cap.n || revision} onChange={(e) => setConCap(e.target.checked)} data-prueba="exportar-capitulos" />
            <label htmlFor="exp-cap">Capítulos de YouTube</label>
            <span className="etq num">{cap.n ? `${cap.n}${cap.avisos.length ? ', revisar' : ''}` : 'sin marcadores'}</span>
            {cap.n > 0 && <button className="exp-copiar" onClick={() => copiar(cap.texto)} data-tip="Copiar los capítulos para pegarlos en la descripción" data-prueba="copiar-capitulos">Copiar</button>}
          </span>
          <span className={`casilla${cred?.n && !revision ? '' : ' apagada'}`} data-tip={cred?.n ? `${cred.texto.replace(/\n+/g, ' · ').slice(0, 220)}` : 'Música bajada, imágenes buscadas y sonidos de la biblioteca. Esta secuencia no usa ninguno'}>
            <input type="checkbox" id="exp-cred" checked={credOn} disabled={!cred?.n || revision} onChange={(e) => setConCred(e.target.checked)} data-prueba="exportar-creditos" />
            <label htmlFor="exp-cred">Créditos</label>
            <span className="etq num">{cred === null ? 'mirando…' : cred.n ? `${cred.n === 1 ? '1 pieza' : `${cred.n} piezas`}${cred.sinDatos ? `, ${cred.sinDatos === cred.n ? (cred.n === 1 ? 'sin' : 'todas sin') : `${cred.sinDatos} sin`} origen apuntado` : ''}` : 'ninguno'}</span>
            {!!cred?.n && <button className="exp-copiar" onClick={() => copiar(cred.texto)} data-tip="Copiar los créditos para pegarlos en la descripción">Copiar</button>}
          </span>
        </div>
        <FilaSubs n={nSubs} modo={subsModo} setModo={setSubsModo} bil={bil} setBil={setBil} idiomas={idiomasTxt} />
      </div>}
      {(que === 'audio' || que === 'subtitulos') && <div className="exp-opciones">{tramoCasilla}</div>}
      {que === 'portada' && secPortada && <OpcionesPortada p={por} set={setPor} sec={secPortada} estilos={estilos} durF={durSec} fps={fps} cabezal={cabezal}
        ancho={mp.ok ? mp.ancho : W} alto={mp.ok ? mp.alto : H} />}

      {faltanEstilos && (
        <div className="sal-kitaviso" data-prueba="kit-estilos">
          {Ic.texto(14)}<span>El kit «{kit!.nombre}» usa otros estilos de rótulos o subtítulos que esta secuencia.</span>
          <button className="btn peq contorno" data-prueba="kit-poner-estilos" onClick={() => hacer(`Estilos del kit ${kit!.nombre}`, (_sq, PP) => { const x = PP.secuencias.find((y) => y.id === s.id); if (x) ponerEstilosKit(x, kit!.rotulos); })}>Ponerlos</button>
        </div>
      )}

      {avisos.length > 0 && !aResolve && nAvisos === 1 && (
        // con los ajustes abiertos, el aviso en una sola fila para que el diálogo quepa sin desplazar
        <div className="exp-avisos sal-aviso1" data-prueba="exportar-avisos">
          <div className="exp-aviso">
            <span className="sal-aviso1-ico">{Ic.advertencia(14)}</span>
            <span className="cortar"><span className="num exp-aviso-t">{mmss((avisos[0].f0 - desde) / fps)}</span> {avisos[0].texto}{avisos.length > 1 ? `, y ${avisos.length - 1} más` : ''}</span>
            {avisos[0].tipo === 'hueco' && avisos[0].f1 >= duracionSecuencia(s) && avisos[0].f0 > 0
              ? <button className="btn peq contorno" data-prueba="acabar-aviso-0" onClick={() => hacer('Acabar con la imagen', (sq) => { acabarConLaImagen(sq, avisos[0].f0); })}
                  data-tip="La secuencia acaba donde acaba la imagen y lo que suena se apaga en un segundo">Acabar ahí</button>
              : <button className="btn peq contorno" data-prueba="ir-aviso-0" onClick={() => { ir(s.id, avisos[0].f0, avisos[0].clip); cerrar(); }} data-tip="Cerrar y llevar el cabezal allí">Ir</button>}
          </div>
        </div>
      )}
      {avisos.length > 0 && !aResolve && nAvisos > 1 && (
        <div className="exp-avisos" data-prueba="exportar-avisos">
          <div className="exp-avisos-cab">{Ic.advertencia(14)}<b>Antes de exportar, mira {avisos.length === 1 ? 'esto' : `estas ${avisos.length} cosas`}</b></div>
          {avisos.slice(0, nAvisos).map((a, i) => (
            <div key={i} className="exp-aviso">
              <span className="num exp-aviso-t">{mmss((a.f0 - desde) / fps)}</span>
              <span className="cortar">{a.texto}</span>
              {a.tipo === 'hueco' && a.f1 >= duracionSecuencia(s) && a.f0 > 0
                ? <button className="btn peq contorno" data-prueba={`acabar-aviso-${i}`} onClick={() => hacer('Acabar con la imagen', (sq) => { acabarConLaImagen(sq, a.f0); })}
                    data-tip="La secuencia acaba donde acaba la imagen y lo que suena se apaga en un segundo">Acabar ahí</button>
                : <button className="btn peq contorno" data-prueba={`ir-aviso-${i}`} onClick={() => { ir(s.id, a.f0, a.clip); cerrar(); }} data-tip="Cerrar y llevar el cabezal allí">Ir</button>}
            </div>
          ))}
          {avisos.length > nAvisos && <span className="etq">y {avisos.length - nAvisos} más. Ve a la primera, arréglala y vuelve a abrir Exportar.</span>}
        </div>
      )}

      {que === 'video' && !aResolve && verAj && <AjustesFila sinHevc={sinHevc} a={aj} set={setAj} ancho={m.ok ? m.ancho : W} alto={m.ok ? m.alto : H} fpsSec={s.formato.fps} hevcDirecto={hevcOk} />}
      {aResolve ? (
        <div className="exp-resumen num">
          <span>FCPXML 1.9</span><i>·</i><span>{W}×{H}</span><i>·</i><span>{cadenciaTexto(s.formato.fps)} f/s</span><i>·</i><span>{mmss(durSec / fps)}</span><i>·</i><span>{previaResolve!.clips} {previaResolve!.clips === 1 ? 'clip' : 'clips'}</span>{previaResolve!.pendientes > 0 && <><i>·</i><span>{previaResolve!.pendientes} {previaResolve!.pendientes === 1 ? 'cosa' : 'cosas'} para rehacer allí</span></>}
          <span className="salto" />
          <span>Para DaVinci Resolve 17.4 o más nuevo. Crea allí el proyecto a {cadenciaTexto(s.formato.fps)} f/s antes de importarla.</span>
        </div>
      ) : que === 'video' ? <div className="exp-resumen num sal-resumen">
        <button className={`sal-plegar${verAj ? ' abierto' : ''}`} data-prueba="exportar-ajustes-plegar" aria-expanded={verAj} onClick={() => setVerAj(!verAj)}
          data-tip={verAj ? 'Plegar los ajustes' : 'Resolución, cadencia, calidad, códec y contenedor'}>{verAj ? Ic.chevronAbajo(12) : Ic.chevronDerecha(12)}<span>Ajustes{esManual(aj) ? ' a mano' : ''}</span></button>
        {varios ? <span>{lista.length} {lista.length === 1 ? 'destino' : 'destinos'}</span> : <span>{med.ancho}×{med.alto}</span>}<i>·</i>
        <span>{aj.fps ? `${aj.fps}` : cadenciaTexto(s.formato.fps)} f/s</span><i>·</i>
        <span>{aj.codec === 'hevc' ? 'HEVC' : 'H.264'}{aj.calidad === 'tasa' ? ` a ${aj.mbps} Mb/s` : aj.calidad === 'recomendada' ? ' de calidad fija' : `, ${CALIDADES.find((c) => c.id === aj.calidad)!.nombre.toLowerCase()}`}</span><i>·</i>
        <span>{aj.contenedor.toUpperCase()}</span><i>·</i><span>{mmss(dur)}</span>
        {!varios && <><i>·</i><span>unos {megas((dur * (mbps * 1e6 + (hayAudio ? AAC_KBPS * 1e3 : 0))) / 8)}</span></>}
        <span className="salto" />
        <span>{m.ok && m.nota && !varios ? `${m.nota}. ` : ''}{revision ? 'Más ligera, con «Borrador» y el tiempo abajo. Se copia a Drive para verla y comentarla en el móvil. ' : ''}{hayAudio ? `Audio AAC a ${coma(OBJETIVO_LUFS, 0)} LUFS, pico real bajo ${coma(TECHO_DBTP, 1)} dBTP.` : 'Sin audio.'}{aj.codec === 'hevc' && !hevcOk ? ' El HEVC lo hace el servidor con la tarjeta.' : ''} Sale del original.</span>
      </div> : <div className="exp-resumen num">
        {que === 'gif' && <><span>GIF</span><i>·</i><span>{gifMed.ancho}×{gifMed.alto}</span><i>·</i><span>{gif.fps} f/s</span><i>·</i><span>{coma(dur, 1)} s</span><i>·</i><span>unos {megas(gifBytes(gifMed.ancho, gifMed.alto, gif.fps, dur))}</span>
          <span className="salto" /><span>En bucle y sin sonido, con una paleta propia del tramo para que no salgan bandas.</span></>}
        {que === 'audio' && <><span>{AUDIOS.find((a) => a.id === fa)!.nombre}</span><i>·</i><span>{mmss(dur)}</span><i>·</i><span>unos {megas((dur * AUDIOS.find((a) => a.id === fa)!.kbps * 1e3) / 8)}</span>
          <span className="salto" /><span>{hayAudio ? 'Al acabar se mide la sonoridad del archivo.' : 'Esta secuencia no tiene nada que suene.'}</span></>}
        {que === 'portada' && <><span>{mp.ok ? `${mp.ancho}×${mp.alto}` : mp.motivo}</span><i>·</i><span>{por.formato.toUpperCase()}</span><i>·</i><span>fotograma {por.f + 1}</span>
          <span className="salto" /><span>Se pinta del original, igual que en el vídeo{por.texto.trim() ? ', con el rótulo encima' : ''}. Sin los subtítulos.</span></>}
        {que === 'subtitulos' && <><span>SRT y VTT</span><i>·</i><span>{nSubs} {nSubs === 1 ? 'pista' : 'pistas'}</span><i>·</i><span>{mmss(dur)}</span>
          <span className="salto" /><span>Los tiempos empiezan en 0:00{desde > 0 ? ', en el principio del tramo' : ''}.</span></>}
      </div>}
      {error && <div className="aviso-mal">{error}</div>}
    </Dialogo>
  );
}

// ------------------------------------------------------------ un trabajo: su progreso y su comprobación
function Progreso({ t, cerrar, otra }: { t: Trabajo; cerrar: () => void; otra: () => void }) {
  // un solo objeto por error: explicar() lo apunta en el registro y no debe repetirse en cada repintado
  const err = useMemo(() => new Error(t.error ?? ''), [t.error]);
  const total = t.hasta - t.desde, dur = total / t.sec.fps;
  // el tiempo que queda se recalcula cada segundo aunque no llegue progreso
  const [, tic] = useState(0);
  useEffect(() => { if (!activo(t)) return; const i = setInterval(() => tic((x) => x + 1), 1000); return () => clearInterval(i); }, [t.estado]);
  if (t.estado === 'hecho' && t.hecho) return <Comprobacion t={t} cerrar={cerrar} otra={otra} />;
  if (!activo(t)) return (
    <Dialogo titulo="Exportar" onCerrar={cerrar} prueba="dialogo-exportar"
      pie={<><button className="btn alto" onClick={otra}>Volver a exportar</button><button className="btn alto principal" onClick={cerrar}>Cerrar</button></>}>
      {t.estado === 'parado' ? <div className="aviso">Exportación parada. No se ha guardado nada.</div>
        : <ErrorExplicado e={err} contexto="exportar" />}
    </Dialogo>
  );
  const pasado = (performance.now() - t.t0) / 1000, r = resto(t), velocidad = t.estado === 'exportando' && pasado > 0.5 && t.f ? t.f / pasado : null;
  const delante = cola.lista().filter((x) => activo(x) && x.id !== t.id && cola.lista().indexOf(x) < cola.lista().indexOf(t)).length;
  return (
    <Dialogo titulo="Exportar" onCerrar={cerrar} prueba="dialogo-exportar" foco="[data-prueba=seguir-editando]"
      pie={<>
        <button className="btn alto izq" data-prueba="cancelar-exportar" onClick={() => cola.parar(t.id)} disabled={t.estado === 'terminando'}
          data-tip={t.estado === 'terminando' ? 'Ya está terminando' : t.estado === 'cola' ? 'Quitarla de la cola' : 'Parar la exportación'}>{Ic.parar(14)} Parar</button>
        <button className="btn alto principal" data-prueba="seguir-editando" onClick={cerrar} data-atajo="Esc">Seguir editando</button>
      </>}>
      <div className="exp-trabajo">
        <b className="cortar">{t.nombre}.{extDe(t)}</b>
        <span className="etq num">{t.destino.nombre}{t.salida?.que === 'audio' || t.salida?.que === 'subtitulos' ? '' : ` · ${t.ancho}×${t.alto}`}{t.salida?.que === 'portada' ? '' : ` · ${t.salida?.fps ?? cadenciaTexto([Math.round(t.sec.fps * 1001), 1001])} f/s · ${mmss(dur)}`} · secuencia {t.secuencia}</span>
      </div>
      <div className="exp-progreso" aria-live="polite">
        <div className="fila">
          <b>{t.estado === 'cola' ? (delante === 1 ? 'En cola, detrás de otra' : `En cola, detrás de ${delante}`) : t.estado === 'exportando' ? `Exportando, ${Math.floor(t.p * 100)} %` : t.fase}</b>
          <span className="etq num">{t.estado === 'exportando' ? (r !== null ? `Quedan ${queda(r)}` : 'Calculando el tiempo') : ''}</span>
        </div>
        <div className="barra-p"><div style={{ width: `${Math.round(t.p * 100)}%` }} /></div>
        <span className="etq num">
          {otraSalida(t.salida) && t.estado !== 'cola' ? t.fase : t.estado === 'exportando' ? `Fotograma ${t.f} de ${total}${velocidad ? ` · ${Math.round(velocidad)} f/s` : ''}` : t.estado === 'cola' ? 'Empieza sola cuando acabe la de delante' : t.fase}
        </span>
      </div>
      <p className="etq exp-sigue">Cierra esta ventana y sigue editando. Lo que cambies ahora no entra en este vídeo. El progreso se ve arriba, junto a Exportar.</p>
    </Dialogo>
  );
}

function Comprobacion({ t, cerrar, otra }: { t: Trabajo; cerrar: () => void; otra: () => void }) {
  const hecho = t.hecho!, v = hecho.video, a = hecho.audio, s = hecho.sonoridad;
  // con otra cadencia (salidas) salen más o menos fotogramas que en la secuencia
  const esperado = Math.round(((t.hasta - t.desde) / t.sec.fps) * (t.salida?.que === 'gif' ? t.salida.gifFps ?? t.sec.fps : t.salida?.fps ?? t.sec.fps)), dur = (t.hasta - t.desde) / t.sec.fps;
  const que = hecho.que ?? 'video';
  const filas: [Estado, string, ReactNode][] = que === 'portada' ? [
    ['ok', 'Imagen', <>{hecho.imagen?.ancho}×{hecho.imagen?.alto}<span className="etq">{extDe(t).toUpperCase()}, fotograma {(t.salida?.portada?.f ?? 0) + 1}</span></>],
  ] : que === 'subtitulos' ? [] : [
    [hecho.errores ? 'mal' : 'ok', 'Lectura', hecho.errores ? 'Con errores al decodificarlo' : 'Se lee entero sin errores'],
    v ? [v.fotogramas && Math.abs(v.fotogramas - esperado) > 1 ? 'aviso' : 'ok', 'Vídeo',
      <>{v.ancho}×{v.alto} · {coma(v.duracion, 2)} s<span className="etq">{v.fotogramas ? `${v.fotogramas} fotogramas${Math.abs(v.fotogramas - esperado) > 1 ? `, esperaba ${esperado}` : ''}` : v.codec}</span></>]
      : ['mal', 'Vídeo', 'No hay pista de vídeo'],
    a ? [v && Math.abs(a.duracion - v.duracion) > 0.05 ? 'aviso' : 'ok', 'Audio',
      <>{a.codec.toUpperCase()} · {coma(a.duracion, 2)} s<span className="etq">{!v ? 'la mezcla final' : Math.abs(a.duracion - v.duracion) > 0.05 ? 'no dura lo mismo que el vídeo' : 'igual que el vídeo'}</span></>]
      : ['nada', 'Audio', que === 'gif' ? 'Sin audio, un GIF no lleva' : 'Sin audio, la secuencia no tiene'],
  ];
  // solo el audio no tiene vídeo que comprobar
  if (que === 'audio') filas.splice(1, 1);
  if (a && s) {
    const okL = s.lufs !== null && Math.abs(s.lufs - OBJETIVO_LUFS) <= 1, okP = s.pico_dbtp !== null && s.pico_dbtp <= -1;
    filas.push([okL && okP ? 'ok' : 'aviso', 'Sonoridad',
      <>{s.lufs !== null ? `${coma(s.lufs)} LUFS` : 'silencio'}{s.pico_dbtp !== null && ` · pico ${coma(s.pico_dbtp)} dBTP`}<span className="etq">objetivo {coma(OBJETIVO_LUFS, 0)} LUFS</span></>]);
  }
  const nombreDe = (r: string) => r.split(/[\\/]/).pop();
  if (que === 'subtitulos') filas.push(['ok', 'Subtítulos', <>{nombreDe(hecho.ruta)}<span className="etq">{hecho.extras.length + 1} archivos</span></>]);
  else filas.push(['nada', 'Archivo', que === 'portada' ? <>{megas(hecho.bytes)}<span className="etq">en {coma(hecho.segundos, 1)} s</span></>
    : <>{megas(hecho.bytes)} · {coma((hecho.bytes * 8) / 1e6 / Math.max(0.01, v?.duracion ?? a?.duracion ?? dur))} Mb/s<span className="etq">en {Math.max(1, Math.round(hecho.segundos))} s{hecho.fps ? `, a ${Math.round(hecho.fps)} f/s` : ''}</span></>]);
  // la copia de la revisión en Drive (movil_notas): si no llegó, se dice y se copia luego desde Notas del móvil
  if (hecho.movil && (hecho.movil.ruta_drive || hecho.movil.error)) filas.push(hecho.movil.ruta_drive ? ['ok', 'Copia', <>{nombreDe(hecho.movil.ruta_drive)}<span className="etq">para verla en el móvil</span></>]
    : ['aviso', 'Copia', <span data-tip={hecho.movil.error ?? undefined}>Sin copia<span className="etq">cópiala luego desde Notas del móvil, arriba</span></span>]);
  for (const x of hecho.extras) filas.push(['ok', x.tipo === 'capitulos' ? 'Capítulos' : x.tipo === 'creditos' ? 'Créditos' : 'Subtítulos', <>{nombreDe(x.ruta)}<span className="etq">{que === 'subtitulos' ? 'al lado' : 'junto al vídeo'}</span></>]);
  const bien = !hecho.errores;
  return (
    <Dialogo titulo="Exportar" onCerrar={cerrar} prueba="dialogo-exportar"
      pie={<>
        <button className="btn alto contorno izq" onClick={() => puente()?.mostrar_en_carpeta(hecho.ruta)} disabled={!puente()}
          data-tip={puente() ? undefined : 'Solo en la ventana de Lua'}>{Ic.carpeta(16)} Mostrar en la carpeta</button>
        <button className="btn alto" data-prueba="exportar-otra" onClick={otra}>Exportar otra</button>
        <button className="btn alto principal" data-prueba="cerrar-exportar" onClick={cerrar}>Hecho</button>
      </>}>
      <div className="exp-hecho" data-prueba="exportado">
        <div className="exp-hecho-cab">
          <span className={`exp-hecho-ico${bien ? '' : ' mal'}`}>{bien ? Ic.ok(16) : Ic.advertencia(16)}</span>
          <div>
            <b>{bien ? 'Exportado y comprobado' : 'Exportado, pero con errores al leerlo'}</b>
            <span className="etq">{t.destino.nombre} · {mmss(dur)}{t.tramo ? ' del tramo marcado' : ''} · en la carpeta exportado del proyecto</span>
          </div>
        </div>
        <div className="exp-qc">
          {filas.map(([e, k, val]) => [
            <span key={`${k}e`} className={`estado q-${e}`}>{e === 'ok' ? Ic.ok(14) : e === 'nada' ? Ic.punto(14) : Ic.advertencia(14)}</span>,
            <span key={`${k}k`} className="etq">{k}</span>,
            <span key={`${k}v`} className="valor num">{val}</span>,
          ])}
        </div>
        {hecho.errores && <div className="aviso-mal exp-errores">{hecho.errores}</div>}
        <div className="exp-ruta">{hecho.ruta}</div>
      </div>
    </Dialogo>
  );
}

// ------------------------------------------------------------ DaVinci Resolve: lo que se ha dejado en la carpeta
interface HechoResolve { ruta: string; notas: string; clips: number; pendientes: number; medios: number; faltan: string[]; secuencia: string; fps: string }
function ResolveHecho({ h, cerrar, otra }: { h: HechoResolve; cerrar: () => void; otra: () => void }) {
  const nombre = (r: string) => r.split(/[\\/]/).pop();
  const filas: [Estado, string, ReactNode][] = [
    ['ok', 'Archivo', <>{nombre(h.ruta)}<span className="etq">{h.clips} clips · secuencia {h.secuencia}</span></>],
    [h.pendientes ? 'aviso' : 'ok', 'Notas', <>{nombre(h.notas)}<span className="etq">{h.pendientes ? `${h.pendientes} ${h.pendientes === 1 ? 'cosa' : 'cosas'} para rehacer en Resolve` : 'nada que rehacer'}</span></>],
    [h.faltan.length ? 'mal' : 'ok', 'Medios', h.faltan.length ? <>Faltan {h.faltan.length} de {h.medios}<span className="etq">{h.faltan.map(nombre).join(', ')}</span></> : <>{h.medios} originales en su sitio</>],
    ['nada', 'Abrir', <>Archivo &gt; Importar &gt; Línea de tiempo<span className="etq">en un proyecto a {h.fps} f/s</span></>],
  ];
  return (
    <Dialogo titulo="Exportar" onCerrar={cerrar} prueba="dialogo-exportar" className="exp-dialogo"
      pie={<>
        <button className="btn alto contorno izq" onClick={() => puente()?.mostrar_en_carpeta(h.ruta)} disabled={!puente()}
          data-tip={puente() ? undefined : 'Solo en la ventana de Lua'}>{Ic.carpeta(16)} Mostrar en la carpeta</button>
        <button className="btn alto" data-prueba="exportar-otra" onClick={otra}>Exportar otra</button>
        <button className="btn alto principal" data-prueba="cerrar-exportar" onClick={cerrar}>Hecho</button>
      </>}>
      <div className="exp-hecho" data-prueba="exportado-resolve">
        <div className="exp-hecho-cab">
          <span className={`exp-hecho-ico${h.faltan.length ? ' mal' : ''}`}>{h.faltan.length ? Ic.advertencia(16) : Ic.ok(16)}</span>
          <div>
            <b>Línea de tiempo para DaVinci Resolve</b>
            <span className="etq">FCPXML 1.9 · en la carpeta exportado del proyecto, con sus notas al lado</span>
          </div>
        </div>
        <div className="exp-qc">
          {filas.map(([e, k, val]) => [
            <span key={`${k}e`} className={`estado q-${e}`}>{e === 'ok' ? Ic.ok(14) : e === 'nada' ? Ic.punto(14) : Ic.advertencia(14)}</span>,
            <span key={`${k}k`} className="etq">{k}</span>,
            <span key={`${k}v`} className="valor num">{val}</span>,
          ])}
        </div>
        <div className="exp-ruta">{h.ruta}</div>
      </div>
    </Dialogo>
  );
}
