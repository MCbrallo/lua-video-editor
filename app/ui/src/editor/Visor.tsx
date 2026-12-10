// Lua · visor. Barra fina encima con el formato, el zoom, las zonas seguras y la pantalla completa.
// El vídeo centrado con los medidores del máster a su derecha. Debajo el transporte de 40, con el código de tiempo en
// azul a la izquierda (se puede escribir un tiempo), los controles centrados y la duración y la sonoridad a la derecha.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { Reproductor } from '../motor/reproductor';
import { Ic } from './iconos';
import { Medidores, coma1, useMedidaMaster } from './Medidores';
import { abrirMezclador } from './Mezclador';
import { atajo } from './atajos';
import Desplegable from '../ui/Desplegable';
import type { Secuencia } from '../motor/tipos';
import type { Proyecto, SecuenciaP } from '../proyecto/modelo';
import { urlMedia } from '../api';
import { PintorAparte, sinRetoques } from './VisorCompleto';
import { Manejadores, cajas } from './Manejadores';
import { ZonaEfecto, cerrarZona, useZona } from './ManejadoresZona';
import { MascaraVisor, useMascaraEnVisor } from './ManejadoresMascara';
import { Monitores } from './Monitores';

// el código de tiempo vive en ui/formatoTiempo.ts (un solo formato en toda la app, HOJA 0.8). Se reexporta aquí
// porque muchos lo importan de Visor
import { tc, reloj } from '../ui/formatoTiempo';
import { usePref } from '../ui/prefEdicion';
export { tc };

/** Lee un tiempo escrito. 00:00:10:15, 10:15 (segundos y fotogramas), 1015 como en Premiere (se rellena por la
 *  izquierda de dos en dos), 2,5 s, +30 o −30 fotogramas desde donde está. Devuelve el fotograma o null. */
export function leerTiempo(t: string, fps: number, actual: number): number | null {
  t = t.trim().replace(/\s*s$/, '').replace('−', '-');
  if (!t) return null;
  const rel = /^[+-]/.test(t) ? (t[0] === '-' ? -1 : 1) : 0;
  if (rel) t = t.slice(1);
  let f: number;
  if (/^\d+[.,]\d+$/.test(t)) f = Math.round(parseFloat(t.replace(',', '.')) * fps);
  else if (rel && /^\d+$/.test(t)) f = +t;
  else {
    let partes: number[];
    if (t.includes(':') || t.includes('.')) partes = t.split(/[:.;]/).map((x) => +x || 0);
    else if (/^\d+$/.test(t)) { const p = t.padStart(8, '0'); partes = [0, 2, 4, 6].map((i) => +p.slice(i, i + 2)); }
    else return null;
    while (partes.length < 4) partes.unshift(0);
    const [h, m, s, ff] = partes.slice(-4);
    f = Math.round(((h * 60 + m) * 60 + s) * fps + ff);
  }
  return rel ? actual + rel * f : f;
}

type Zoom = 'encajar' | 0.5 | 1;
type Calidad = 'auto' | 'ligera' | 'completa';
type Comparar = 'no' | 'antes' | 'ref-cortina' | 'ref-lado';
const guardado = <T extends string>(k: string, d: T, validos: readonly T[]): T => { try { const v = localStorage.getItem(k) as T; return validos.includes(v) ? v : d; } catch { return d; } };
const guardar = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };

