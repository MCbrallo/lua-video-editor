// Lua · cola de exportación. Las exportaciones van en fila, de una en una (el
// codificador de la tarjeta es uno), y no bloquean el editor: el diálogo se cierra y se sigue montando. Cada trabajo
// lleva su secuencia ya compilada al pedirlo, así lo que se edite después no cambia lo que sale. El progreso se ve
// discreto en la cabecera, junto a Exportar, y su menú enseña la fila entera.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { FaseLuna } from '../ui/FaseLuna';
import { api, puente, registro, urlMedia } from '../api';
import { exportar } from '../motor/exportar';
import { medirMaster } from '../motor/audio';
import type { Reproductor } from '../motor/reproductor';
import type { Secuencia } from '../motor/tipos';
import Menu from '../ui/Menu';
import { Ic } from './iconos';
import { correrOtra, derivaVideo, derivar, extDe, otraSalida, subsJunto, comprobarSalida, type SalidaPedido } from './salidas_cola';
import type { QueSale } from '../proyecto/salidas';
import { copiarRevision } from './movil_notas';
import '../estilos/entrega.css';

export interface PistaQC { tipo: string; codec: string; duracion: number; ancho?: number; alto?: number; fotogramas: number }
export interface Hecho {
  ruta: string; segundos: number; fps: number; bytes: number; errores: string;
  video?: PistaQC; audio?: PistaQC; sonoridad: { lufs: number | null; lra: number | null; pico_dbtp: number | null } | null;
  /** los .txt, .srt y .vtt que se dejaron junto al vídeo */
  extras: { tipo: 'capitulos' | 'creditos' | 'subtitulos'; ruta: string }[];
  /** salidas: qué salió (sin él, vídeo) y, en una portada, su tamaño */
  que?: QueSale;
  imagen?: { ancho: number; alto: number };
  /** la copia de una revisión en Drive, para verla en el móvil (movil_notas) */
  movil?: { ruta_drive: string | null; error: string | null };
}

/** Lo que pide el diálogo de exportar */
export interface Pedido {
  pid: string;
  nombre: string;                 // nombre del archivo, sin .mp4
  destino: { id: string; nombre: string };
  secuencia: string;              // nombre de la secuencia, para la lista
  sid?: string;                   // su id, para que las notas del móvil caigan en ella
  sec: Secuencia;                 // ya compilada (y con la marca de borrador si es una revisión)
  ancho: number; alto: number;
  desde: number; hasta: number;
  tramo?: boolean;                // solo el tramo marcado con I y O
  cuantizador: number;
  capitulos?: string;
  creditos?: string;
  rep: () => Reproductor | null;  // de donde salen los audios ya cargados
  /** salidas: GIF, audio, portada, subtítulos, otra cadencia, HEVC, tasa o MOV. Sin él, MP4 H.264 */
  salida?: SalidaPedido;
}

export type EstadoT = 'cola' | 'preparando' | 'exportando' | 'terminando' | 'hecho' | 'error' | 'parado';
export interface Trabajo extends Pedido {
  id: string;
  estado: EstadoT;
  fase: string;
  p: number; f: number; t0: number;
  hecho?: Hecho;
  error?: string;
  ctl: AbortController;
}

// ------------------------------------------------------------ la fila, fuera de React (sigue aunque se cierre el diálogo)
let lista: Trabajo[] = [];
const oyentes = new Set<() => void>();
const avisar = () => { lista = [...lista]; oyentes.forEach((f) => f()); };
let n = 0;
const terminados = new Set<(t: Trabajo) => void>();

