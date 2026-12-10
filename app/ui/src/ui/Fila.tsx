// Lua · fila de propiedad: el nombre y una barra de valor. La barra es a la vez el deslizador y el número, como
// en Blender o Figma: se arrastra para cambiarlo (con Mayús, fino), un clic sin arrastrar deja escribir el número, y
// el tramo relleno enseña dónde está el valor entre el mínimo y el máximo (o desde el cero si el rango lo cruza).
// Antes era una pista de 3 px con un botón de 12 y el número aparte: pequeño, apretado y con tres cosas que mirar.
//   <Fila nombre="Volumen" valor={vol} min={-40} max={12} paso={0.5} texto={dbTexto(vol)} unidad="dB" porDefecto={0}
//     cambiar={(v) => hacer('Volumen', ..., `vol-${id}`)} prueba="volumen" />
// Arrastrar el nombre a los lados cambia el valor (con Mayús, fino). Doble clic en el nombre vuelve a porDefecto.
// En el valor se escribe un número (vale la coma) y se acepta con Intro o al salir; Escape lo deja como estaba;
// flechas arriba y abajo suben o bajan un paso (diez con Mayús). Sin min y max no hay deslizador.
// Con hijos en vez de valor sirve para cualquier control en la misma rejilla: <Fila nombre="Estilo"><Desplegable .../></Fila>
// data-prueba: el deslizador lleva prueba y el campo del valor `${prueba}-valor`, como antes en el inspector.
import { useRef, useState, type CSSProperties, type PointerEvent as EvPuntero, type ReactNode } from 'react';

export type PropsFila = {
  nombre: string;
  valor?: number;
  min?: number;
  max?: number;
  paso?: number;
  /** cómo se ve el valor; por defecto el número con coma */
  texto?: string;
  /** unidad en gris dentro del campo (si texto no la lleva ya) */
  unidad?: string;
  cambiar?: (v: number) => void;
  porDefecto?: number;
  prueba?: string;
  desactivada?: boolean;
  /** el deslizador va de min a max aunque el valor escrito pueda salirse (por ejemplo una escala de 0 a 400) */
  libre?: boolean;
  /** escala logarítmica del deslizador (zoom, velocidad) */
  log?: boolean;
  children?: ReactNode;
  className?: string;
  tip?: string;
};

const decimales = (p: number) => (String(p).split('.')[1] ?? '').length;
export const numTexto = (v: number, paso = 1) => v.toFixed(Math.min(3, decimales(paso))).replace('.', ',').replace(/^-/, '−');
export const leerNum = (s: string): number | null => {
  const v = parseFloat(s.replace('−', '-').replace(',', '.').replace(/[^\d.+-]/g, ''));
  return isNaN(v) ? null : v;
};

