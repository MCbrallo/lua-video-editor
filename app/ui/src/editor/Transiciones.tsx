// Lua · pestaña Transiciones. Todas en una lista que se desplaza, por estilos con
// su título, y los estilos arriba como pestañas que saltan a cada uno (un catálogo crece y no cabe entero). Cada vista es la de verdad,
// con el mismo sombreador que la exportación, sobre dos planos de muestra muy distintos (vistaTrMuestras.ts). La que
// está bajo el ratón, o si no la elegida, se mueve con ritmo de montaje y a la duración elegida; las demás se ven
// quietas en el punto que mejor la explica. La explicación de la que se mira va abajo, en un sitio fijo. Se pone en el
// corte de la principal más cercano al cabezal (el +), en todos los cortes, o arrastrándola a un corte.
import { useEffect, useRef, useState } from 'react';
import type { TipoTransicion } from '../motor/tipos';
import { TR_SOMBREADOR } from '../motor/efectosTransiciones';
import { Ic } from './iconos';
import { pintarVista, pintarRitmo, puntoQuieto, fase } from './vistaTrGL';
import Desplegable from '../ui/Desplegable';

// De cuatro en cuatro como mucho, para que quepan en dos filas de vistas sin desplazarse
export const GRUPOS_TR: [string, string][] = [
  ['suaves', 'Fundidos'], ['luz', 'Color y luz'], ['movimiento', 'Deslizar'], ['zoom', 'Rápidas'], ['cortinillas', 'Cortinillas'], ['estilo', 'Con estilo'],
];

/** El estilo de cada transición de sombreador en la pestaña. Manda sobre el de transicionesGL.ts, que es generado */
const GRUPO_GL: Record<string, string> = {
  quemado: 'estilo', choque: 'zoom', desenfoque: 'zoom', lente: 'estilo', suenyo: 'estilo', gris: 'estilo', pelicula: 'estilo',
};

export interface TransicionUI { id: TipoTransicion; nombre: string; explica: string; grupo: string; oculta?: boolean }

const BASICAS: TransicionUI[] = [
  { id: 'fundido', nombre: 'Fundido', explica: 'Un plano se funde en el siguiente. La de siempre', grupo: 'suaves' },
  { id: 'negro', nombre: 'Por negro', explica: 'Baja a negro y sube con el plano nuevo. Para cambiar de tema', grupo: 'suaves' },
  { id: 'color', nombre: 'Fundido a color', explica: 'Baja a un color elegido y sube con el plano nuevo. Para capítulos con el color de la serie', grupo: 'luz' },
  { id: 'blanco', nombre: 'Destello', explica: 'Un fogonazo blanco en el corte. Con energía', grupo: 'luz' },
  { id: 'izquierda', nombre: 'A la izquierda', explica: 'El plano nuevo empuja al anterior desde la derecha', grupo: 'movimiento' },
  { id: 'derecha', nombre: 'A la derecha', explica: 'El plano nuevo entra por la izquierda y empuja al anterior', grupo: 'movimiento' },
  { id: 'arriba', nombre: 'Hacia arriba', explica: 'El plano nuevo sube desde abajo, como al pasar una historia', grupo: 'movimiento' },
  { id: 'abajo', nombre: 'Hacia abajo', explica: 'El plano nuevo baja desde arriba', grupo: 'movimiento' },
  { id: 'zoom', nombre: 'Zoom', explica: 'El plano se acerca mientras aparece el siguiente', grupo: 'zoom' },
  // Recortada: solo para los proyectos que la tengan
  { id: 'giro', nombre: 'Giro', explica: 'Gira un poco mientras cambia de plano', grupo: 'zoom' },
];

/** El orden dentro de cada estilo (lo que no está aquí va detrás) */
const ORDEN = ['fundido', 'pelicula-fundido', 'negro', 'suave', 'color', 'blanco', 'fuga', 'luz-fundido', 'latigo', 'zoom', 'choque', 'lente'];

