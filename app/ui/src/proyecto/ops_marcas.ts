// Lua · operaciones sobre la secuencia, parte «marcas»: marcadores, entrada y salida, pistas y formato. Sale de ops.ts, que sigue exportándolo todo.
import { nuevoId, type SecuenciaP } from './modelo';
import { pista } from './ops_base';

// marcadores, entrada y salida
export function ponerMarcador(s: SecuenciaP, f: number, texto = '', color = 'azul', autor = 'usuario'): string {
  f = Math.max(0, Math.round(f));
  const ya = s.marcadores.find((m) => m.f === f);
  if (ya) return ya.id;
  const m = { id: nuevoId('m'), f, texto, color, autor };
  s.marcadores.push(m); s.marcadores.sort((a, b) => a.f - b.f);
  return m.id;
}
export function cambiarMarcador(s: SecuenciaP, id: string, cambios: { texto?: string; color?: string; f?: number; dur?: number | null }) {
  const m = s.marcadores.find((x) => x.id === id); if (!m) return;
  if (cambios.dur !== undefined) { const d = Math.round(cambios.dur ?? 0); if (d >= 1) m.dur = d; else delete m.dur; }
  if (cambios.f !== undefined) { const f = Math.max(0, Math.round(cambios.f)); if (s.marcadores.some((x) => x.f === f && x.id !== id)) return; m.f = f; }
  if (cambios.texto !== undefined) m.texto = cambios.texto;
  if (cambios.color !== undefined) m.color = cambios.color;
  s.marcadores.sort((a, b) => a.f - b.f);
}
export const quitarMarcador = (s: SecuenciaP, id: string) => { s.marcadores = s.marcadores.filter((m) => m.id !== id); };
export const marcadorJunto = (s: SecuenciaP, f: number, lado: 1 | -1) =>
  (lado > 0 ? s.marcadores.find((m) => m.f > f) : [...s.marcadores].reverse().find((m) => m.f < f));

export function ponerEntrada(s: SecuenciaP, f: number) {
  const r = { ...(s.rango ?? {}) }; r.en = Math.max(0, Math.round(f));
  if (r.sal !== undefined && r.sal <= r.en) delete r.sal;
  s.rango = r;
}
export function ponerSalida(s: SecuenciaP, f: number) {
  const r = { ...(s.rango ?? {}) }; r.sal = Math.max(1, Math.round(f));
  if (r.en !== undefined && r.en >= r.sal) delete r.en;
  s.rango = r;
}
export const quitarRango = (s: SecuenciaP) => { delete s.rango; };

/** Cortes de la secuencia (bordes de clips), para ir al corte anterior o siguiente con ↑ y ↓. */
export function corteJunto(s: SecuenciaP, f: number, lado: 1 | -1) {
  const cortes = [...new Set(s.clips.flatMap((c) => [c.en, c.en + c.dur]))].sort((a, b) => a - b);
  return lado > 0 ? cortes.find((x) => x > f) : [...cortes].reverse().find((x) => x < f);
}

// pistas
export function alternarPista(s: SecuenciaP, id: string, cual: 'oculta' | 'bloqueada' | 'silenciada' | 'solo') {
  const p = pista(s, id); if (!p) return;
  if (p[cual]) delete p[cual]; else p[cual] = true;
}
export function cambiarPista(s: SecuenciaP, id: string, cambios: { nombre?: string; color?: string | null; alto?: number | null }) {
  const p = pista(s, id); if (!p) return;
  if (cambios.nombre !== undefined && cambios.nombre.trim()) p.nombre = cambios.nombre.trim().slice(0, 40);
  if (cambios.color === null) delete p.color; else if (cambios.color) p.color = cambios.color;
  if (cambios.alto === null) delete p.alto; else if (cambios.alto) p.alto = Math.max(20, Math.min(160, Math.round(cambios.alto)));
}
/** Mueve una pista a la posición `a` (arrastrando su cabecera). */
export function colocarPista(s: SecuenciaP, id: string, a: number) {
  const i = s.pistas.findIndex((p) => p.id === id); if (i < 0) return;
  const [p] = s.pistas.splice(i, 1);
  s.pistas.splice(Math.max(0, Math.min(s.pistas.length, a)), 0, p);
}

/** Cambia las proporciones (y si se da, la cadencia) de la secuencia. Los clips no se tocan: el vídeo se encaja al
 *  pintar. Es la única puerta: la usan el inspector, la cabecera, las recetas, el primer vídeo y la IA, así el
 *  nombre de la secuencia y lo de «elegido» no dependen de quién lo cambia. `elegido` false solo para el cambio
 *  automático del primer vídeo, que no debe impedir el siguiente */
export function cambiarFormato(s: SecuenciaP, ancho: number, alto: number, o: { fps?: [number, number]; elegido?: boolean } = {}) {
  s.formato = { ...s.formato, ancho: Math.round(ancho / 2) * 2, alto: Math.round(alto / 2) * 2, ...(o.fps ? { fps: o.fps } : {}) };
  if (o.elegido !== false) s.formatoElegido = true;
  // el nombre solo cambia si es el que se puso solo: con varias secuencias, el que eligió el usuario se respeta (entrega)
  if (['Horizontal', 'Vertical', 'Cuadrado'].includes(s.nombre)) s.nombre = ancho > alto ? 'Horizontal' : ancho < alto ? 'Vertical' : 'Cuadrado';
}
/** Formatos de secuencia. Los horizontales más anchos que 16:9 van a 1920 de ancho y los demás a 1080 en el lado
 *  corto, como se entregan. `uhd`, el tamaño en 4K, solo donde tiene sentido (los horizontales) */
export const FORMATOS: { id: string; nombre: string; ancho: number; alto: number; uhd?: [number, number] }[] = [
  { id: '9:16', nombre: 'Vertical 9:16', ancho: 1080, alto: 1920 },
  { id: '16:9', nombre: 'Horizontal 16:9', ancho: 1920, alto: 1080, uhd: [3840, 2160] },
  { id: '1:1', nombre: 'Cuadrado 1:1', ancho: 1080, alto: 1080 },
  { id: '4:5', nombre: 'Retrato 4:5', ancho: 1080, alto: 1350 },
  { id: '3:4', nombre: 'Clásico vertical 3:4', ancho: 1080, alto: 1440 },
  { id: '4:3', nombre: 'Clásico 4:3', ancho: 1440, alto: 1080, uhd: [2880, 2160] },
  { id: '1,85:1', nombre: 'Panorámico 1,85:1', ancho: 1920, alto: 1038, uhd: [3840, 2076] },
  { id: '2:1', nombre: 'Ancho 2:1', ancho: 1920, alto: 960, uhd: [3840, 1920] },
  { id: '2,35:1', nombre: 'Cine 2,35:1', ancho: 1920, alto: 818, uhd: [3840, 1634] },
];
