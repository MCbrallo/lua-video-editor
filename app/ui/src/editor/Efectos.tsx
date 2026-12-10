// Lua · pestaña Efectos. Todos en una lista que se desplaza, por tipos con su título (looks, color, imagen,
// encuadre, con estilo, movimiento) y los tipos arriba como pestañas que saltan a cada uno. Rejilla de dos
// columnas: cada celda enseña el efecto aplicado entero sobre la imagen de muestra, con el mismo sombreador y la
// misma intensidad que la exportación (editor/vistaEfecto.ts). Al pasar el ratón, la comparación ocurre en la propia
// celda: una cortinilla barre despacio entre el original y el efecto, y los que se mueven (grano, VHS, temblor,
// latido) se animan a su ritmo. Al salir, la celda vuelve al efecto entero y quieto. La explicación del efecto bajo el
// ratón, o del elegido, va en el pie.
// El + lo pone en los clips elegidos o, si no hay, en el de la principal bajo el cabezal. La intensidad y el orden se
// tocan luego en el inspector, pestaña Efectos.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { EFECTOS_VISIBLES as EFECTOS, GRUPOS_EF, RECETAS_VISIBLES as RECETAS } from '../motor/efectos';
import { Ic } from './iconos';
import { barrido, esDetalle, MUEVEN, pintarEfecto } from './vistaEfecto';
import Desplegable from '../ui/Desplegable';
import { empezarArrastre } from './arrastre';

interface Fila { id: string; clave: string; grupo: string; look: boolean; nombre: string; explica: string; lista: [string, number][]; mueve: boolean }

const FILAS: Record<string, Fila[]> = Object.fromEntries(GRUPOS_EF.map(([g]) => [g, g === 'recetas'
  ? RECETAS.map((r) => ({ id: r.id, clave: `${g}:${r.id}`, grupo: g, look: true, nombre: r.nombre, explica: r.explica, lista: r.efectos, mueve: r.efectos.some(([t]) => MUEVEN.has(t)) }))
  : EFECTOS.filter((e) => e.grupo === g).map((e) => ({ id: e.id, clave: `${g}:${e.id}`, grupo: g, look: false, nombre: e.nombre, explica: e.explica, lista: [[e.id, e.defecto]] as [string, number][], mueve: MUEVEN.has(e.id) }))]));
/** Todos, en el orden de los tipos: la pestaña es una lista sola que se desplaza (los catálogos crecen) */
const TODAS: Fila[] = GRUPOS_EF.flatMap(([g]) => FILAS[g]);

/** El instante de la vista quieta. En 0 el latido está en su zoom más grande */
const QUIETO = 0;

/** Ajusta el lienzo a su tamaño en pantalla por la escala de la pantalla, para que se vea nítido. true si cambió */
function ajustar(c: HTMLCanvasElement): boolean {
  const r = c.getBoundingClientRect(), d = window.devicePixelRatio || 1;
  const w = Math.round(r.width * d), h = Math.round(r.height * d);
  if (!w || !h || (c.width === w && c.height === h)) return false;
  c.width = w; c.height = h;
  return true;
}

function Celda({ x, sel, movimiento, destino, registrar, elegir, aplicar, entrar }: {
  x: Fila; sel: boolean; destino: string;
  /** es un efecto de movimiento: quieta no se nota, lleva una marca de que se mueve al pasar el ratón */
  movimiento: boolean;
  registrar: (id: string, c: HTMLCanvasElement | null) => void;
  elegir: () => void; aplicar: () => void; entrar: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const c = ref.current!;
    const medir = () => { ajustar(c); pintarEfecto(x.lista, QUIETO, c); };
    medir();
    const ro = new ResizeObserver(medir); ro.observe(c);
    registrar(x.clave, c);
    return () => { ro.disconnect(); registrar(x.clave, null); };
  }, [x, registrar]);
  return (
    <div className={`ef-celda ${sel ? 'sel' : ''}`} data-prueba={x.look ? `ef-look-${x.id}` : `ef-${x.id}`} aria-label={`${x.nombre}. ${x.explica}`}
      data-tip={`${x.explica}. Doble clic o + para ponerlo, o arrástralo a un clip`}
      // Se arrastra a un clip de la línea de tiempo, como en CapCut o Premiere (LineaTiempo.tsx, soltar)
      draggable onDragStart={(e) => { const d = { tipo: 'efecto', id: x.id, receta: x.look }; e.dataTransfer.setData('application/x-lua', JSON.stringify(d)); e.dataTransfer.effectAllowed = 'copy'; empezarArrastre(d); }}
      onClick={elegir} onDoubleClick={aplicar} onMouseEnter={entrar}>
      <div className="ef-marco">
        <canvas ref={ref} className="ef-vista" aria-hidden />
        {esDetalle(x.lista) && <span className="ef-lupa" aria-hidden>{Ic.buscar(10)}</span>}
        {movimiento && <span className="ef-lupa" aria-hidden>{Ic.play(9)}</span>}
        <button className="ef-mas" aria-label={`Poner ${x.nombre} en ${destino}`} data-prueba="ef-poner"
          onClick={(e) => { e.stopPropagation(); elegir(); aplicar(); }}>{Ic.mas(14)}</button>
      </div>
      <span className="ef-n">{x.nombre}</span>
    </div>
  );
}

