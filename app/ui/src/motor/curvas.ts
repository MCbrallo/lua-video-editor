// Curvas y fotogramas clave, las mismas que el compositor .
import type { Clave, Curva } from './tipos';

export function ease(c: Curva | undefined, u: number): number {
  u = Math.min(1, Math.max(0, u));
  // los tiradores puestos a mano en el editor de curvas (editor/CurvasEditor.tsx)
  if (c && c.startsWith('b:')) { const [a, b, x, y] = c.slice(2).split(',').map(Number); return bezier(a, b, x, y, u); }
  switch (c) {
    case undefined: case 'lineal': return u;
    case 'mantener': return 0;
    case 'ease_in': return u * u;
    case 'ease_out': return 1 - (1 - u) ** 2;
    case 'ease_in_out': return u * u * (3 - 2 * u);
    case 'ease_out_cubic': return 1 - (1 - u) ** 3;
    case 'ease_in_cubic': return u ** 3;
    case 'ease_out_back': { const k = 1.70158; return 1 + (k + 1) * (u - 1) ** 3 + k * (u - 1) ** 2; }
    // las de Lua, no están en el motor de antes: las fórmulas de siempre (Penner), escritas aquí
    case 'ease_in_out_cubic': return u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
    case 'ease_out_expo': return u >= 1 ? 1 : 1 - 2 ** (-10 * u);
    case 'ease_out_elastic': return u <= 0 ? 0 : u >= 1 ? 1 : 2 ** (-10 * u) * Math.sin((u * 10 - 0.75) * (2 * Math.PI) / 3) + 1;
    case 'ease_out_bounce': {
      const n = 7.5625, d = 2.75;
      if (u < 1 / d) return n * u * u;
      if (u < 2 / d) { const v = u - 1.5 / d; return n * v * v + 0.75; }
      if (u < 2.5 / d) { const v = u - 2.25 / d; return n * v * v + 0.9375; }
      const v = u - 2.625 / d; return n * v * v + 0.984375;
    }
    // un muelle amortiguado que llega en u = 1 (pasa un poco y vuelve)
    case 'resorte': return u >= 1 ? 1 : 1 - Math.exp(-6 * u) * Math.cos(u * 3.5 * Math.PI) * (1 - u);
    // las tres cúbicas con nombre del catálogo (sección 1), con los mismos cuatro números que en CSS
    case 'suave': return bezier(0.25, 0.1, 0.25, 1, u);
    case 'salida_rapida': return bezier(0.16, 1, 0.3, 1, u);
    case 'entrada_salida': return bezier(0.65, 0, 0.35, 1, u);
  }
  return u;
}

/** Curva cúbica de Bézier de (0,0) a (1,1) con los puntos de control (x1,y1) y (x2,y2), como cubic-bezier() de CSS.
 *  Busca el t cuya x es u (Newton y, si no converge, bisección) y devuelve su y */
export function bezier(x1: number, y1: number, x2: number, y2: number, u: number): number {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  const bx = (t: number) => ((1 - 3 * x2 + 3 * x1) * t + (3 * x2 - 6 * x1)) * t * t + 3 * x1 * t;
  const by = (t: number) => ((1 - 3 * y2 + 3 * y1) * t + (3 * y2 - 6 * y1)) * t * t + 3 * y1 * t;
  const dx = (t: number) => 3 * (1 - 3 * x2 + 3 * x1) * t * t + 2 * (3 * x2 - 6 * x1) * t + 3 * x1;
  let t = u;
  for (let i = 0; i < 8; i++) {
    const e = bx(t) - u, d = dx(t);
    if (Math.abs(e) < 1e-7) return by(t);
    if (Math.abs(d) < 1e-6) break;
    t -= e / d;
  }
  let a = 0, b = 1; t = u;
  for (let i = 0; i < 40; i++) { const x = bx(t); if (Math.abs(x - u) < 1e-7) break; if (x < u) a = t; else b = t; t = (a + b) / 2; }
  return by(t);
}

/** La curva de una clave rige el tramo que llega a ella. */
export function valor(claves: Clave[] | undefined, f: number, defecto: number): number {
  if (!claves || claves.length === 0) return defecto;
  if (claves.length === 1 || f <= claves[0][0]) return claves[0][1];
  for (let i = 0; i < claves.length - 1; i++) {
    const a = claves[i], b = claves[i + 1];
    if (f <= b[0]) {
      const u = (f - a[0]) / Math.max(1e-9, b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * ease(b[2] as Curva | undefined, u);
    }
  }
  return claves[claves.length - 1][1];
}
