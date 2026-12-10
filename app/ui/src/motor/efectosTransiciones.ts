// Lua · transiciones con sombreador escritas para Lua (catálogo T1 a T6), los parámetros con nombre de las de
// gl-transitions que siguen en la lista y la lista unida que usan pintar() y las vistas. Todas definen vec4
// transition(vec2 uv) con getFromColor y getToColor como las de gl-transitions, y pasan por el mismo envoltorio
// (fuenteTransicion), en pintor.mezclar() y en la pestaña. Las nuestras no llevan licencia de nadie.
//
// El envoltorio da además `paso` (lo que avanza progress en un fotograma, para que el látigo sepa su velocidad),
// `lienzo` (tamaño en píxeles) y las dos texturas desenfocadas de la pirámide (lua_de_b y lua_a_b) para las
// que las piden con `borroso`.
import { GL, TRANSICIONES_GL } from './transicionesGL';
import { COLORES, declarar, type Param } from './efectosParams';

export interface TrSombreador {
  id: string; nombre: string; explica: string; grupo: string;
  /** cuerpo con vec4 transition(vec2 uv) */
  glsl: string;
  /** los que se tocan en el inspector, con claves */
  params: Param[];
  /** los uniformes fijos de gl-transitions que no se enseñan, con su tipo */
  fijos: Record<string, number | number[] | boolean>; tipos: Record<string, string>;
  /** M2: sigma (fracción del alto) de las texturas desenfocadas que lee, en el punto p */
  borroso?: (p: number, v: Record<string, number>) => number;
  autor: string; licencia: string;
  /** fuera de las listas (recortadas y sustituidas), los proyectos que la usan siguen igual */
  oculta?: boolean;
}

const COMUN = `
float suave(float p) { return p * p * (3.0 - 2.0 * p); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 aLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 aSrgb(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float hash12(vec2 p) { uvec2 q = uvec2(ivec2(floor(p))) * uvec2(1597334673U, 3812015801U); uint n = (q.x ^ q.y) * 1597334673U; return float(n) * (1.0 / 4294967295.0); }
// fundido en luz lineal: se pasa cada plano a lineal, se mezcla y se vuelve. Con alfa premultiplicado
vec4 mezclaLin(vec4 a, vec4 b, float e) {
  vec3 la = a.a > 0.0 ? aLin(a.rgb / a.a) * a.a : vec3(0.0), lb = b.a > 0.0 ? aLin(b.rgb / b.a) * b.a : vec3(0.0);
  vec3 l = mix(la, lb, e); float al = mix(a.a, b.a, e);
  return vec4(al > 0.0 ? aSrgb(l / al) * al : vec3(0.0), al);
}
`;

