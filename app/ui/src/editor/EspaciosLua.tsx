// Lua · las vistas Color y Sonido (color y sonido). Son otra manera de mirar el mismo proyecto, en la misma
// ventana: Color pone los monitores a la izquierda, el visor en medio, el color del plano a la derecha y los planos de
// la pista principal abajo; Sonido pone el visor pequeño, la mezcla, la sonoridad del máster y las pistas de audio.
// Se cambia desde las vistas de la cabecera. Lo de montar no se pierde: la línea de tiempo sigue montada, escondida
import { useEffect, useMemo, useRef, useState } from 'react';
import { Monitores } from './Monitores';
import { Ic } from './iconos';
import { urlMedia } from '../api';
import { duracionF as reloj } from '../ui/formatoTiempo';   // los tiempos cortos (1:17)
import { colorCopiado, copiarColor } from './ColorLut';
import { ponerCorreccion } from '../proyecto/color_ops';
import { fpsDe, type Proyecto, type SecuenciaP } from '../proyecto/modelo';
import type { Reproductor } from '../motor/reproductor';
import { OBJETIVO_LUFS } from '../motor/sonoridad';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;
export type Espacio = 'montar' | 'color' | 'sonido';

/** Color, a la izquierda: dos monitores, cada uno con su tipo guardado (de serie, forma de onda y vectorscopio) */
export function ColumnaMonitores({ leer, activo }: { leer: () => HTMLCanvasElement | null; activo: boolean }) {
  return (
    <aside className="lua-monitores" aria-label="Monitores" data-prueba="espacio-monitores">
      <Monitores leer={leer} activo={activo} clave="lua.monitor.1" inicial="onda" />
      <Monitores leer={leer} activo={activo} clave="lua.monitor.2" inicial="vector" />
    </aside>
  );
}