export const cola = {
  lista: () => lista,
  oir(f: () => void) { oyentes.add(f); return () => { oyentes.delete(f); }; },
  /** Avisos de cada trabajo que acaba (hecho, error o parado), para el aviso de la cabecera */
  alTerminar(f: (t: Trabajo) => void) { terminados.add(f); return () => { terminados.delete(f); }; },
  encolar(p: Pedido): string {
    const t: Trabajo = { ...p, id: `e${Date.now().toString(36)}${n++}`, estado: 'cola', fase: 'En cola', p: 0, f: 0, t0: 0, ctl: new AbortController() };
    lista.push(t); avisar(); void siguiente();
    return t.id;
  },
  parar(id: string) {
    const t = lista.find((x) => x.id === id); if (!t) return;
    if (t.estado === 'cola') { t.estado = 'parado'; t.fase = 'Parada antes de empezar'; avisar(); return; }
    if (t.estado === 'preparando' || t.estado === 'exportando') t.ctl.abort();
  },
  quitar(id: string) { lista = lista.filter((x) => x.id !== id || activo(x)); avisar(); },
  quitarTerminados() { lista = lista.filter(activo); avisar(); },
  pararTodo() { for (const t of lista) if (activo(t)) cola.parar(t.id); },
  ocupada: () => lista.some(activo),
};
export const activo = (t: Trabajo) => t.estado === 'cola' || t.estado === 'preparando' || t.estado === 'exportando' || t.estado === 'terminando';

export function useCola(): Trabajo[] { return useSyncExternalStore(cola.oir, cola.lista); }
export function useTrabajo(id: string | null): Trabajo | undefined { const l = useCola(); return id ? l.find((t) => t.id === id) : undefined; }

let corriendo = false;
async function siguiente() {
  if (corriendo) return;
  const t = lista.find((x) => x.estado === 'cola'); if (!t) return;
  corriendo = true;
  try { await (otraSalida(t.salida) ? correrOtraT(t) : correr(t)); } finally {
    corriendo = false;
    terminados.forEach((f) => f(t));
    void siguiente();
  }
}

/** Audio, portada o subtítulos sueltos (salidas_cola.ts), con el mismo final que un vídeo: hecho, error o parado */
async function correrOtraT(t: Trabajo) {
  const parado = () => { if (t.ctl.signal.aborted) throw new DOMException('Exportación cancelada', 'AbortError'); };
  try { t.t0 = performance.now(); t.hecho = await correrOtra(t, avisar, parado); t.estado = 'hecho'; t.fase = 'Hecho'; }
  catch (e: any) {
    if (e?.name === 'AbortError') { t.estado = 'parado'; t.fase = 'Parada. No se ha guardado nada'; }
    else { t.estado = 'error'; t.error = String(e?.message ?? e); t.fase = 'No se ha podido exportar'; }
  }
  t.sec = { ...t.sec, video: [], imagenes: [], textos: [], audio: [], subtitulos: [] };
  avisar();
}