const PROPIAS: TrSombreador[] = ([
  // T1. El Film Dissolve de Premiere: las luces pasan antes y no hay bajón gris a mitad
  { id: 'pelicula-fundido', nombre: 'Fundido de película', explica: 'Un fundido en luz natural, sin el bajón gris a mitad. El más limpio', grupo: 'suaves',
    params: [], glsl: 'vec4 transition(vec2 uv) { return mezclaLin(getFromColor(uv), getToColor(uv), suave(progress)); }' },
  // Encaje por la cara: el que sale va hacia donde estará la cara del que entra y el que entra llega desde
  // donde estaba la del que sale, con un fundido de película corto en el corte. Sin cara, solo el fundido corto
  { id: 'suave', nombre: 'Corte suave', explica: 'Esconde el salto de cabeza al quitar una frase de una charla. La cara se encaja y el corte casi no se ve', grupo: 'suaves',
    params: [
      { id: 'modo', nombre: 'Cómo', defecto: 0, opciones: [[0, 'Encajar la cara'], [1, 'Solo un fundido corto']] },
      ...['cara', 'ax', 'ay', 'aa', 'bx', 'by', 'ba'].map((id): Param => ({ id, nombre: id, defecto: id === 'aa' || id === 'ba' ? 0.2 : id === 'cara' ? 0 : 0.5, interno: true })),
    ],
    glsl: `vec4 transition(vec2 uv) {
      float w = 2.0 * paso, e = smoothstep(0.5 - w, 0.5 + w, progress);
      if (cara < 0.5 || modo > 0.5) return mezclaLin(getFromColor(uv), getToColor(uv), e);
      float u = suave(progress);
      vec2 fa = vec2(ax, 1.0 - ay), fb = vec2(bx, 1.0 - by), pc = mix(fa, fb, u);
      float ps = aa * pow(ba / aa, u);
      // un poco más de zoom a mitad para que no se vean los bordes al correr los planos
      float z = 1.0 + (2.0 * max(abs(fa.x - fb.x), abs(fa.y - fb.y)) + abs(1.0 - ba / aa)) * 4.0 * u * (1.0 - u);
      vec2 q = 0.5 + (uv - 0.5) / z;
      return mezclaLin(getFromColor(fa + (q - pc) * aa / ps), getToColor(fb + (q - pc) * ba / ps), e); }` },
  // T6. Pasa primero lo claro (o lo oscuro) del plano que sale
  { id: 'luz-fundido', nombre: 'Fundido por luz', explica: 'El plano nuevo aparece primero en las luces y luego en las sombras', grupo: 'luz',
    params: [{ id: 'orden', nombre: 'Empieza por', defecto: 0, opciones: [[0, 'Lo claro'], [1, 'Lo oscuro']] }],
    glsl: `vec4 transition(vec2 uv) { vec4 a = getFromColor(uv), b = getToColor(uv);
      float l = luma(a.a > 0.0 ? a.rgb / a.a : vec3(0.0)); if (orden > 0.5) l = 1.0 - l;
      float w = 0.18, t = 1.0 + w - progress * (1.0 + 2.0 * w);
      return mix(a, b, smoothstep(t - w, t + w, l)); }` },
  // T4. Una mancha de luz cálida cruza en modo trama sobre un fundido de película. El corte cae en el pico
  { id: 'fuga', nombre: 'Fuga de luz', explica: 'Una luz cálida cruza la imagen y esconde el corte en su punto más alto', grupo: 'luz',
    params: [{ id: 'tono', nombre: 'Luz', defecto: 0, opciones: [[0, 'Cálida'], [1, 'Fría']] }, { id: 'lado', nombre: 'Entra por', defecto: 0, opciones: [[0, 'La izquierda'], [1, 'La derecha']] }],
    glsl: `float nube(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y); }
      vec4 transition(vec2 uv) {
        vec4 c = mezclaLin(getFromColor(uv), getToColor(uv), smoothstep(0.38, 0.62, progress));
        float pico = pow(sin(3.14159265 * progress), 1.5);
        vec2 q = vec2(uv.x * ratio, uv.y);
        float x0 = lado < 0.5 ? mix(-0.35, 1.05, progress) : mix(1.35, -0.05, progress);
        vec2 cen = vec2(x0 * ratio, 0.62 + 0.08 * sin(progress * 3.0));
        float n = nube(q * 2.3 + vec2(progress * 0.8, 0.0) + 7.0) * 0.6 + nube(q * 5.1 + 3.0) * 0.4;
        float r = (0.42 + 0.5 * pico) * max(1.0, ratio * 0.8);
        float l = exp(-pow(length(q - cen) / r, 2.0) * 2.0) * (0.7 + 0.6 * n);
        vec3 col = tono < 0.5 ? vec3(1.0, 0.62, 0.3) : vec3(0.6, 0.78, 1.0);
        vec3 L = clamp(col * l * pico * 1.2, 0.0, 1.0), base = c.a > 0.0 ? c.rgb / c.a : vec3(0.0);
        return vec4((1.0 - (1.0 - base) * (1.0 - L)) * c.a, c.a); }` },
  // T2. Empuje rápido con desenfoque en la dirección del barrido, proporcional a la velocidad (cero en los
  // extremos, máximo en el corte). Los bordes en espejo para que no entre negro
  { id: 'latigo', nombre: 'Látigo', explica: 'Un barrido rápido de cámara con rastro. Mejor corto, de medio segundo o menos', grupo: 'zoom',
    params: [{ id: 'direccion', nombre: 'Hacia', defecto: 0, opciones: [[0, 'La izquierda'], [1, 'La derecha'], [2, 'Arriba'], [3, 'Abajo']] },
      { id: 'fuerza', nombre: 'Rastro', defecto: 1, min: 0, max: 2, paso: 0.05, escala: 100, unidad: '%' }],
    glsl: `float ease3(float p) { return p < 0.5 ? 4.0 * p * p * p : 1.0 - pow(-2.0 * p + 2.0, 3.0) / 2.0; }
      float vel3(float p) { return p < 0.5 ? 12.0 * p * p : 3.0 * pow(-2.0 * p + 2.0, 2.0); }
      vec4 tira(vec2 uv, float o, bool ejeX, float sg) {
        float x = (ejeX ? uv.x : uv.y) + sg * o; bool a;
        if (sg > 0.0) { a = x < 1.0; if (!a) x -= 1.0; } else { a = x >= 0.0; if (!a) x += 1.0; }
        x = 1.0 - abs(1.0 - abs(x));
        vec2 q = ejeX ? vec2(x, uv.y) : vec2(uv.x, x);
        return a ? getFromColor(q) : getToColor(q); }
      vec4 transition(vec2 uv) {
        int k = int(direccion + 0.5); bool ejeX = k < 2; float sg = (k == 0 || k == 3) ? 1.0 : -1.0;
        float s = ease3(progress), v = vel3(progress) * paso * fuerza, j = hash12(gl_FragCoord.xy) - 0.5;
        vec4 acc = vec4(0.0);
        for (int i = 0; i < 24; i++) acc += tira(uv, clamp(s + v * ((float(i) + 0.5 + j) / 24.0 - 0.5), 0.0, 1.0), ejeX, sg);
        return acc / 24.0; }` },
  // T5. Desenfoque de disco como un objetivo (no de caja), leído sobre la pirámide para que no queden huecos
  { id: 'lente', nombre: 'Desenfoque de lente', explica: 'El plano se desenfoca como un objetivo y aparece el siguiente', grupo: 'zoom',
    params: [{ id: 'fuerza', nombre: 'Desenfoque', defecto: 1, min: 0.2, max: 2.5, paso: 0.05, escala: 100, unidad: '%' }],
    borroso: (p, v) => 0.02 * v.fuerza * Math.sin(Math.PI * p) * 0.35,
    glsl: `vec4 disco(sampler2D t, vec2 uv, float r) { vec4 s = vec4(0.0);
        for (int k = 0; k < 24; k++) { float a = float(k) * 2.39996323, rr = sqrt((float(k) + 0.5) / 24.0) * r; s += texture(t, uv + vec2(cos(a) / ratio, sin(a)) * rr); }
        return s / 24.0; }
      vec4 transition(vec2 uv) { float r = 0.02 * fuerza * sin(3.14159265 * progress);
        return mix(disco(lua_de_b, uv, r), disco(lua_a_b, uv, r), smoothstep(0.3, 0.7, progress)); }` },
] as Omit<TrSombreador, 'fijos' | 'tipos' | 'autor' | 'licencia'>[]).map((t) => ({ ...t, glsl: COMUN + declarar(t.params) + '\n' + t.glsl, fijos: {}, tipos: {}, autor: 'Lua', licencia: 'propia' }));

