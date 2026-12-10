// Lua · la mezcla (Mezclador). Cuatro buses, uno por papel de pista (voz, música, efectos y
// ambiente), cada uno con su volumen, su silencio, su compresor y su medidor, y el máster con su sonoridad. Debajo, las
// pistas de audio: a qué bus va cada una y su compresor. Se abre desde el botón de los medidores o la sonoridad del
// transporte. Es un diálogo, pero se puede reproducir dentro (botón o Espacio) para mezclar oyendo.
import { colorTema } from '../ui/tema';
import { useEffect, useRef, useState } from 'react';
import Dialogo from '../ui/Dialogo';
import Desplegable from '../ui/Desplegable';
import { Ic } from './iconos';
import { DINAMICAS } from '../motor/dinamica';
import type { Reproductor } from '../motor/reproductor';
import { OBJETIVO_LUFS, TECHO_DBTP, TECHO_LIMITADOR } from '../motor/sonoridad';
import { colorPista, type Papel, type Proyecto, type SecuenciaP } from '../proyecto/modelo';
import { coma1, useMedidaMaster } from './Medidores';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;
const EVENTO = 'lua-mezclador';
/** Abre la mezcla desde cualquier parte (medidores, transporte, inspector) sin pasar nada por props */
export const abrirMezclador = () => window.dispatchEvent(new Event(EVENTO));

export const NOMBRE_BUS: Record<Papel, string> = { voz: 'Voz', musica: 'Música', efectos: 'Efectos', ambiente: 'Ambiente' };
const BUSES: Papel[] = ['voz', 'musica', 'efectos', 'ambiente'];
const MIN = -40, MAX = 12;
const aDb = (x: number) => (x > 0 ? 20 * Math.log10(x) : -Infinity);

/** El alto del fader. En el diálogo es fijo (150); en la vista Sonido la tira ocupa todo el alto del panel y el
 *  fader crece con ella, así no queda medio panel vacío debajo del compresor */
function useAltoFader(): [number, React.RefObject<HTMLDivElement>] {
  const ref = useRef<HTMLDivElement>(null);
  const [alto, setAlto] = useState(150);
  useEffect(() => {
    const e = ref.current; if (!e) return;
    const ro = new ResizeObserver(() => { const h = Math.round(e.clientHeight); if (h >= 60) setAlto((v) => (Math.abs(v - h) > 1 ? h : v)); });
    ro.observe(e); return () => ro.disconnect();
  }, []);
  return [alto, ref];
}

/** Un medidor vertical que lee un nivel en cada fotograma: pico de muestra con caída y el pico real como marca */
function Barra({ leer, alto, sonando }: { leer: () => { pk: number; tp: number } | undefined; alto: number; sonando: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0, nivel = -60, marca = -60, tm = 0, t = 0;
    const pintar = (ahora: number) => {
      const c = ref.current; if (!c) return;
      const dpr = window.devicePixelRatio || 1, W = 6, H = alto;
      if (c.width !== W * dpr) { c.width = W * dpr; c.height = H * dpr; }
      const x = c.getContext('2d')!; x.setTransform(dpr, 0, 0, dpr, 0, 0);
      const dt = t ? Math.min(0.1, (ahora - t) / 1000) : 0; t = ahora;
      const n = sonando ? leer() : undefined, v = Math.max(-60, aDb(n?.pk ?? 0)), tp = aDb(n?.tp ?? 0);
      nivel = Math.max(v, nivel - 24 * dt * (sonando ? 1 : 3));
      if (tp >= marca) { marca = Math.max(-60, tp); tm = ahora; } else if (ahora - tm > 1500 || !sonando) marca = Math.max(-60, marca - 24 * dt);
      const y = (d: number) => Math.round((-d / 60) * (H - 1));
      x.clearRect(0, 0, W, H);
      x.fillStyle = colorTema('--med-fondo'); x.fillRect(0, 0, W, H);
      if (nivel > -60) {
        const top = y(nivel);
        x.fillStyle = nivel > TECHO_LIMITADOR ? colorTema('--med-pico') : nivel > -12 ? colorTema('--med-alto') : colorTema('--med-bien'); x.fillRect(0, top, W, H - top);
      }
      if (marca > -59) { x.fillStyle = marca > TECHO_LIMITADOR + 0.1 ? colorTema('--med-pico') : colorTema('--med-marca'); x.fillRect(0, y(marca), W, 1.5); }
      if (sonando || nivel > -60 || marca > -60) raf = requestAnimationFrame(pintar);
    };
    raf = requestAnimationFrame(pintar);
    return () => cancelAnimationFrame(raf);
  }, [leer, alto, sonando]);
  return <canvas ref={ref} className="mz-barra" style={{ width: 6, height: alto }} aria-hidden />;
}

