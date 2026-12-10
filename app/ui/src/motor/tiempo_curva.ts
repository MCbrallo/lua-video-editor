// Lua · velocidad en curva en el motor. La curva se resuelve al compilar en una tabla: para
// cada fotograma del clip, cuántos segundos de la fuente lleva leídos desde su principio. El vídeo lee ahí
// (tiempoFuente en pintar.ts) y el audio suena con la velocidad que sale de la misma tabla, así la vista previa y la
// exportación leen los mismos sitios.

/** Segundos de la fuente en el fotograma k del clip (con decimales). Fuera del clip (lo que pide una transición) sigue
 *  la pendiente del borde, y el tope de la fuente lo pone fuenteMax */
export function enTabla(t: number[], k: number): number {
  const n = t.length;
  if (n === 1) return t[0];
  if (k <= 0) return t[0] + k * (t[1] - t[0]);
  if (k >= n - 1) return t[n - 1] + (k - n + 1) * (t[n - 1] - t[n - 2]);
  const i = Math.floor(k), u = k - i;
  return t[i] + (t[i + 1] - t[i]) * u;
}

/** Programa un audio con su curva: la velocidad del búfer en cada fotograma es la pendiente de la tabla (el tono cambia
 *  como una cinta). k0 es el fotograma del clip donde empieza a sonar y n cuántos suenan. Devuelve false si no hay
 *  bastante para una curva y el clip sigue por el camino de siempre */
export function sonarConCurva(n: AudioBufferSourceNode, tabla: number[], desde: number, k0: number, cuantos: number, a0: number, fps: number): boolean {
  if (tabla.length < 2 || cuantos < 1) return false;
  const v: number[] = [];
  for (let k = 0; k <= Math.ceil(cuantos); k++) {
    const x = k0 + k;
    v.push(Math.max(0.05, Math.min(16, (enTabla(tabla, x + 1) - enTabla(tabla, x)) * fps)));
  }
  if (v.length < 2) v.push(v[0]);
  const dur = cuantos / fps;
  n.playbackRate.setValueCurveAtTime(Float32Array.from(v), a0, Math.max(1e-3, dur));
  n.start(a0, Math.max(0, desde + enTabla(tabla, k0)));
  n.stop(a0 + dur);
  return true;
}