export function Visor(p: {
  lienzo: RefObject<HTMLCanvasElement>; rep: Reproductor | null; f: number; fps: number; duracion: number; sonando: boolean; vacio: boolean;
  ancho: number; alto: number; master: number; hayAudio: boolean; alternar: () => void; irA: (f: number) => void;
  completa: boolean; setCompleta: (v: boolean) => void; importar?: () => void;
  grabar?: () => void; capa?: React.ReactNode;
  /** un aviso encima de la imagen (medios que faltan), dentro del lienzo para no tapar la barra ni los medidores */
  aviso?: React.ReactNode;
  /** Fuente y Secuencia: el conmutador del visor de fuente, al principio de la barra */
  conmutador?: React.ReactNode;
  /** lo que hace falta para la calidad completa, comparar, los monitores y los manejadores (sin ello el visor solo pinta) */
  sec?: Secuencia; P?: Proyecto; sel?: string[]; setSel?: (ids: string[]) => void;
  hacer?: (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void; cabezal?: () => number; avisar?: (t: string) => void;
}) {
  const [zona, setZona] = useState(() => { try { return localStorage.getItem('montaxe.zonaSegura') !== '0'; } catch { return true; } });
  const [zoom, setZoom] = useState<Zoom>('encajar');
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [escribiendo, setEscribiendo] = useState(false);
  const [calidad, setCalidad] = useState<Calidad>(() => guardado('montaxe.calidad', 'auto', ['auto', 'ligera', 'completa'] as const));
  const [comparar, setComparar] = useState<Comparar>('no');
  const [monitores, setMonitores] = useState(() => { try { return localStorage.getItem('montaxe.monitores') === '1'; } catch { return false; } });
  useEffect(() => guardar('montaxe.calidad', calidad), [calidad]);
  useEffect(() => guardar('montaxe.monitores', monitores ? '1' : '0'), [monitores]);
  const area = useRef<HTMLDivElement>(null);
  const [caja, setCaja] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = area.current; if (!el) return;
    const ro = new ResizeObserver(() => setCaja({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  useEffect(() => { try { localStorage.setItem('montaxe.zonaSegura', zona ? '1' : '0'); } catch { /* sin almacenamiento */ } }, [zona]);
  useEffect(() => setPan({ x: 0, y: 0 }), [zoom]);
  // atajos propios del visor. F pantalla completa, Esc para salir, ' zonas seguras (Mayús+Z es de la línea de tiempo)
  const { completa, setCompleta } = p;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape' && completa) setCompleta(false);
      else if (e.key.toLowerCase() === 'f' && !e.shiftKey) setCompleta(!completa);
      else if (e.key === "'") setZona((z) => !z);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [completa, setCompleta]);

  // tamaño del vídeo en la pantalla. Encajar deja 12 de margen. 50 y 100 % son píxeles reales del monitor
  const dpr = window.devicePixelRatio || 1, ar = p.ancho / p.alto, vertical = p.alto > p.ancho * 1.5;
  let w: number, h: number;
  // con la referencia al lado caben dos imágenes en el ancho
  const alLado = comparar === 'ref-lado', anchoUtil = alLado ? (caja.w - 24 - 12) / 2 : caja.w - 24;
  if (zoom === 'encajar' || alLado) { h = Math.max(0, caja.h - 24); w = h * ar; if (w > anchoUtil) { w = Math.max(0, anchoUtil); h = w / ar; } }
  else { w = (p.ancho * zoom) / dpr; h = (p.alto * zoom) / dpr; }
  const holgura = { x: Math.max(0, (w - caja.w) / 2 + 12), y: Math.max(0, (h - caja.h) / 2 + 12) };
  const lim = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  const encajado = zoom === 'encajar' || (holgura.x === 0 && holgura.y === 0);
  const porcentaje = Math.round(((w * dpr) / p.ancho) * 100);

  const arrastrarPan = (e: React.PointerEvent) => {
    if (encajado || e.button !== 0) return;
    const x0 = e.clientX, y0 = e.clientY, p0 = pan;
    const mover = (ev: PointerEvent) => setPan({ x: lim(p0.x + ev.clientX - x0, holgura.x), y: lim(p0.y + ev.clientY - y0, holgura.y) });
    const soltar = () => { window.removeEventListener('pointermove', mover); window.removeEventListener('pointerup', soltar); };
    window.addEventListener('pointermove', mover); window.addEventListener('pointerup', soltar);
  };
  const leer = useCallback(() => p.rep?.niveles() ?? null, [p.rep]);

  // ---- Calidad completa al parar. Un segundo pintor pinta el fotograma desde el original (o su maestro) al tamaño de
  // la secuencia y se pone encima de la vista ligera cuando está listo. Al reproducir manda la vista ligera
  const { sec, sonando, f } = p;
  const lienzoCompleto = useRef<HTMLCanvasElement>(null);
  const pc = useRef<PintorAparte | null>(null);
  const [completoDe, setCompletoDe] = useState<{ f: number; sec: Secuencia } | null>(null);
  const fmt = `${p.ancho}x${p.alto}`;
  useEffect(() => () => { pc.current?.cerrar(); pc.current = null; setCompletoDe(null); }, [fmt]);
  useEffect(() => {
    if (calidad === 'ligera' || sonando || p.vacio || !sec || !lienzoCompleto.current) return;
    const t = window.setTimeout(() => {
      // la secuencia a su tamaño, sin pasar de 4K
      if (!pc.current) { const k = Math.min(1, 3840 / Math.max(sec.ancho, sec.alto)); pc.current = new PintorAparte(lienzoCompleto.current!, Math.round(sec.ancho * k), Math.round(sec.alto * k), (rid) => urlMedia(rid, 'maestro')); }
      pc.current.soltar(sec);
      void pc.current.pintar(sec, f).then((ok) => { if (ok) setCompletoDe({ f, sec }); });
    }, calidad === 'completa' ? 0 : 280);   // en automática espera a que el cabezal se quede quieto
    return () => clearTimeout(t);
  }, [calidad, sonando, p.vacio, sec, f, fmt]);
  const verCompleto = calidad !== 'ligera' && !sonando && !!completoDe && completoDe.f === f && completoDe.sec === sec;
  const verCompletoRef = useRef(verCompleto); verCompletoRef.current = verCompleto;
  /** el lienzo que enseña el visor ahora: el completo si está encima, si no el de la vista ligera */
  const visible = useCallback(() => (verCompletoRef.current ? lienzoCompleto.current : p.lienzo.current), [p.lienzo]);

  // ---- Comparar. «Antes» es la misma secuencia sin efectos ni color de la cámara (en los clips elegidos, o en todos),
  // pintada con la misma pintar() en otro lienzo. La referencia es una copia de un fotograma fijado
  const lienzoAntes = useRef<HTMLCanvasElement>(null);
  const pa = useRef<PintorAparte | null>(null);
  const [antesDe, setAntesDe] = useState<{ f: number; sec: Secuencia } | null>(null);
  const [cortina, setCortina] = useState(0.5);
  const [referencia, setReferencia] = useState<{ lienzo: HTMLCanvasElement; f: number } | null>(null);
  const ligera = calidad === 'ligera';
  useEffect(() => () => { pa.current?.cerrar(); pa.current = null; setAntesDe(null); }, [fmt, ligera, comparar === 'antes']);
  const ids = (p.sel ?? []).filter((id) => sec?.video.some((c) => c.id === id) || sec?.imagenes?.some((c) => c.id === id));
  const idsClave = ids.join(',');
  useEffect(() => {
    if (comparar !== 'antes' || sonando || p.vacio || !sec || !lienzoAntes.current || !p.rep) return;
    const t = window.setTimeout(() => {
      // con la misma calidad que lo de después, para que la comparación sea justa
      if (!pa.current) {
        const k = ligera ? 1 : Math.min(1, 3840 / Math.max(sec.ancho, sec.alto));
        pa.current = ligera ? new PintorAparte(lienzoAntes.current!, p.rep!.pintor.ancho, p.rep!.pintor.alto, (rid) => urlMedia(rid, 'proxy'))
          : new PintorAparte(lienzoAntes.current!, Math.round(sec.ancho * k), Math.round(sec.alto * k), (rid) => urlMedia(rid, 'maestro'));
      }
      pa.current.soltar(sec);
      void pa.current.pintar(sinRetoques(sec, idsClave ? idsClave.split(',') : null), f).then((ok) => { if (ok) setAntesDe({ f, sec }); });
    }, 60);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comparar, sonando, p.vacio, sec, f, idsClave, ligera, fmt]);
  const fijarReferencia = () => {
    const src = visible(); if (!src) return;
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    c.getContext('2d')!.drawImage(src, 0, 0);
    setReferencia({ lienzo: c, f });
    p.avisar?.(`Referencia fijada en ${tc(f, p.fps)}. Ve a otro clip para compararlo`);
  };
  const elegirComparar = (v: Comparar) => {
    setComparar(v);
    if ((v === 'ref-cortina' || v === 'ref-lado') && !referencia) fijarReferencia();
  };
  const arrastrarCortina = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation(); e.preventDefault();
    const marco = (e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect();
    const mover = (ev: PointerEvent) => setCortina(Math.max(0.02, Math.min(0.98, (ev.clientX - marco.left) / marco.width)));
    const soltar = () => { window.removeEventListener('pointermove', mover); window.removeEventListener('pointerup', soltar); };
    window.addEventListener('pointermove', mover); window.addEventListener('pointerup', soltar);
  };
  const verAntes = comparar === 'antes' && !sonando && !!antesDe && antesDe.f === f && antesDe.sec === sec;
  const cortinaRef = comparar === 'ref-cortina' && !!referencia;
  const manejadores = !!(p.sec && p.P && p.sel && p.setSel && p.hacer && p.cabezal && p.rep) && !p.vacio;

  // ---- Colocar la zona de un efecto (zoom a una zona, foco, lupa). La abre el inspector. Se cierra sola si el clip
  // deja de estar elegido o pierde el efecto. Para el zoom se pinta debajo la secuencia sin él: la zona se coloca
  // sobre el clip entero, no sobre lo ya acercado
  const herr = useZona();
  // las máscaras y el cuentagotas del croma (ManejadoresMascara.tsx), que abre el inspector
  const mv = useMascaraEnVisor(manejadores ? p.P : undefined, p.sel);
  const clipZona = herr && manejadores ? p.P!.secuencias[0].clips.find((x) => x.id === herr.id) : undefined;
  const conEfecto = !!(herr && clipZona && clipZona.efectos?.some((x) => x.tipo === herr.tipo));
  const zonaActiva = conEfecto && p.sel!.includes(herr!.id);
  // se cierra si el clip pierde el efecto o se elige otro (una selección vacía puede ser la de antes de elegirlo)
  const otroElegido = !!herr && (p.sel?.length ?? 0) > 0 && !p.sel!.includes(herr.id);
  useEffect(() => { if (herr && manejadores && (!conEfecto || otroElegido)) cerrarZona(); }, [herr, manejadores, conEfecto, otroElegido]);
  const lienzoZona = useRef<HTMLCanvasElement>(null);
  const pz = useRef<PintorAparte | null>(null);
  const [zonaDe, setZonaDe] = useState<{ f: number; sec: Secuencia } | null>(null);
  const sinZoom = zonaActiva && herr!.tipo === 'zona';
  useEffect(() => () => { pz.current?.cerrar(); pz.current = null; setZonaDe(null); }, [fmt, sinZoom]);
  useEffect(() => {
    if (!sinZoom || sonando || !sec || !lienzoZona.current || !p.rep) return;
    const id = herr!.id;
    const t = window.setTimeout(() => {
      if (!pz.current) pz.current = new PintorAparte(lienzoZona.current!, p.rep!.pintor.ancho, p.rep!.pintor.alto, (rid) => urlMedia(rid, 'proxy'));
      pz.current.soltar(sec);
      const quitar = <T extends { id: string; efectos?: { tipo: string }[] }>(c: T): T => (c.id === id ? { ...c, efectos: c.efectos?.filter((x) => x.tipo !== 'zona') } : c);
      void pz.current.pintar({ ...sec, video: sec.video.map(quitar), imagenes: sec.imagenes?.map(quitar) }, f).then((ok) => { if (ok) setZonaDe({ f, sec }); });
    }, 40);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sinZoom, sonando, sec, f, fmt]);
  const verSinZoom = sinZoom && !sonando && !!zonaDe && zonaDe.f === f && zonaDe.sec === sec;

  return (
    <section className={`visor ${p.completa ? 'completa' : ''}`} aria-label="Visor">
      <div className="visor-barra">
        {p.conmutador}
        <span className="vb-dato num" data-tip={`Secuencia de ${p.ancho}×${p.alto} a ${Number.isInteger(p.fps) ? p.fps : p.fps.toFixed(2).replace('.', ',')} fotogramas por segundo. La exportación usa el original`}>{Number.isInteger(p.fps) ? p.fps : p.fps.toFixed(2).replace('.', ',')} f/s</span>
        <Desplegable className="campo peq vb-calidad" aria-label="Calidad del visor" data-prueba="calidad-visor" value={calidad}
          data-tip={'Calidad del visor. ' + (calidad === 'ligera' ? 'Siempre la copia ligera, la más rápida. La exportación usa el original'
            : sonando ? 'Al reproducir se ve la copia ligera, para que vaya fluido' : verCompleto ? 'Ahora ves el fotograma del original, a tamaño completo'
              : calidad === 'auto' ? 'Al parar se pinta el fotograma del original, para juzgar el foco y el texto pequeño' : 'Cada fotograma parado se pinta desde el original')}
          onChange={(e) => setCalidad(e.target.value as Calidad)}>
          {/* Nombres que dicen lo que pasa (antes Automática, Ligera y Completa) */}
          <option value="auto">Nítido al parar</option>
          <option value="ligera">Siempre fluido</option>
          <option value="completa">Siempre nítido</option>
        </Desplegable>
        {/* lo que se ve ahora, con su palabra: un punto solo no se entendía sin la ayuda flotante */}
        <span className={`vb-estado ${verCompleto ? 'completo' : ''}`} data-prueba="calidad-estado" data-estado={verCompleto ? 'original' : 'ligera'}
          data-tip={verCompleto ? 'Ahora ves el fotograma del original, nítido' : 'Ahora ves la copia ligera, que va fluida y es algo menos nítida. La exportación usa el original'}><i />{verCompleto ? 'Nítido' : 'Fluido'}</span>
        <div className="vb-der">
          {manejadores && <Desplegable className="campo peq vb-comparar" aria-label="Comparar" data-prueba="comparar" value={comparar}
            data-tip={comparar === 'antes' ? (ids.length ? 'A la izquierda, el clip elegido sin efectos ni color. Arrastra la línea' : 'A la izquierda, sin efectos ni color. Arrastra la línea')
              : comparar === 'no' ? 'Comparar antes y después, o con un fotograma de referencia' : 'La referencia se queda fija. Ve a otro clip para igualarlo'}
            onChange={(e) => elegirComparar((e.target.value === 'quitar' ? 'no' : e.target.value) as Comparar)}>
            {/* apagado, el botón dice Comparar; la lista ofrece apagarlo solo cuando se compara */}
            <option value="no" hidden>Comparar</option>
            {comparar !== 'no' && <option value="quitar">Dejar de comparar</option>}
            <option value="antes">Antes y después</option>
            <option value="ref-cortina">Con referencia</option>
            <option value="ref-lado">Referencia al lado</option>
          </Desplegable>}
          {manejadores && (comparar === 'ref-cortina' || comparar === 'ref-lado') && (
            <button className="btn peq" aria-label="Fijar este fotograma como referencia" data-prueba="fijar-referencia" onClick={fijarReferencia}
              data-tip={referencia ? `Referencia en ${tc(referencia.f, p.fps)}. Pulsa para fijar este fotograma` : 'Fijar este fotograma como referencia'}>{Ic.chincheta(15)}</button>
          )}
          {manejadores && <button className={`btn peq ${monitores ? 'activo' : ''}`} aria-pressed={monitores} aria-label="Monitores de color" data-prueba="boton-monitores"
            data-tip={monitores ? 'Cerrar los monitores de color' : 'Monitores de color. Forma de onda, vectorscopio e histograma'} onClick={() => setMonitores(!monitores)}>{Ic.ondas(15)}</button>}
          {manejadores && <span className="vb-sep" />}
          <Desplegable className="campo peq vb-zoom" aria-label="Zoom del visor" data-prueba="zoom-visor" value={String(zoom)}
            data-tip={zoom === 'encajar' ? `El vídeo encaja en el visor (ahora al ${porcentaje} %)` : 'Arrastra el vídeo para moverte'}
            onChange={(e) => setZoom(e.target.value === 'encajar' ? 'encajar' : (Number(e.target.value) as Zoom))}>
            <option value="encajar">Encajar</option>
            <option value="0.5">50 %</option>
            <option value="1">100 %</option>
          </Desplegable>
          <span className="vb-sep" />
          <button className={`btn peq ${zona && vertical ? 'activo' : ''}`} aria-pressed={zona && vertical} aria-label="Zonas seguras" disabled={!vertical}
            data-tip={vertical ? 'Zonas seguras de Reels y TikTok' : 'Zonas seguras. Solo en vertical 9:16'} data-atajo={vertical ? "'" : undefined}
            onClick={() => setZona(!zona)}>{Ic.zona(15)}</button>
          <button className="btn peq" aria-label={p.completa ? 'Salir de pantalla completa' : 'Pantalla completa'}
            data-tip={p.completa ? 'Salir de pantalla completa' : 'Pantalla completa'} data-atajo={p.completa ? 'Esc' : 'F'}
            onClick={() => p.setCompleta(!p.completa)}>{Ic.pantallaCompleta(15)}</button>
        </div>
      </div>
      {p.aviso}   {/* Una franja entre la barra y la imagen, ya no flota encima de ella */}
      <div className="visor-cuerpo">
        <div className={`lienzo ${encajado ? '' : 'mover'}`} ref={area} onPointerDown={arrastrarPan}>
          {alLado && referencia && !p.vacio && (
            <div className="marco ref-lado" style={{ width: w, height: h }} data-prueba="referencia-lado">
              <CopiaLienzo fuente={referencia.lienzo} />
              <span className="vis-etq izq">Referencia · {tc(referencia.f, p.fps)}</span>
            </div>
          )}
          <div className={`marco ${p.vacio ? 'vacio-m' : ''}`} style={{ width: w, height: h, transform: alLado ? undefined : `translate(${pan.x}px, ${pan.y}px)` }}>
            <canvas key={`${p.ancho}x${p.alto}`} ref={p.lienzo} data-prueba="visor" />
            <canvas key={`c${fmt}`} ref={lienzoCompleto} className="vis-encima" style={{ opacity: verCompleto ? 1 : 0 }} data-prueba="visor-completo" />
            {sinZoom && <canvas key={`z${fmt}`} ref={lienzoZona} className="vis-encima" data-prueba="visor-sin-zoom" style={{ opacity: verSinZoom ? 1 : 0 }} />}
            {comparar === 'antes' && <canvas key={`a${fmt}-${ligera}`} ref={lienzoAntes} className="vis-encima" data-prueba="visor-antes"
              style={{ opacity: verAntes ? 1 : 0, clipPath: `inset(0 ${(1 - cortina) * 100}% 0 0)` }} />}
            {cortinaRef && !sonando && <div className="vis-encima" style={{ clipPath: `inset(0 ${(1 - cortina) * 100}% 0 0)` }}><CopiaLienzo fuente={referencia!.lienzo} /></div>}
            {zona && vertical && !p.vacio && <div className="zona-segura"><span className="zs-titulo" /><span className="zs-pie" /><span className="zs-lado" /></div>}
          </div>
          {/* los manejadores van fuera del marco, que recorta: así las esquinas de un rótulo pegado al borde se pueden coger */}
          {manejadores && p.rep && (
            <div className="man-marco" style={{ width: w, height: h, transform: `translate(calc(-50% + ${alLado && referencia ? (w + 12) / 2 : pan.x}px), calc(-50% + ${alLado ? 0 : pan.y}px))` }}>
              {mv && !sonando ? <MascaraVisor h={mv.h} c={mv.c} sec={p.sec!} P={p.P!} f={f} rep={p.rep} escala={w / p.rep.pintor.ancho} hacer={p.hacer!} cabezal={p.cabezal!} />
              : zonaActiva && !sonando ? (
                <ZonaEfecto caja={cajas(p.sec!, p.P!, f, p.rep.pintor.ancho, p.rep.pintor.alto, p.rep.textos, herr!.tipo === 'zona').find((x) => x.id === herr!.id) ?? null}
                  escala={w / p.rep.pintor.ancho} W={p.rep.pintor.ancho} H={p.rep.pintor.alto} c={clipZona!} tipo={herr!.tipo} hacer={p.hacer!} cabezal={p.cabezal!} cerrar={cerrarZona} />
              ) : (
                <Manejadores sec={p.sec!} P={p.P!} f={f} W={p.rep.pintor.ancho} H={p.rep.pintor.alto} escala={w / p.rep.pintor.ancho} textos={p.rep.textos}
                  activo={!sonando} sel={p.sel!} setSel={p.setSel!} hacer={p.hacer!} cabezal={p.cabezal!} avisar={p.avisar ?? (() => {})} />
              )}
              {((comparar === 'antes' && verAntes) || cortinaRef) && !sonando && <>
                <span className="vis-etq izq">{comparar === 'antes' ? 'Antes' : w > 260 ? `Referencia · ${tc(referencia!.f, p.fps)}` : 'Referencia'}</span>
                <span className="vis-etq der">Ahora</span>
                <div className="vis-divisor" style={{ left: `${cortina * 100}%` }} onPointerDown={arrastrarCortina} data-prueba="cortinilla"
                  role="slider" aria-label="Cortinilla" aria-valuenow={Math.round(cortina * 100)}><span /></div>
              </>}
            </div>
          )}
          {p.vacio && (
            <div className="visor-vacio" style={{ width: w, height: h }}>
              <span className="vacio-ic">{Ic.importar(20)}</span>
              <b>Empieza por tus vídeos</b>
              <span>{'Suéltalos en cualquier parte de la ventana o impórtalos. Van en orden a la línea de tiempo.'}</span>
              {p.importar && <button className="btn principal" data-prueba="importar-visor" onClick={p.importar}>{Ic.importar(14)} {'Importar vídeos'}</button>}
              <span className="vacio-pasos num">Corta con <kbd>{atajo('dividir')}</kbd> · Deshaz con <kbd>{atajo('deshacer')}</kbd> · Exporta con <kbd>{atajo('exportar')}</kbd></span>
            </div>
          )}
        </div>
        {monitores && manejadores && <Monitores leer={visible} activo={p.sonando} cerrar={() => setMonitores(false)} />}
        <Medidores leer={leer} activo={p.sonando} />
      </div>
      <Transporte {...p} escribiendo={escribiendo} setEscribiendo={setEscribiendo} />
      {p.capa}
    </section>
  );
}

/** Pinta una copia de un lienzo (la referencia fijada) y se queda así */
function CopiaLienzo({ fuente }: { fuente: HTMLCanvasElement }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const c = ref.current; if (!c) return; c.width = fuente.width; c.height = fuente.height; c.getContext('2d')!.drawImage(fuente, 0, 0); }, [fuente]);
  return <canvas ref={ref} />;
}

function Transporte(p: {
  f: number; fps: number; duracion: number; sonando: boolean; vacio: boolean; master: number; hayAudio: boolean; alternar: () => void;
  irA: (f: number) => void; escribiendo: boolean; setEscribiendo: (v: boolean) => void; grabar?: () => void;
}) {
  const fin = Math.max(0, p.duracion - 1);
  usePref();   // repinta el tiempo al cambiar su formato en Preferencias
  const db = `${p.master >= 0 ? '+' : '−'}${Math.abs(p.master).toFixed(1).replace('.', ',')} dB`;
  return (
    <div className="transporte">
      <div className="tr-izq">
        {p.escribiendo ? (
          <input className="tc-campo num" autoFocus defaultValue={tc(p.f, p.fps)} aria-label="Ir a un tiempo" onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') p.setEscribiendo(false);
              if (e.key === 'Enter') { const k = leerTiempo((e.target as HTMLInputElement).value, p.fps, p.f); if (k !== null) p.irA(k); p.setEscribiendo(false); }
            }}
            onBlur={() => p.setEscribiendo(false)} />
        ) : (
          <button className="tc num" data-prueba="tiempo" onClick={() => p.setEscribiendo(true)}
            data-tip="Pulsa y escribe un tiempo. 1015 va a 10 s y 15 fotogramas, +30 avanza 30 fotogramas">{reloj(p.f, p.fps)}</button>
        )}
      </div>
      <div className="tr-centro">
        <button className="btn peq" aria-label="Ir al principio" data-tip="Ir al principio" data-atajo={atajo('principio')} onClick={() => p.irA(0)} disabled={p.vacio}>{Ic.anterior(15)}</button>
        <button className="btn peq" aria-label="Fotograma anterior" data-tip="Fotograma anterior" data-atajo={atajo('fotogramaAnt')} onClick={() => p.irA(p.f - 1)} disabled={p.vacio}>{Ic.chevronIzquierda(16)}</button>
        <button className="play" aria-label={p.sonando ? 'Parar' : 'Reproducir'} data-tip={p.sonando ? 'Parar' : 'Reproducir'} data-atajo={atajo('reproducir')}
          data-prueba="reproducir" onClick={() => p.alternar()} disabled={p.vacio}>{p.sonando ? Ic.pausa(14) : Ic.play(14)}</button>
        <button className="btn peq" aria-label="Fotograma siguiente" data-tip="Fotograma siguiente" data-atajo={atajo('fotogramaSig')} onClick={() => p.irA(p.f + 1)} disabled={p.vacio}>{Ic.chevronDerecha(16)}</button>
        <button className="btn peq" aria-label="Ir al final" data-tip="Ir al final" data-atajo={atajo('final')} onClick={() => p.irA(fin)} disabled={p.vacio}>{Ic.siguiente(15)}</button>
        {p.grabar && <button className="btn peq grabar-btn" aria-label="Grabar voz" data-tip="Grabar voz desde el cabezal" data-prueba="grabar-voz" onClick={p.grabar} disabled={p.vacio}><span className="punto" /></button>}
      </div>
      <div className="tr-der">
        {p.hayAudio && (
          <ChipSonoridad db={db} />
        )}
        <span className="tr-dur num" data-tip="Duración de la secuencia">{reloj(p.vacio ? 0 : p.duracion, p.fps)}</span>
      </div>
    </div>
  );
}

/** La sonoridad en el transporte: a la vista sin jerga, los números en la etiqueta. Abre la mezcla */
function ChipSonoridad({ db }: { db: string }) {
  const m = useMedidaMaster();
  const hay = m && isFinite(m.lufs);
  return (
    <button className="chip-lufs" data-prueba="chip-sonoridad" onClick={abrirMezclador}
      data-tip={`Volumen final igualado para redes: todo el vídeo queda a ${hay ? coma1(m!.lufs) : '−14'} LUFS con ${db} de ajuste y un limitador de pico real. Pico ${hay ? coma1(m!.pico) : '—'} dBTP, techo −1,5. Suena igual al exportar. Pulsa para abrir la mezcla`}>Volumen igualado</button>
  );
}
