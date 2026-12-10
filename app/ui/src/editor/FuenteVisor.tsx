// Lua · visor de fuente (Medios). Doble clic en un medio lo abre aquí sin tocar la secuencia. Se
// marca entrada y salida con I y O y solo ese tramo va a la línea de tiempo: añadir (en el corte más cercano), insertar
// (empuja lo de detrás, tecla ,) o sobrescribir (tapa, tecla .). También se guarda como tramo con nombre. Pinta con su
// propio Reproductor y la misma pintar() de siempre: el medio es una secuencia de un solo clip.
import { colorTema } from '../ui/tema';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { urlMedia } from '../api';
import { Reproductor } from '../motor/reproductor';
import type { Secuencia } from '../motor/tipos';
import type { Proyecto, RecursoP } from '../proyecto/modelo';
import type { Modo } from '../proyecto/medios';
import { fotogramasFuente } from '../proyecto/ops';
import { Ic } from './iconos';
import { tc } from './Visor';
import { tramo as tramoT } from '../ui/formatoTiempo';

/** Lo que está abierto en el visor de fuente. Entrada y salida en segundos del medio */
export interface Fuente { rid: string; en?: number; sal?: number; t?: number; n?: number }

// el último panel donde se pulsó con el ratón decide quién se queda las teclas (como en Premiere, el panel con el foco)
let zona: 'fuente' | 'otro' = 'otro';
if (typeof window !== 'undefined') window.addEventListener('pointerdown', (e) => {
  const t = e.target as HTMLElement;
  zona = t.closest?.('.visor.fuente, .biblio') ? 'fuente' : t.closest?.('.lt, .inspector, .cabecera, .visor') ? 'otro' : zona;
}, true);
export const tecladoEnFuente = (si: boolean) => { zona = si ? 'fuente' : 'otro'; };

/** El medio como una secuencia del motor: un clip que dura todo el medio, con su sonido */
export function secuenciaFuente(r: RecursoP, rid: string, fps: number): Secuencia {
  const N = fotogramasFuente(r, fps);
  const vid = r.tipo === 'video';
  return {
    ancho: vid ? r.medidas.ancho : 1920, alto: vid ? r.medidas.alto : 1080, fps, duracion_f: N,
    video: vid ? [{ id: 'fuente', recurso: rid, en: 0, dur: N, desde: 0, z: 1, fuenteMax: Math.max(0, r.medidas.duracion - 1 / fps) }] : [],
    imagenes: [], textos: [],
    audio: r.medidas.tiene_audio ? [{ id: 'fuente-a', recurso: rid, en: 0, dur: N, desde: 0, volumen_db: 0, fundidos: [0, 0] }] : [],
    master_db: 0,
  };
}

// un tramo preciso con el formato común de la app (HOJA 0.8)
const seg = (s: number) => tramoT(Math.round(s * 1000), 1000);