/** Los parámetros a mano de las de gl-transitions que siguen en la lista. El resto de sus uniformes, fijos */
const PARAMS_GL: Record<string, Param[]> = {
  quemado: [{ id: 'strength', nombre: 'Fuerza', defecto: 0.6, min: 0.1, max: 1.5, paso: 0.05, escala: 100, unidad: '%' }],
  gris: [{ id: 'intensity', nombre: 'Gris', defecto: 0.3, min: 0, max: 1, paso: 0.05, escala: 100, unidad: '%' }],
  choque: [{ id: 'strength', nombre: 'Fuerza', defecto: 0.4, min: 0.1, max: 1, paso: 0.05, escala: 100, unidad: '%' }],
  barrido: [{ id: 'direction', nombre: 'Hacia', defecto: 0, opciones: [[0, 'Abajo a la derecha'], [1, 'Abajo a la izquierda'], [2, 'Arriba a la derecha'], [3, 'Arriba a la izquierda']],
    vectores: { 0: [1, -1], 1: [-1, -1], 2: [1, 1], 3: [-1, 1] } },
    { id: 'smoothness', nombre: 'Borde suave', defecto: 0.5, min: 0.05, max: 1, paso: 0.05, escala: 100, unidad: '%' }],
  circulo: [{ id: 'opening', nombre: 'Círculo', defecto: 1, opciones: [[1, 'Se abre'], [0, 'Se cierra']], entero: true },
    { id: 'smoothness', nombre: 'Borde suave', defecto: 0.3, min: 0.02, max: 1, paso: 0.02, escala: 100, unidad: '%' }],
  tinta: [{ id: 'scale', nombre: 'Tamaño', defecto: 4, min: 1, max: 12, paso: 0.5 }],
};
/** Las sustituidas o recortadas (Sueño, Láminas, Desenfoque y Película quemada) */
const OCULTAS_GL = new Set(['suenyo', 'laminas', 'desenfoque', 'pelicula']);