async function correr(t: Trabajo) {
  const total = t.hasta - t.desde, ctl = t.ctl;
  const parado = () => { if (ctl.signal.aborted) throw new DOMException('Exportación cancelada', 'AbortError'); };
  let tmp = '';
  try {
    t.estado = 'preparando'; t.fase = 'Preparando el audio'; t.t0 = performance.now(); avisar();
    const R = t.rep(); if (!R) throw new Error('El editor se ha cerrado antes de empezar.');
    // los audios de esta secuencia, cargados por el reproductor (sin cambiar lo que suena) y copiados para el trabajo:
    // si se edita mientras exporta, el reproductor puede cambiar de formato y cerrarse
    await R.cargarAudios(t.sec);
    const buffers = new Map<string, AudioBuffer>();
    for (const c of t.sec.audio) { const b = R.buffers.get(c.recurso); if (b) buffers.set(c.recurso, b); }
    const sec = { ...t.sec, master_db: await medirMaster(t.sec, buffers) };
    parado();
    tmp = `exp_${t.pid}_${Date.now()}.mp4`;
    const inicio = performance.now();
    t.estado = 'exportando'; t.fase = 'Exportando'; t.t0 = inicio; avisar();
    const r = await exportar(sec, {
      urlVideo: (rid) => urlMedia(rid, 'maestro'), buffers, ancho: t.ancho, alto: t.alto, desde: t.desde, hasta: t.hasta, abortar: ctl.signal,
      destino: { tipo: 'servidor', nombre: tmp }, cuantizador: t.cuantizador, final: true,
      fpsSalida: t.salida?.fps, codec: t.salida?.hevcDirecto ? 'hevc' : 'avc', sinAudio: t.salida?.que === 'gif',
      progreso: (h, tot) => { t.p = h / tot; t.f = h; avisar(); },
    });
    t.estado = 'terminando'; t.p = 1; t.f = total; t.fase = 'Terminando el archivo'; avisar();
    const t1 = performance.now();
    if (!t.salida?.hevcDirecto) await api(`/api/salida/${tmp}/terminar`, {});
    // salidas: HEVC, tasa a medida, MOV o GIF salen de este mismo archivo, ya marcado, en el servidor
    if (derivaVideo(t.salida)) { t.fase = t.salida!.que === 'gif' ? 'Haciendo el GIF con su paleta' : 'Codificando en el servidor'; avisar(); tmp = await derivar(t, tmp); }
    t.fase = 'Comprobando el archivo y su sonoridad'; avisar();
    const t2 = performance.now();
    const c = derivaVideo(t.salida) ? await comprobarSalida(tmp) : await api(`/api/salida/${tmp}/comprobar`);
    // en qué se va el tiempo de una exportación, al registro del servidor (para medir y no adivinar)
    registro(`exportar ${t.ancho}x${t.alto} a ${Math.round(sec.fps * 1000) / 1000} f/s, ${total} fotogramas en ${r.segundos.toFixed(1)} s (${r.fps.toFixed(1)} f/s) con ${r.codificador} ${JSON.stringify(r.tiempos)} lectores ${JSON.stringify(r.lectores)}, terminar ${((t2 - t1) / 1000).toFixed(1)} s, comprobar ${((performance.now() - t2) / 1000).toFixed(1)} s`);
    const g = derivaVideo(t.salida) ? await api<{ ruta: string }>('/api/salidas/llevar', { pid: t.pid, salida: tmp, nombre: t.nombre, ext: extDe(t) })
      : await api<{ ruta: string }>(`/api/proyecto/${t.pid}/exportado`, { salida: tmp, nombre: t.nombre });
    tmp = '';
    // capítulos y créditos junto al vídeo, con su mismo nombre
    const extras: Hecho['extras'] = [];
    for (const [tipo, texto] of [['capitulos', t.capitulos], ['creditos', t.creditos]] as const) {
      if (!texto) continue;
      // por la ruta de salidas, que acepta también un MOV o un GIF al lado (el mismo nombre: <vídeo>_capitulos.txt)
      try { const x = await api<{ ruta: string }>('/api/salidas/texto', { pid: t.pid, junto: g.ruta, sufijo: `_${tipo}`, ext: 'txt', texto }); extras.push({ tipo, ruta: x.ruta }); }
      catch (e: any) { registro(`no se pudo escribir ${tipo}: ${e.message ?? e}`); }
    }
    extras.push(...await subsJunto(t, g.ruta));
    // la revisión se copia a Drive para verla y comentarla en el móvil
    const movil = t.destino.id === 'revision' && (t.salida?.que ?? 'video') === 'video' ? await copiarRevision(t, g.ruta) : undefined;
    t.hecho = { que: t.salida?.que, ruta: g.ruta, segundos: r.segundos, fps: r.fps, bytes: c.bytes, errores: c.errores_decodificado, extras, ...(movil ? { movil } : {}),
      video: c.pistas.find((x: PistaQC) => x.tipo === 'video'), audio: c.pistas.find((x: PistaQC) => x.tipo === 'audio'), sonoridad: c.sonoridad ?? null };
    t.estado = 'hecho'; t.fase = 'Hecho';
  } catch (e: any) {
    if (tmp) void api(`/api/salida/${tmp}`, undefined, 'DELETE').catch(() => {});   // lo que llegó a escribirse
    if (e?.name === 'AbortError') { t.estado = 'parado'; t.fase = 'Parada. No se ha guardado nada'; }
    else { t.estado = 'error'; t.error = String(e?.message ?? e); t.fase = 'No se ha podido exportar'; }
  }
  // lo pesado del trabajo ya no hace falta (la secuencia compilada, los audios)
  t.sec = { ...t.sec, video: [], imagenes: [], textos: [], audio: [], subtitulos: [] };
  avisar();
}

