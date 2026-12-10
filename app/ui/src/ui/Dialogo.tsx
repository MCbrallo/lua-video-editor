// Lua · diálogo común. Velo, título, cuerpo y pie con botones. Se cierra con Escape, con la cruz y con un clic
// fuera (si onCerrar existe; sin onCerrar no se puede cerrar, por ejemplo mientras exporta). El foco queda atrapado
// dentro y vuelve a donde estaba al cerrar. Las teclas no llegan a los atajos del editor mientras está abierto.
//   <Dialogo titulo="Exportar" onCerrar={cerrar} pie={<><button className="btn">Cancelar</button><button className="btn principal alto">Exportar</button></>}>
//     ...cuerpo...
//   </Dialogo>
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Ic } from '../editor/iconos';

const ENFOCABLES = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

export function enfocables(raiz: HTMLElement): HTMLElement[] {
  return [...raiz.querySelectorAll<HTMLElement>(ENFOCABLES)].filter((x) => x.offsetParent !== null || x === document.activeElement);
}

/** Atrapa Tab dentro de raiz. Devuelve true si gestionó la tecla. */
export function atraparTab(e: { key: string; shiftKey: boolean; preventDefault(): void }, raiz: HTMLElement): boolean {
  if (e.key !== 'Tab') return false;
  const l = enfocables(raiz);
  if (!l.length) { e.preventDefault(); return true; }
  const i = l.indexOf(document.activeElement as HTMLElement);
  const sig = e.shiftKey ? (i <= 0 ? l.length - 1 : i - 1) : (i === -1 || i === l.length - 1 ? 0 : i + 1);
  e.preventDefault(); l[sig].focus();
  return true;
}

export type PropsDialogo = {
  titulo: ReactNode;
  children?: ReactNode;
  /** botones del pie, alineados a la derecha; un elemento con className "izq" se va a la izquierda */
  pie?: ReactNode;
  onCerrar?: () => void;
  ancho?: 'estrecho' | 'normal' | 'ancho' | number;
  /** sin cruz en la cabecera */
  sinCruz?: boolean;
  /** clic fuera no cierra (Escape y la cruz sí) */
  sinCerrarFuera?: boolean;
  /** selector o elemento que recibe el foco al abrir; si no, el primer campo, y si no hay, el diálogo */
  foco?: string;
  prueba?: string;
  className?: string;
  /** texto para lectores de pantalla si el título no es texto */
  etiqueta?: string;
};

export default function Dialogo({ titulo, children, pie, onCerrar, ancho = 'normal', sinCruz, sinCerrarFuera, foco, prueba, className, etiqueta }: PropsDialogo) {
  const ref = useRef<HTMLDivElement>(null);
  const cerrar = useRef(onCerrar); cerrar.current = onCerrar;

  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    const d = ref.current!;
    const destino = (foco && d.querySelector<HTMLElement>(foco))
      || d.querySelector<HTMLElement>('[autofocus], [data-autofoco]')
      || d.querySelector<HTMLElement>('.dialogo-cuerpo input:not(:disabled), .dialogo-cuerpo textarea:not(:disabled), .dialogo-cuerpo select:not(:disabled)')
      || d;
    destino.focus({ preventScroll: true });
    return () => { if (antes && antes.isConnected) antes.focus({ preventScroll: true }); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clase = ['dialogo', typeof ancho === 'string' && ancho !== 'normal' ? ancho : '', className ?? ''].filter(Boolean).join(' ');
  return createPortal(
    <div className="velo" onPointerDown={(e) => { if (e.target === e.currentTarget && !sinCerrarFuera) cerrar.current?.(); }}>
      <div ref={ref} className={clase} role="dialog" aria-modal="true" tabIndex={-1} data-prueba={prueba}
        aria-label={etiqueta ?? (typeof titulo === 'string' ? titulo : undefined)}
        style={typeof ancho === 'number' ? { width: ancho } : undefined}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') { e.preventDefault(); cerrar.current?.(); return; }
          atraparTab(e, ref.current!);
        }}>
        <div className="dialogo-cab">
          <h2>{titulo}</h2>
          {!sinCruz && onCerrar && <button className="btn peq" aria-label="Cerrar" data-tip="Cerrar" data-atajo="Esc" onClick={() => cerrar.current?.()}>{Ic.cerrar(16)}</button>}
        </div>
        {children !== undefined && <div className="dialogo-cuerpo">{children}</div>}
        {pie && <div className="dialogo-pie">{pie}</div>}
      </div>
    </div>,
    document.body,
  );
}
