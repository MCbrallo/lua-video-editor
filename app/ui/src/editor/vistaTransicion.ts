// Lua · vistas pequeñas de las transiciones para la pestaña. Un solo contexto WebGL2 para todas: pinta la
// transición entre dos imágenes de muestra y la copia al lienzo de cada fila. Las de gl-transitions usan su mismo
// sombreador que pintar(), así la vista es lo que saldrá. Las básicas (fundido, empujes, zoom y giro) se dibujan aquí
// con un sombreador equivalente, porque en pintar() son movimiento de capas y no un sombreador.
import { GL } from '../motor/transicionesGL';
import { CABECERA_EF, EFECTO } from '../motor/efectos';

const BASICAS: Record<string, string> = {
  fundido: 'vec4 transition(vec2 uv) { return mix(getFromColor(uv), getToColor(uv), progress); }',
  negro: 'vec4 transition(vec2 uv) { float p = smoothstep(0.0, 1.0, progress); return p < 0.5 ? mix(getFromColor(uv), vec4(0,0,0,1), p * 2.0) : mix(vec4(0,0,0,1), getToColor(uv), p * 2.0 - 1.0); }',
  blanco: 'vec4 transition(vec2 uv) { float p = progress; return p < 0.5 ? mix(getFromColor(uv), vec4(1), p * 2.0) : mix(vec4(1), getToColor(uv), p * 2.0 - 1.0); }',
  izquierda: 'vec4 transition(vec2 uv) { float e = smoothstep(0.0, 1.0, progress); float x = uv.x + e; return x < 1.0 ? getFromColor(vec2(x, uv.y)) : getToColor(vec2(x - 1.0, uv.y)); }',
  derecha: 'vec4 transition(vec2 uv) { float e = smoothstep(0.0, 1.0, progress); float x = uv.x - e; return x >= 0.0 ? getFromColor(vec2(x, uv.y)) : getToColor(vec2(x + 1.0, uv.y)); }',
  arriba: 'vec4 transition(vec2 uv) { float e = smoothstep(0.0, 1.0, progress); float y = uv.y - e; return y >= 0.0 ? getFromColor(vec2(uv.x, y)) : getToColor(vec2(uv.x, y + 1.0)); }',
  abajo: 'vec4 transition(vec2 uv) { float e = smoothstep(0.0, 1.0, progress); float y = uv.y + e; return y < 1.0 ? getFromColor(vec2(uv.x, y)) : getToColor(vec2(uv.x, y - 1.0)); }',
  zoom: `vec4 transition(vec2 uv) { float e = smoothstep(0.0, 1.0, progress);
    vec4 a = getFromColor((uv - 0.5) / (1.0 + 0.35 * e) + 0.5); vec2 q = (uv - 0.5) / (0.85 + 0.15 * e) + 0.5;
    vec4 b = all(greaterThanEqual(q, vec2(0))) && all(lessThanEqual(q, vec2(1))) ? getToColor(q) : vec4(0);
    return mix(a, b, e); }`,
  giro: `vec2 girar(vec2 uv, float g, float k) { float c = cos(g), s = sin(g); vec2 d = (uv - 0.5) * vec2(ratio, 1.0); d = mat2(c, -s, s, c) * d / k; return d / vec2(ratio, 1.0) + 0.5; }
    vec4 dentro(vec4 c, vec2 q) { return all(greaterThanEqual(q, vec2(0))) && all(lessThanEqual(q, vec2(1))) ? c : vec4(0); }
    vec4 transition(vec2 uv) { float e = smoothstep(0.0, 1.0, progress);
      vec2 qa = girar(uv, radians(12.0 * e), 1.0 + 0.15 * e), qb = girar(uv, radians(-12.0 * (1.0 - e)), 1.15 - 0.15 * e);
      return mix(dentro(getFromColor(qa), qa), dentro(getToColor(qb), qb), e); }`,
};

const ANCHO = 128, ALTO = 80;
let gl: WebGL2RenderingContext | null = null, lienzo: HTMLCanvasElement | null = null, buf: WebGLBuffer | null = null;
const progs = new Map<string, WebGLProgram | null>();

function muestra(paleta: [string, string], dibujo: (x: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = ANCHO * 2; c.height = ALTO * 2;
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, 0, c.height); g.addColorStop(0, paleta[0]); g.addColorStop(1, paleta[1]);
  x.fillStyle = g; x.fillRect(0, 0, c.width, c.height); dibujo(x);
  return c;
}