/** Todas, también las ocultas (el inspector las nombra si un proyecto las tiene) */
export const TODAS_TR: TransicionUI[] = [
  ...BASICAS,
  ...TR_SOMBREADOR.map(({ id, nombre, explica, grupo, oculta }) => ({ id, nombre, explica, grupo: GRUPO_GL[id] ?? grupo, oculta })),
];
const pos = (id: string) => { const i = ORDEN.indexOf(id); return i < 0 ? 99 : i; };
/** Las que salen en las listas, en el orden de los estilos */
export const TRANSICIONES: TransicionUI[] = GRUPOS_TR.flatMap(([g]) => TODAS_TR.filter((x) => x.grupo === g && !x.oculta).sort((a, b) => pos(a.id) - pos(b.id)));

const DURACIONES = [0.3, 0.5, 0.8, 1, 1.5, 2];

const sinMovimiento = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** La vista de una transición. Quieta en su punto más claro, y en marcha mientras está viva: A quieto, la transición
 *  a la duración elegida, B quieto y vuelta, con una línea fina que marca el ritmo y el corte */
export function VistaTransicion({ id, viva, dur }: { id: string; viva: boolean; dur: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [tam, setTam] = useState<[number, number, number]>([0, 0, 1]);
  // el lienzo va al tamaño real de la vista por la escala de la pantalla, para que se vea nítido
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const medir = () => {
      const s = window.devicePixelRatio || 1, r = c.getBoundingClientRect();
      const w = Math.round(r.width * s), h = Math.round(r.height * s);
      if (w && h) setTam((t) => (t[0] === w && t[1] === h && t[2] === s ? t : [w, h, s]));
    };
    medir();
    const o = new ResizeObserver(medir); o.observe(c);
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    const c = ref.current; if (!c || !tam[0]) return;
    if (c.width !== tam[0] || c.height !== tam[1]) { c.width = tam[0]; c.height = tam[1]; }
    if (!viva || sinMovimiento()) { pintarVista(id, puntoQuieto(id), c, dur); return; }
    let pedido = 0, vivo = true;
    // empieza ya con A en pantalla, un poco antes de que arranque la transición
    const t0 = performance.now() - 300;
    const paso = (t: number) => {
      const f = fase((t - t0) / 1000, dur);
      pintarVista(id, f.p, c, dur, (ok) => { if (ok && vivo) pintarRitmo(c, f.k, dur, tam[2]); });
      pedido = requestAnimationFrame(paso);
    };
    pedido = requestAnimationFrame(paso);
    return () => { vivo = false; cancelAnimationFrame(pedido); pintarVista(id, puntoQuieto(id), c, dur); };
  }, [id, viva, dur, tam]);
  return <canvas ref={ref} className="tz-vista" aria-hidden />;
}

