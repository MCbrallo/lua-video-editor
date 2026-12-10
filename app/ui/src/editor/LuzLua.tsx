// Lua · la luz del propio vídeo detrás de las islas. Un lienzo de 48x27 copia el
// visor dos veces por segundo y el CSS lo desenfoca y le pone el velo. Pintar 48x27 no cuesta nada; el desenfoque lo
// hace la tarjeta gráfica. Solo con un tema de Lua, y quieto mientras la ventana no se ve
import { useEffect, useRef, type RefObject } from 'react';
import { useLua } from '../ui/apariencia';

export function LuzLua({ visor }: { visor: RefObject<HTMLCanvasElement | null> }) {
  const lua = useLua();
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!lua) return;
    const pintar = () => {
      const c = ref.current, v = visor.current;
      if (!c || !v || document.hidden || !v.width || !v.height) return;
      try { c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height); } catch { /* el lienzo del visor aún no tiene imagen */ }
    };
    pintar();
    const t = window.setInterval(pintar, 500);
    return () => window.clearInterval(t);
  }, [lua, visor]);
  if (!lua) return null;
  return (
    <div className="lua-luz" aria-hidden="true">
      <canvas ref={ref} width={48} height={27} />
      <i />
    </div>
  );
}
