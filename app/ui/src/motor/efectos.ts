// Lua · efectos de imagen de los clips. Cada efecto es un sombreador que lee el clip ya pintado (en una
// textura del tamaño del lienzo, alfa premultiplicado) y devuelve el color con vec4 efecto(vec2 uv). Los escribimos
// nosotros, así no dependen de licencias de nadie. Van con una intensidad de 0 a 1, con sus parámetros con nombre
// (motor/efectosParams.ts, cambio M1) y con el tiempo del clip en segundos, y salen igual en la vista previa y en el
// MP4 porque los pinta pintar() en los dos casos.
//
// Tres clases. Los de siempre son un sombreador. Los de «mover» no pintan: mueven la capa como la transformación
// (cámara en mano, zoom a una zona), así se suman a lo demás y ganan el desenfoque de movimiento. «Obturador» regula
// ese desenfoque en el clip. Los que necesitan un desenfoque ancho piden la pirámide (cambio M2) con `borrosa`, y la
// leen en el sombreador como textura `borrosa`.
//
// Las coordenadas. uv va de 0 a 1 con la y hacia arriba. aPx(uv) da el píxel del lienzo con la y hacia abajo, como
// la transformación. enCapa(uv) da el punto dentro del clip (0 a 1, y hacia abajo), así el foco, la lupa y el marco
// siguen al clip aunque se mueva o se acerque. Los tamaños van en fracción del lado corto del lienzo (U) o del alto,
// nunca en píxeles sueltos, para que la vista previa (más pequeña) y la exportación se vean igual.
//
// Las recetas son combinaciones con nombre (Cine, Vintage…) que se ponen de una vez y luego se tocan una a una.
import { declarar, type Param } from './efectosParams';
import { bezier } from './curvas';
import type { ValoresParam } from './tipos';

export interface Movimiento2D { dx: number; dy: number; k: number; rot: number }
export interface Efecto {
  id: string; nombre: string; explica: string; grupo: string; defecto: number; glsl: string;
  params?: Param[];
  /** mover: cambia la colocación de la capa. obturador: el desenfoque de movimiento del clip. Sin clase, sombreador */
  clase?: 'mover' | 'obturador';
  /** clase mover: cuánto mueve en el segundo t del clip (dx y dy en fracción del lienzo, k escala, rot en grados) */
  mover?: (v: Record<string, number>, i: number, t: number, durS: number) => Movimiento2D;
  /** M2: el desenfoque ancho que el sombreador lee en `borrosa`, como sigma en fracción del alto. 0, sin pirámide */
  borrosa?: (v: Record<string, number>, i: number) => number;
  /** M2: lo que se desenfoca, si no es el clip tal cual (las luces para el resplandor). Define vec4 previo(vec2 uv) */
  previo?: string;
  /** No sale en las listas, pero sigue disponible para quien la pida */
  oculto?: boolean;
}
export interface Receta { id: string; nombre: string; explica: string; efectos: [string, number][]; oculto?: boolean }
export interface EfectoClip { tipo: string; intensidad: number; p?: ValoresParam }

export const GRUPOS_EF: [string, string][] = [['recetas', 'Looks'], ['color', 'Color'], ['imagen', 'Imagen'], ['encuadre', 'Encuadre'], ['estilo', 'Con estilo'], ['movimiento', 'Movimiento']];

/** Lo que tienen todos los efectos. La textura, la intensidad, el tiempo y la duración del clip en segundos, la
 *  proporción y el tamaño del lienzo, el tamaño de un píxel en uv, la capa (centro y tamaño en píxeles del lienzo y
 *  su giro) y la textura desenfocada de la pirámide. recto() quita el premultiplicado para tocar el color y pre() lo
 *  vuelve a poner */
export const CABECERA_EF = `#version 300 es
precision highp float;
in vec2 v_uv; out vec4 lua_color;
uniform sampler2D tex, borrosa; uniform float intensidad, tiempo, duracion, ratio, capa_giro; uniform vec2 px, lienzo; uniform vec4 capa;
vec4 leer(vec2 uv) { return texture(tex, uv); }
vec3 recto(vec4 c) { return c.a > 0.0 ? c.rgb / c.a : vec3(0.0); }
vec4 pre(vec3 rgb, float a) { return vec4(clamp(rgb, 0.0, 1.0) * a, a); }
float azar(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// azar estable para coordenadas grandes (píxeles): un hash entero
float hash(vec2 p) { uvec2 q = uvec2(ivec2(floor(p))) * uvec2(1597334673U, 3812015801U); uint n = (q.x ^ q.y) * 1597334673U; return float(n) * (1.0 / 4294967295.0); }
// ruido de valor, blando: interpola el azar de una rejilla
float ruido(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 aLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 aSrgb(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec4 borroso(vec2 uv, float r) {
  vec4 s = vec4(0.0); float w[5] = float[](1.0, 4.0, 6.0, 4.0, 1.0);
  for (int i = 0; i < 5; i++) for (int j = 0; j < 5; j++)
    s += leer(uv + vec2(float(i - 2) / ratio, float(j - 2)) * r * 0.5) * w[i] * w[j];
  return s / 256.0;
}
// del uv al píxel del lienzo (y hacia abajo) y vuelta
vec2 aPx(vec2 uv) { return vec2(uv.x, 1.0 - uv.y) * lienzo; }
vec2 dePx(vec2 p) { return vec2(p.x / lienzo.x, 1.0 - p.y / lienzo.y); }
// de un píxel del lienzo al píxel dentro de la capa, desde su centro y sin girar
vec2 aCapa(vec2 p) { vec2 d = p - capa.xy; float c = cos(capa_giro), s = sin(capa_giro); return vec2(c * d.x + s * d.y, -s * d.x + c * d.y); }
vec2 enCapaPx(vec2 uv) { return aCapa(aPx(uv)); }
// el punto del clip, de 0 a 1 con la y hacia abajo, y vuelta al uv
vec2 enCapa(vec2 uv) { return enCapaPx(uv) / capa.zw + 0.5; }
vec2 deCapa(vec2 q) { vec2 d = (q - 0.5) * capa.zw; float c = cos(capa_giro), s = sin(capa_giro); return dePx(capa.xy + vec2(c * d.x - s * d.y, s * d.x + c * d.y)); }
// distancia con signo a un rectángulo de medio tamaño b y esquinas de radio r (negativa dentro)
float rectRed(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
// la función de error (aproximación de Abramowitz y Stegun), para la sombra de un rectángulo borroso
vec2 erf2(vec2 x) { vec2 s = sign(x), a = abs(x); x = 1.0 + (0.278393 + (0.230389 + 0.078108 * (a * a)) * a) * a; x *= x; return s - s / (x * x); }
float sombraRect(vec2 p, vec2 b, float sg) { vec2 k = vec2(0.70710678 / sg); vec2 a = erf2((p + b) * k) - erf2((p - b) * k); return clamp(0.25 * a.x * a.y, 0.0, 1.0); }
float ladoCorto() { return min(lienzo.x, lienzo.y); }
`;