export function FuenteVisor(p: {
  P: Proyecto; fuente: Fuente; fps: number; conmutador: ReactNode; visible: boolean;
  marcar: (en: number | undefined, sal: number | undefined) => void;
  llevar: (modo: Modo, rid: string, en: number, sal: number) => void;
  guardarTramo: (rid: string, en: number, sal: number) => void;
  cerrar: () => void;
}) {
  const { fuente, fps } = p;
  const r = p.P.recursos[fuente.rid];
  const lienzo = useRef<HTMLCanvasElement>(null);
  const rep = useRef<Reproductor | null>(null);
  const [f, setF] = useState(0);
  const [sonando, setSonando] = useState(false);
  const [onda, setOnda] = useState<Float32Array | null>(null);
  const N = r ? fotogramasFuente(r, fps) : 1;
  const dur = r?.medidas.duracion ?? 0;
  const en = fuente.en, sal = fuente.sal;

  // un reproductor por medio abierto, con el lado corto de 540 como la vista previa
  useEffect(() => {
    if (!r || !lienzo.current) return;
    const sec = secuenciaFuente(r, fuente.rid, fps);
    const k = 540 / Math.min(sec.ancho, sec.alto), par = (x: number) => Math.round((x * k) / 2) * 2;
    const R = new Reproductor(lienzo.current, sec, par(sec.ancho), par(sec.alto), (rid) => urlMedia(rid, 'proxy'),
      (rid) => (p.P.recursos[rid]?.medidas.tiene_audio ? urlMedia(rid, 'audio') : null));
    R.onFotograma = (x) => setF(x);
    rep.current = R;
    setOnda(null); setSonando(false);
    const t0 = fuente.t ?? fuente.en ?? 0;
    void R.actualizar(sec).then(() => R.irA(Math.round(t0 * fps))).then(() => {
      // la onda para la tira, del mismo búfer que suena: el máximo de cada columna
      const b = R.buffers.get(fuente.rid); if (!b) return;
      const n = 600, d = b.getChannelData(0), paso = Math.max(1, Math.floor(d.length / n)), o = new Float32Array(n);
      for (let i = 0; i < n; i++) { let m = 0; for (let j = i * paso, fin = Math.min(d.length, j + paso); j < fin; j += 8) m = Math.max(m, Math.abs(d[j])); o[i] = m; }
      setOnda(o);
    }).catch(() => { /* un medio que no se lee: el visor se queda en negro y el resto sigue */ });
    return () => { R.cerrar(); if (rep.current === R) rep.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fuente.rid, fps]);
  // abrir otra vez el mismo medio en otro punto (buscar por lo que se dice) mueve el cabezal
  useEffect(() => { if (fuente.t !== undefined) void rep.current?.irA(Math.round(fuente.t * fps)); }, [fuente.n, fuente.t, fps]);
  // al ocultarlo se para
  useEffect(() => { if (!p.visible && rep.current?.reproduciendo) { rep.current.parar(); setSonando(false); } }, [p.visible]);

  const irA = useCallback((k: number) => { void rep.current?.irA(Math.max(0, Math.min(N - 1, Math.round(k)))); }, [N]);
  const aqui = () => rep.current?.destino ?? rep.current?.f ?? f;
  const alternar = useCallback(async () => {
    const R = rep.current; if (!R) return;
    if (R.reproduciendo) { R.parar(); setSonando(false); return; }
    if (R.f >= N - 2) await R.irA(0);
    try { await R.reproducir(); setSonando(true); } catch { setSonando(false); }
    const mira = () => { if (!R.reproduciendo) setSonando(false); else requestAnimationFrame(mira); };
    requestAnimationFrame(mira);
  }, [N]);
  // el tramo que va: de la entrada a la salida, o lo que falte hasta el principio o el final
  const tramo = () => {
    const a = en ?? 0, b = sal ?? dur;
    return b > a ? [a, b] : [0, dur];
  };
  const marcarEntrada = () => { const t = aqui() / fps; p.marcar(t, sal !== undefined && sal <= t ? undefined : sal); };
  const marcarSalida = () => { const t = (aqui() + 1) / fps; p.marcar(en !== undefined && en >= t ? undefined : en, Math.min(dur, t)); };
  const llevar = (m: Modo) => { const [a, b] = tramo(); rep.current?.parar(); setSonando(false); p.llevar(m, fuente.rid, a, b); };

  // teclas del visor de fuente, antes que las del editor (que mira defaultPrevented)
  useEffect(() => {
    if (!p.visible) return;
    const k = (e: KeyboardEvent) => {
      if (!(e.target instanceof Element)) return;
      const t = e.target as HTMLElement;
      if (zona !== 'fuente' || e.defaultPrevented || t.closest('input, textarea, select, [contenteditable], [role=dialog], .menu')) return;
      if (e.ctrlKey || e.metaKey) return;
      const c = e.key, x = aqui();
      if (c === ' ' || c === 'k' || c === 'K') { if (c !== ' ' && !rep.current?.reproduciendo) return; void alternar(); }
      else if (c === 'l' || c === 'L') { if (!rep.current?.reproduciendo) void alternar(); }
      else if (c === 'j' || c === 'J') { rep.current?.parar(); setSonando(false); irA(x - Math.round(fps)); }
      else if (c === 'i' || c === 'I') { if (e.altKey) return; marcarEntrada(); }
      else if (c === 'o' || c === 'O') { if (e.altKey) return; marcarSalida(); }
      else if (c === 'x' && e.altKey) p.marcar(undefined, undefined);
      else if (c === 'ArrowLeft') irA(x - (e.shiftKey ? 10 : 1));
      else if (c === 'ArrowRight') irA(x + (e.shiftKey ? 10 : 1));
      else if (c === 'Home') irA(0);
      else if (c === 'End') irA(N - 1);
      else if (c === ',') llevar('insertar');
      else if (c === '.') llevar('sobrescribir');
      else return;
      e.preventDefault(); e.stopPropagation();
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  });

  // tamaño del vídeo encajado en el visor (como Encajar en el de la secuencia)
  const area = useRef<HTMLDivElement>(null);
  const [caja, setCaja] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = area.current; if (!el) return;
    const ro = new ResizeObserver(() => setCaja({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const ar = r && r.tipo === 'video' ? r.medidas.ancho / r.medidas.alto : 16 / 9;
  let h = Math.max(0, caja.h - 24), w = h * ar;
  if (w > caja.w - 24) { w = Math.max(0, caja.w - 24); h = w / ar; }

  if (!r) return null;
  const [ta, tb] = tramo();
  return (
    <section className="visor fuente" aria-label="Visor de fuente" data-prueba="visor-fuente" style={p.visible ? undefined : { visibility: 'hidden' }}>
      <div className="visor-barra">
        {p.conmutador}
        <span className="vf-nombre" data-tip={`${r.nombre}. ${r.tipo === 'video' ? `${r.medidas.ancho}×${r.medidas.alto}, ` : ''}${seg(dur)}`}>{r.nombre}</span>
        <div className="vb-der">
          <button className="btn bajo" data-prueba="guardar-tramo" data-tip="Guarda de la entrada a la salida como un medio con nombre"
            onClick={() => p.guardarTramo(fuente.rid, ta, tb)}>{Ic.bandera(14)} Guardar tramo</button>
          <span className="vb-sep" />
          <button className="btn peq" aria-label="Cerrar el medio" data-tip="Cerrar y volver a la secuencia" data-prueba="cerrar-fuente" onClick={p.cerrar}>{Ic.cerrar(13)}</button>
        </div>
      </div>
      <div className="visor-cuerpo">
        <div className="lienzo" ref={area}>
          <div className="marco" style={{ width: w, height: h }} draggable={false}>
            <canvas ref={lienzo} data-prueba="lienzo-fuente" />
            {r.tipo === 'audio' && <OndaGrande onda={onda} pos={f / N} />}
          </div>
        </div>
      </div>
      <Tira N={N} f={f} fps={fps} en={en} sal={sal} onda={onda} irA={irA} dur={dur} />
      <div className="transporte">
        <div className="tr-izq"><span className="tc num" data-prueba="tc-fuente" data-tip="Tiempo en el medio">{tc(f, fps)}</span></div>
        <div className="tr-centro">
          <button className={`btn peq ${en !== undefined ? 'activo' : ''}`} aria-label="Marcar la entrada" data-tip="Marcar la entrada" data-atajo="I" data-prueba="fuente-entrada" onClick={marcarEntrada}>{Ic.entrada(15)}</button>
          <button className="btn peq" aria-label="Fotograma anterior" data-tip="Fotograma anterior" data-atajo="←" onClick={() => irA(aqui() - 1)}>{Ic.chevronIzquierda(16)}</button>
          <button className="play" aria-label={sonando ? 'Parar' : 'Reproducir'} data-tip={sonando ? 'Parar' : 'Reproducir el medio'} data-atajo="Espacio" data-prueba="fuente-play" onClick={() => void alternar()}>{sonando ? Ic.pausa(14) : Ic.play(14)}</button>
          <button className="btn peq" aria-label="Fotograma siguiente" data-tip="Fotograma siguiente" data-atajo="→" onClick={() => irA(aqui() + 1)}>{Ic.chevronDerecha(16)}</button>
          <button className={`btn peq ${sal !== undefined ? 'activo' : ''}`} aria-label="Marcar la salida" data-tip="Marcar la salida" data-atajo="O" data-prueba="fuente-salida" onClick={marcarSalida}>{Ic.salida(15)}</button>
        </div>
        <div className="tr-der vf-llevar">
          <button className="btn peq" aria-label="Añadir el tramo en el cabezal" data-tip="Añadir el tramo en el corte más cercano al cabezal" data-prueba="fuente-poner" onClick={() => llevar('poner')}>{Ic.mas(15)}</button>
          <button className="btn bajo" data-tip="Insertar en el cabezal y empujar lo de detrás" data-atajo="," data-prueba="fuente-insertar" onClick={() => llevar('insertar')}>Insertar</button>
          <button className="btn bajo" data-tip="Sobrescribir desde el cabezal, tapando lo que haya" data-atajo="." data-prueba="fuente-sobrescribir" onClick={() => llevar('sobrescribir')}>Sobrescribir</button>
        </div>
      </div>
    </section>
  );
}

/** La tira bajo el vídeo: todo el medio, su onda, el tramo marcado y el cabezal. Se pulsa o se arrastra para moverse */
function Tira(p: { N: number; f: number; fps: number; en?: number; sal?: number; dur: number; onda: Float32Array | null; irA: (k: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const c = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = c.current, el = ref.current; if (!cv || !el) return;
    const dpr = window.devicePixelRatio || 1, W = Math.max(1, el.clientWidth), H = 22;
    cv.width = W * dpr; cv.height = H * dpr;
    const x = cv.getContext('2d')!; x.scale(dpr, dpr); x.clearRect(0, 0, W, H);
    if (!p.onda) return;
    x.fillStyle = colorTema('--onda-fuente');
    const n = p.onda.length;
    for (let i = 0; i < W; i++) { const v = p.onda[Math.floor((i / W) * n)] ?? 0, hh = Math.max(1, Math.min(1, v * 1.6) * (H - 4)); x.fillRect(i, (H - hh) / 2, 1, hh); }
  }, [p.onda]);
  const mover = (e: React.PointerEvent) => {
    const el = ref.current; if (!el) return;
    const ir = (cx: number) => { const b = el.getBoundingClientRect(); p.irA(((cx - b.left) / b.width) * p.N); };
    ir(e.clientX);
    const m = (ev: PointerEvent) => ir(ev.clientX);
    const u = () => { window.removeEventListener('pointermove', m); window.removeEventListener('pointerup', u); };
    window.addEventListener('pointermove', m); window.addEventListener('pointerup', u);
  };
  const pc = (s: number) => `${Math.max(0, Math.min(100, (s / Math.max(1e-6, p.dur)) * 100))}%`;
  const a = p.en ?? 0, b = p.sal ?? p.dur, marcado = p.en !== undefined || p.sal !== undefined;
  return (
    <div className="vf-tira" data-prueba="fuente-tira">
      <div className="vf-pista" ref={ref} onPointerDown={mover}>
        <canvas ref={c} />
        {marcado && <div className="vf-tramo" style={{ left: pc(a), width: `calc(${pc(b)} - ${pc(a)})` }} />}
        {p.en !== undefined && <div className="vf-marca en" style={{ left: pc(p.en) }} />}
        {p.sal !== undefined && <div className="vf-marca sal" style={{ left: pc(p.sal) }} />}
        <div className="vf-cabezal" style={{ left: `${(p.f / Math.max(1, p.N)) * 100}%` }} />
      </div>
      <span className="vf-dato num" data-tip={marcado ? 'Duración del tramo marcado' : 'Sin marcar, va el medio entero'}>{marcado ? `Tramo ${seg(b - a)}` : 'Entero'}</span>
    </div>
  );
}

/** Para un audio, la onda grande en el visor con el cabezal encima */
function OndaGrande({ onda, pos }: { onda: Float32Array | null; pos: number }) {
  const c = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = c.current; if (!cv || !onda) return;
    const W = 960, H = 540; cv.width = W; cv.height = H;
    const x = cv.getContext('2d')!; x.clearRect(0, 0, W, H); x.fillStyle = colorTema('--onda-audio');
    for (let i = 0; i < W; i++) { const v = onda[Math.floor((i / W) * onda.length)] ?? 0, hh = Math.max(2, Math.min(1, v * 1.6) * H * 0.7); x.fillRect(i, (H - hh) / 2, 1, hh); }
  }, [onda]);
  return (
    <div className="vf-onda">
      <canvas ref={c} />
      <div className="vf-cabezal" style={{ left: `${pos * 100}%` }} />
    </div>
  );
}
