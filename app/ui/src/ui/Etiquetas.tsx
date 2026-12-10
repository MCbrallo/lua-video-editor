// Lua · etiquetas flotantes. Se monta una vez en main.tsx. Cualquier elemento con data-tip="Nombre" (y si quiere
// data-atajo="Ctrl+B") muestra su etiqueta a los 400 ms de pasar el ratón; si ya había una a la vista, la siguiente
// sale enseguida, como en Figma. Va debajo del elemento sin taparlo, sube si no cabe y se queda dentro de la ventana.
// Desaparece al pulsar, al usar la rueda o el teclado. data-tip-lado="arriba|abajo|derecha|izquierda" cambia el lado.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const ESPERA = 400, CALIENTE = 120, ENFRIAR = 500, HUECO = 6, BORDE = 4;
type Lado = 'arriba' | 'abajo' | 'derecha' | 'izquierda';
type Estado = { el: HTMLElement; texto: string; atajo: string | null; lado: Lado } | null;

function buscar(t: EventTarget | null): HTMLElement | null {
  const el = t instanceof Element ? t.closest<HTMLElement>('[data-tip]') : null;
  return el && el.dataset.tip ? el : null;
}

export default function Etiquetas() {
  const [e, setE] = useState<Estado>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const r = useRef({ sobre: null as HTMLElement | null, reloj: 0, ultimaVez: 0, bloqueado: null as HTMLElement | null, visible: false });

  useEffect(() => {
    const s = r.current;
    const ocultar = () => {
      clearTimeout(s.reloj);
      if (s.visible) s.ultimaVez = performance.now();
      s.visible = false; setE(null); setPos(null);
    };
    const mostrar = (el: HTMLElement) => {
      if (!el.isConnected) return;
      s.visible = true; setPos(null);
      setE({ el, texto: el.dataset.tip!, atajo: el.dataset.atajo || null, lado: (el.dataset.tipLado as Lado) || 'abajo' });
    };
    const sobre = (ev: PointerEvent) => {
      if (ev.pointerType === 'touch') return;
      const el = buscar(ev.target);
      if (el === s.sobre) return;
      s.sobre = el; clearTimeout(s.reloj);
      if (s.visible) { s.visible = false; s.ultimaVez = performance.now(); setE(null); setPos(null); }
      if (!el || el === s.bloqueado) return;
      s.bloqueado = null;
      const caliente = performance.now() - s.ultimaVez < ENFRIAR;
      s.reloj = window.setTimeout(() => mostrar(el), caliente ? CALIENTE : ESPERA);
    };
    const fuera = (ev: PointerEvent) => {
      if (!ev.relatedTarget) { s.sobre = null; s.bloqueado = null; ocultar(); }
    };
    // al pulsar se va y no vuelve hasta salir del elemento
    const pulsar = () => { if (s.sobre) s.bloqueado = s.sobre; ocultar(); s.ultimaVez = 0; };
    const tecla = (ev: KeyboardEvent) => { if (ev.key !== 'Shift' && ev.key !== 'Control' && ev.key !== 'Alt') pulsar(); };
    document.addEventListener('pointerover', sobre, true);
    document.addEventListener('pointerout', fuera, true);
    document.addEventListener('pointerdown', pulsar, true);
    document.addEventListener('wheel', pulsar, { capture: true, passive: true });
    document.addEventListener('keydown', tecla, true);
    window.addEventListener('blur', ocultar);
    window.addEventListener('resize', ocultar);
    return () => {
      clearTimeout(s.reloj);
      document.removeEventListener('pointerover', sobre, true);
      document.removeEventListener('pointerout', fuera, true);
      document.removeEventListener('pointerdown', pulsar, true);
      document.removeEventListener('wheel', pulsar, true);
      document.removeEventListener('keydown', tecla, true);
      window.removeEventListener('blur', ocultar);
      window.removeEventListener('resize', ocultar);
    };
  }, []);

  // si el elemento desaparece (se cierra un panel), la etiqueta se va con él
  useEffect(() => {
    if (!e) return;
    const id = window.setInterval(() => { if (!e.el.isConnected) { setE(null); setPos(null); r.current.visible = false; } }, 200);
    return () => clearInterval(id);
  }, [e]);

  useLayoutEffect(() => {
    if (!e || !ref.current) return;
    const a = e.el.getBoundingClientRect(), t = ref.current.getBoundingClientRect();
    const W = window.innerWidth, H = window.innerHeight;
    const cabe = {
      abajo: a.bottom + HUECO + t.height <= H - BORDE, arriba: a.top - HUECO - t.height >= BORDE,
      derecha: a.right + HUECO + t.width <= W - BORDE, izquierda: a.left - HUECO - t.width >= BORDE,
    };
    const contrario: Record<Lado, Lado> = { abajo: 'arriba', arriba: 'abajo', derecha: 'izquierda', izquierda: 'derecha' };
    const lado = cabe[e.lado] ? e.lado : cabe[contrario[e.lado]] ? contrario[e.lado] : 'abajo';
    let x: number, y: number;
    if (lado === 'abajo' || lado === 'arriba') {
      x = a.left + a.width / 2 - t.width / 2;
      y = lado === 'abajo' ? a.bottom + HUECO : a.top - HUECO - t.height;
    } else {
      y = a.top + a.height / 2 - t.height / 2;
      x = lado === 'derecha' ? a.right + HUECO : a.left - HUECO - t.width;
    }
    x = Math.max(BORDE, Math.min(W - BORDE - t.width, x));
    y = Math.max(BORDE, Math.min(H - BORDE - t.height, y));
    setPos({ x: Math.round(x), y: Math.round(y) });
  }, [e]);

  if (!e) return null;
  return createPortal(
    <div ref={ref} className="tip" role="tooltip" style={pos ? { left: pos.x, top: pos.y } : { left: -9999, top: -9999, animation: 'none' }}>
      <span>{e.texto}</span>{e.atajo && <span className="atajo">{e.atajo}</span>}
    </div>,
    document.body,
  );
}
