// Lua · desplegable. Se usa como un <select> (las mismas <option> y <optgroup> dentro, value, onChange con
// e.target.value), pero la lista que se abre es nuestra y no la de Windows: con el diseño de la app, los grupos con su
// título, la elegida marcada, y las teclas de siempre (flechas, Intro, Esc, Inicio, Fin y escribir para saltar).
// Por dentro lleva el <select> de verdad, invisible encima, para los lectores de pantalla, los formularios y las
// pruebas con clics, que eligen en él como antes (cdp.py elegir).
import { Children, Fragment, isValidElement, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface Opcion { valor: string; texto: ReactNode; plano: string; desactivada: boolean; grupo: string | null }

const textoPlano = (n: ReactNode): string => Children.toArray(n).map((x) => (typeof x === 'string' || typeof x === 'number' ? String(x) : isValidElement(x) ? textoPlano((x as ReactElement<{ children?: ReactNode }>).props.children) : '')).join('');

function leer(hijos: ReactNode, grupo: string | null = null, out: Opcion[] = []): Opcion[] {
  Children.forEach(hijos, (h) => {
    if (!isValidElement(h)) return;
    const e = h as ReactElement<any>;
    if (e.type === Fragment) leer(e.props.children, grupo, out);
    else if (e.type === 'optgroup') leer(e.props.children, String(e.props.label ?? ''), out);
    else if (e.type === 'option') {
      if (e.props.hidden) return;   // el texto de «elige algo» se ve en el botón pero no en la lista
      const plano = textoPlano(e.props.children);
      out.push({ valor: String(e.props.value ?? plano), texto: e.props.children, plano, desactivada: !!e.props.disabled, grupo });
    }
  });
  return out;
}

/** El texto de una opción oculta con ese valor (el «Elegir» de un desplegable de añadir) */
function leerOculta(hijos: ReactNode, valor: string): ReactNode {
  let r: ReactNode = null;
  Children.forEach(hijos, (h) => {
    if (r !== null || !isValidElement(h)) return;
    const e = h as ReactElement<any>;
    if (e.type === Fragment || e.type === 'optgroup') r = leerOculta(e.props.children, valor);
    else if (e.type === 'option' && e.props.hidden && String(e.props.value ?? '') === valor) r = e.props.children;
  });
  return r;
}

type Props = {
  value?: string; defaultValue?: string;
  onChange?: (e: { target: { value: string } }) => void;
  className?: string; style?: CSSProperties; disabled?: boolean; id?: string; children?: ReactNode;
  'aria-label'?: string; 'data-prueba'?: string; 'data-tip'?: string; title?: string;
  /** La opción que está bajo el ratón o las flechas con la lista abierta, y null al cerrarla. Para ver
   *  en el visor lo que haría sin elegirlo (animaciones de texto) */
  alPasar?: (valor: string | null) => void;
};

export default function Desplegable({ value, defaultValue, onChange, className, style, disabled, id, children, title, alPasar, ...resto }: Props) {
  const opciones = leer(children);
  const [propio, setPropio] = useState<string>(defaultValue ?? opciones.find((o) => !o.desactivada)?.valor ?? '');
  const actual = value !== undefined ? String(value) : propio;
  const elegida = opciones.find((o) => o.valor === actual);
  const oculta = elegida ? null : leerOculta(children, actual);
  const [abierto, setAbierto] = useState(false);
  const [foco, setFoco] = useState(0);
  const boton = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  const [sitio, setSitio] = useState<CSSProperties>({});
  const buscado = useRef({ texto: '', t: 0 });
  const pasado = useRef(false);
  useEffect(() => {
    if (!alPasar) return;
    if (abierto) { pasado.current = true; const o = opciones[foco]; alPasar(o && !o.desactivada ? o.valor : null); }
    else if (pasado.current) { pasado.current = false; alPasar(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto, foco]);

  const elegir = (v: string) => {
    if (value === undefined) setPropio(v);
    if (v !== actual) onChange?.({ target: { value: v } });
  };
  const cerrar = (devolver = true) => { setAbierto(false); if (devolver) boton.current?.blur(); };
  const abrir = () => {
    if (disabled) return;
    const i = Math.max(0, opciones.findIndex((o) => o.valor === actual));
    setFoco(i); setAbierto(true);
  };

  // la lista debajo del botón, o encima si cabe entera allí y abajo no; si no cabe en ninguno, donde haya más sitio.
  // Nunca más alta que 420 px ni que el 70 % de la ventana, y nunca fuera de ella: lo que no cabe se desplaza
  useLayoutEffect(() => {
    if (!abierto || !boton.current) return;
    const r = boton.current.getBoundingClientRect(), alto = opciones.length * 30 + new Set(opciones.map((o) => o.grupo)).size * 28 + 12;
    const tope = Math.min(420, Math.round(window.innerHeight * 0.7));
    const abajo = window.innerHeight - r.bottom - 12, arriba = r.top - 12;
    const quiere = Math.min(alto, tope);
    const haciaArriba = abajo < quiere && arriba > abajo;
    const max = Math.max(96, Math.min(tope, haciaArriba ? arriba : abajo));
    const ancho = Math.max(r.width, 180), izq = Math.max(8, Math.min(r.left, window.innerWidth - ancho - 8));
    setSitio({ left: izq, minWidth: ancho, maxWidth: window.innerWidth - 16, maxHeight: max, ...(haciaArriba ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) });
  }, [abierto]);
  // El ancho real de la lista puede pasar del que se calculó (una opción larga la ensancha). Con el ancho real se
  // vuelve a comprobar que no se sale por la derecha. «Entrada del texto» (201 px) se salía 13 px a 1280
  useLayoutEffect(() => {
    const l = lista.current, izq0 = sitio.left;
    if (!abierto || !l || typeof izq0 !== 'number') return;
    const izq = Math.max(8, Math.min(izq0, window.innerWidth - l.getBoundingClientRect().width - 8));
    if (Math.abs(izq - izq0) > 0.5) setSitio((x) => ({ ...x, left: izq }));
  }, [abierto, sitio]);
  // si hay más arriba o más abajo, el borde se difumina y se ve la barra: se sabe que sigue
  const [bordes, setBordes] = useState('');
  const verBordes = () => {
    const l = lista.current; if (!l) return;
    const a = l.scrollTop > 2, b = l.scrollTop + l.clientHeight < l.scrollHeight - 2;
    setBordes(`${a ? ' sigue-arriba' : ''}${b ? ' sigue-abajo' : ''}`);
  };
  useLayoutEffect(() => { if (abierto) requestAnimationFrame(verBordes); }, [abierto, sitio]);
  // que la elegida o la que tiene el foco se vea
  useEffect(() => { if (abierto) lista.current?.querySelector<HTMLElement>(`[data-i="${foco}"]`)?.scrollIntoView({ block: 'nearest' }); }, [abierto, foco]);
  // cerrar al pulsar fuera, al cambiar el tamaño de la ventana o al desplazar lo de debajo
  useEffect(() => {
    if (!abierto) return;
    // el destino de resize es la ventana, que no es un Node: contains(window) lanzaba un error y la lista no se cerraba
    const fuera = (e: Event) => { const t = e.target; if (!(t instanceof Node && (lista.current?.contains(t) || boton.current?.contains(t)))) cerrar(false); };
    const mover = (e: Event) => { const t = e.target; if (!(t instanceof Node && lista.current?.contains(t))) cerrar(false); };
    window.addEventListener('pointerdown', fuera, true); window.addEventListener('resize', mover); window.addEventListener('scroll', mover, true);
    return () => { window.removeEventListener('pointerdown', fuera, true); window.removeEventListener('resize', mover); window.removeEventListener('scroll', mover, true); };
  }, [abierto]);

  const mover = (d: number) => {
    if (!opciones.length) return;
    let i = foco;
    for (let k = 0; k < opciones.length; k++) { i = (i + d + opciones.length) % opciones.length; if (!opciones[i].desactivada) break; }
    setFoco(i);
  };
  const teclas = (e: React.KeyboardEvent) => {
    const k = e.key;
    if (!abierto) {
      if (k === 'Enter' || k === ' ' || k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); abrir(); }
      return;
    }
    e.preventDefault(); e.stopPropagation();
    if (k === 'Escape' || k === 'Tab') cerrar();
    else if (k === 'ArrowDown') mover(1);
    else if (k === 'ArrowUp') mover(-1);
    else if (k === 'Home') { setFoco(-1); mover(1); }
    else if (k === 'End') { setFoco(opciones.length); mover(-1); }
    else if (k === 'Enter' || k === ' ') { const o = opciones[foco]; if (o && !o.desactivada) { elegir(o.valor); cerrar(); } }
    else if (k.length === 1) {
      const b = buscado.current, ahora = performance.now();
      b.texto = (ahora - b.t < 700 ? b.texto : '') + k.toLowerCase(); b.t = ahora;
      const quitar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      const i = opciones.findIndex((o) => !o.desactivada && quitar(o.plano).startsWith(quitar(b.texto)));
      if (i >= 0) setFoco(i);
    }
  };

  let grupo: string | null = null;
  return (
    <span className={`desp ${className ?? ''}${abierto ? ' abierto' : ''}${disabled ? ' desactivado' : ''}`} style={style} data-tip={resto['data-tip'] ?? title}>
      <button ref={boton} type="button" className="desp-boton" disabled={disabled} aria-label={resto['aria-label']} aria-haspopup="listbox" aria-expanded={abierto}
        onClick={() => (abierto ? cerrar() : abrir())} onKeyDown={teclas}>
        <span className={`desp-texto${elegida ? '' : ' desp-vacio'}`}>{elegida?.texto ?? oculta ?? ''}</span>
      </button>
      <select className="desp-nativo" tabIndex={-1} aria-hidden id={id} data-prueba={resto['data-prueba']} disabled={disabled}
        value={actual} onChange={(e) => elegir(e.target.value)}>{children}</select>
      {abierto && createPortal(
        <div ref={lista} className={`desp-lista${bordes}`} role="listbox" aria-label={resto['aria-label']} style={sitio} onKeyDown={teclas} onScroll={verBordes}>
          {opciones.map((o, i) => {
            const cab = o.grupo !== grupo && o.grupo !== null ? <div className="desp-grupo" key={`g-${i}`}>{o.grupo}</div> : null;
            grupo = o.grupo;
            return (
              <Fragment key={`${o.valor}-${i}`}>
                {cab}
                <div className={`desp-op${o.valor === actual ? ' elegida' : ''}${i === foco ? ' foco' : ''}${o.desactivada ? ' desactivada' : ''}`} role="option"
                  aria-selected={o.valor === actual} aria-disabled={o.desactivada} data-i={i}
                  onPointerEnter={() => !o.desactivada && setFoco(i)}
                  onClick={() => { if (o.desactivada) return; elegir(o.valor); cerrar(); }}>
                  <span className="desp-marca" aria-hidden>{o.valor === actual && <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 6.2 5 8.6l4.5-5.2" /></svg>}</span>
                  <span className="desp-op-texto">{o.texto}</span>
                </div>
              </Fragment>
            );
          })}
        </div>, document.body)}
    </span>
  );
}