/** Un fader vertical de +12 a −40 dB con la marca de 0. Se arrastra, se pulsa en el carril, flechas (0,5 dB),
 *  Re Pág y Av Pág (3 dB), Inicio lo deja en 0 y el doble clic también */
function Fader({ valor, nombre, prueba, cambiar, alto = 150 }: { valor: number; nombre: string; prueba: string; cambiar: (v: number, unir: boolean) => void; alto?: number }) {
  const ref = useRef<HTMLDivElement>(null), H = alto;
  const y = (d: number) => ((MAX - d) / (MAX - MIN)) * H;
  const lim = (d: number) => Math.round(Math.max(MIN, Math.min(MAX, d)) * 2) / 2;
  const desdeY = (cy: number) => lim(MAX - ((cy - ref.current!.getBoundingClientRect().top) / H) * (MAX - MIN));
  const abajo = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault(); ref.current!.focus();
    // pulsar en el asa la arrastra desde donde está; pulsar en el carril la lleva ahí
    const enAsa = (e.target as HTMLElement).classList.contains('mz-asa'), y0 = e.clientY, v0 = valor;
    if (!enAsa) cambiar(desdeY(e.clientY), true);
    const m = (ev: PointerEvent) => cambiar(enAsa ? lim(v0 - ((ev.clientY - y0) / H) * (MAX - MIN)) : desdeY(ev.clientY), true);
    const u = () => { window.removeEventListener('pointermove', m); window.removeEventListener('pointerup', u); };
    window.addEventListener('pointermove', m); window.addEventListener('pointerup', u);
  };
  return (
    <div ref={ref} className="mz-carril" style={{ height: H }} role="slider" tabIndex={0} aria-label={nombre} aria-valuemin={MIN} aria-valuemax={MAX} aria-valuenow={valor} aria-orientation="vertical"
      aria-valuetext={`${coma1(valor)} dB`} data-prueba={prueba} data-tip="Arrastra para subir o bajar todo lo que va por aquí. Doble clic lo deja en 0"
      onPointerDown={abajo} onDoubleClick={() => cambiar(0, false)}
      onKeyDown={(e) => {
        const d = { ArrowUp: 0.5, ArrowRight: 0.5, ArrowDown: -0.5, ArrowLeft: -0.5, PageUp: 3, PageDown: -3 }[e.key];
        if (d !== undefined) { e.preventDefault(); cambiar(lim(valor + d), true); } else if (e.key === 'Home') { e.preventDefault(); cambiar(0, false); }
      }}>
      <i className="mz-raya" />
      {/* la escala en dB (solo se ve en Sonido): llena el hueco a los lados del fader y dice dónde está cada nivel */}
      {(H >= 260 ? [12, 6, 0, -6, -12, -18, -24, -30, -40] : [12, 0, -12, -24, -40]).map((d) => (
        <span key={d} className="mz-esc" aria-hidden style={{ top: y(d) }}>{d > 0 ? `+${d}` : String(d).replace('-', '−')}</span>))}
      <i className="mz-cero" style={{ top: y(0) }} />
      <i className="mz-lleno" style={{ top: Math.min(y(valor), y(0)), height: Math.abs(y(valor) - y(0)) }} />
      <b className="mz-asa" style={{ top: y(valor) }} />
    </div>
  );
}