export function Efectos({ cabeza, poner, destino, previa }: {
  cabeza: JSX.Element;
  /** vista en el visor sobre el fotograma del cabezal: el efecto o el look bajo el ratón, o nada al salir */
  previa?: (x: { nombre: string; lista: [string, number][]; look: boolean } | null) => void;
  /** pone el efecto (o la receta) y dice en cuántos clips */
  poner: (id: string, receta: boolean) => void;
  /** a qué se le pondrá, para decirlo en el botón */
  destino: string;
}) {
  const [grupo, setGrupo] = useState('recetas');
  const [elegida, setElegida] = useState<string>(TODAS[0].clave);
  const [encima, setEncima] = useState<string | null>(null);
  const lista = TODAS;
  const sel = lista.find((x) => x.clave === elegida) ?? lista[0];
  const aplicar = (x: Fila) => poner(x.id, x.look);
  const titulos = useRef(new Map<string, HTMLElement>());
  // el tipo de arriba sigue lo que se ve al desplazar; una pestaña salta a su tipo
  const alDesplazar = () => {
    const c = cuerpo.current; if (!c) return;
    const top = c.getBoundingClientRect().top + 8;
    let g = GRUPOS_EF[0][0];
    for (const [k] of GRUPOS_EF) { const h = titulos.current.get(k); if (h && h.getBoundingClientRect().top <= top) g = k; }
    setGrupo(g);
  };
  const ir = (g: string) => { const h = titulos.current.get(g), c = cuerpo.current; if (h && c) c.scrollTo({ top: h.offsetTop - c.offsetTop - 2 }); setGrupo(g); };

  const cuerpo = useRef<HTMLDivElement>(null);
  // los lienzos de las celdas, por id
  const lienzos = useRef(new Map<string, HTMLCanvasElement>());
  const registrar = useRef((id: string, c: HTMLCanvasElement | null) => { if (c) lienzos.current.set(id, c); else lienzos.current.delete(id); }).current;

  // un solo bucle a 60 f/s para lo que está vivo: la celda bajo el ratón (cortinilla y, si se mueve, su ritmo) y la
  // elegida si se mueve. Se para al salir el ratón, al cambiar de tipo y al cerrar la pestaña. Lo que deja de estar
  // vivo vuelve al efecto entero y quieto
  useEffect(() => {
    const sobre = encima ? lista.find((x) => x.clave === encima) ?? null : null;
    const elegidaViva = sel.mueve && sel.clave !== encima ? sel : null;
    if (!sobre && !elegidaViva) return;
    const t0 = performance.now();
    let raf = 0;
    const paso = (ahora: number) => {
      const s = (ahora - t0) / 1000;
      if (sobre) { const c = lienzos.current.get(sobre.clave); if (c) pintarEfecto(sobre.lista, sobre.mueve ? s : QUIETO, c, barrido(s)); }
      if (elegidaViva) { const c = lienzos.current.get(elegidaViva.clave); if (c) pintarEfecto(elegidaViva.lista, s, c); }
      raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => {
      cancelAnimationFrame(raf);
      for (const f of [sobre, elegidaViva]) { const c = f && lienzos.current.get(f.clave); if (c) pintarEfecto(f.lista, QUIETO, c); }
    };
  }, [encima, sel, lista]);

  // en el visor, el efecto bajo el ratón sobre tu propio fotograma, con un poco de espera para no repintar de paso
  useEffect(() => {
    if (!previa) return;
    const x = encima ? lista.find((y) => y.clave === encima) : null;
    const t = window.setTimeout(() => previa(x ? { nombre: x.nombre, lista: x.lista, look: x.look } : null), x ? 220 : 0);
    return () => clearTimeout(t);
  }, [encima, lista, previa]);
  useEffect(() => () => previa?.(null), [previa]);
  // el pie explica lo que está bajo el ratón y, si no hay nada, lo elegido
  const explicada = (encima && lista.find((x) => x.clave === encima)) || sel;
  return (
    <div className="panel">
      {cabeza}
      {/* Un desplegable en una fila (las pestañas ocupaban dos y eran pastillas). Sigue lo que se ve al desplazar */}
      <div className="bib-tipos bib-tipos-sel">
        <Desplegable className="campo peq" aria-label="Tipo de efectos" data-prueba="ef-grupo" value={grupo} onChange={(e) => { setEncima(null); ir(e.target.value); }}>
          {GRUPOS_EF.map(([g, n]) => <option key={g} value={g}>{n}</option>)}
        </Desplegable>
      </div>
      <div className="panel-cuerpo ef-cuerpo" ref={cuerpo} onScroll={() => { setEncima(null); alDesplazar(); }} onMouseLeave={() => setEncima(null)}>
        {GRUPOS_EF.map(([g, n]) => (
          <section key={g} className="ef-tipo">
            <h4 ref={(h) => { if (h) titulos.current.set(g, h); else titulos.current.delete(g); }}>{n}<span className="cuenta">{FILAS[g].length}</span></h4>
            <div className="ef-rejilla">
              {FILAS[g].map((x) => (
                <Celda key={x.clave} x={x} sel={sel.clave === x.clave} movimiento={(g === 'movimiento' || g === 'encuadre') && x.mueve} destino={destino} registrar={registrar}
                  elegir={() => setElegida(x.clave)} aplicar={() => aplicar(x)}
                  entrar={() => setEncima(x.clave)} />
              ))}
            </div>
          </section>
        ))}
      </div>
      <div className="ef-pie">
        <span className="ef-nombre" data-prueba="ef-explica" data-tip={`${explicada.explica}.`}>{explicada.nombre}</span>
        <button className="btn bajo claro" data-prueba="ef-aplicar" data-tip={`Poner ${sel.nombre} en ${destino}`} onClick={() => aplicar(sel)}>{Ic.efectos(14)} Poner</button>
      </div>
    </div>
  );
}