function iniciar(): WebGL2RenderingContext | null {
  if (gl) return gl;
  lienzo = document.createElement('canvas'); lienzo.width = ANCHO; lienzo.height = ALTO;
  gl = lienzo.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true });
  if (!gl) return null;
  // la A, un atardecer cálido con sol; la B, un mar frío con montes
  const a = muestra(['#F6B26B', '#C2410C'], (x) => { x.fillStyle = '#FDE68A'; x.beginPath(); x.arc(170, 96, 34, 0, 7); x.fill(); x.fillStyle = '#7C2D12'; x.fillRect(0, 124, 256, 36); });
  const b = muestra(['#7DD3FC', '#1D4E89'], (x) => { x.fillStyle = '#0F2A44'; x.beginPath(); x.moveTo(0, 160); x.lineTo(70, 70); x.lineTo(130, 130); x.lineTo(190, 60); x.lineTo(256, 140); x.lineTo(256, 160); x.fill(); });
  // la C, para los efectos: un paisaje con cielo, sol, montes y prado, para que se note el color, el grano y los bordes
  const c = muestra(['#5FA8E0', '#F7C58A'], (x) => {
    x.fillStyle = '#FFF4C2'; x.beginPath(); x.arc(186, 62, 20, 0, 7); x.fill();
    x.fillStyle = '#3E5C76'; x.beginPath(); x.moveTo(0, 110); x.lineTo(60, 58); x.lineTo(110, 96); x.lineTo(170, 44); x.lineTo(256, 104); x.lineTo(256, 160); x.lineTo(0, 160); x.fill();
    x.fillStyle = '#4F8A3C'; x.fillRect(0, 118, 256, 42);
    x.fillStyle = '#C0392B'; x.fillRect(40, 102, 26, 22); x.fillStyle = '#FFFFFF'; x.fillRect(48, 110, 8, 14);
  });
  [a, b, c].forEach((img, i) => {
    const t = gl!.createTexture()!; gl!.activeTexture(gl!.TEXTURE0 + (i === 2 ? 3 : i)); gl!.bindTexture(gl!.TEXTURE_2D, t);
    gl!.pixelStorei(gl!.UNPACK_FLIP_Y_WEBGL, true);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, img);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
  });
  buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.viewport(0, 0, ANCHO, ALTO);
  return gl;
}