function Tira({ b, s, hacer, rep, sonando, pistas }: { b: Papel; s: SecuenciaP; hacer: Hacer; rep: Reproductor | null; sonando: boolean; pistas: number }) {
  const m = s.mezcla?.buses?.[b] ?? {}, v = m.db ?? 0, nombre = NOMBRE_BUS[b];
  const cambiar = (f: (x: { db?: number; silencio?: boolean; dinamica?: string }) => void, etiqueta: string, unir?: string) => hacer(etiqueta, (sq) => {
    sq.mezcla.buses ??= {};
    const x = { ...(sq.mezcla.buses[b] ?? {}) };
    f(x);
    if (!x.db) delete x.db; if (!x.silencio) delete x.silencio; if (!x.dinamica) delete x.dinamica;
    if (Object.keys(x).length) sq.mezcla.buses[b] = x; else delete sq.mezcla.buses[b];
    if (!Object.keys(sq.mezcla.buses).length) delete sq.mezcla.buses;
  }, unir);
  const leer = () => rep?.tomas.niveles.get(b);
  const [alto, refFader] = useAltoFader();
  return (
    <div className={`mz-tira ${m.silencio ? 'callada' : ''} ${pistas ? '' : 'vacia'}`} data-prueba={`bus-${b}`}>
      <div className="mz-cab"><b>{nombre}</b><span className="etq">{pistas ? `${pistas} ${pistas === 1 ? 'pista' : 'pistas'}` : 'Sin pistas'}</span></div>
      <div className="mz-fader" ref={refFader}>
        <Barra leer={leer} alto={alto} sonando={sonando} />
        <Fader valor={v} alto={alto} nombre={`Volumen de ${nombre.toLowerCase()}`} prueba={`bus-${b}-db`}
          cambiar={(x, unir) => cambiar((y) => { y.db = x; }, `Volumen de ${nombre.toLowerCase()}`, unir ? `bus-${b}-db` : undefined)} />
      </div>
      <span className="mz-valor num">{coma1(v)} dB</span>
      <button className={`btn peq mz-mudo ${m.silencio ? 'activo' : ''}`} aria-pressed={!!m.silencio} aria-label={`Silenciar ${nombre.toLowerCase()}`} data-prueba={`bus-${b}-silencio`}
        data-tip={m.silencio ? `Hacer sonar ${nombre.toLowerCase()}` : `Silenciar ${nombre.toLowerCase()}. Tampoco sale al exportar`}
        onClick={() => cambiar((y) => { y.silencio = !y.silencio; }, m.silencio ? `Hacer sonar ${nombre.toLowerCase()}` : `Silenciar ${nombre.toLowerCase()}`)}>
        {m.silencio ? Ic.mudo(15) : Ic.sonido(15)}</button>
      <span className="etq mz-etq">Compresor</span>
      <Desplegable className="campo peq mz-din" aria-label={`Compresor de ${nombre.toLowerCase()}`} data-prueba={`bus-${b}-compresor`} value={m.dinamica ?? ''}
        data-tip={DINAMICAS.find((d) => d.id === m.dinamica)?.tip ?? 'Sin compresor'}
        onChange={(e) => { const x = e.target.value; cambiar((y) => { y.dinamica = x || undefined; }, `Compresor de ${nombre.toLowerCase()}`); }}>
        <option value="">Ninguno</option>
        {DINAMICAS.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
      </Desplegable>
    </div>
  );
}

function Master({ rep, sonando }: { rep: Reproductor | null; sonando: boolean }) {
  const medida = useMedidaMaster();
  const [corta, setCorta] = useState<number | null>(null);
  useEffect(() => {
    if (!sonando) { setCorta(null); return; }
    const t = window.setInterval(() => { const n = rep?.tomas.niveles.get('master'); setCorta(n && isFinite(n.corta) ? n.corta : null); }, 250);
    return () => clearInterval(t);
  }, [rep, sonando]);
  const leer = () => rep?.tomas.niveles.get('master');
  const [alto, refFader] = useAltoFader();
  const hay = medida && isFinite(medida.lufs);
  return (
    <div className="mz-tira mz-master" data-prueba="bus-master">
      <div className="mz-cab"><b>Máster</b><span className="etq">Lo que se exporta</span></div>
      <div className="mz-fader" ref={refFader}>
        <Barra leer={leer} alto={alto} sonando={sonando} />
        <div className="mz-datos">
          <div data-tip="Sonoridad de los últimos 3 s mientras suena (corta, en LUFS)"><span>Ahora</span><b className="num">{corta === null ? '—' : coma1(corta)}</b></div>
          <div data-tip={`Sonoridad integrada de todo el vídeo, en LUFS. Se lleva sola a ${coma1(OBJETIVO_LUFS)}, la de Instagram y TikTok`}><span>Todo el vídeo</span><b className="num">{hay ? coma1(medida!.lufs) : '—'}</b></div>
          <div data-tip={`Pico real más alto de todo el vídeo, en dBTP, antes de comprimir en AAC. El MP4 no pasa de ${coma1(TECHO_DBTP)}`}><span>Pico</span><b className="num">{hay ? coma1(medida!.pico) : '—'}</b></div>
          <div data-tip="Ganancia que se pone sola al máster para llegar a la sonoridad. Se vuelve a medir con cada cambio, solo en los tramos que cambian"><span>Ajuste solo</span><b className="num">{hay ? `${coma1(medida!.ganancia)} dB` : '—'}</b></div>
        </div>
      </div>
      <span className="mz-valor num" data-tip={`Techo del máster: ${coma1(TECHO_DBTP)} dBTP de pico real en el archivo`}>Techo {coma1(TECHO_DBTP)} dBTP</span>
    </div>
  );
}

export function Mezclador({ P, hacer, rep, sonando, alternar }: { P: Proyecto; hacer: Hacer; rep: Reproductor | null; sonando: boolean; alternar: () => void }) {
  const [abierto, setAbierto] = useState(false);
  useEffect(() => { const f = () => setAbierto(true); window.addEventListener(EVENTO, f); return () => window.removeEventListener(EVENTO, f); }, []);
  if (!abierto) return null;
  const s = P.secuencias[0];
  const audio = s.pistas.filter((p) => p.tipo === 'audio');
  const tocado = !!s.mezcla?.buses || audio.some((p) => p.dinamica);
  return (
    <Dialogo titulo="Mezcla" onCerrar={() => setAbierto(false)} ancho={820} prueba="dialogo-mezcla" className="mezcla" sinCerrarFuera
      pie={<>
        <button className="btn izq" data-prueba="mezcla-reproducir" onClick={alternar} data-tip="Reproducir y parar sin cerrar la mezcla" data-atajo="Espacio">
          {sonando ? Ic.pausa(14) : Ic.play(14)} {sonando ? 'Parar' : 'Reproducir'}</button>
        <button className="btn izq" disabled={!tocado} data-prueba="mezcla-restablecer" onClick={() => hacer('Restablecer la mezcla', (sq) => {
          delete sq.mezcla.buses; sq.pistas.forEach((p) => { delete p.dinamica; });
        })}>{Ic.restaurar(14)} Restablecer</button>
        <button className="btn principal alto" onClick={() => setAbierto(false)}>Listo</button>
      </>}>
      <div className="mz" onKeyDown={(e) => {
        // Espacio reproduce también aquí, salvo escribiendo o con una lista abierta
        if (e.key === ' ' && !(e.target as HTMLElement).closest('select, textarea, input:not([type=range]), .desplegable-abierto')) { e.preventDefault(); e.stopPropagation(); alternar(); }
      }}>
        <TirasMezcla P={P} hacer={hacer} rep={rep} sonando={sonando} />
        <PistasMezcla P={P} hacer={hacer} />
      </div>
    </Dialogo>
  );
}

/** Los cuatro buses y el máster. En el diálogo de la mezcla y en la vista Sonido de Lua */
export function TirasMezcla({ P, hacer, rep, sonando }: { P: Proyecto; hacer: Hacer; rep: Reproductor | null; sonando: boolean }) {
  const s = P.secuencias[0];
  const audio = s.pistas.filter((p) => p.tipo === 'audio');
  const cuantas = (b: Papel) => audio.filter((p) => (p.papel ?? 'efectos') === b).length;
  return (
  <div className="mz-tiras">
    {BUSES.map((b) => <Tira key={b} b={b} s={s} hacer={hacer} rep={rep} sonando={sonando} pistas={cuantas(b)} />)}
    <span className="mz-sep" />
    <Master rep={rep} sonando={sonando} />
  </div>
  );
}

/** Las pistas de audio: a qué bus va cada una y su compresor */
export function PistasMezcla({ P, hacer }: { P: Proyecto; hacer: Hacer }) {
  const s = P.secuencias[0];
  const audio = s.pistas.filter((p) => p.tipo === 'audio');
  return (
  <div className="mz-pistas">
    <div className="mz-fila mz-tit"><span>Pista</span><span>Va a</span><span>Compresor de la pista</span></div>
    <div className="mz-lista">
      {audio.map((p) => {
        const [bg, bd] = colorPista(p);
        return (
          <div key={p.id} className="mz-fila" data-prueba={`mz-pista-${p.id}`}>
            <span className="mz-nom"><i style={{ background: bg, boxShadow: `inset 0 0 0 1.5px ${bd}` }} />{p.nombre}{p.silenciada && <span className="etq"> · silenciada</span>}</span>
            <Desplegable className="campo peq" aria-label={`Bus de ${p.nombre}`} data-prueba={`mz-pista-${p.id}-bus`} value={p.papel ?? 'efectos'}
              onChange={(e) => { const v = e.target.value as Papel; hacer(`${p.nombre} va a ${NOMBRE_BUS[v].toLowerCase()}`, (sq) => { const x = sq.pistas.find((y) => y.id === p.id); if (x) x.papel = v; }); }}>
              {BUSES.map((b) => <option key={b} value={b}>{NOMBRE_BUS[b]}</option>)}
            </Desplegable>
            <Desplegable className="campo peq" aria-label={`Compresor de ${p.nombre}`} data-prueba={`mz-pista-${p.id}-compresor`} value={p.dinamica ?? ''}
              data-tip={DINAMICAS.find((d) => d.id === p.dinamica)?.tip ?? 'Sin compresor'}
              onChange={(e) => { const v = e.target.value; hacer(`Compresor de ${p.nombre}`, (sq) => { const x = sq.pistas.find((y) => y.id === p.id); if (x) { if (v) x.dinamica = v; else delete x.dinamica; } }); }}>
              <option value="">Ninguno</option>
              {DINAMICAS.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
            </Desplegable>
          </div>
        );
      })}
      {!audio.length && <p className="nota">Aún no hay pistas de audio.</p>}
    </div>
  </div>
  );
}
