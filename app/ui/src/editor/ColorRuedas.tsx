// Lua · ruedas de color: sombras, medios, luces y global, como en DaVinci. Cada rueda lleva un punto que
// se arrastra hacia el color que se quiere añadir (más lejos, más color; con Mayús, fino) y una barra de luminancia
// debajo. Doble clic en la rueda vuelve al centro; doble clic en la barra, a cero. Los colores del aro salen de la
// misma cuenta que el sombreador (deRueda), así el punto va hacia el color que aparece en la imagen.
import { useMemo, useRef } from 'react';
import { deRueda } from '../motor/colorClip';
import { numTexto } from '../ui/Fila';

const fondos = new Map<number, string>();
/** El aro de color de una rueda de lado d, en suave: el gris claro del inspector en el centro y el color hacia el borde */
function fondo(d: number): string {
  const k = Math.round(d * (window.devicePixelRatio || 1));
  let u = fondos.get(k);
  if (u) return u;
  const c = document.createElement('canvas'); c.width = c.height = k;
  const x = c.getContext('2d')!, img = x.createImageData(k, k), R = k / 2;
  for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) {
    const px = (i + 0.5 - R) / R, py = (R - j - 0.5) / R, r = Math.hypot(px, py), o = (j * k + i) * 4;
    if (r > 1) { img.data[o + 3] = 0; continue; }
    const v = deRueda(px / (r || 1), py / (r || 1)), m = Math.max(...v.map(Math.abs));
    const t = Math.min(1, r) * 0.62;
    for (let q = 0; q < 3; q++) img.data[o + q] = Math.round(255 * ((1 - t) * 0.93 + t * (0.5 + 0.45 * v[q] / m)));
    img.data[o + 3] = r > 0.985 ? Math.round(255 * (1 - r) / 0.015) : 255;   // borde suave
  }
  x.putImageData(img, 0, 0);
  u = c.toDataURL(); fondos.set(k, u);
  return u;
}

export function Rueda({ nombre, x, y, l, d, cambiar, prueba, tip }: {
  nombre: string; x: number; y: number; l: number; d: number;
  /** los valores nuevos y si es el mismo gesto (para unir en un paso de deshacer) */
  cambiar: (x: number, y: number, l: number, gesto: string) => void; prueba: string; tip?: string;
}) {
  const caja = useRef<HTMLDivElement>(null), barra = useRef<HTMLDivElement>(null);
  const arr = useRef<{ gesto: string; x0: number; y0: number; px: number; py: number } | null>(null);
  const arrL = useRef<{ gesto: string; x0: number; l0: number } | null>(null);
  const url = useMemo(() => fondo(d), [d]);
  const R = d / 2;
  const lim = (a: number, b: number) => { const r = Math.hypot(a, b); return r > 1 ? [a / r, b / r] : [a, b]; };
  const cambiada = Math.abs(x) + Math.abs(y) > 1e-4;
  return (
    <div className="col-rueda" data-prueba={prueba}>
      <div className="col-rueda-n" data-tip={tip}>{nombre}</div>
      <div ref={caja} className="col-rueda-aro" style={{ width: d, height: d, backgroundImage: `url(${url})` }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          const g = `rueda-${prueba}-${Date.now()}`;
          // clic fuera del punto: el punto salta ahí. Sobre el punto: se arrastra desde donde está
          const r = caja.current!.getBoundingClientRect(), qx = (e.clientX - r.left - R) / R, qy = (R - (e.clientY - r.top)) / R;
          const sobre = Math.hypot(qx - x, qy - y) * R < 8;
          const [a, b] = sobre ? [x, y] : lim(qx, qy);
          arr.current = { gesto: g, x0: e.clientX, y0: e.clientY, px: a, py: b };
          if (!sobre) cambiar(a, b, l, g);
        }}
        onPointerMove={(e) => {
          const a = arr.current; if (!a) return;
          const k = e.shiftKey ? 0.15 : 1;
          const [nx, ny] = lim(a.px + ((e.clientX - a.x0) / R) * k, a.py - ((e.clientY - a.y0) / R) * k);
          cambiar(+nx.toFixed(3), +ny.toFixed(3), l, a.gesto);
        }}
        onPointerUp={() => { arr.current = null; }}
        onDoubleClick={() => cambiar(0, 0, l, `rueda-${prueba}-${Date.now()}`)}>
        <i className="col-rueda-cruz" />
        <b className={`col-rueda-punto${cambiada ? ' movido' : ''}`} style={{ left: R + x * R, top: R - y * R }} />
      </div>
      <div ref={barra} className="col-rueda-l" role="slider" aria-label={`Luminancia de ${nombre.toLowerCase()}`} aria-valuemin={-100} aria-valuemax={100} aria-valuenow={Math.round(l * 100)}
        tabIndex={0} data-prueba={`${prueba}-l`} data-tip="Arrastra a los lados. Doble clic, a cero"
        onPointerDown={(e) => { if (e.button !== 0) return; (e.currentTarget as Element).setPointerCapture(e.pointerId); arrL.current = { gesto: `ruedal-${prueba}-${Date.now()}`, x0: e.clientX, l0: l }; }}
        onPointerMove={(e) => { const a = arrL.current; if (!a) return; const v = Math.max(-1, Math.min(1, a.l0 + ((e.clientX - a.x0) / d) * (e.shiftKey ? 0.2 : 1.5))); cambiar(x, y, +v.toFixed(2), a.gesto); }}
        onPointerUp={() => { arrL.current = null; }}
        onDoubleClick={() => cambiar(x, y, 0, `ruedal-${prueba}-${Date.now()}`)}
        onKeyDown={(e) => { const p = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0; if (p) { e.preventDefault(); cambiar(x, y, Math.max(-1, Math.min(1, +(l + p * (e.shiftKey ? 0.1 : 0.01)).toFixed(2))), `ruedal-${prueba}-tecla`); } }}>
        <span className="col-rueda-lleno" style={{ left: `${50 + Math.min(0, l) * 50}%`, width: `${Math.abs(l) * 50}%` }} />
        <span className="num">{numTexto(Math.round(l * 100))}</span>
      </div>
    </div>
  );
}