const color = (cuerpo: string) => `vec4 efecto(vec2 uv) { vec4 c = leer(uv); vec3 r = recto(c); float i = intensidad; ${cuerpo} return pre(r, c.a); }`;
const pct = (id: string, nombre: string, defecto: number, extra: Partial<Param> = {}): Param => ({ id, nombre, defecto, min: 0, max: 1, paso: 0.01, escala: 100, unidad: '%', ...extra });

// ---- clase mover ------------------------------------------------------------------------------------------------

/** Cámara en mano: tres senos por eje con frecuencias que no se repiten (0,23, 0,51 y 0,97 Hz), como un pulso
 *  tranquilo y no como un temblor. La escala fija que crece con la fuerza esconde los bordes */
function mano(v: Record<string, number>, i: number, t: number): Movimiento2D {
  const w = 2 * Math.PI * (v.velocidad ?? 1);
  const onda = (f: number[], fase: number[]) => 0.58 * Math.sin(w * f[0] * t + fase[0]) + 0.3 * Math.sin(w * f[1] * t + fase[1]) + 0.12 * Math.sin(w * f[2] * t + fase[2]);
  return {
    dx: i * 0.006 * onda([0.23, 0.51, 0.97], [1.3, 0.4, 2.1]),
    dy: i * 0.006 * onda([0.19, 0.57, 1.07], [0.2, 2.7, 1.1]),
    rot: i * 0.4 * onda([0.17, 0.43, 0.89], [2.2, 1.6, 0.3]),
    k: 1 + 0.03 * i,
  };
}

/** Zoom a una zona: la ventana va del encuadre entero a la zona, con «Entrada y salida» y el aumento en escala
 *  logarítmica (se siente constante). El centro se queda donde no se ven bordes */
function zona(v: Record<string, number>, i: number, t: number, durS: number): Movimiento2D {
  const curva = (u: number) => bezier(0.65, 0, 0.35, 1, u);
  let u = curva((t - v.empieza) / Math.max(0.05, v.dura));
  if (v.vuelta > 0.5) u = Math.min(u, curva((durS - t) / Math.max(0.05, v.dura)));
  // de la partida (x0, y0, aumento0; por defecto el encuadre entero, como antes) a la llegada. El aumento va en escala
  // logarítmica y el centro en línea recta. Los dos encuadres se colocan con rectángulos en el visor (ManejadoresZona)
  const Z0 = Math.max(1, 1 + ((v.aumento0 ?? 1) - 1) * i), Z = Math.max(1, 1 + (v.aumento - 1) * i);
  const k = Z0 * Math.pow(Z / Z0, u), m = 0.5 / k, x0 = v.x0 ?? 0.5, y0 = v.y0 ?? 0.5;
  const cx = Math.min(1 - m, Math.max(m, x0 + (v.x - x0) * u)), cy = Math.min(1 - m, Math.max(m, y0 + (v.y - y0) * u));
  return { dx: -(cx - 0.5) * k, dy: -(cy - 0.5) * k, k, rot: 0 };
}

const P_ZONA: Param[] = [
  pct('x', 'Horizontal', 0.5, { explica: 'Dónde está la zona, de izquierda a derecha', grupo: 'Dónde' }),
  pct('y', 'Vertical', 0.4, { explica: 'Dónde está la zona, de arriba abajo', grupo: 'Dónde' }),
  { id: 'aumento', nombre: 'Aumento', defecto: 1.8, min: 1.1, max: 4, paso: 0.05, escala: 100, unidad: '%', grupo: 'Cuánto' },
  { id: 'empieza', nombre: 'Empieza', defecto: 0.5, min: 0, max: 10, paso: 0.1, unidad: 's', explica: 'Segundos desde el principio del clip', grupo: 'Tiempo' },
  { id: 'dura', nombre: 'Dura', defecto: 0.8, min: 0.2, max: 4, paso: 0.1, unidad: 's', grupo: 'Tiempo' },
  { id: 'vuelta', nombre: 'Al final', defecto: 0, opciones: [[0, 'Se queda cerca'], [1, 'Vuelve al encuadre']], grupo: 'Cuánto' },
  // la partida (visor). Por defecto el encuadre entero, así los proyectos de antes se ven igual
  pct('x0', 'Horizontal', 0.5, { explica: 'Dónde empieza, de izquierda a derecha', grupo: 'Partida' }),
  pct('y0', 'Vertical', 0.5, { explica: 'Dónde empieza, de arriba abajo', grupo: 'Partida' }),
  { id: 'aumento0', nombre: 'Aumento', defecto: 1, min: 1, max: 4, paso: 0.05, escala: 100, unidad: '%', explica: 'Cuánto se ve de cerca al empezar. 100 % es el encuadre entero', grupo: 'Partida' },
];

// ---- parámetros compartidos ---------------------------------------------------------------------------------------

const P_ZONA_FOCO: Param[] = [
  pct('x', 'Horizontal', 0.5, { explica: 'Centro de la zona dentro del clip', grupo: 'Dónde' }), pct('y', 'Vertical', 0.5, { grupo: 'Dónde' }),
  pct('ancho', 'Ancho', 0.5, { min: 0.05, grupo: 'Tamaño' }), pct('alto', 'Alto', 0.3, { min: 0.05, grupo: 'Tamaño' }),
];

