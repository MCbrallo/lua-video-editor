// Lua · sección plegable del inspector, como en DaVinci. Cabecera de 32 con flecha y título; el cuerpo lleva filas.
//   <Seccion titulo="Transformación" recordar="transformacion" extra={<button className="btn mini" data-tip="Restablecer">...</button>}>
//     <Fila .../>
//   </Seccion>
// recordar guarda si está abierta o cerrada entre sesiones. abierta y onCambiar la controlan desde fuera.
import { useState, type ReactNode } from 'react';
import { Ic } from '../editor/iconos';

export type PropsSeccion = {
  titulo: ReactNode;
  children?: ReactNode;
  /** botones pequeños a la derecha de la cabecera (no pliegan al pulsarlos) */
  extra?: ReactNode;
  /** lo que vale, en gris tras el título, para ver de un vistazo una sección plegada («Fundido, 0,5 s») */
  resumen?: ReactNode;
  inicial?: boolean;
  abierta?: boolean;
  onCambiar?: (abierta: boolean) => void;
  recordar?: string;
  prueba?: string;
  className?: string;
};

const clave = (r: string) => `montaxe.seccion.${r}`;

export default function Seccion({ titulo, children, extra, resumen, inicial = true, abierta, onCambiar, recordar, prueba, className }: PropsSeccion) {
  const [propia, setPropia] = useState(() => {
    if (recordar) { const v = localStorage.getItem(clave(recordar)); if (v !== null) return v === '1'; }
    return inicial;
  });
  const ab = abierta ?? propia;
  const cambiar = () => {
    const v = !ab;
    if (abierta === undefined) setPropia(v);
    if (recordar) localStorage.setItem(clave(recordar), v ? '1' : '0');
    onCambiar?.(v);
  };
  return (
    <section className={`seccion${ab ? '' : ' cerrada'}${className ? ' ' + className : ''}`} data-prueba={prueba}>
      <div className="seccion-barra">
        <button className="seccion-cab" aria-expanded={ab} onClick={cambiar}>
          <span className="chev">{Ic.chevronAbajo(12)}</span>
          <span className="cortar">{titulo}</span>
          {resumen && <span className="seccion-resumen cortar">{resumen}</span>}
        </button>
        {extra && <span className="extra">{extra}</span>}
      </div>
      <div className="seccion-cuerpo">{children}</div>
    </section>
  );
}
