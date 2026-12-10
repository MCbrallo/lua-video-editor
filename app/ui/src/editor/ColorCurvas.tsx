// Lua · editor de curvas del color. Un panel limpio con la curva elegida (maestra, rojo, verde o azul) y
// sus puntos. Clic en el panel añade un punto en la curva y se arrastra en el mismo gesto. Arrastrar mueve un punto
// (los de los extremos solo arriba y abajo). Doble clic en un punto lo quita. La curva se dibuja con la misma cuenta
// que el sombreador (enCurva), así lo que se ve en el panel es lo que se aplica.
import { useRef } from 'react';
import { enCurva, MAX_PUNTOS, RECTA, type Canal, type Punto } from '../motor/colorClip';

export const CANALES: [Canal, string, string][] = [['m', 'Maestra', 'var(--tinta2)'], ['r', 'Rojo', 'var(--curva-r)'], ['g', 'Verde', 'var(--curva-g)'], ['b', 'Azul', 'var(--curva-b)']];
let gestos = 0;

export function Curvas({ canal, puntos, otras, cambiar, ancho, alto }: {
  canal: Canal; puntos: Punto[] | undefined; otras: Partial<Record<Canal, Punto[]>>;
  /** los puntos nuevos y la clave para unir los cambios de un mismo gesto en un paso de deshacer */
  cambiar: (p: Punto[], unir: string) => void; ancho: number; alto: number;
}) {
  const pt = puntos && puntos.length >= 2 ? puntos : RECTA;
  const svg = useRef<SVGSVGElement>(null);
  const arr = useRef<{ i: number; gesto: string; pt: Punto[] } | null>(null);
  const M = 6, W = ancho - 2 * M, H = alto - 2 * M;
  const aPx = (p: Punto) => [M + p[0] * W, M + (1 - p[1]) * H];
  const dePx = (e: { clientX: number; clientY: number }): Punto => {
    const r = svg.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left - M) / W)), Math.min(1, Math.max(0, 1 - (e.clientY - r.top - M) / H))];
  };
  const camino = (p: Punto[]) => {
    let d = '';
    for (let k = 0; k <= 64; k++) { const x = k / 64, [a, b] = aPx([x, Math.min(1, Math.max(0, enCurva(p, x)))]); d += `${k ? 'L' : 'M'}${a.toFixed(1)},${b.toFixed(1)}`; }
    return d;
  };
  /** mueve el punto i a q sin pasar a sus vecinos; los extremos no se mueven a los lados */
  const mover = (p: Punto[], i: number, q: Punto): Punto[] => {
    const n = p.map((x) => [...x] as Punto);
    const izq = i === 0 ? 0 : n[i - 1][0] + 0.01, der = i === n.length - 1 ? 1 : n[i + 1][0] - 0.01;
    n[i] = [i === 0 ? n[0][0] : i === n.length - 1 ? n[i][0] : Math.min(der, Math.max(izq, q[0])), q[1]];
    return n;
  };
  const color = CANALES.find((x) => x[0] === canal)![2];
  return (
    <svg ref={svg} className="col-curvas" width={ancho} height={alto} data-prueba="color-curvas"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const q = dePx(e), gesto = `curva-${canal}-${gestos++}`;
        // el punto más cercano a menos de 8 px, o uno nuevo en la curva
        const r = svg.current!.getBoundingClientRect();
        let i = pt.findIndex((p) => { const [a, b] = aPx(p); return Math.hypot(a - (e.clientX - r.left), b - (e.clientY - r.top)) < 8; });
        let n = pt;
        if (i < 0) {
          if (pt.length >= MAX_PUNTOS) return;
          const y = Math.min(1, Math.max(0, enCurva(pt, q[0])));
          n = [...pt, [q[0], y] as Punto].sort((a, b) => a[0] - b[0]);
          i = n.findIndex((p) => p[0] === q[0] && p[1] === y);
          cambiar(n, gesto);
        }
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        arr.current = { i, gesto, pt: n };
      }}
      onPointerMove={(e) => { const a = arr.current; if (!a) return; a.pt = mover(a.pt, a.i, dePx(e)); cambiar(a.pt, a.gesto); }}
      onPointerUp={() => { arr.current = null; }}
      onDoubleClick={(e) => {
        const r = svg.current!.getBoundingClientRect();
        const i = pt.findIndex((p) => { const [a, b] = aPx(p); return Math.hypot(a - (e.clientX - r.left), b - (e.clientY - r.top)) < 8; });
        if (i > 0 && i < pt.length - 1) cambiar(pt.filter((_, k) => k !== i), `curva-${canal}-${gestos++}`);
      }}>
      <rect x={M} y={M} width={W} height={H} className="col-curvas-fondo" />
      {[0.25, 0.5, 0.75].map((t) => <g key={t} className="col-curvas-rejilla"><line x1={M + t * W} y1={M} x2={M + t * W} y2={M + H} /><line x1={M} y1={M + t * H} x2={M + W} y2={M + t * H} /></g>)}
      <line x1={M} y1={M + H} x2={M + W} y2={M} className="col-curvas-diag" />
      {/* las otras curvas tocadas, en gris, para tenerlas presentes */}
      {CANALES.filter(([k]) => k !== canal && otras[k] && otras[k]!.length >= 2).map(([k, , c]) => <path key={k} d={camino(otras[k]!)} stroke={c} className="col-curvas-otra" />)}
      <path d={camino(pt)} stroke={color} className="col-curvas-linea" />
      {pt.map((p, i) => { const [a, b] = aPx(p); return <circle key={i} cx={a} cy={b} r={4} className="col-curvas-punto" stroke={color} />; })}
    </svg>
  );
}
