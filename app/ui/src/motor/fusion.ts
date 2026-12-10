// Lua · modos de fusión de un clip. El clip se pinta aparte (textura 5 del pintor), se copia
// lo que ya había debajo y un sombreador junta los dos con la fórmula del modo, la de la especificación de composición
// del W3C (la misma que usan Photoshop, Premiere y CapCut), con el color en sRGB como ellos. Va en pintar(), así la vista
// previa y la exportación salen iguales. Lo que no cubre el clip queda como estaba.
import type { Pintor } from './pintor';

/** [id, nombre, explicación, grupo]. Los de uso real, por grupos como en Premiere */
export const MODOS: [string, string, string, string][] = [
  ['normal', 'Normal', 'El clip tapa lo de debajo', ''],
  ['oscurecer', 'Oscurecer', 'Se queda con lo más oscuro de los dos', 'Oscurecer'],
  ['multiplicar', 'Multiplicar', 'Oscurece. El blanco desaparece, va bien para sombras y texturas', 'Oscurecer'],
  ['subexponer', 'Subexponer color', 'Oscurece con más contraste que multiplicar', 'Oscurecer'],
  ['aclarar', 'Aclarar', 'Se queda con lo más claro de los dos', 'Aclarar'],
  ['trama', 'Trama', 'Aclara. El negro desaparece, va bien para luces, humo y destellos', 'Aclarar'],
  ['sobreexponer', 'Sobreexponer color', 'Aclara con más brillo que la trama', 'Aclarar'],
  ['sumar', 'Sumar', 'Suma la luz de los dos. Fuerte, para fuegos y chispas', 'Aclarar'],
  ['superponer', 'Superponer', 'Más contraste: oscurece lo oscuro y aclara lo claro de debajo', 'Contraste'],
  ['luz_suave', 'Luz suave', 'Como superponer, más suave', 'Contraste'],
  ['luz_fuerte', 'Luz fuerte', 'Como superponer, mandando el clip', 'Contraste'],
  ['diferencia', 'Diferencia', 'Resta un color del otro. Lo igual queda negro', 'Diferencia'],
  ['exclusion', 'Exclusión', 'Como diferencia, con menos contraste', 'Diferencia'],
  ['tono', 'Tono', 'El tono del clip con la saturación y la luz de debajo', 'Color'],
  ['saturacion', 'Saturación', 'La saturación del clip con el tono y la luz de debajo', 'Color'],
  ['color', 'Color', 'El color del clip con la luz de debajo. Para teñir', 'Color'],
  ['luminosidad', 'Luminosidad', 'La luz del clip con el color de debajo', 'Color'],
];
export const GRUPOS_FUSION = [...new Set(MODOS.map((m) => m[3]).filter(Boolean))];
const NUM = new Map(MODOS.map((m, i) => [m[0], i]));
export const nombreFusion = (id: string | undefined) => MODOS.find((m) => m[0] === (id ?? 'normal'))?.[1] ?? 'Normal';

const VS = `#version 300 es
in vec2 a_pos; out vec2 v_uv;
void main() { v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float;
in vec2 v_uv; out vec4 o;
uniform sampler2D capa, fondo; uniform int modo;
float lum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
vec3 recorta(vec3 c) { float l = lum(c), n = min(min(c.r, c.g), c.b), x = max(max(c.r, c.g), c.b);
  if (n < 0.0) c = l + (c - l) * l / max(l - n, 1e-6); if (x > 1.0) c = l + (c - l) * (1.0 - l) / max(x - l, 1e-6); return c; }
vec3 conLum(vec3 c, float l) { return recorta(c + (l - lum(c))); }
float sat(vec3 c) { return max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b); }
vec3 conSat(vec3 c, float s) {
  float x = max(max(c.r, c.g), c.b), n = min(min(c.r, c.g), c.b);
  return x > n ? (c - n) * s / (x - n) : vec3(0.0);
}
float esquiva(float b, float s) { return b == 0.0 ? 0.0 : s >= 1.0 ? 1.0 : min(1.0, b / (1.0 - s)); }
float quema(float b, float s) { return b >= 1.0 ? 1.0 : s <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b) / s); }
float fuerte(float b, float s) { return s <= 0.5 ? b * 2.0 * s : 1.0 - (1.0 - b) * (1.0 - (2.0 * s - 1.0)); }
float suave(float b, float s) {
  float d = b <= 0.25 ? ((16.0 * b - 12.0) * b + 4.0) * b : sqrt(b);
  return s <= 0.5 ? b - (1.0 - 2.0 * s) * b * (1.0 - b) : b + (2.0 * s - 1.0) * (d - b);
}
vec3 mezcla(vec3 b, vec3 s) {
  if (modo == 1) return min(b, s);
  if (modo == 2) return b * s;
  if (modo == 3) return vec3(quema(b.r, s.r), quema(b.g, s.g), quema(b.b, s.b));
  if (modo == 4) return max(b, s);
  if (modo == 5) return b + s - b * s;
  if (modo == 6) return vec3(esquiva(b.r, s.r), esquiva(b.g, s.g), esquiva(b.b, s.b));
  if (modo == 7) return min(b + s, 1.0);
  if (modo == 8) return vec3(fuerte(s.r, b.r), fuerte(s.g, b.g), fuerte(s.b, b.b));
  if (modo == 9) return vec3(suave(b.r, s.r), suave(b.g, s.g), suave(b.b, s.b));
  if (modo == 10) return vec3(fuerte(b.r, s.r), fuerte(b.g, s.g), fuerte(b.b, s.b));
  if (modo == 11) return abs(b - s);
  if (modo == 12) return b + s - 2.0 * b * s;
  if (modo == 13) return conLum(conSat(s, sat(b)), lum(b));
  if (modo == 14) return conLum(conSat(b, sat(s)), lum(b));
  if (modo == 15) return conLum(s, lum(b));
  if (modo == 16) return conLum(b, lum(s));
  return s;
}
void main() {
  vec4 s = texture(capa, v_uv), b = texture(fondo, v_uv);
  if (s.a <= 0.0) { o = b; return; }
  vec3 cs = s.rgb / s.a, cb = b.a > 0.0 ? b.rgb / b.a : vec3(0.0);
  // la fórmula general con alfa premultiplicado: donde no hay nada debajo, el clip tal cual
  vec3 c = s.rgb * (1.0 - b.a) + b.rgb * (1.0 - s.a) + s.a * b.a * clamp(mezcla(cb, cs), 0.0, 1.0);
  o = vec4(c, s.a + b.a - s.a * b.a);
}`;