export const EFECTOS: Efecto[] = [
  // color
  { id: 'bn', nombre: 'Blanco y negro', explica: 'Quita el color', grupo: 'color', defecto: 1, glsl: color('r = mix(r, vec3(luma(r)), i);') },
  { id: 'sepia', nombre: 'Sepia', explica: 'Tono de foto antigua', grupo: 'color', defecto: 0.8,
    glsl: color('vec3 s = vec3(dot(r, vec3(0.393, 0.769, 0.189)), dot(r, vec3(0.349, 0.686, 0.168)), dot(r, vec3(0.272, 0.534, 0.131))); r = mix(r, s, i);') },
  { id: 'calido', nombre: 'Cálido', explica: 'Más naranja, como al atardecer', grupo: 'color', defecto: 0.5, glsl: color('r *= vec3(1.0 + 0.14 * i, 1.0 + 0.03 * i, 1.0 - 0.16 * i);') },
  { id: 'frio', nombre: 'Frío', explica: 'Más azul, como un día nublado', grupo: 'color', defecto: 0.5, glsl: color('r *= vec3(1.0 - 0.12 * i, 1.0 + 0.02 * i, 1.0 + 0.15 * i);') },
  { id: 'vivo', nombre: 'Vivo', explica: 'Más contraste y más color', grupo: 'color', defecto: 0.5,
    glsl: color('r = (r - 0.5) * (1.0 + 0.35 * i) + 0.5; r = mix(vec3(luma(r)), r, 1.0 + 0.5 * i);') },
  { id: 'apagado', nombre: 'Apagado', explica: 'Menos color y negros lavados, tono de película', grupo: 'color', defecto: 0.5,
    glsl: color('r = mix(vec3(luma(r)), r, 1.0 - 0.55 * i); r = (r - 0.5) * (1.0 - 0.2 * i) + 0.5 + 0.04 * i;') },
  { id: 'cine', nombre: 'Cine', explica: 'Sombras azuladas y pieles cálidas, el tono de las películas', grupo: 'color', defecto: 0.6,
    glsl: color('float l = luma(r); r = mix(r, r * vec3(0.82, 1.0, 1.12), (1.0 - l) * i * 0.7); r = mix(r, r * vec3(1.14, 1.0, 0.84), l * i * 0.7); r = (r - 0.5) * (1.0 + 0.15 * i) + 0.5;') },
  // imagen
  { id: 'vineta', nombre: 'Viñeta', explica: 'Oscurece los bordes y lleva la vista al centro', grupo: 'imagen', defecto: 0.5,
    glsl: color('float d = length((uv - 0.5) * vec2(1.0, 1.0)) * 1.414; r *= 1.0 - smoothstep(0.4, 1.1, d) * 0.85 * i;') },
  // Grano de película rehecho: ruido blando en una rejilla del tamaño del grano (1,3 px a 1080 en 35 mm y 2,4 en
  // 16 mm), nuevo en cada fotograma, más en los medios tonos (4·l·(1−l)) y casi nada en negros y blancos puros
  { id: 'grano', nombre: 'Grano de película', explica: 'Grano fino que cambia en cada fotograma y respeta las luces y las sombras', grupo: 'imagen', defecto: 0.4,
    params: [
      { id: 'formato', nombre: 'Película', defecto: 0, opciones: [[0, '35 mm, fino'], [1, '16 mm, grueso']] },
      { id: 'color', nombre: 'Color', defecto: 0, opciones: [[0, 'Gris'], [1, 'Con algo de color']] },
    ],
    glsl: `vec4 efecto(vec2 uv) { vec4 c = leer(uv); vec3 r = recto(c);
      float tam = (formato > 0.5 ? 2.4 : 1.3) * ladoCorto() / 1080.0;
      vec2 p = aPx(uv) / tam;
      float s = floor(tiempo * 60.0 + 0.5);
      vec2 o = vec2(hash(vec2(s, 17.0)), hash(vec2(s, 91.0))) * 997.0;
      float n = (ruido(p + o) - 0.5) * 0.8 + (ruido(p * 2.07 + o.yx) - 0.5) * 0.45;
      vec3 g = vec3(n);
      if (color > 0.5) g = mix(g, vec3(ruido(p + o + 37.0), ruido(p + o + 71.0), ruido(p + o + 113.0)) - 0.5, 0.55);
      float l = luma(r);
      r += g * 0.5 * intensidad * (4.0 * l * (1.0 - l) + 0.06);
      return pre(r, c.a); }` },
  // Piel más lisa y cielo recuperado. La piel se encuentra por su color (Cb y Cr de YCbCr) y se suaviza solo
  // donde la imagen ya es lisa: ojos, cejas, boca y bordes, donde la versión borrosa se aparta mucho, se quedan
  { id: 'piel', nombre: 'Piel suave', explica: 'Suaviza la piel sin tocar ojos, boca ni bordes. Mejor poco', grupo: 'imagen', defecto: 0.45,
    params: [pct('detalle', 'Detalle que queda', 0.35, { explica: 'Lo que se recupera de la textura de la piel encima de lo suavizado' })],
    borrosa: () => 0.0045,
    glsl: `vec4 efecto(vec2 uv) { vec4 c = leer(uv); vec3 r = recto(c); vec3 b = recto(texture(borrosa, uv));
      float Y = luma(r), cb = (r.b - Y) * 0.564 + 0.5, cr = (r.r - Y) * 0.713 + 0.5;
      float piel = (1.0 - smoothstep(0.07, 0.12, abs(cb - 0.41))) * (1.0 - smoothstep(0.05, 0.10, abs(cr - 0.59))) * smoothstep(0.06, 0.2, Y);
      float liso = 1.0 - smoothstep(0.035, 0.11, length(r - b));
      vec3 s = mix(r, b, intensidad * 0.9 * piel * liso);
      s += (r - b) * detalle * 0.35 * piel * liso;
      return pre(clamp(s, 0.0, 1.0), c.a); }` },
  { id: 'cielo', nombre: 'Cielo', explica: 'Recupera un cielo quemado: oscurece lo claro de arriba, como un filtro degradado', grupo: 'color', defecto: 0.5,
    params: [pct('alto', 'Hasta', 0.45, { explica: 'Dónde acaba el degradado, desde arriba' }), pct('azul', 'Azul', 0.3, { explica: 'Cuánto color le devuelve al cielo' })],
    glsl: color(`float g = 1.0 - smoothstep(max(0.02, alto - 0.3), alto, 1.0 - uv.y);   // uv.y crece hacia arriba
      float l = luma(r), w = g * smoothstep(0.45, 0.95, l) * i;
      r = mix(r, r * 0.72, w);
      r = mix(r, r * vec3(0.9, 0.98, 1.12), w * azul * 1.6);`) },
  // fuga de luz hecha aquí, sin archivos: dos manchas de luz cálida que entran por los bordes y se mueven
  // despacio, sumadas en modo trama. Cada clip la tiene en otro sitio según su duración
  { id: 'fuga', nombre: 'Fuga de luz', explica: 'Luz cálida que entra por un borde, como en la película velada', grupo: 'imagen', defecto: 0.5,
    params: [{ id: 'tono', nombre: 'Tono', defecto: 0, opciones: [[0, 'Naranja'], [1, 'Rosa'], [2, 'Dorado']] },
      pct('mueve', 'Movimiento', 0.5, { explica: 'Lo que se mueve la luz. 0, quieta' })],
    glsl: color(`vec3 t = tono < 0.5 ? vec3(1.0, 0.45, 0.12) : tono < 1.5 ? vec3(1.0, 0.32, 0.45) : vec3(1.0, 0.72, 0.28);
      float s = tiempo * (0.08 + 0.35 * mueve) + duracion * 0.37;
      vec2 a = vec2(-0.05 + 0.18 * sin(s), 0.75 + 0.2 * sin(s * 0.7 + 1.3)), b = vec2(1.05 - 0.15 * sin(s * 0.8 + 2.0), 0.2 + 0.18 * cos(s * 0.6));
      vec2 q = uv * vec2(lienzo.x / lienzo.y, 1.0); a.x *= lienzo.x / lienzo.y; b.x *= lienzo.x / lienzo.y;
      float m = exp(-dot(q - a, q - a) / 0.09) + 0.7 * exp(-dot(q - b, q - b) / 0.05);
      vec3 l = t * m * i * (0.85 + 0.15 * sin(tiempo * 3.1));
      r = 1.0 - (1.0 - r) * (1.0 - clamp(l, 0.0, 1.0));`) },
  { id: 'desenfoque', nombre: 'Desenfoque', explica: 'Suaviza la imagen entera, sin copias ni escalones', grupo: 'imagen', defecto: 0.4,
    borrosa: (_v, i) => 0.012 * i, glsl: 'vec4 efecto(vec2 uv) { return texture(borrosa, uv); }' },
  { id: 'nitidez', nombre: 'Nitidez', explica: 'Marca los bordes para que se vea más definido', grupo: 'imagen', defecto: 0.5,
    glsl: `vec4 efecto(vec2 uv) { float k = intensidad * 0.8; vec2 d = px * 1.5;
      vec4 s = leer(uv + vec2(d.x, 0)) + leer(uv - vec2(d.x, 0)) + leer(uv + vec2(0, d.y)) + leer(uv - vec2(0, d.y));
      vec4 c = leer(uv); return clamp(c * (1.0 + 4.0 * k) - s * k, 0.0, 1.0) * step(0.0001, c.a); }` },
  // Resplandor rehecho: saca las luces, las desenfoca en la pirámide (3 % del alto) y las suma en luz lineal
  { id: 'brillo', nombre: 'Resplandor', explica: 'Las luces brillan con un halo blando y neutro', grupo: 'imagen', defecto: 0.5,
    params: [pct('umbral', 'Desde', 0.6, { min: 0.2, max: 0.95, explica: 'Qué luces brillan: más alto, solo las más fuertes' }),
      { id: 'radio', nombre: 'Radio', defecto: 1, min: 0.3, max: 2.5, paso: 0.05, escala: 100, unidad: '%' }],
    borrosa: (v) => 0.03 * v.radio,
    previo: `vec4 previo(vec2 uv) { vec4 c = leer(uv); vec3 r = recto(c); return vec4(aLin(r) * smoothstep(umbral - 0.2, umbral + 0.15, luma(r)) * c.a, c.a); }`,
    glsl: `vec4 efecto(vec2 uv) { vec4 c = leer(uv); vec3 b = texture(borrosa, uv).rgb;
      vec3 r = aLin(recto(c)) + b * intensidad * 1.3; return pre(aSrgb(r), c.a); }` },
  // Halación: el halo rojizo de la película alrededor de las luces fuertes. Umbral alto y radio corto
  { id: 'halacion', nombre: 'Halación', explica: 'Un halo rojizo alrededor de las luces fuertes, como en la película', grupo: 'imagen', defecto: 0.5,
    params: [{ id: 'radio', nombre: 'Radio', defecto: 1, min: 0.3, max: 3, paso: 0.05, escala: 100, unidad: '%' }],
    borrosa: (v) => 0.006 * v.radio,
    previo: `vec4 previo(vec2 uv) { vec4 c = leer(uv); vec3 r = recto(c); return vec4(aLin(r) * smoothstep(0.7, 0.92, luma(r)) * c.a, c.a); }`,
    glsl: `vec4 efecto(vec2 uv) { vec4 c = leer(uv); vec3 b = texture(borrosa, uv).rgb;
      vec3 r = aLin(recto(c)) + luma(b) * vec3(1.0, 0.3, 0.12) * intensidad * 2.2; return pre(aSrgb(r), c.a); }` },
  { id: 'pixelar', nombre: 'Pixelar', explica: 'Cuadros grandes, para tapar algo', grupo: 'imagen', defecto: 0.5,
    glsl: 'vec4 efecto(vec2 uv) { float n = mix(160.0, 14.0, intensidad); vec2 s = vec2(1.0 / (n * ratio), 1.0 / n); return leer((floor(uv / s) + 0.5) * s); }' },
  // encuadre
  { id: 'zona', nombre: 'Zoom a una zona', explica: 'Se acerca a una parte de la imagen, un dato de un documento o de una web', grupo: 'encuadre', defecto: 1,
    clase: 'mover', mover: zona, params: P_ZONA, glsl: '' },
  { id: 'foco', nombre: 'Foco', explica: 'Deja una zona como está y oscurece el resto', grupo: 'encuadre', defecto: 0.5,
    params: [...P_ZONA_FOCO, pct('esquinas', 'Esquinas', 0.25, { grupo: 'Borde' }), pct('suavidad', 'Borde suave', 0.03, { max: 0.15, grupo: 'Borde' }),
      { id: 'fundido', nombre: 'Aparece en', defecto: 0.3, min: 0, max: 2, paso: 0.1, unidad: 's', explica: 'Entra y sale con un fundido de este tiempo', grupo: 'Tiempo' },
      pct('desenfoque', 'Desenfoque', 0, { explica: 'Desenfoca también lo de fuera', grupo: 'Fuera' }), pct('sincolor', 'Sin color', 0, { explica: 'Quita el color a lo de fuera', grupo: 'Fuera' })],
    borrosa: (v) => 0.03 * v.desenfoque,
    glsl: `vec4 efecto(vec2 uv) { vec4 c = leer(uv);
      vec2 d = (enCapa(uv) - vec2(x, y)) * capa.zw, b = vec2(ancho, alto) * capa.zw * 0.5;
      float sd = rectRed(d, b, esquinas * min(b.x, b.y)), s = max(1.0, suavidad * lienzo.y * 0.5);
      float m = smoothstep(-s, s, sd);
      if (fundido > 0.0) m *= smoothstep(0.0, fundido, tiempo) * smoothstep(0.0, fundido, duracion - tiempo);
      vec4 f = desenfoque > 0.001 ? texture(borrosa, uv) : c;
      vec3 r = recto(f); r = mix(r, vec3(luma(r)), sincolor) * (1.0 - 0.9 * intensidad);
      return mix(c, pre(r, f.a), m); }` },
  // Marco: esquinas, borde y sombra con la distancia a un rectángulo redondeado. Por defecto, radio de 16 px a 1080,
  // sombra 0 8 24 al 30 % y sin borde (catálogo C3)
  { id: 'marco', nombre: 'Marco', explica: 'Esquinas redondeadas, borde fino y sombra suave, para imagen en imagen y capturas', grupo: 'encuadre', defecto: 0.3,
    params: [
      { id: 'esquinas', nombre: 'Esquinas', defecto: 0.015, min: 0, max: 0.08, paso: 0.001, escala: 1000, unidad: '‰', grupo: 'Esquinas' },
      { id: 'borde', nombre: 'Grosor', defecto: 0, min: 0, max: 0.012, paso: 0.0005, escala: 1000, unidad: '‰', grupo: 'Borde' },
      { id: 'colorBorde', nombre: 'Color', defecto: 0xffffff, color: true, grupo: 'Borde' },
      { id: 'distancia', nombre: 'Distancia', defecto: 0.0075, min: 0, max: 0.04, paso: 0.0005, escala: 1000, unidad: '‰', grupo: 'Sombra' },
      { id: 'suavidad', nombre: 'Suavidad', defecto: 0.022, min: 0.002, max: 0.08, paso: 0.001, escala: 1000, unidad: '‰', grupo: 'Sombra' },
    ],
    glsl: `vec4 efecto(vec2 uv) { vec4 c = leer(uv); float U = ladoCorto();
      vec2 d = enCapaPx(uv), b = capa.zw * 0.5;
      float sd = rectRed(d, b, min(esquinas * U, min(b.x, b.y)));
      vec4 o = c * clamp(0.5 - sd, 0.0, 1.0);
      if (borde > 0.0) o = mix(o, vec4(colorBorde, 1.0), clamp(0.5 - sd, 0.0, 1.0) * clamp(sd + borde * U + 0.5, 0.0, 1.0));
      float a = intensidad * sombraRect(aCapa(aPx(uv) - vec2(0.0, distancia * U)), b, max(0.5, suavidad * U * 0.5));
      return o + vec4(0.0, 0.0, 0.0, a) * (1.0 - o.a); }` },
  { id: 'lupa', nombre: 'Lupa', explica: 'Un círculo que enseña ampliado un detalle, sin cortar a otro plano', grupo: 'encuadre', defecto: 1,
    params: [pct('x', 'Horizontal', 0.5, { grupo: 'Dónde' }), pct('y', 'Vertical', 0.5, { grupo: 'Dónde' }), pct('tamano', 'Tamaño', 0.16, { min: 0.04, max: 0.45, grupo: 'Lente' }),
      { id: 'aumento', nombre: 'Aumento', defecto: 2, min: 1.2, max: 5, paso: 0.05, escala: 100, unidad: '%', grupo: 'Lente' }],
    glsl: `vec4 efecto(vec2 uv) { vec4 c = leer(uv); float U = ladoCorto();
      vec2 q = enCapa(uv), cen = vec2(x, y); float l = length((q - cen) * capa.zw), R = tamano * U;
      vec4 z = leer(deCapa(cen + (q - cen) / aumento));
      float bw = max(1.0, 0.004 * U), m = clamp(R - l + 0.5, 0.0, 1.0), aro = clamp(R + bw - l + 0.5, 0.0, 1.0) * (1.0 - m);
      float so = (1.0 - smoothstep(R, R + 0.035 * U, l)) * 0.4 * (1.0 - m) * intensidad;
      vec4 o = c * (1.0 - so) + vec4(0.0, 0.0, 0.0, so);
      o = mix(o, z, m * intensidad); return mix(o, vec4(1.0), aro * intensidad); }` },
  // Pantalla dividida: el clip llena su celda (como «cubrir») con una separación. Cada clip, en su pista, elige celda
  { id: 'dividida', nombre: 'Pantalla dividida', explica: 'El clip ocupa media pantalla o un tercio. Pon otro clip encima con la otra mitad', grupo: 'encuadre', defecto: 1,
    params: [
      { id: 'lugar', nombre: 'Lugar', defecto: 0, opciones: [[0, 'Mitad izquierda'], [1, 'Mitad derecha'], [2, 'Mitad de arriba'], [3, 'Mitad de abajo'], [4, 'Tercio de arriba'], [5, 'Tercio del centro'], [6, 'Tercio de abajo']], grupo: 'Lugar' },
      { id: 'separacion', nombre: 'Separación', defecto: 0.008, min: 0, max: 0.04, paso: 0.001, escala: 1000, unidad: '‰', grupo: 'Borde' },
      { id: 'esquinas', nombre: 'Esquinas', defecto: 0, min: 0, max: 0.05, paso: 0.001, escala: 1000, unidad: '‰', grupo: 'Borde' },
    ],
    glsl: `vec4 celda() { float g = separacion * ladoCorto() * 0.5; vec2 L = lienzo; int k = int(lugar + 0.5);
        if (k == 0) return vec4(0.0, 0.0, L.x * 0.5 - g, L.y); if (k == 1) return vec4(L.x * 0.5 + g, 0.0, L.x, L.y);
        if (k == 2) return vec4(0.0, 0.0, L.x, L.y * 0.5 - g); if (k == 3) return vec4(0.0, L.y * 0.5 + g, L.x, L.y);
        if (k == 4) return vec4(0.0, 0.0, L.x, L.y / 3.0 - g); if (k == 5) return vec4(0.0, L.y / 3.0 + g, L.x, L.y * 2.0 / 3.0 - g);
        return vec4(0.0, L.y * 2.0 / 3.0 + g, L.x, L.y); }
      vec4 efecto(vec2 uv) { vec4 r = celda(); vec2 P = aPx(uv), cc = (r.xy + r.zw) * 0.5, cs = r.zw - r.xy;
        float s = max(cs.x / lienzo.x, cs.y / lienzo.y);
        vec4 c = leer(dePx(lienzo * 0.5 + (P - cc) / s));
        float sd = rectRed(P - cc, cs * 0.5, min(esquinas * ladoCorto(), 0.5 * min(cs.x, cs.y)));
        return c * clamp(0.5 - sd, 0.0, 1.0) * intensidad + leer(uv) * (1.0 - intensidad); }` },
  // Marcos de navegador y de móvil: dibujados por código, en gris neutro, sin logotipos ni formas de una marca
  { id: 'dispositivo', nombre: 'Marco de pantalla', explica: 'Envuelve una captura en una ventana de navegador o en un móvil genéricos', grupo: 'encuadre', defecto: 0.3,
    params: [
      { id: 'tipo', nombre: 'Marco', defecto: 0, opciones: [[0, 'Navegador'], [1, 'Móvil']] },
      { id: 'tema', nombre: 'Tono', defecto: 0, opciones: [[0, 'Claro'], [1, 'Oscuro']] },
    ],
    glsl: `vec4 efecto(vec2 uv) { vec4 c = leer(uv); float U = ladoCorto();
      vec2 d = enCapaPx(uv), b = capa.zw * 0.5;
      vec3 cuerpo, linea; float sdF, sdC;
      if (tipo < 0.5) {
        float hb = clamp(0.05 * capa.z, 0.03 * U, 0.09 * U), r = 0.012 * U;
        vec2 fc = vec2(0.0, -hb * 0.5), fb = b + vec2(0.0, hb * 0.5);
        sdF = rectRed(d - fc, fb, r); sdC = max(rectRed(d, b, r), -(d.y + b.y));
        cuerpo = tema < 0.5 ? vec3(0.91, 0.925, 0.937) : vec3(0.19, 0.21, 0.23);
        linea = tema < 0.5 ? vec3(0.77, 0.79, 0.81) : vec3(0.35, 0.38, 0.41);
        vec4 o = vec4(0.0);
        float enF = clamp(0.5 - sdF, 0.0, 1.0);
        vec3 col = cuerpo;
        // tres puntos a la izquierda y la barra de la dirección en el centro
        vec2 pb = d - vec2(-b.x, -b.y - hb * 0.5);
        for (int k = 0; k < 3; k++) { float dd = length(pb - vec2(hb * (0.55 + 0.42 * float(k)), 0.0)) - hb * 0.13; col = mix(col, linea, clamp(0.5 - dd, 0.0, 1.0)); }
        float dir = rectRed(d - vec2(0.0, -b.y - hb * 0.5), vec2(b.x * 0.5, hb * 0.26), hb * 0.26);
        col = mix(col, tema < 0.5 ? vec3(1.0) : vec3(0.27, 0.29, 0.32), clamp(0.5 - dir, 0.0, 1.0));
        o = vec4(col, 1.0) * enF;
        float enC = clamp(0.5 - sdC, 0.0, 1.0);
        o = mix(o, c, enC * step(0.0, d.y + b.y));
        float a = intensidad * sombraRect(aCapa(aPx(uv) - vec2(0.0, 0.008 * U)) - fc, fb, 0.012 * U);
        return o + vec4(0.0, 0.0, 0.0, a) * (1.0 - o.a);
      }
      float bz = 0.035 * min(capa.z, capa.w), rc = 0.075 * capa.z;
      sdF = rectRed(d, b + bz, rc + bz); sdC = rectRed(d, b, rc);
      cuerpo = tema < 0.5 ? vec3(0.85, 0.87, 0.89) : vec3(0.11, 0.125, 0.14);
      linea = tema < 0.5 ? vec3(0.66, 0.69, 0.72) : vec3(0.3, 0.33, 0.36);
      vec3 col = mix(cuerpo, linea, clamp(1.0 - abs(sdF + 1.5) * 0.6, 0.0, 1.0));
      vec4 o = vec4(col, 1.0) * clamp(0.5 - sdF, 0.0, 1.0);
      o = mix(o, c, clamp(0.5 - sdC, 0.0, 1.0));
      float a = intensidad * sombraRect(aCapa(aPx(uv) - vec2(0.0, 0.01 * U)), b + bz, 0.016 * U);
      return o + vec4(0.0, 0.0, 0.0, a) * (1.0 - o.a); }` },
  // Desenfoque de fondo: desenfoca lo que queda fuera de una elipse. La máscara de persona la pone modelos.ts
  { id: 'fondo', nombre: 'Desenfoque de fondo', explica: 'Desenfoca lo que rodea a la zona elegida, como un objetivo abierto', grupo: 'encuadre', defecto: 0.5,
    params: [pct('x', 'Horizontal', 0.5, { grupo: 'Dónde' }), pct('y', 'Vertical', 0.42, { grupo: 'Dónde' }), pct('ancho', 'Ancho', 0.55, { min: 0.05, grupo: 'Tamaño' }),
      pct('alto', 'Alto', 0.6, { min: 0.05, grupo: 'Tamaño' }), pct('suavidad', 'Borde suave', 0.35, { min: 0.02, grupo: 'Tamaño' })],
    borrosa: (_v, i) => 0.022 * i,
    glsl: `vec4 efecto(vec2 uv) { vec4 c = leer(uv);
      vec2 d = (enCapa(uv) - vec2(x, y)) / vec2(ancho * 0.5, alto * 0.5);
      float m = smoothstep(1.0 - suavidad, 1.0 + suavidad * 0.5, length(d));
      return mix(c, texture(borrosa, uv), m); }` },
  // con estilo
  { id: 'vhs', nombre: 'VHS', explica: 'Cinta de vídeo: colores corridos, rayas y ruido', grupo: 'estilo', defecto: 0.6,
    glsl: `vec4 efecto(vec2 uv) { float i = intensidad;
      uv.x += (azar(vec2(floor(uv.y * 180.0), floor(tiempo * 12.0))) - 0.5) * 0.006 * i;
      float o = 0.005 * i; vec4 c = leer(uv);
      vec3 r = vec3(recto(leer(uv + vec2(o, 0))).r, recto(c).g, recto(leer(uv - vec2(o, 0))).b);
      r *= 1.0 - 0.14 * i * step(0.5, fract(uv.y / px.y / 3.0));
      r += (azar(uv / px + tiempo) - 0.5) * 0.12 * i; r = mix(vec3(luma(r)), r, 1.0 - 0.25 * i);
      return pre(r, c.a); }` },
  // Colores corridos rehecho: radial, crece con la distancia al centro al cuadrado y llega al 0,4 % en las esquinas
  { id: 'aberracion', nombre: 'Colores corridos', explica: 'Un filo de color muy leve hacia las esquinas, como un objetivo', grupo: 'estilo', defecto: 0.5,
    glsl: `vec4 efecto(vec2 uv) { vec2 d = uv - 0.5, e = d * vec2(ratio, 1.0);
      vec2 o = d * dot(e, e) / (0.25 * ratio * ratio + 0.25) * 0.008 * intensidad; vec4 c = leer(uv);
      return pre(vec3(recto(leer(uv + o)).r, recto(c).g, recto(leer(uv - o)).b), c.a); }` },
  { id: 'duotono', nombre: 'Dos tonos', explica: 'Sombras azul marino y luces doradas, para portadas', grupo: 'estilo', defecto: 0.8,
    glsl: color('float l = luma(r); r = mix(r, mix(vec3(0.07, 0.15, 0.32), vec3(1.0, 0.82, 0.45), l), i);') },
  // movimiento
  { id: 'mano', nombre: 'Cámara en mano', explica: 'Un movimiento lento y natural de cámara, para fotos, capturas y planos fijos', grupo: 'movimiento', defecto: 0.6,
    clase: 'mover', mover: mano, glsl: '',
    params: [{ id: 'velocidad', nombre: 'Velocidad', defecto: 1, min: 0.3, max: 2.5, paso: 0.05, escala: 100, unidad: '%' }] },
  { id: 'rastro', nombre: 'Desenfoque de movimiento', explica: 'Rastro en lo que se mueve rápido. Ya va suave en todos los clips. A cero lo apaga', grupo: 'movimiento', defecto: 1,
    clase: 'obturador', glsl: '' },
  { id: 'temblor', nombre: 'Temblor', explica: 'La imagen tiembla, como cámara en mano nerviosa', grupo: 'movimiento', defecto: 0.4,
    glsl: `vec4 efecto(vec2 uv) { float t = floor(tiempo * 24.0); vec2 o = (vec2(azar(vec2(t, 1.0)), azar(vec2(t, 2.0))) - 0.5) * 0.03 * intensidad;
      return leer((uv - 0.5) / (1.0 + 0.04 * intensidad) + 0.5 + o); }` },
  { id: 'latido', nombre: 'Latido', explica: 'Un pequeño zoom a ritmo, dos veces por segundo', grupo: 'movimiento', defecto: 0.5,
    glsl: 'vec4 efecto(vec2 uv) { float k = 1.0 + 0.07 * intensidad * pow(0.5 + 0.5 * cos(tiempo * 12.566), 6.0); return leer((uv - 0.5) / k + 0.5); }' },
  { id: 'zoomborroso', nombre: 'Zoom borroso', explica: 'Desenfoque hacia el centro, sensación de velocidad', grupo: 'movimiento', defecto: 0.4,
    glsl: `vec4 efecto(vec2 uv) { vec4 s = vec4(0.0); vec2 d = (uv - 0.5) * 0.09 * intensidad;
      for (int k = 0; k < 12; k++) s += leer(uv - d * float(k) / 11.0); return s / 12.0; }` },
  // smash. Golpe: la entrada con fuerza de una tarjeta. Va en una capa de ajuste que empieza un poco
  // antes del corte. Hasta el corte, el cuadro se pellizca por el centro con negro puro a los lados. En el corte, lo
  // nuevo llega arrastrado desde el centro (una estela radial con mucho contraste, no una niebla), quemado de luz, más
  // cerca y temblando, y todo eso cae en unos pocos fotogramas. Medido contra «Everyone Joins The Battle»: estela de
  // tres fotogramas a 60, blancos quemados dos o tres y temblor que se apaga en cuatro o cinco. Todo en función del
  // tiempo del clip, así sale igual al exportar
  { id: 'golpe', nombre: 'Golpe', explica: 'Para entrar con fuerza en un corte. Ponlo en una capa de ajuste que empiece justo antes del corte', grupo: 'movimiento', defecto: 1,
    params: [
      { id: 'corte', nombre: 'Corte a los', defecto: 0.12, min: 0.02, max: 1, paso: 0.01, unidad: 's', grupo: 'Tiempo', explica: 'Cuándo cae el corte, desde el principio de la capa' },
      { id: 'caida', nombre: 'Dura', defecto: 1, min: 0.4, max: 3, paso: 0.05, escala: 100, unidad: '%', grupo: 'Tiempo', explica: 'Cuánto tarda en calmarse. 100 % es lo del original' },
      { id: 'lente', nombre: 'Pellizco', defecto: 0.8, min: 0, max: 1.5, paso: 0.05, escala: 100, unidad: '%', grupo: 'Antes del corte' },
      { id: 'estela', nombre: 'Estela', defecto: 0.9, min: 0, max: 1.5, paso: 0.05, escala: 100, unidad: '%', grupo: 'Después del corte', explica: 'Lo nuevo llega arrastrado desde el centro' },
      { id: 'destello', nombre: 'Luz', defecto: 0.85, min: 0, max: 1.5, paso: 0.05, escala: 100, unidad: '%', grupo: 'Después del corte', explica: 'Cuánto se quema de luz al llegar' },
      { id: 'zoom', nombre: 'Empuje', defecto: 0.3, min: 0, max: 1, paso: 0.05, escala: 100, unidad: '%', grupo: 'Después del corte', explica: 'Llega más cerca y se aleja a su sitio' },
      { id: 'sacudida', nombre: 'Temblor', defecto: 0.6, min: 0, max: 1.5, paso: 0.05, escala: 100, unidad: '%', grupo: 'Después del corte' },
      pct('cx', 'Centro', 0.5, { grupo: 'Después del corte', explica: 'De dónde sale la estela, de izquierda a derecha' }),
      pct('cy', 'Centro alto', 0.5, { grupo: 'Después del corte', explica: 'De dónde sale la estela, de arriba abajo' }),
    ],
    glsl: `vec4 efecto(vec2 uv) {
      float c = clamp(corte, 0.01, max(0.02, duracion - 0.02)), I = intensidad;
      vec2 d = uv - 0.5;
      if (tiempo < c) {
        // se estrecha a lo ancho por el centro (más en la fila del medio, nada arriba y abajo, como una X) y se acerca
        // un poco. Fuera, negro opaco: el lienzo de debajo no tiene que asomar
        float s = clamp(tiempo / c, 0.0, 1.0); s = s * s;
        float fila = 1.0 - 4.0 * d.y * d.y;
        vec2 q = vec2(d.x * (1.0 + lente * I * 1.4 * s * fila), d.y) / (1.0 + 0.12 * lente * I * s);
        vec2 u = 0.5 + q;
        if (u.x < 0.0 || u.x > 1.0) return vec4(0.0, 0.0, 0.0, 1.0);
        vec4 col = leer(clamp(u, 0.0, 1.0));
        return vec4(col.rgb, 1.0);
      }
      float k = max(0.2, caida), t = tiempo - c;
      float eE = exp(-t / (0.035 * k)), eL = exp(-t / (0.045 * k)), eZ = exp(-t / (0.09 * k)), eT = exp(-t / (0.08 * k));
      // temblor: un salto nuevo en cada fotograma (60 por segundo), que se apaga
      float fr = floor(t * 60.0);
      vec2 tb = (vec2(hash(vec2(fr, 3.0)), hash(vec2(fr, 7.0))) - 0.5) * 0.035 * sacudida * I * eT;
      vec2 C = vec2(cx, 1.0 - cy);
      vec2 q = (uv - C + tb) / (1.0 + zoom * I * 0.35 * eZ);
      // la estela: 28 muestras hacia el centro con más peso en las de fuera, que dejan rayas y no una mancha
      float L = 0.32 * estela * I * eE; vec4 acc = vec4(0.0); float pw = 0.0;
      for (int i = 0; i < 28; i++) { float f = float(i) / 27.0, w = 1.0 - 0.6 * f; acc += leer(clamp(C + q * (1.0 - L * f), 0.0, 1.0)) * w; pw += w; }
      acc /= pw;
      vec3 r = recto(acc);
      // contraste que sube con la estela (las rayas se ven nítidas) y la luz que quema: exposición, no un velo blanco
      r = (r - 0.5) * (1.0 + 0.6 * estela * I * eE) + 0.5;
      r = r * (1.0 + 1.6 * destello * I * eL) + 0.28 * destello * I * eL;
      return pre(r, acc.a); }` },
  // smash. Silueta: un halo o un borde alrededor de lo que tiene transparencia (la persona con el fondo
  // quitado, una imagen recortada). Lee la transparencia alrededor en tres anillos
  { id: 'silueta', nombre: 'Silueta', explica: 'Un halo o un borde alrededor de lo recortado, como una persona con el fondo quitado', grupo: 'estilo', defecto: 1,
    params: [
      { id: 'colorSil', nombre: 'Color', defecto: 0xffffff, color: true, grupo: 'Borde' },
      { id: 'grosor', nombre: 'Grosor', defecto: 0.012, min: 0.002, max: 0.05, paso: 0.001, escala: 1000, unidad: '‰', grupo: 'Borde' },
      { id: 'suave', nombre: 'Suavidad', defecto: 0.6, min: 0, max: 1, paso: 0.05, escala: 100, unidad: '%', grupo: 'Borde', explica: 'De un borde neto a un halo que se difumina' },
    ],
    glsl: `vec4 efecto(vec2 uv) { vec4 c = leer(uv); vec2 st = grosor * ladoCorto() * px;
      float duro = 0.0, blando = 0.0;
      for (int i = 0; i < 24; i++) { float an = float(i) * 0.2618; vec2 o = vec2(cos(an), sin(an));
        float a1 = leer(uv + o * st).a, a2 = leer(uv + o * st * 0.6).a, a3 = leer(uv + o * st * 0.3).a;
        duro = max(duro, max(a1, a2)); blando += a1 * 0.25 + a2 * 0.35 + a3 * 0.4; }
      blando = min(1.0, blando / 24.0 * 1.6);
      float a = mix(duro, blando, suave) * intensidad;
      return c + vec4(colorSil, 1.0) * a * (1.0 - c.a); }` },
];

