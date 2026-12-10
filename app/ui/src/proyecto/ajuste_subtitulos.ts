// Lua · los subtítulos de un montaje de la IA en 16:9 o 1:1. Los estilos están
// pensados para vertical: su posición deja sitio a la interfaz de Instagram y TikTok. En otro formato el conversor
// (servidor/ajuste_subtitulos.py) guarda dónde va el bloque dentro de la zona segura, y aquí se aplica encima del estilo. El
// tamaño es el del estilo (alto_pct del alto del lienzo). Se usa al compilar, así la vista previa y la exportación son
// lo mismo.
import type { EstiloRotulo } from '../motor/tipos';
import type { Subtitulos } from './modelo';

/** El estilo con el ajuste de formato de la pista, o el mismo si no tiene */
export function estiloSubtitulos(E: EstiloRotulo | undefined, cfg: Subtitulos): EstiloRotulo | undefined {
  const y = cfg.ajuste?.y;
  if (!E || y === undefined || !Number.isFinite(y)) return E;
  return { ...E, posicion_y_pct: Math.max(5, Math.min(95, y)) };
}