interface Recursos { prog: WebGLProgram; vao: WebGLVertexArrayObject; fondoRgb?: WebGLTexture; fondoRgba?: WebGLTexture; w: number; h: number; loc: Record<string, WebGLUniformLocation | null> }
const porGl = new WeakMap<WebGL2RenderingContext, Recursos>();

function recursos(gl: WebGL2RenderingContext, w: number, h: number): Recursos {
  let r = porGl.get(gl);
  if (!r) {
    const sh = (t: number, src: string) => { const x = gl.createShader(t)!; gl.shaderSource(x, src); gl.compileShader(x);
      if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(`fusión: ${gl.getShaderInfoLog(x)}`); return x; };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`fusión: ${gl.getProgramInfoLog(prog)}`);
    // un objeto de vértices propio: así no se tocan los atributos que usa el pintor
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 8, 0);
    gl.bindVertexArray(null);
    r = { prog, vao, w, h, loc: { capa: gl.getUniformLocation(prog, 'capa'), fondo: gl.getUniformLocation(prog, 'fondo'), modo: gl.getUniformLocation(prog, 'modo') } };
    porGl.set(gl, r);
  }
  return r;
}

/** La copia de lo de debajo. El lienzo no tiene alfa y WebGL2 no deja copiarlo a una textura con más canales (lo mismo
 *  que en aRangoVideo), así que hay una en RGB para el lienzo y otra en RGBA para las texturas aparte */
function fondo(gl: WebGL2RenderingContext, r: Recursos, conAlfa: boolean): WebGLTexture {
  const k = conAlfa ? 'fondoRgba' : 'fondoRgb';
  if (!r[k]) {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
    const f = conAlfa ? gl.RGBA : gl.RGB;
    gl.texImage2D(gl.TEXTURE_2D, 0, f, r.w, r.h, 0, f, gl.UNSIGNED_BYTE, null);
    r[k] = t;
  }
  return r[k]!;
}

/** Pinta lo que haga pintarCapa() con el modo de fusión. Con el normal (o sin modo) lo pinta tal cual */
export function conFusion(pintor: Pintor, modo: string | undefined, pintarCapa: () => void) {
  const n = NUM.get(modo ?? 'normal') ?? 0;
  if (n === 0) { pintarCapa(); return; }
  const gl = pintor.gl, antes = pintor.destino;
  pintor.aparteEmpezar(5);
  pintarCapa();
  pintor.volverA(antes);
  const r = recursos(gl, pintor.ancho, pintor.alto);
  const fb = fondo(gl, r, antes !== null);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, fb);
  gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, pintor.ancho, pintor.alto);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, pintor.texturaAparte(5));
  gl.useProgram(r.prog);
  gl.uniform1i(r.loc.capa, 0); gl.uniform1i(r.loc.fondo, 1); gl.uniform1i(r.loc.modo, n);
  // el resultado ya lleva lo de debajo: se escribe sin mezclar
  gl.disable(gl.BLEND);
  gl.bindVertexArray(r.vao);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.bindVertexArray(null);
  gl.enable(gl.BLEND);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null);
  gl.activeTexture(gl.TEXTURE0);
  pintor.dejarComoEstaba();
}