export const RECETAS: Receta[] = [
  { id: 'r-cine', nombre: 'Cine', explica: 'Tono de película, viñeta y un poco de grano', efectos: [['cine', 0.7], ['vineta', 0.45], ['grano', 0.2]] },
  { id: 'r-pelicula', nombre: 'Película', explica: 'Tono de cine con halación en las luces, viñeta y grano fino de 35 mm', efectos: [['cine', 0.6], ['halacion', 0.35], ['vineta', 0.4], ['grano', 0.3]] },
  { id: 'r-vintage', nombre: 'Vintage', explica: 'Sepia suave, grano y bordes oscuros', efectos: [['sepia', 0.55], ['apagado', 0.4], ['grano', 0.45], ['vineta', 0.6]] },
  { id: 'r-vhs', nombre: 'Cinta VHS', explica: 'Vídeo casero de los noventa', efectos: [['vhs', 0.7], ['apagado', 0.3], ['vineta', 0.3]] },
  { id: 'r-sueno', nombre: 'Sueño', explica: 'Luces que brillan, cálido y suave, para recuerdos', efectos: [['brillo', 0.6], ['calido', 0.35], ['desenfoque', 0.15]] },
  { id: 'r-bn', nombre: 'Clásico', explica: 'Blanco y negro con grano y contraste, con fuerza', efectos: [['bn', 1], ['vivo', 0.45], ['grano', 0.35], ['vineta', 0.4]] },
  { id: 'r-verano', nombre: 'Verano', explica: 'Cálido y con mucho color', efectos: [['calido', 0.55], ['vivo', 0.45]] },
  { id: 'r-norte', nombre: 'Norte', explica: 'Frío y apagado, como Galicia en invierno', efectos: [['frio', 0.55], ['apagado', 0.4]] },
  // Emulaciones de película. Cada una, una mezcla de los efectos de siempre con su grano y su halación
  { id: 'r-35mm', nombre: 'Película 35 mm', explica: 'Cálida, con halación en las luces y grano fino. Para casi todo', efectos: [['calido', 0.25], ['cine', 0.35], ['halacion', 0.3], ['grano', 0.28], ['vineta', 0.25]] },
  { id: 'r-16mm', nombre: 'Película 16 mm', explica: 'Más grano, menos color y bordes oscuros, como un documental viejo', efectos: [['apagado', 0.35], ['grano', 0.6], ['halacion', 0.25], ['vineta', 0.5]] },
  { id: 'r-sin-blanqueo', nombre: 'Sin blanqueo', explica: 'Mucho contraste y poco color, duro y metálico', efectos: [['apagado', 0.6], ['vivo', 0.2], ['nitidez', 0.25], ['grano', 0.2]] },
  { id: 'r-documental', nombre: 'Documental limpio', explica: 'Natural, algo frío y con detalle. Para entrevistas', efectos: [['frio', 0.15], ['nitidez', 0.2], ['vineta', 0.2]] },
  { id: 'r-retrato', nombre: 'Retrato', explica: 'Piel suave, luz cálida y fondo que se apaga hacia los bordes', efectos: [['piel', 0.4], ['calido', 0.2], ['vineta', 0.35]] },
  { id: 'r-portada', nombre: 'Portada', explica: 'Dos tonos con viñeta, para un plano de título', efectos: [['duotono', 0.85], ['vineta', 0.4]] },
];

export const EFECTO = new Map(EFECTOS.map((e) => [e.id, e]));
export const RECETA = new Map(RECETAS.map((r) => [r.id, r]));
/** Lo que sale en las listas (pestaña Efectos, desplegables del inspector) */
export const EFECTOS_VISIBLES = EFECTOS.filter((e) => !e.oculto);
export const RECETAS_VISIBLES = RECETAS.filter((r) => !r.oculto);

/** El sombreador entero de un efecto: cabecera, sus uniformes y su cuerpo */
export const fuenteEfecto = (e: Efecto) => `${CABECERA_EF}\n${declarar(e.params)}\n${e.glsl}\nvoid main() { lua_color = efecto(v_uv); }`;
/** El sombreador de la pasada previa de la pirámide (las luces del resplandor) */
export const fuentePrevio = (e: Efecto) => `${CABECERA_EF}\n${declarar(e.params)}\n${e.previo}\nvoid main() { lua_color = previo(v_uv); }`;
