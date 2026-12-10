// Lua · menú flotante común. Se pinta en document.body con position fixed, junto a un elemento o en un punto
// (clic derecho), y se recoloca para no salirse de la ventana. Se cierra con Escape, con un clic fuera, al cambiar el
// tamaño de la ventana y, por defecto, al pulsar una opción. Flechas arriba y abajo, Inicio y Fin para moverse.
// Los hijos van tal cual como hijos directos del menú (las filas son <button>, con icono, texto y <kbd> de atajo):
//   <Menu ancla={botonRef.current} onCerrar={() => setAbierto(false)} prueba="menu-proyecto">
//     <button onClick={abrir}>{Ic.abrir(14)} Abrir</button>
//     <hr />
//     <button className="peligro" onClick={tirar}>{Ic.papelera(14)} Mover a la papelera <kbd>Supr</kbd></button>
//   </Menu>
//   <Menu ancla={{ x: e.clientX, y: e.clientY }} ...>   menú contextual en el punto del ratón
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as EvTecla, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type Ancla = HTMLElement | DOMRect | { x: number; y: number } | null | undefined;
export type PropsMenu = {
  ancla: Ancla;
  onCerrar: () => void;
  children: ReactNode;
  /** dónde sale respecto al ancla (si no cabe, al contrario) */
  lado?: 'abajo' | 'arriba' | 'derecha' | 'izquierda';
  /** alineación en el otro eje: inicio = borde izquierdo (o de arriba) con el del ancla */
  alinear?: 'inicio' | 'fin' | 'centro';
  /** false para que pulsar una opción no lo cierre */
  cerrarAlPulsar?: boolean;
  /** enfoca la primera opción al abrir (por defecto solo si se abrió con el teclado) */
  enfocarPrimera?: boolean;
  prueba?: string;
  className?: string;
  style?: CSSProperties;
  minAncho?: number;
};

const HUECO = 4, BORDE = 6;
const OPCIONES = 'button:not(:disabled), [role=menuitem]:not([aria-disabled=true])';
let ultimaTecla = 0;
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', () => { ultimaTecla = performance.now(); }, true);
  window.addEventListener('pointerdown', () => { ultimaTecla = 0; }, true);
}

function rectDe(a: Ancla): DOMRect | null {
  if (!a) return null;
  if (a instanceof HTMLElement) return a.getBoundingClientRect();
  if ('width' in a) return a;
  return new DOMRect(a.x, a.y, 0, 0);
}

export default function Menu({ ancla, onCerrar, children, lado = 'abajo', alinear = 'inicio', cerrarAlPulsar = true, enfocarPrimera, prueba, className, style, minAncho }: PropsMenu) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const cerrar = useRef(onCerrar); cerrar.current = onCerrar;
  const elAncla = ancla instanceof HTMLElement ? ancla : null;

  useLayoutEffect(() => {
    const m = ref.current, a = rectDe(ancla);
    if (!m || !a) return;
    const w = m.offsetWidth, h = m.offsetHeight, W = window.innerWidth, H = window.innerHeight;
    const punto = a.width === 0 && a.height === 0;
    let x: number, y: number;
    if (lado === 'abajo' || lado === 'arriba') {
      const abajo = a.bottom + HUECO, arriba = a.top - HUECO - h;
      y = lado === 'abajo' ? (abajo + h <= H - BORDE || arriba < BORDE ? abajo : arriba) : (arriba >= BORDE || abajo + h > H - BORDE ? arriba : abajo);
      if (punto) y = lado === 'abajo' ? (a.top + h <= H - BORDE ? a.top : a.top - h) : (a.top - h >= BORDE ? a.top - h : a.top);
      x = alinear === 'inicio' ? a.left : alinear === 'fin' ? a.right - w : a.left + a.width / 2 - w / 2;
      if (punto && x + w > W - BORDE) x = a.left - w;
    } else {
      const der = a.right + HUECO, izq = a.left - HUECO - w;
      x = lado === 'derecha' ? (der + w <= W - BORDE || izq < BORDE ? der : izq) : (izq >= BORDE || der + w > W - BORDE ? izq : der);
      y = alinear === 'inicio' ? a.top - 4 : alinear === 'fin' ? a.bottom - h + 4 : a.top + a.height / 2 - h / 2;
    }
    x = Math.max(BORDE, Math.min(W - BORDE - w, x));
    y = Math.max(BORDE, Math.min(H - BORDE - h, y));
    setPos({ x: Math.round(x), y: Math.round(y) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ancla, lado, alinear]);

  useEffect(() => {
    const m = ref.current!;
    const antes = document.activeElement as HTMLElement | null;
    const conTeclado = enfocarPrimera ?? performance.now() - ultimaTecla < 600;
    const primera = m.querySelector<HTMLElement>(OPCIONES);
    if (conTeclado && primera) primera.focus({ preventScroll: true }); else m.focus({ preventScroll: true });
    const fuera = (e: PointerEvent) => {
      const t = e.target as Node;
      if (m.contains(t) || (elAncla && elAncla.contains(t))) return;
      cerrar.current();
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); cerrar.current(); } };
    const cambia = () => cerrar.current();
    document.addEventListener('pointerdown', fuera, true);
    window.addEventListener('keydown', esc, true);
    window.addEventListener('resize', cambia);
    window.addEventListener('blur', cambia);
    return () => {
      document.removeEventListener('pointerdown', fuera, true);
      window.removeEventListener('keydown', esc, true);
      window.removeEventListener('resize', cambia);
      window.removeEventListener('blur', cambia);
      if (antes && antes.isConnected && m.contains(document.activeElement)) antes.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const teclas = (e: EvTecla) => {
    const l = [...ref.current!.querySelectorAll<HTMLElement>(OPCIONES)];
    if (!l.length) return;
    const i = l.indexOf(document.activeElement as HTMLElement);
    let sig = -1;
    if (e.key === 'ArrowDown') sig = i < 0 || i === l.length - 1 ? 0 : i + 1;
    else if (e.key === 'ArrowUp') sig = i <= 0 ? l.length - 1 : i - 1;
    else if (e.key === 'Home') sig = 0;
    else if (e.key === 'End') sig = l.length - 1;
    else if (e.key === 'Tab') { e.preventDefault(); cerrar.current(); return; }
    if (sig >= 0) { e.preventDefault(); e.stopPropagation(); l[sig].focus(); }
  };

  return createPortal(
    <div ref={ref} role="menu" tabIndex={-1} data-prueba={prueba} className={`menu fijo${className ? ' ' + className : ''}`}
      style={{ ...style, left: pos?.x ?? -9999, top: pos?.y ?? -9999, opacity: pos ? undefined : 0, minWidth: minAncho }}
      onKeyDown={teclas}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        if (!cerrarAlPulsar) return;
        const b = (e.target as HTMLElement).closest('button, [role=menuitem]');
        if (b && ref.current!.contains(b) && !(b as HTMLButtonElement).disabled && !(b as HTMLElement).dataset.mantener) cerrar.current();
      }}>
      {children}
    </div>,
    document.body,
  );
}
