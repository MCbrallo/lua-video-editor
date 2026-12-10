// Lua · elegir en el visor la zona que se sigue (seguimiento). Una capa encima del lienzo del visor, sin
// tocar Visor.tsx: se coloca donde está el lienzo en la pantalla. Al elegir, se arrastra un recuadro; después enseña
// la caja seguida en el fotograma del cabezal, para ver si el seguimiento va bien.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Clip, Proyecto } from '../proyecto/modelo';
import { aCapaYLienzo, deLienzo, puntoEn } from '../motor/modelos';

type Caja = [number, number, number, number];

export function ElegirZona({ c, P, fps, cabezal, eligiendo, listo, cancelar }: {
  c: Clip; P: Proyecto; fps: number; cabezal?: () => number; eligiendo: boolean; listo: (caja: Caja, f: number) => void; cancelar: () => void;
}) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [f, setF] = useState(0);
  const [arrastre, setArrastre] = useState<[number, number, number, number] | null>(null);
  const ult = useRef('');
  // dónde está el lienzo y en qué fotograma está el cabezal, mirado en cada cuadro (el visor puede moverse o hacer zoom)
  useEffect(() => {
    let id = 0;
    const mirar = () => {
      const el = document.querySelector('canvas[data-prueba="visor"]') as HTMLCanvasElement | null;
      const r = el?.getBoundingClientRect() ?? null, k = cabezal?.() ?? 0;
      const firma = r ? `${r.x}|${r.y}|${r.width}|${r.height}|${k}` : `-|${k}`;
      if (firma !== ult.current) { ult.current = firma; setRect(r); setF(k); }
      id = requestAnimationFrame(mirar);
    };
    id = requestAnimationFrame(mirar);
    return () => cancelAnimationFrame(id);
  }, [cabezal]);
  useEffect(() => {
    if (!eligiendo) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); cancelar(); } };
    window.addEventListener('keydown', tecla, true);
    return () => window.removeEventListener('keydown', tecla, true);
  }, [eligiendo, cancelar]);
  const r = c.recurso ? P.recursos[c.recurso] : undefined, s = P.secuencias[0];
  if (!rect || !r) return null;
  const W = s.formato.ancho, H = s.formato.alto, dentro = f >= c.en && f < c.en + c.dur, rel = Math.min(Math.max(0, f - c.en), c.dur - 1);
  const seg = c.modelos?.seguimiento;
  let caja: React.CSSProperties | null = null;
  if (!eligiendo && seg && dentro) {
    const t = (c.desde ? c.desde[0] / c.desde[1] : 0) + rel / fps * (c.velocidad ?? 1), p = puntoEn(seg, t);
    if (p) {
      const a = aCapaYLienzo(c, r, rel, p[0] - p[2] / 2, p[1] - p[3] / 2, W, H).lienzo, b = aCapaYLienzo(c, r, rel, p[0] + p[2] / 2, p[1] + p[3] / 2, W, H).lienzo;
      caja = { left: rect.x + Math.min(a[0], b[0]) * rect.width, top: rect.y + Math.min(a[1], b[1]) * rect.height, width: Math.abs(b[0] - a[0]) * rect.width, height: Math.abs(b[1] - a[1]) * rect.height };
    }
  }
  const fr = (e: React.PointerEvent) => [(e.clientX - rect.x) / rect.width, (e.clientY - rect.y) / rect.height] as [number, number];
  const soltar = (e: React.PointerEvent) => {
    if (!arrastre) return;
    const [x0, y0] = [arrastre[0], arrastre[1]], [x1, y1] = fr(e);
    setArrastre(null);
    if (Math.abs(x1 - x0) < 0.01 || Math.abs(y1 - y0) < 0.01) return;
    const a = deLienzo(c, r, rel, Math.min(x0, x1), Math.min(y0, y1), W, H), b = deLienzo(c, r, rel, Math.max(x0, x1), Math.max(y0, y1), W, H);
    const u0 = Math.max(0, Math.min(a[0], b[0])), v0 = Math.max(0, Math.min(a[1], b[1])), u1 = Math.min(1, Math.max(a[0], b[0])), v1 = Math.min(1, Math.max(a[1], b[1]));
    if (u1 - u0 > 0.005 && v1 - v0 > 0.005) listo([u0, v0, u1 - u0, v1 - v0], c.en + rel);
  };
  return createPortal(
    <>
      {caja && <div className="mod-caja" style={caja} data-prueba="mod-caja" />}
      {eligiendo && (
        <div className="mod-elegir" data-prueba="mod-elegir" style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
          onPointerDown={(e) => { if (!dentro) return; (e.target as HTMLElement).setPointerCapture(e.pointerId); const [x, y] = fr(e); setArrastre([x, y, x, y]); }}
          onPointerMove={(e) => { if (arrastre) { const [x, y] = fr(e); setArrastre([arrastre[0], arrastre[1], x, y]); } }}
          onPointerUp={soltar}>
          <span className="mod-elegir-aviso">{dentro ? 'Arrastra un recuadro alrededor de lo que quieres seguir. Esc para salir' : 'Pon el cabezal dentro del clip'}</span>
          {arrastre && <div className="mod-caja" style={{ position: 'absolute', left: Math.min(arrastre[0], arrastre[2]) * rect.width, top: Math.min(arrastre[1], arrastre[3]) * rect.height,
            width: Math.abs(arrastre[2] - arrastre[0]) * rect.width, height: Math.abs(arrastre[3] - arrastre[1]) * rect.height }} />}
        </div>
      )}
    </>, document.body);
}