// ------------------------------------------------------------ textos comunes
export const coma = (x: number, d = 1) => x.toFixed(d).replace('.', ',').replace('-', '−');
export const megas = (b: number) => `${coma(b / 1e6, b < 1e8 ? 1 : 0)} MB`;
export const queda = (s: number) => (s < 10 ? 'unos segundos' : s < 60 ? `unos ${Math.ceil(s / 5) * 5} s` : `unos ${Math.round(s / 60)} min`);
/** Lo que queda de un trabajo que exporta, si ya se puede calcular */
export function resto(t: Trabajo): number | null {
  if (t.estado !== 'exportando') return null;
  const pasado = (performance.now() - t.t0) / 1000;
  return t.p > 0.03 && pasado > 1.5 ? (pasado * (1 - t.p)) / t.p : null;
}
function estadoCorto(t: Trabajo) {
  switch (t.estado) {
    case 'cola': return 'En cola';
    case 'preparando': return 'Preparando el audio';
    case 'exportando': { const r = resto(t); return `${Math.floor(t.p * 100)} %${r !== null ? `, quedan ${queda(r)}` : ''}`; }
    case 'terminando': return 'Comprobando el archivo';
    case 'hecho': return t.hecho?.errores ? 'Hecho, con errores al leerlo' : `Hecho · ${megas(t.hecho?.bytes ?? 0)}`;
    case 'parado': return 'Parada';
    default: return 'No se ha podido exportar';
  }
}

/** Un círculo que se llena con el progreso (o gira si aún no se sabe cuánto queda) */
function Anillo({ p, girando }: { p: number; girando?: boolean }) {
  // con Lua, lo que se sabe cuánto lleva es una Luna que se llena; lo que aún no se sabe sigue girando
  if (!girando && document.documentElement.dataset.tema?.startsWith('lua')) return <FaseLuna f={p} />;
  const r = 6, l = 2 * Math.PI * r;
  return (
    <svg className={`cola-anillo${girando ? ' girando' : ''}`} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r={r} fill="none" stroke="currentColor" strokeOpacity=".2" strokeWidth="1.75" />
      <circle cx="8" cy="8" r={r} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"
        strokeDasharray={`${girando ? l * 0.28 : Math.max(0.5, l * p)} ${l}`} transform="rotate(-90 8 8)" />
    </svg>
  );
}

// ------------------------------------------------------------ en la cabecera
/** El progreso de la fila, discreto, junto a Exportar. Solo se ve si hay algo en la fila. `ver` abre el diálogo de
 *  un trabajo (su progreso o su comprobación) y `aviso` saca un aviso cuando acaba uno que no se está viendo */