/** Color: el tamaño de las tres zonas (monitores, inspector y planos). Se arrastra por los bordes y se recuerda en este equipo */
export type TamColor = { mon?: number; ins?: number; pla?: number };
const CLAVE_TAM_COLOR = 'montaxe.color.tam';
export function leerTamColor(): TamColor {
  try { const v = JSON.parse(localStorage.getItem(CLAVE_TAM_COLOR) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function guardarTamColor(t: TamColor) { try { localStorage.setItem(CLAVE_TAM_COLOR, JSON.stringify(t)); } catch { /* sin almacenamiento */ } }
export function estiloColor(t: TamColor): Record<string, string> {
  const e: Record<string, string> = {};
  if (t.mon) e['--c-mon'] = `${t.mon}px`;
  if (t.ins) e['--c-ins'] = `${t.ins}px`;
  if (t.pla) e['--c-planos'] = `${t.pla}px`;
  return e;
}
const VAR_COLOR = { mon: '--c-mon', ins: '--c-ins', pla: '--c-planos' } as const;

function AsaColor({ k, nombre, tam, poner }: { k: 'mon' | 'ins' | 'pla'; nombre: string; tam: TamColor; poner: (t: TamColor) => void }) {
  const [arr, setArr] = useState(false);
  const ini = useRef<{ p: number; v: number } | null>(null);
  const horizontal = k !== 'pla';
  // el tamaño de ahora, medido en pantalla, y los topes para que ninguna zona se coma a las otras
  const medida = (el: HTMLElement) => {
    const ed = el.closest('.editor') as HTMLElement | null;
    const q = ed?.querySelector(k === 'mon' ? '.lua-monitores' : k === 'ins' ? '.inspector' : '.lua-planos') as HTMLElement | null;
    const r = q?.getBoundingClientRect();
    return { ed, v: r ? Math.round(horizontal ? r.width : r.height) : 0 };
  };
  const limitar = (v: number) => {
    const [mn, mx] = k === 'mon' ? [170, Math.min(460, window.innerWidth * 0.3)] : k === 'ins' ? [300, Math.min(720, window.innerWidth * 0.46)] : [96, Math.min(340, window.innerHeight * 0.4)];
    return Math.round(Math.max(mn, Math.min(mx, v)));
  };
  const aplicar = (ed: HTMLElement | null, v: number) => { ed?.style.setProperty(VAR_COLOR[k], `${v}px`); };
  const cerrar = (ed: HTMLElement | null, v: number) => { const t = { ...tam, [k]: v }; guardarTamColor(t); poner(t); aplicar(ed, v); };
  const signo = k === 'ins' || k === 'pla' ? -1 : 1;   // el inspector y los planos crecen al tirar hacia fuera de su lado
  return (
    <div className={`col-asa ${k}${arr ? ' arrastrando' : ''}`} role="separator" tabIndex={0} aria-orientation={horizontal ? 'vertical' : 'horizontal'}
      aria-label={nombre} data-tip={`${nombre}. Arrastra, o usa las flechas. Doble clic para volver al tamaño de origen`} data-prueba={`asa-color-${k}`}
      onPointerDown={(e) => { const m = medida(e.currentTarget); ini.current = { p: horizontal ? e.clientX : e.clientY, v: m.v }; e.currentTarget.setPointerCapture(e.pointerId); setArr(true); e.preventDefault(); }}
      onPointerMove={(e) => {
        if (!ini.current) return;
        const { ed } = medida(e.currentTarget);
        aplicar(ed, limitar(ini.current.v + signo * ((horizontal ? e.clientX : e.clientY) - ini.current.p)));
      }}
      onPointerUp={(e) => {
        if (!ini.current) return;
        const { ed, v } = medida(e.currentTarget); ini.current = null; setArr(false);
        e.currentTarget.releasePointerCapture(e.pointerId); cerrar(ed, limitar(v));
      }}
      onKeyDown={(e) => {
        const d = horizontal ? (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0) : (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0);
        if (!d) return;
        e.preventDefault(); const { ed, v } = medida(e.currentTarget); cerrar(ed, limitar(v + signo * d * 16));
      }}
      onDoubleClick={(e) => {
        const ed = (e.currentTarget.closest('.editor') as HTMLElement | null); ed?.style.removeProperty(VAR_COLOR[k]);
        const t = { ...tam }; delete t[k]; guardarTamColor(t); poner(t);
      }} />
  );
}
export function AsasColor({ tam, poner }: { tam: TamColor; poner: (t: TamColor) => void }) {
  return (
    <>
      <AsaColor k="mon" nombre="Ancho de los monitores" tam={tam} poner={poner} />
      <AsaColor k="ins" nombre="Ancho del inspector" tam={tam} poner={poner} />
      <AsaColor k="pla" nombre="Alto de los planos" tam={tam} poner={poner} />
    </>
  );
}

/** Los planos de la pista principal, en orden. Pulsar uno lo elige y lleva el cabezal a su principio */
export function clipsPrincipal(P: Proyecto) {
  const s = P.secuencias[0];
  const pp = s.pistas.find((p) => p.principal) ?? s.pistas.find((p) => p.tipo === 'video');
  return pp ? s.clips.filter((c) => c.pista === pp.id && c.recurso).sort((a, b) => a.en - b.en) : [];
}

export function Planos({ P, sel, setSel, irA, hacer, avisar }: {
  P: Proyecto; sel: string[]; setSel: (ids: string[]) => void; irA: (f: number) => void; hacer: Hacer; avisar: (t: string) => void;
}) {
  const s = P.secuencias[0], fps = fpsDe(s);
  const planos = clipsPrincipal(P);
  const elegido = planos.find((c) => sel.includes(c.id));
  const [, refrescar] = useState(0);
  return (
    <section className="lua-planos" aria-label="Planos" data-prueba="espacio-planos">
      <div className="planos-cab">
        <b>Planos</b><span className="etq num">{planos.length}</span>
        <span className="planos-pista etq">Pista principal</span>
        <span className="planos-der">
          <button className="btn contorno" disabled={!elegido} data-prueba="planos-copiar"
            onClick={() => { if (!elegido) return; copiarColor(elegido.correccion); refrescar((k) => k + 1); avisar('Color copiado. Elige otro plano y pégalo'); }}>{Ic.copiar(14)} Copiar el color</button>
          <button className="btn contorno" disabled={!elegido || !colorCopiado()} data-prueba="planos-pegar"
            onClick={() => { const x = colorCopiado(); if (!elegido || !x) return; hacer('Pegar el color', (sq) => { ponerCorreccion(sq, [elegido.id], x); }); }}>{Ic.pegar(14)} Pegar el color</button>
        </span>
      </div>
      <div className="planos-tira">
        {planos.map((c) => (
          <button key={c.id} className={`plano${sel.includes(c.id) ? ' sel' : ''}`} data-prueba={`plano-${c.id}`}
            onClick={() => { setSel([c.id]); irA(c.en); }}>
            <span className="plano-img" style={{ backgroundImage: `url(${urlMedia(c.recurso!, 'miniatura')})` }} />
            <span className="plano-n cortar">{P.recursos[c.recurso!]?.nombre ?? 'Plano'}</span>
            <span className="plano-t num">{reloj(c.en, fps)}</span>
            {c.correccion && <span className="plano-c" aria-label="Con color" data-tip="Con corrección de color">{Ic.paleta(13)}</span>}
          </button>
        ))}
        {!planos.length && <p className="nota">Aún no hay planos en la pista principal.</p>}
      </div>
    </section>
  );
}

/** Sonido, abajo a la izquierda: la sonoridad corta del máster (ventanas de 3 s) a lo largo del vídeo. Se va llenando
 *  mientras suena, segundo a segundo, porque es la misma medida que da el medidor; lo no oído queda en blanco */
export function GraficaSonoridad({ P, f, duracion, irA, rep, sonando }: { P: Proyecto; f: number; duracion: number; irA: (f: number) => void; rep: Reproductor | null; sonando: boolean }) {
  const s = P.secuencias[0], fps = fpsDe(s), dur = Math.max(1, duracion);
  const seg = Math.max(1, Math.ceil(dur / fps));
  const medidas = useRef<Map<number, number>>(new Map());
  const fRef = useRef(f); fRef.current = f;
  const [, pintar] = useState(0);
  useEffect(() => {
    if (!sonando || !rep) return;
    const t = window.setInterval(() => {
      const m = rep.niveles().master;
      if (!m || !isFinite(m.corta) || m.corta < -60) return;
      const k = Math.floor(fRef.current / fps);
      if (medidas.current.get(k) !== m.corta) { medidas.current.set(k, m.corta); pintar((x) => x + 1); }
    }, 250);
    return () => window.clearInterval(t);
  }, [sonando, rep, fps]);
  const barras = useMemo(() => Math.min(seg, 96), [seg]);
  const MIN = -32, MAX = -4, y = (db: number) => Math.max(0, Math.min(1, (db - MIN) / (MAX - MIN)));
  const vals = Array.from({ length: barras }, (_, i) => {
    const a = Math.floor(i * seg / barras), b = Math.max(a + 1, Math.floor((i + 1) * seg / barras));
    let t = -Infinity; for (let k = a; k < b; k++) { const v = medidas.current.get(k); if (v !== undefined && v > t) t = v; }
    return t;
  });
  const hay = vals.some((v) => isFinite(v));
  return (
    <section className="lua-sonoridad" aria-label="Sonoridad del máster" data-prueba="espacio-sonoridad">
      <div className="son-cab"><b>Sonoridad del máster</b><span className="etq" data-tip="Sonoridad corta: cuánto suena cada ventana de 3 segundos">Cada 3 s</span></div>
      <div className="son-graf" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); irA(Math.round((e.clientX - r.left) / r.width * dur)); }}>
        <i className="son-objetivo" style={{ bottom: `${y(OBJETIVO_LUFS) * 100}%` }}><span className="num">{OBJETIVO_LUFS}</span></i>
        {vals.map((v, i) => <i key={i} className="son-barra" style={{ left: `${(i + .1) / barras * 100}%`, width: `${.8 / barras * 100}%`, height: isFinite(v) ? `${y(v) * 100}%` : 0 }} />)}
        <i className="son-cabezal" style={{ left: `clamp(1px, ${f / dur * 100}%, calc(100% - 1px))` }} />
        {!hay && <span className="son-vacio etq">Reproduce el vídeo y aquí queda cómo suena cada tramo</span>}
      </div>
      <div className="son-eje etq num"><span>0:00</span><span>{reloj(Math.round(dur / 2), fps)}</span><span>{reloj(dur, fps)}</span></div>
    </section>
  );
}
