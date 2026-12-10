// Lua · la Luna en fase (base.py fase). Para cantidades y procesos, nunca para sí o no: 0 es luna nueva y 1 llena.
// Se dibuja el disco en sombra con su aro y encima la parte iluminada, que crece de derecha a izquierda
export function FaseLuna({ f, d = 14 }: { f: number; d?: number }) {
  const x = Math.max(0, Math.min(1, f)), R = d / 2, c = R;
  const rx = Math.abs(1 - 2 * x) * R, sw = x < 0.5 ? 0 : 1;
  const lit = `M${c} ${c - R}A${R} ${R} 0 0 1 ${c} ${c + R}A${rx.toFixed(2)} ${R} 0 0 ${sw} ${c} ${c - R}z`;
  return (
    <svg className="fase-luna" width={d + 2} height={d + 2} viewBox={`-1 -1 ${d + 2} ${d + 2}`} aria-hidden="true">
      <circle cx={c} cy={c} r={R} fill="var(--fase-sombra)" stroke="var(--fase-aro)" strokeWidth=".9" />
      {x > 0.01 && <path d={lit} fill="var(--fase-luz)" />}
    </svg>
  );
}