const DE_GL: TrSombreador[] = TRANSICIONES_GL.map((t) => {
  const ps = PARAMS_GL[t.id] ?? [], mios = new Set(ps.map((p) => p.id));
  return { id: t.id, nombre: t.nombre, explica: t.explica, grupo: t.grupo, glsl: t.glsl.replace(/^\s*#version.*$/m, ''), params: ps,
    fijos: Object.fromEntries(Object.entries(t.params).filter(([k]) => !mios.has(k))), tipos: t.tipos, autor: t.autor, licencia: t.licencia, oculta: OCULTAS_GL.has(t.id) };
});

export const TR_SOMBREADOR: TrSombreador[] = [...PROPIAS, ...DE_GL];
export const TR = new Map(TR_SOMBREADOR.map((t) => [t.id, t]));

/** Los parámetros de las básicas que tienen (las demás básicas no tienen) */
const PARAMS_BASICAS: Record<string, Param[]> = {
  color: [{ id: 'color', nombre: 'Color', defecto: 0x14243a, color: true }],
};
/** Los parámetros de cualquier transición, básica o con sombreador */
export function paramsTransicion(tipo: string): Param[] {
  return TR.get(tipo)?.params ?? PARAMS_BASICAS[tipo] ?? [];
}
export { COLORES };

/** El sombreador entero de una transición, igual en pintor.mezclar() y en las vistas */
export function fuenteTransicion(t: TrSombreador): string {
  return `#version 300 es
precision highp float;
in vec2 v_uv; out vec4 lua_color;
uniform sampler2D lua_de, lua_a, lua_de_b, lua_a_b;
uniform float progress, ratio, paso;
uniform vec2 lienzo;
vec4 getFromColor(vec2 uv) { return texture(lua_de, uv); }
vec4 getToColor(vec2 uv) { return texture(lua_a, uv); }
${t.glsl}
void main() { lua_color = transition(v_uv); }`;
}

// las de gl-transitions siguen en GL por si alguien las busca por su nombre
export { GL };