export function IndicadorCola({ ver, aviso, viendo, pid }: { ver: (id: string) => void; aviso: (t: string) => void; viendo: string | null; pid?: string }) {
  // solo lo de este proyecto: un «Exportado» de otro proyecto en uno vacío confundía
  const l = useCola().filter((t) => !pid || t.pid === pid);
  const [abierto, setAbierto] = useState(false);
  const boton = useRef<HTMLButtonElement>(null);
  const viendoRef = useRef(viendo); viendoRef.current = viendo;
  useEffect(() => cola.alTerminar((t) => {
    if (viendoRef.current === t.id) return;
    aviso(t.estado === 'hecho' ? `Exportado ${t.nombre}` : t.estado === 'parado' ? `Exportación parada. ${t.nombre}` : `No se ha podido exportar ${t.nombre}`);
  }), [aviso]);
  // el tiempo que queda se recalcula cada segundo aunque no llegue progreso
  const [, tic] = useState(0);
  const enMarcha = l.find((t) => t.estado === 'preparando' || t.estado === 'exportando' || t.estado === 'terminando');
  useEffect(() => { if (!enMarcha) return; const i = setInterval(() => tic((x) => x + 1), 1000); return () => clearInterval(i); }, [enMarcha]);
  if (!l.length) return null;
  const esperan = l.filter((t) => t.estado === 'cola').length;
  const mal = l.some((t) => t.estado === 'error');
  const texto = enMarcha ? (enMarcha.estado === 'exportando' ? `Exportando ${Math.floor(enMarcha.p * 100)} %` : 'Exportando')
    : esperan ? 'En cola' : mal ? 'Con un error' : 'Exportado';
  const tip = enMarcha ? `${enMarcha.nombre}. ${estadoCorto(enMarcha)}${esperan ? `. ${esperan} más en cola` : ''}` : 'Exportaciones de esta sesión';
  return (
    <>
      <button ref={boton} className={`btn bajo cola-boton${enMarcha ? ' activa' : ''}${mal && !enMarcha ? ' mal' : ''}`} data-prueba="cola-exportar" aria-haspopup="menu" aria-expanded={abierto} aria-label={texto}
        data-tip={`${texto}. ${tip}`} onClick={() => setAbierto(!abierto)}>
        {enMarcha ? <Anillo p={enMarcha.p} girando={enMarcha.estado !== 'exportando'} /> : mal ? Ic.advertencia(14) : esperan ? Ic.reloj(14) : Ic.ok(14)}
        <span className="num">{texto}</span>
        {esperan > 0 && enMarcha && <span className="cola-mas num">+{esperan}</span>}
      </button>
      {abierto && (
        <Menu ancla={boton.current} onCerrar={() => setAbierto(false)} minAncho={340} alinear="fin" cerrarAlPulsar={false} prueba="menu-cola" className="menu-cola">
          <div className="titulo-m">Exportaciones</div>
          {l.map((t) => (
            <div key={t.id} className={`cola-fila e-${t.estado}`} data-prueba={`trabajo-${t.id}`}>
              <span className="cola-ico">{activo(t) ? (t.estado === 'cola' ? Ic.reloj(14) : <Anillo p={t.p} girando={t.estado !== 'exportando'} />)
                : t.estado === 'hecho' && !t.hecho?.errores ? Ic.ok(14) : t.estado === 'parado' ? Ic.parar(14) : Ic.advertencia(14)}</span>
              <button className="cola-texto" onClick={() => { setAbierto(false); ver(t.id); }} data-tip={t.error ?? 'Ver el progreso o la comprobación'}>
                <b className="cortar">{t.nombre}</b>
                <span className="etq cortar num">{t.destino.nombre} · {t.ancho}×{t.alto} · {estadoCorto(t)}</span>
              </button>
              {activo(t)
                ? <button className="btn peq" aria-label="Parar" data-tip={t.estado === 'cola' ? 'Quitar de la cola' : 'Parar la exportación'} data-prueba="cola-parar" onClick={() => cola.parar(t.id)}>{Ic.parar(14)}</button>
                : t.estado === 'hecho' && t.hecho
                  ? <button className="btn peq" aria-label="Mostrar en la carpeta" disabled={!puente()} data-tip={puente() ? 'Mostrar en la carpeta' : 'Solo en la ventana de Lua'}
                    onClick={() => puente()?.mostrar_en_carpeta(t.hecho!.ruta)}>{Ic.carpeta(14)}</button>
                  : <button className="btn peq" aria-label="Quitar de la lista" data-tip="Quitar de la lista" onClick={() => cola.quitar(t.id)}>{Ic.cerrar(14)}</button>}
            </div>
          ))}
          {l.some((t) => !activo(t)) && <><hr /><button onClick={() => { cola.quitarTerminados(); if (!cola.lista().length) setAbierto(false); }}>{Ic.papelera(14)}<span>Quitar las terminadas de la lista</span></button></>}
        </Menu>
      )}
    </>
  );
}
