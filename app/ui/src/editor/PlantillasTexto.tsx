// Lua · pestaña Texto de la biblioteca. Un desplegable con lo que se ve (plantillas, formas o estilos de
// el motor de antes) y una rejilla de vistas pequeñas. Cada vista es el fotograma entero de la secuencia, con su forma (vertical u
// horizontal), la imagen de muestra detrás (nunca personas) y la plantilla encima, pintado con la misma pintar() que
// la exportación (editor/efectosVista.ts): así se ve dónde cae y cómo es, sin imitarlo. Al pasar el ratón se anima su
// entrada. Un clic la pone en el cabezal, y también se arrastra a la línea de tiempo.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { EstiloRotulo, Secuencia } from '../motor/tipos';
import { Textos } from '../motor/texto';
import { estiloConAnim } from '../motor/textoAnim';
import { aLaVista, useOcultos } from '../ui/galeria';
import { camposDe, cargarPropias, escucharPropias, listaPropias, plantillasDeSerie, plantillasForma, quitarPropia, renombrarPropia, type Plantilla } from '../proyecto/textoPlantillas';
import { pintarSecuencia } from './efectosVista';
import { dibujarMuestra } from './vistaEfecto';
import Desplegable from '../ui/Desplegable';
import Menu from '../ui/Menu';
import { Ic } from './iconos';
import { textoError } from '../ui/explicar';

const FPS = 30;
const textos = new Textos();

// la muestra desenfocada y oscurecida, como un plano real detrás de un rótulo blanco, para que el rótulo se lea en
// una vista tan pequeña. Una por tamaño
const muestras = new Map<string, HTMLCanvasElement>();
function muestra(w: number, h: number) {
  const k = `${w}x${h}`;
  let c = muestras.get(k);
  if (!c) {
    const m = dibujarMuestra(w, h);
    c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d')!;
    x.filter = `blur(${Math.max(1, w / 90).toFixed(1)}px)`; x.drawImage(m, 0, 0); x.filter = 'none';
    x.fillStyle = 'rgba(12,16,22,0.5)'; x.fillRect(0, 0, w, h);   // color de vídeo: la muestra oscurecida bajo el rótulo
    if (muestras.size > 6) muestras.delete(muestras.keys().next().value!);
    muestras.set(k, c);
  }
  return c;
}

/** La plantilla como una secuencia pequeña de w por h, con la muestra como plano (lo mismo que hace compilar()) */
function secuenciaDe(pl: Plantilla, w: number, h: number, estilos: Map<string, EstiloRotulo>): Secuencia {
  const x = camposDe(pl, FPS), dur = x.dur;
  const E = (x.estilo && estilos.get(x.estilo)) || estilos.values().next().value;
  const comun = { en: 0, dur, z: 2, ...(x.transform ? { transform: x.transform } : {}), ...(x.animTexto ? { anim: x.animTexto } : {}) };
  return {
    ancho: w, alto: h, fps: FPS, duracion_f: dur, audio: [],
    video: [{ id: 'm', recurso: 'muestra', en: 0, dur, desde: 0, z: 0 }],
    textos: x.texto !== undefined && E ? [{ id: 't', texto: x.texto, estilo: estiloConAnim(E, x.animTexto), ...(x.rotulo ? { ajustes: x.rotulo } : {}), ...comun }] : [],
    ...(x.forma ? { formas: [{ id: 'f', forma: x.forma, ...comun }] } : {}),
  };
}

/** El fotograma quieto de la vista: ya entrada del todo */
const quieto = (pl: Plantilla) => Math.min(Math.round(pl.dur * FPS) - 1, Math.round((pl.anim?.entra?.s ?? 0) * FPS) + 2);

