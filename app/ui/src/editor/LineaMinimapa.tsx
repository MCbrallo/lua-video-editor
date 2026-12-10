// Lua · minimapa de la secuencia. Una franja fina encima de la regla con todo el montaje en pequeño,
// cada pista en su color, el cabezal y la zona que se ve. Arrastrar la zona mueve la vista; pulsar fuera la centra
// ahí. Con 15 min de montaje y 1280 de ancho, sirve para saber dónde se está sin alejar el zoom.
import { useMemo, useRef } from 'react';
import { colorPista, type SecuenciaP } from '../proyecto/modelo';

export function Minimapa({ s, anchoContenido, ancho, scroll, xCabezal, x0, z, irScroll }: {
  s: SecuenciaP;
  /** ancho de todo el contenido de los carriles, en píxeles */
  anchoContenido: number;
  /** ancho visible de los carriles (el del minimapa es el mismo) */
  ancho: number;
  scroll: number;
  xCabezal: number;
  x0: number;
  z: number;
  irScroll: (px: number) => void;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const k = ancho / Math.max(ancho, anchoContenido);
  const vis = { left: scroll * k, width: Math.max(6, ancho * k) };
  const todo = anchoContenido <= ancho + 1;

  // Los clips de cada pista que se tocan a esta escala van en una sola barra, y se guardan mientras no
  // cambie el montaje ni el zoom. Antes eran un elemento por clip y se pintaban en cada fotograma: con 1 h y 3.000
  // clips, 3.000 elementos y 140 ms de cada 6 s al reproducir
  const barras = useMemo(() => {
    const fila_ = 8 / Math.max(1, s.pistas.length), alto = Math.max(1, fila_ - (s.pistas.length > 4 ? 0 : 1));
    const tramos = s.pistas.map(() => [] as [number, number][]);
    const indice = new Map(s.pistas.map((p, i) => [p.id, i]));
    for (const c of s.clips) {
      const i = indice.get(c.pista); if (i === undefined) continue;
      const a = (x0 + c.en * z) * k; tramos[i].push([a, a + Math.max(1, c.dur * z * k)]);
    }
    const out: JSX.Element[] = [];
    tramos.forEach((L, i) => {
      if (!L.length) return;
      const [, bd] = colorPista(s.pistas[i]);
      L.sort((a, b) => a[0] - b[0]);
      let [a, b] = L[0];
      const poner = () => out.push(<i key={`${i}-${out.length}`} style={{ left: a, width: b - a, top: 1 + i * fila_, height: alto, background: bd }} />);
      for (let j = 1; j < L.length; j++) { if (L[j][0] <= b + 1) b = Math.max(b, L[j][1]); else { poner(); [a, b] = L[j]; } }
      poner();
    });
    return out;
  }, [s.clips, s.pistas, x0, z, k]);

  const abajo = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || todo) return;
    e.stopPropagation();
    const r = caja.current!.getBoundingClientRect(), x = e.clientX - r.left;
    // dentro de la zona visible se arrastra desde donde se cogió; fuera, la zona se centra en el ratón
    const off = x >= vis.left && x <= vis.left + vis.width ? x - vis.left : vis.width / 2;
    const ir = (cx: number) => irScroll(Math.max(0, (cx - r.left - off) / k));
    ir(e.clientX);
    const mover = (ev: PointerEvent) => ir(ev.clientX);
    const soltar = () => { window.removeEventListener('pointermove', mover); window.removeEventListener('pointerup', soltar); };
    window.addEventListener('pointermove', mover); window.addEventListener('pointerup', soltar);
  };

  return (
    <div className="minimapa-fila">
      <div className="esq" />
      <div className={`minimapa ${todo ? 'todo' : ''}`} ref={caja} onPointerDown={abajo} data-prueba="minimapa"
        data-tip={todo ? 'Todo el montaje está a la vista' : 'Arrastra la zona clara para moverte por el montaje'}>
        {barras}
        {!todo && <b className="zona" style={vis} />}
        <span className="cab" style={{ transform: `translateX(${xCabezal * k}px)` }} />
      </div>
    </div>
  );
}