function programa(id: string): WebGLProgram | null {
  if (progs.has(id)) return progs.get(id)!;
  const g = gl!, t = GL.get(id), cuerpo = t ? t.glsl.replace(/^\s*#version.*$/m, '') : BASICAS[id];
  if (!cuerpo) { progs.set(id, null); return null; }
  const fs = `#version 300 es
precision highp float;
in vec2 v_uv; out vec4 lua_color;
uniform sampler2D lua_de, lua_a; uniform float progress, ratio;
vec4 getFromColor(vec2 uv) { return texture(lua_de, uv); }
vec4 getToColor(vec2 uv) { return texture(lua_a, uv); }
${cuerpo}
void main() { lua_color = transition(v_uv); }`;
  const vs = '#version 300 es\nin vec2 a_pos; out vec2 v_uv; void main() { v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }';
  const sh = (k: number, src: string) => { const x = g.createShader(k)!; g.shaderSource(x, src); g.compileShader(x); return x; };
  const p = g.createProgram()!; g.attachShader(p, sh(g.VERTEX_SHADER, vs)); g.attachShader(p, sh(g.FRAGMENT_SHADER, fs)); g.linkProgram(p);
  if (!g.getProgramParameter(p, g.LINK_STATUS)) { console.warn('vista de transición', id, g.getProgramInfoLog(p)); progs.set(id, null); return null; }
  g.useProgram(p);
  g.uniform1i(g.getUniformLocation(p, 'lua_de'), 0); g.uniform1i(g.getUniformLocation(p, 'lua_a'), 1);
  g.uniform1f(g.getUniformLocation(p, 'ratio'), ANCHO / ALTO);
  for (const [k, v] of Object.entries(t?.params ?? {})) {
    const u = g.getUniformLocation(p, k); if (!u) continue;
    const tipo = t!.tipos[k] ?? 'float', a = Array.isArray(v) ? v : [Number(v)];
    if (tipo === 'bool' || tipo === 'int') g.uniform1i(u, Number(v));
    else if (tipo === 'ivec2') g.uniform2i(u, a[0], a[1]);
    else if (tipo === 'vec2') g.uniform2f(u, a[0], a[1]);
    else if (tipo === 'vec4') g.uniform4f(u, a[0], a[1], a[2], a[3]);
    else g.uniform1f(u, a[0]);
  }
  progs.set(id, p);
  return p;
}

/** Pinta la transición id en el punto p (0 a 1) en el lienzo de destino. false si no se puede */
export function pintarVista(id: string, p: number, destino: HTMLCanvasElement): boolean {
  const g = iniciar(); if (!g) return false;
  const prog = programa(id); if (!prog) return false;
  g.useProgram(prog);
  g.uniform1f(g.getUniformLocation(prog, 'progress'), p);
  const a = g.getAttribLocation(prog, 'a_pos');
  g.bindBuffer(g.ARRAY_BUFFER, buf); g.enableVertexAttribArray(a); g.vertexAttribPointer(a, 2, g.FLOAT, false, 8, 0);
  g.clearColor(0, 0, 0, 1); g.clear(g.COLOR_BUFFER_BIT);
  g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
  const x = destino.getContext('2d'); if (!x) return false;
  x.clearRect(0, 0, destino.width, destino.height);
  x.drawImage(lienzo!, 0, 0, destino.width, destino.height);
  return true;
}

// ---- Vistas de efectos y recetas ------------------------------------------------------------------------------------

const progsEf = new Map<string, WebGLProgram | null>();
let fbs: { fb: WebGLFramebuffer; tex: WebGLTexture }[] = [];

function programaEf(id: string): WebGLProgram | null {
  if (progsEf.has(id)) return progsEf.get(id)!;
  const g = gl!, e = EFECTO.get(id); if (!e) { progsEf.set(id, null); return null; }
  const vs = '#version 300 es\nin vec2 a_pos; out vec2 v_uv; void main() { v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }';
  const sh = (k: number, src: string) => { const x = g.createShader(k)!; g.shaderSource(x, src); g.compileShader(x); return x; };
  const p = g.createProgram()!; g.attachShader(p, sh(g.VERTEX_SHADER, vs));
  g.attachShader(p, sh(g.FRAGMENT_SHADER, `${CABECERA_EF}\n${e.glsl}\nvoid main() { lua_color = efecto(v_uv); }`)); g.linkProgram(p);
  if (!g.getProgramParameter(p, g.LINK_STATUS)) { console.warn('vista de efecto', id, g.getProgramInfoLog(p)); progsEf.set(id, null); return null; }
  progsEf.set(id, p);
  return p;
}

/** Pinta la imagen de muestra con una lista de efectos en el lienzo de destino */
export function pintarEfectos(lista: [string, number][], tiempo: number, destino: HTMLCanvasElement): boolean {
  const g = iniciar(); if (!g) return false;
  if (!fbs.length) fbs = [0, 1].map(() => {
    const tex = g.createTexture()!; g.activeTexture(g.TEXTURE2); g.bindTexture(g.TEXTURE_2D, tex);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, ANCHO, ALTO, 0, g.RGBA, g.UNSIGNED_BYTE, null);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
    const fb = g.createFramebuffer()!; g.bindFramebuffer(g.FRAMEBUFFER, fb); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, tex, 0);
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    return { fb, tex };
  });
  // la primera pasada lee la muestra C (unidad 3); las siguientes, la textura de la pasada anterior (unidad 2)
  const pasos = lista.length ? lista : [['bn', 0] as [string, number]];
  let fuente = 0;
  pasos.forEach(([id, i], k) => {
    const prog = programaEf(id); if (!prog) return;
    const ultimo = k === pasos.length - 1, dst = ultimo ? null : fbs[k % 2];
    g.bindFramebuffer(g.FRAMEBUFFER, dst ? dst.fb : null);
    g.useProgram(prog);
    if (fuente === 0) g.uniform1i(g.getUniformLocation(prog, 'tex'), 3);   // la muestra C, en la unidad 3
    else { g.activeTexture(g.TEXTURE2); g.bindTexture(g.TEXTURE_2D, fbs[(k - 1) % 2].tex); g.uniform1i(g.getUniformLocation(prog, 'tex'), 2); }
    g.uniform1f(g.getUniformLocation(prog, 'intensidad'), i);
    g.uniform1f(g.getUniformLocation(prog, 'tiempo'), tiempo);
    g.uniform1f(g.getUniformLocation(prog, 'ratio'), ANCHO / ALTO);
    g.uniform2f(g.getUniformLocation(prog, 'px'), 1 / ANCHO, 1 / ALTO);
    const a = g.getAttribLocation(prog, 'a_pos');
    g.bindBuffer(g.ARRAY_BUFFER, buf); g.enableVertexAttribArray(a); g.vertexAttribPointer(a, 2, g.FLOAT, false, 8, 0);
    g.clearColor(0, 0, 0, 1); g.clear(g.COLOR_BUFFER_BIT);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    fuente = 1;
  });
  g.bindFramebuffer(g.FRAMEBUFFER, null);
  const x = destino.getContext('2d'); if (!x) return false;
  x.clearRect(0, 0, destino.width, destino.height);
  x.drawImage(lienzo!, 0, 0, destino.width, destino.height);
  return true;
}