function Vista({ pl, estilos, aspecto, vivo }: { pl: Plantilla; estilos: Map<string, EstiloRotulo>; aspecto: number; vivo: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pintarEn = (f: number) => {
    const c = ref.current; if (!c || !c.width || !c.height) return;
    void pintarSecuencia(secuenciaDe(pl, c.width, c.height, estilos), f, { muestra: muestra(c.width, c.height) }, c, undefined, textos);
  };
  useLayoutEffect(() => {
    const c = ref.current!;
    const medir = () => {
      const r = c.getBoundingClientRect(), d = window.devicePixelRatio || 1;
      const w = Math.round(r.width * d), h = Math.round(r.height * d);
      if (w && h && (c.width !== w || c.height !== h)) { c.width = w; c.height = h; }
      pintarEn(quieto(pl));
    };
    medir();
    const ro = new ResizeObserver(medir); ro.observe(c);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pl, estilos]);
  // con el ratón encima, la entrada una y otra vez con una pausa al final
  useEffect(() => {
    if (!vivo) return;
    const entra = Math.round((pl.anim?.entra?.s ?? 0.5) * FPS), ciclo = entra + 24, t0 = performance.now();
    let raf = 0, ultimo = -1;
    const paso = (ahora: number) => {
      const f = Math.floor(((ahora - t0) / 1000) * FPS) % ciclo;
      if (f !== ultimo) { ultimo = f; pintarEn(Math.min(f, Math.round(pl.dur * FPS) - 1)); }
      raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => { cancelAnimationFrame(raf); pintarEn(quieto(pl)); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vivo, pl]);
  return <canvas ref={ref} style={{ aspectRatio: `${aspecto}` }} aria-hidden />;
}

export function PanelTexto(p: {
  cabeza: ReactNode; q: string; estilos: Map<string, EstiloRotulo>; formato: { ancho: number; alto: number };
  arrastrar: (dato: object) => (e: React.DragEvent) => void;
  ponerPlantilla: (id: string) => void; avisar?: (t: string) => void;
  /** la rejilla de estilos de siempre (Biblioteca) */
  estilosVista: ReactNode; nEstilos: number;
}) {
  const [ver, setVer] = useState<'plantillas' | 'formas' | 'estilos'>('plantillas');
  const [encima, setEncima] = useState<Plantilla | null>(null);
  const [propias, setPropias] = useState(listaPropias());
  const [menu, setMenu] = useState<{ pl: Plantilla; x: number; y: number } | null>(null);
  const [renombrando, setRenombrando] = useState<string | null>(null);
  useEffect(() => { const q = escucharPropias(() => setPropias(listaPropias())); void cargarPropias(); return q; }, []);
  const vertical = p.formato.alto > p.formato.ancho, aspecto = p.formato.ancho / p.formato.alto;
  const q = p.q.trim().toLowerCase();
  const filtrar = (l: Plantilla[]) => l.filter((x) => !q || x.nombre.toLowerCase().includes(q) || (x.texto ?? '').toLowerCase().includes(q));
  useOcultos();   // las quitadas de la galería no salen; las propias se borran, no se esconden
  const serie = filtrar(aLaVista(plantillasDeSerie(vertical, p.estilos), (x) => `texto:${x.id}`)), formas = filtrar(aLaVista(plantillasForma(), (x) => `texto:${x.id}`)), mias = filtrar(propias);
  // en vertical caben tres por fila; en horizontal, dos más anchas
  const cols = aspecto < 1 ? 3 : 2;
  const avisar = p.avisar ?? (() => {});

  const celda = (pl: Plantilla) => (
    <div key={pl.id} className="tx-celda" role="button" tabIndex={0} draggable data-prueba={`plantilla-${pl.id.replace(/[:]/g, '-')}`}
      aria-label={`${pl.nombre}. ${pl.explica ?? ''}`} data-tip={`${pl.nombre}. ${pl.explica ?? 'Tu plantilla. Clic derecho para cambiarle el nombre o quitarla'}`}
      onDragStart={p.arrastrar({ tipo: 'plantilla', id: pl.id })} onClick={() => p.ponerPlantilla(pl.id)}
      onKeyDown={(e) => { if (e.key === 'Enter') p.ponerPlantilla(pl.id); }}
      onMouseEnter={() => setEncima(pl)} onMouseLeave={() => setEncima((x) => (x?.id === pl.id ? null : x))}
      onContextMenu={pl.propia ? (e) => { e.preventDefault(); setMenu({ pl, x: e.clientX, y: e.clientY }); } : undefined}>
      <Vista pl={pl} estilos={p.estilos} aspecto={aspecto} vivo={encima?.id === pl.id} />
      {renombrando === pl.id
        ? <input className="tx-nombre" autoFocus defaultValue={pl.nombre} aria-label="Nombre de la plantilla" onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { (e.target as HTMLInputElement).value = pl.nombre; (e.target as HTMLInputElement).blur(); } }}
            onBlur={(e) => { const v = e.target.value.trim(); setRenombrando(null); if (v && v !== pl.nombre) renombrarPropia(pl.id, v).catch((er) => avisar(textoError(er, 'cambiar el nombre de la plantilla'))); }} />
        : <span>{pl.nombre}</span>}
    </div>
  );

  return (
    <div className="panel">
      {p.cabeza}
      <div className="ef-ajustes">
        <label className="so-para">
          <span className="so-para-n">Ver</span>
          <Desplegable className="campo peq" aria-label="Qué ver en Texto" data-prueba="texto-ver" value={ver}
            onChange={(e) => { setVer(e.target.value as typeof ver); setEncima(null); }}>
            <option value="plantillas">Plantillas ({serie.length + mias.length})</option>
            <option value="formas">Formas ({formas.length})</option>
            <option value="estilos">Estilos de rótulo ({p.nEstilos})</option>
          </Desplegable>
        </label>
      </div>
      <div className="panel-cuerpo">
        {ver === 'plantillas' && <>
          <div className="tx-rejilla" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>{serie.map(celda)}</div>
          {mias.length > 0 && <><span className="tx-sub">Tuyas</span>
            <div className="tx-rejilla" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>{mias.map(celda)}</div></>}
          {!serie.length && !mias.length && <span className="nota">Nada se llama así.</span>}
        </>}
        {ver === 'formas' && <>
          <span className="nota">Pulsa una forma para ponerla en el cabezal. Se coloca y se gira en el visor.</span>
          <div className="tx-rejilla" style={{ gridTemplateColumns: `repeat(${aspecto < 1 ? 4 : 2}, minmax(0, 1fr))` }}>{formas.map(celda)}</div>
          {!formas.length && <span className="nota">Nada se llama así.</span>}
        </>}
        {ver === 'estilos' && p.estilosVista}
      </div>
      {menu && (
        <Menu ancla={{ x: menu.x, y: menu.y }} onCerrar={() => setMenu(null)} prueba="menu-plantilla">
          <button onClick={() => p.ponerPlantilla(menu.pl.id)}>{Ic.mas(14)} Poner en el cabezal</button>
          <button onClick={() => setRenombrando(menu.pl.id)}>{Ic.renombrar(14)} Cambiar el nombre</button>
          <hr />
          <button className="peligro" onClick={() => { quitarPropia(menu.pl.id).catch((er) => avisar(textoError(er, 'quitar la plantilla'))); }}>{Ic.papelera(14)} Quitar la plantilla</button>
        </Menu>
      )}
    </div>
  );
}
