// Lua · croma. Quita un color de fondo (el verde o el azul de una tela) por su croma, la
// parte del color que no es luz, así una sombra sobre la tela se va igual que la tela iluminada. Tolerancia (cuánto se
// parece un color al elegido para irse), suavidad del borde, quitar el reflejo del color en lo que queda (el verde que
// la tela tira sobre el pelo y los hombros) y ver la máscara en blanco y negro para ajustar.
//
// Va como un efecto más del clip, justo después de la entrada de color de la cámara y antes de los efectos, en pintar():
// lo mismo en la vista previa y en la exportación. Ver la máscara es una ayuda del visor y solo se pinta en sus lienzos
// (nunca en la exportación, que pinta en un lienzo fuera de pantalla).
import { CABECERA_EF } from './efectos';
import { valoresEn, type Param } from './efectosParams';
import type { ValoresParam } from './tipos';

export interface Croma { color: number; p?: ValoresParam; ver?: boolean }

const pct = (id: string, nombre: string, defecto: number, explica: string): Param =>
  ({ id, nombre, defecto, min: 0, max: 1, paso: 0.01, escala: 100, unidad: '%', explica });
export const PARAMS_CROMA: Param[] = [
  pct('tolerancia', 'Tolerancia', 0.3, 'Cuánto se puede parecer un color al elegido para quitarse. Súbela hasta que se vaya toda la tela'),
  pct('suavidad', 'Suavidad', 0.15, 'Lo suave del borde entre lo que se queda y lo que se va. Para el pelo y lo que se mueve'),
  pct('reflejo', 'Quitar reflejo', 0.5, 'Quita el tono de la tela que queda en la piel, el pelo y los bordes'),
];
/** Los colores de tela de siempre, para empezar sin cuentagotas */
export const TELAS: [number, string][] = [[0x00b140, 'Verde de croma'], [0x0047bb, 'Azul de croma']];

// Cb y Cr de BT.709. La distancia entre dos colores se mide solo ahí, sin la luz
const GLSL = `
uniform vec3 clave; uniform float tolerancia, suavidad, reflejo, ver;
vec2 cbcr(vec3 c) { return vec2(dot(c, vec3(-0.1146, -0.3854, 0.5)), dot(c, vec3(0.5, -0.4542, -0.0458))); }
vec4 efecto(vec2 uv) {
  vec4 c = leer(uv);
  if (c.a <= 0.0) return c;
  vec3 r = recto(c);
  vec2 K = cbcr(clave);
  // la media de la distancia en tres por tres: el ruido del vídeo no deja puntos sueltos en el borde
  float d = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
    vec4 x = leer(uv + vec2(float(i), float(j)) * px);
    d += x.a > 0.0 ? distance(cbcr(x.rgb / x.a), K) : 1.0;
  }
  d /= 9.0;
  float t = tolerancia * 0.4, s = max(suavidad * 0.3, 0.002);
  float a = smoothstep(t, t + s, d);
  // el reflejo: lo que el croma del píxel tira hacia el de la tela se quita, conservando la luz
  float y = dot(r, vec3(0.2126, 0.7152, 0.0722));
  vec2 q = cbcr(r), k = length(K) > 1e-4 ? normalize(K) : vec2(0.0);
  q -= k * max(dot(q, k), 0.0) * reflejo;
  vec3 o = vec3(y + 1.5748 * q.y, y - 0.1873 * q.x - 0.4681 * q.y, y + 1.8556 * q.x);
  if (ver > 0.5) return vec4(vec3(a), 1.0) * c.a;
  return pre(o, c.a * a);
}`;
const FUENTE = `${CABECERA_EF}\n${GLSL}\nvoid main() { lua_color = efecto(v_uv); }`;

/** El croma de un clip en rel con la forma de los efectos de pintor.conEfectos, o null si no tiene. lienzo: dónde se
 *  pinta, para enseñar la máscara solo en el visor */
export function efectoCroma(c: Croma | undefined, rel: number, lienzo: unknown) {
  if (!c) return null;
  const v = valoresEn(PARAMS_CROMA, c.p, rel), n = c.color;
  const ver = !!c.ver && typeof HTMLCanvasElement !== 'undefined' && lienzo instanceof HTMLCanvasElement;
  return { clave: 'croma', fs: FUENTE, u: { clave: [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255], tolerancia: v.tolerancia, suavidad: v.suavidad, reflejo: v.reflejo, ver: ver ? 1 : 0 } };
}
