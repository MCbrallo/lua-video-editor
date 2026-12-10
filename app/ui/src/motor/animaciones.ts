// Lua · animaciones de entrada, de salida y de durante de un clip, como las de CapCut. No se guardan
// como fotogramas clave sino como receta (tipo y duración), y se calculan al pintar. Así cambiar la duración del clip
// o de la animación no deja claves sueltas, y encima se puede seguir animando a mano con la transformación, que se
// suma. Las curvas son las de motor/curvas.ts, las mismas que usa el resto del motor.
import { ease } from './curvas';

export interface Animacion {
  entra?: { tipo: string; dur: number };
  sale?: { tipo: string; dur: number };
  durante?: string;
}

// Sin rebotes ni giros: animaciones que se notan poco y ayudan, no de plantilla
export const ANIM_ENTRADA: [string, string, string][] = [
  ['aparecer', 'Aparecer', 'Aparece poco a poco'],
  ['acercarse', 'Acercarse', 'Llega desde lejos y aparece'],
  ['desde-cerca', 'Desde cerca', 'Empieza grande y se coloca'],
  ['izquierda', 'Desde la izquierda', 'Entra deslizando por la izquierda'],
  ['derecha', 'Desde la derecha', 'Entra deslizando por la derecha'],
  ['abajo', 'Desde abajo', 'Sube desde abajo'],
  ['arriba', 'Desde arriba', 'Baja desde arriba'],
];
/** La salida es la misma animación al revés: «Desde la izquierda» de salida se va por la izquierda */
export const ANIM_SALIDA: [string, string, string][] = [
  ['aparecer', 'Desaparecer', 'Se va poco a poco'],
  ['acercarse', 'Alejarse', 'Se aleja y desaparece'],
  ['desde-cerca', 'Hacia cámara', 'Crece y desaparece'],
  ['izquierda', 'Por la izquierda', 'Sale deslizando por la izquierda'],
  ['derecha', 'Por la derecha', 'Sale deslizando por la derecha'],
  ['abajo', 'Por abajo', 'Cae por abajo'],
  ['arriba', 'Por arriba', 'Sube y sale por arriba'],
];
export const ANIM_DURANTE: [string, string, string][] = [
  ['acercar', 'Acercar despacio', 'Un zoom lento hacia dentro durante todo el clip (Ken Burns)'],
  ['alejar', 'Alejar despacio', 'Un zoom lento hacia fuera durante todo el clip'],
  ['deriva', 'Deriva', 'La imagen se desliza despacio de izquierda a derecha'],
  ['balanceo', 'Balanceo', 'Se mece un poco, como en la mano'],
  ['flotar', 'Flotar', 'Sube y baja muy suave'],
];

export interface Movimiento { dx: number; dy: number; k: number; rot: number; op: number }

/** u de 0 (sin entrar) a 1 (ya colocado) */
function llegada(tipo: string, u: number, m: Movimiento) {
  const e = ease('ease_out_cubic', u);
  switch (tipo) {
    case 'aparecer': m.op *= e; break;
    case 'acercarse': m.k *= 0.8 + 0.2 * e; m.op *= e; break;
    case 'desde-cerca': m.k *= 1.25 - 0.25 * e; m.op *= Math.min(1, u * 2); break;
    case 'izquierda': m.dx -= 1 - ease('ease_out_expo', u); break;
    case 'derecha': m.dx += 1 - ease('ease_out_expo', u); break;
    case 'abajo': m.dy += 1 - ease('ease_out_expo', u); break;
    case 'arriba': m.dy -= 1 - ease('ease_out_expo', u); break;
  }
}

/** Cómo mueve la animación del clip en el fotograma rel (desde su principio), de un clip de dur fotogramas */
export function animar(a: Animacion | undefined, rel: number, dur: number, fps: number): Movimiento {
  const m: Movimiento = { dx: 0, dy: 0, k: 1, rot: 0, op: 1 };
  if (!a) return m;
  if (a.durante) {
    const t = Math.min(1, Math.max(0, rel / Math.max(1, dur - 1))), s = rel / fps;
    switch (a.durante) {
      case 'acercar': m.k *= 1 + 0.12 * ease('ease_in_out', t); break;
      case 'alejar': m.k *= 1.12 - 0.12 * ease('ease_in_out', t); break;
      case 'deriva': m.dx += (t - 0.5) * 0.06; m.k *= 1.08; break;
      case 'balanceo': m.rot += 1.6 * Math.sin((2 * Math.PI * s) / 3.2); m.k *= 1.06; break;
      case 'flotar': m.dy += 0.012 * Math.sin((2 * Math.PI * s) / 2.6); m.k *= 1.04; break;
    }
  }
  // el primer fotograma de la entrada aún no se ve y el último de la salida ya no se ve
  if (a.entra && rel < a.entra.dur) llegada(a.entra.tipo, rel / Math.max(1, a.entra.dur), m);
  if (a.sale && dur - 1 - rel < a.sale.dur) llegada(a.sale.tipo, (dur - 1 - rel) / Math.max(1, a.sale.dur), m);
  return m;
}