export default function Fila({ nombre, valor, min, max, paso = 1, texto, unidad, cambiar, porDefecto, prueba, desactivada, libre, log, children, className, tip }: PropsFila) {
  const arr = useRef<{ x: number; v: number; movido: boolean } | null>(null);
  const barra = useRef<{ x: number; v: number; movido: boolean; izq: number; ancho: number } | null>(null);
  const campo = useRef<HTMLInputElement>(null);
  const [editando, setEditando] = useState(false);
  const hayDesl = valor !== undefined && min !== undefined && max !== undefined && !children;
  const redondear = (v: number) => {
    const r = Math.round(v / paso) * paso;
    const c = libre ? r : Math.max(min ?? -Infinity, Math.min(max ?? Infinity, r));
    return +c.toFixed(Math.min(6, decimales(paso)));
  };
  const poner = (v: number) => { if (!desactivada && cambiar) cambiar(redondear(v)); };
  const t = texto ?? (valor !== undefined ? numTexto(valor, paso) : '');
  const pct = hayDesl ? Math.max(0, Math.min(100, log
    ? (Math.log(Math.max(valor!, 1e-6)) - Math.log(min!)) / (Math.log(max!) - Math.log(min!)) * 100
    : (valor! - min!) / (max! - min!) * 100)) : 0;

  // si el rango cruza el cero (posición, rotación, volumen), el tramo azul va del cero al valor
  const cero = hayDesl && !log && min! < 0 && max! > 0 ? (0 - min!) / (max! - min!) * 100 : 0;
  const tramo = { '--a': `${Math.min(cero, pct)}%`, '--v': `${Math.max(cero, pct)}%`, '--m': `${pct}%` } as CSSProperties;

  const nombreProps = valor !== undefined && cambiar && !desactivada ? {
    onPointerDown: (e: EvPuntero<HTMLSpanElement>) => {
      if (e.button !== 0) return;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      arr.current = { x: e.clientX, v: valor, movido: false };
    },
    onPointerMove: (e: EvPuntero<HTMLSpanElement>) => {
      const a = arr.current; if (!a) return;
      const dx = e.clientX - a.x;
      if (!a.movido && Math.abs(dx) < 3) return;
      a.movido = true;
      const rango = min !== undefined && max !== undefined ? max - min : paso * 100;
      poner(a.v + dx * (rango / 240) * (e.shiftKey ? 0.1 : 1));
    },
    onPointerUp: () => { arr.current = null; },
    onDoubleClick: () => { if (porDefecto !== undefined) poner(porDefecto); },
  } : {};

  const desdeX = (x: number, b: NonNullable<typeof barra.current>, fino: boolean) => {
    if (fino) return b.v + (x - b.x) * ((max! - min!) / Math.max(1, b.ancho)) * 0.1;
    const fr = Math.max(0, Math.min(1, (x - b.izq) / Math.max(1, b.ancho)));
    return log ? Math.exp(Math.log(min!) + fr * (Math.log(max!) - Math.log(min!))) : min! + fr * (max! - min!);
  };
  const barraProps = cambiar && !desactivada ? {
    onPointerDown: (e: EvPuntero<HTMLDivElement>) => {
      if (e.button !== 0 || document.activeElement === campo.current) return;   // escribiendo: el ratón mueve el cursor del texto
      e.preventDefault();
      const r = e.currentTarget.getBoundingClientRect();
      e.currentTarget.setPointerCapture(e.pointerId);
      barra.current = { x: e.clientX, v: valor!, movido: false, izq: r.left, ancho: r.width };
    },
    onPointerMove: (e: EvPuntero<HTMLDivElement>) => {
      const b = barra.current; if (!b) return;
      if (!b.movido && Math.abs(e.clientX - b.x) < 3) return;
      b.movido = true;
      poner(desdeX(e.clientX, b, e.shiftKey));
    },
    onPointerUp: () => {
      const b = barra.current; barra.current = null;
      if (b && !b.movido) { campo.current?.focus(); campo.current?.select(); }
    },
    onPointerCancel: () => { barra.current = null; },
  } : {};
  const entrada = (
    <input ref={campo} key={t} className="valor-p" aria-label={`${nombre}, valor`} defaultValue={t} disabled={desactivada}
      data-prueba={prueba ? `${prueba}-valor` : undefined}
      onFocus={(e) => { setEditando(true); e.target.select(); }}
      onBlur={(e) => { setEditando(false); const v = leerNum(e.target.value); if (v !== null && v !== valor) poner(v); else e.target.value = t; }}
      onKeyDown={(e) => {
        const el = e.target as HTMLInputElement;
        if (e.key === 'Enter') el.blur();
        else if (e.key === 'Escape') { el.value = t; el.blur(); e.stopPropagation(); }
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          poner((valor ?? 0) + (e.key === 'ArrowUp' ? 1 : -1) * paso * (e.shiftKey ? 10 : 1));
        }
      }} />
  );

  return (
    <div className={`fila-prop${hayDesl ? ' con-barra' : ' sin-desl'}${porDefecto !== undefined && valor !== undefined && Math.abs(valor - porDefecto) > 1e-9 ? ' cambiada' : ''}${className ? ' ' + className : ''}`}>
      <span className={`nombre-p${nombreProps.onPointerDown ? '' : ' fijo'}`} data-tip={tip ?? (porDefecto !== undefined && nombreProps.onPointerDown ? (valor !== undefined && Math.abs(valor - porDefecto) > 1e-9 ? `${nombre} en azul: cambiado. Doble clic para volver a como estaba` : `${nombre}. Arrastra para cambiar, doble clic para restablecer`) : undefined)} {...nombreProps}>{nombre}</span>
      {hayDesl ? (
        <div className={`barra-valor${editando ? ' editando' : ''}${desactivada ? ' desactivada' : ''}`} style={tramo} role="slider" aria-label={nombre}
          aria-valuemin={min} aria-valuemax={max} aria-valuenow={valor} aria-valuetext={`${t}${unidad ? ' ' + unidad : ''}`} data-prueba={prueba}
          data-tip={editando ? undefined : 'Arrastra para cambiar, con Mayús más fino. Pulsa para escribir'} {...barraProps}>
          <span className="barra-relleno" aria-hidden /><span className="barra-marca" aria-hidden />
          {entrada}
          {unidad && <span className="unidad">{unidad}</span>}
        </div>
      ) : children ?? (valor !== undefined && (
        <label className="valor-envol">
          {entrada}
          {unidad && <span className="unidad">{unidad}</span>}
        </label>
      ))}
    </div>
  );
}