export function Transiciones({ cabeza, fps, poner, arrastrar }: {
  cabeza: JSX.Element; fps: number;
  poner: (tipo: TipoTransicion, dur: number, todos?: boolean) => void;
  arrastrar: (dato: object) => (e: React.DragEvent) => void;
}) {
  const [dur, setDur] = useState(0.5);
  const [grupo, setGrupo] = useState('suaves');
  const [elegida, setElegida] = useState<TipoTransicion>('fundido');
  const [encima, setEncima] = useState<string | null>(null);
  const f = Math.round(dur * fps);
  const lista = TRANSICIONES;
  const sel = TRANSICIONES.find((x) => x.id === elegida) ?? lista[0];
  // todas en una lista que se desplaza, con su estilo de título; las pestañas saltan y siguen lo que se ve
  const cuerpo = useRef<HTMLDivElement>(null), titulos = useRef(new Map<string, HTMLElement>());
  const alDesplazar = () => {
    const c = cuerpo.current; if (!c) return;
    const top = c.getBoundingClientRect().top + 8;
    let g = GRUPOS_TR[0][0];
    for (const [k] of GRUPOS_TR) { const h = titulos.current.get(k); if (h && h.getBoundingClientRect().top <= top) g = k; }
    setGrupo(g);
  };
  const ir = (g: string) => { const h = titulos.current.get(g), c = cuerpo.current; if (h && c) c.scrollTo({ top: h.offsetTop - c.offsetTop - 2 }); setGrupo(g); };
  // solo se mueve una: la que está bajo el ratón o, si no hay ninguna, la elegida
  const viva = (encima && lista.some((x) => x.id === encima) ? encima : null) ?? elegida;
  // la explicación dice qué hace la que se mira: la de debajo del ratón o la elegida
  const mira = TRANSICIONES.find((x) => x.id === viva) ?? sel;
  return (
    <div className="panel">
      {cabeza}
      {/* Un desplegable en una fila (las pestañas ocupaban dos y eran pastillas). Sigue lo que se ve al desplazar */}
      <div className="bib-tipos bib-tipos-sel">
        <Desplegable className="campo peq" aria-label="Estilo de transiciones" data-prueba="tr-grupo" value={grupo} onChange={(e) => { setEncima(null); ir(e.target.value); }}>
          {(GRUPOS_TR as [string, string][]).map(([g, n]) => <option key={g} value={g}>{n}</option>)}
        </Desplegable>
      </div>
      <div className="tz-ajustes">
        <span className="tz-dur-n">Duración</span>
        <Desplegable className="campo peq tz-dur" aria-label="Duración de la transición" data-tip="Duración" data-prueba="tr-dur" value={String(dur)} onChange={(e) => setDur(Number(e.target.value))}>
          {DURACIONES.map((d) => <option key={d} value={String(d)}>{String(d).replace('.', ',')} s</option>)}
        </Desplegable>
      </div>
      <div className="panel-cuerpo tz-cuerpo" ref={cuerpo} onScroll={alDesplazar} onMouseLeave={() => setEncima(null)}>
        {GRUPOS_TR.map(([g, n]) => (
        <section key={g} className="ef-tipo">
        <h4 ref={(h) => { if (h) titulos.current.set(g, h); else titulos.current.delete(g); }}>{n}<span className="cuenta">{lista.filter((x) => x.grupo === g).length}</span></h4>
        <div className="tz-lista">
          {lista.filter((x) => x.grupo === g).map((t) => (
            <div key={t.id} className={`tz-fila ${elegida === t.id ? 'sel' : ''}`} draggable data-prueba={`tr-${t.id}`} data-tip={`${t.explica}. Doble clic para ponerla en el corte más cercano, o arrástrala a un corte`}
              onDragStart={arrastrar({ tipo: 'transicion', transicion: t.id, dur: f })} onClick={() => setElegida(t.id)} onDoubleClick={() => poner(t.id, f)}
              onMouseEnter={() => setEncima(t.id)}>
              <VistaTransicion id={t.id} viva={viva === t.id} dur={dur} />
              <span className="tz-n">{t.nombre}</span>
              <button className="tz-mas" aria-label={`Poner ${t.nombre} en el corte más cercano`} data-tip="En el corte más cercano al cabezal" data-prueba="tr-poner"
                onClick={(e) => { e.stopPropagation(); setElegida(t.id); poner(t.id, f); }}>{Ic.mas(14)}</button>
            </div>
          ))}
        </div>
        </section>
        ))}
      </div>
      <div className="tz-pie">
        {/* El pie en una fila, como en Efectos. La explicación va en la ayuda del nombre y de cada transición */}
        <span className="ef-nombre" data-prueba="tr-explica" data-tip={`${mira.explica}.`}>{mira.nombre}</span>
        <button className="btn bajo claro" data-prueba="tr-todos" data-tip={`Poner ${sel.nombre} en todos los cortes`} onClick={() => poner(sel.id, f, true)}>
          {Ic.transiciones(14)} En todos los cortes
        </button>
      </div>
    </div>
  );
}
