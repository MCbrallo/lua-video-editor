// Lua · composición con WebGL2. Es la única pieza que pone píxeles, para la vista previa y para la exportación
//. Capas de abajo arriba con alfa premultiplicado.
import { lienzosFijos } from './fijas';

const VS = `#version 300 es
in vec2 a_pos;
in vec2 a_uv;
out vec2 v_uv;
uniform vec2 u_lienzo;
void main() {
  vec2 c = a_pos / u_lienzo * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
  v_uv = a_uv;
}`;

const FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform float u_op;
out vec4 o;
void main() {
  vec4 c = texture(u_tex, v_uv);
  o = vec4(c.rgb * c.a, c.a) * u_op;
}`;

/** La cámara de una foto en 3D en un instante (motor/foto3d.ts). tx y ty, el desplazamiento por unidad de cercanía
 *  (fracción de la foto); dz, cuánto avanza la cámara (0 quieta, 0,5 media distancia al sujeto); zoom, el del objetivo;
 *  pivote, la cercanía que no se desplaza al moverse de lado; foco y desenfoque, la profundidad de campo */
export interface Camara3D { tx: number; ty: number; dz: number; zoom: number; pivote: number; foco: number; desenfoque: number }

/** Para cada punto del cuadro se busca qué punto de la foto se ve desde la cámara movida: se recorre el rayo de cerca a
 *  lejos y se para donde la superficie (la cercanía de prof) lo corta. Si ese corte cae en un salto entre algo cercano
 *  y algo lejano (lo que la foto no tenía), se mira la capa del fondo, que tiene lo de delante quitado y rellenado */
const FS_3D = `#version 300 es
precision highp float;
in vec2 v_uv; out vec4 o;
uniform sampler2D u_color, u_prof, u_fondo, u_fondoProf;
uniform float u_op, u_dz, u_zoom, u_pivote, u_foco, u_desenfoque;
uniform vec2 u_T, u_texel;
float cerca(sampler2D t, vec2 q) { vec4 v = texture(t, q); return (v.r * 255.0 * 256.0 + v.g * 255.0) / 65535.0; }
vec2 punto(vec2 p, float d) { float S = u_zoom / max(0.05, 1.0 - u_dz * d); return 0.5 + (p - 0.5 - u_T * (d - u_pivote)) / S; }
// el rayo contra una capa: la cercanía del corte y el punto de la foto
vec3 rayo(sampler2D prof, vec2 p) {
  const int N = 48;
  float antes = 1.0; vec2 q = punto(p, 1.0);
  for (int i = 1; i <= N; i++) {
    float d = 1.0 - float(i) / float(N);
    vec2 qq = punto(p, d);
    if (cerca(prof, qq) >= d) {
      float a = d, b = antes;            // el corte está entre d (por debajo) y antes (por encima)
      for (int k = 0; k < 6; k++) { float m = 0.5 * (a + b); if (cerca(prof, punto(p, m)) >= m) a = m; else b = m; }
      return vec3(a, punto(p, a));
    }
    antes = d; q = qq;
  }
  return vec3(0.0, punto(p, 0.0));
}
vec4 leer(sampler2D t, vec2 q, float d) {
  float lod = u_desenfoque * 7.0 * abs(d - u_foco);
  return textureLod(t, clamp(q, vec2(0.0), vec2(1.0)), lod);
}
void main() {
  vec3 h = rayo(u_prof, v_uv);
  // un salto: la cercanía cambia mucho justo en el corte, a lo largo del rayo
  vec2 dir = punto(v_uv, 1.0) - punto(v_uv, 0.0);
  vec2 e = normalize(dir + vec2(1e-6)) * u_texel * 2.0;
  float salto = abs(cerca(u_prof, h.yz + e) - cerca(u_prof, h.yz - e));
  float borde = texture(u_prof, h.yz).b;
  float k = smoothstep(0.03, 0.10, salto) * step(0.02, borde + salto);
  vec4 c = leer(u_color, h.yz, h.x);
  if (k > 0.0) { vec3 f = rayo(u_fondoProf, v_uv); c = mix(c, leer(u_fondo, f.yz, f.x), k); }
  o = vec4(c.rgb, 1.0) * u_op;
}`;

export interface Geometria {
  cx: number;   // centro en píxeles del lienzo
  cy: number;
  w: number;    // tamaño dibujado en píxeles
  h: number;
  rot: number;  // grados
  /** trozo de la imagen que se dibuja, en fracciones (u0, u1). Al revés voltea */
  uv?: [number, number, number, number];
  /** tráiler: inclinación en perspectiva en grados (Transform.rx y ry). rx positivo aleja el borde de arriba, ry
   *  positivo aleja el de la derecha. piv es el punto que no se mueve, en píxeles desde el centro de la capa y antes del
   *  giro (un rótulo gira alrededor de su bloque, no del lienzo entero) */
  rx?: number;
  ry?: number;
  piv?: [number, number];
}

/** La perspectiva: la misma que el centro, con la distancia de la cámara a 1,6 veces el lado largo del lienzo (un
 *  objetivo normal, ni gran angular ni tele) */
const VS_P = `#version 300 es
in vec2 a_pos;
in vec2 a_uv;
in float a_w;
out vec2 v_uv;
uniform vec2 u_lienzo;
void main() {
  vec2 c = a_pos / u_lienzo * 2.0 - 1.0;
  gl_Position = vec4(c.x * a_w, -c.y * a_w, 0.0, a_w);
  v_uv = a_uv;
}`;

type Lienzo = HTMLCanvasElement | OffscreenCanvas;
type Imagen = VideoFrame | OffscreenCanvas | HTMLCanvasElement | ImageBitmap;

export class Pintor {
  readonly gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private buf: WebGLBuffer;
  private tex: WebGLTexture;
  private uOp: WebGLUniformLocation;

  constructor(readonly lienzo: Lienzo, readonly ancho: number, readonly alto: number) {
    lienzo.width = ancho;
    lienzo.height = alto;
    const gl = lienzo.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: true }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error('Este equipo no tiene WebGL2');
    this.gl = gl;
    const sh = (tipo: number, src: string) => {
      const s = gl.createShader(tipo)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'programa');
    this.prog = p;
    gl.useProgram(p);
    this.buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    const aPos = gl.getAttribLocation(p, 'a_pos'), aUv = gl.getAttribLocation(p, 'a_uv');
    gl.enableVertexAttribArray(aPos);
    gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8);
    gl.uniform2f(gl.getUniformLocation(p, 'u_lienzo'), ancho, alto);
    this.uOp = gl.getUniformLocation(p, 'u_op')!;
    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.viewport(0, 0, ancho, alto);
  }

  limpiar(color = '#000000') {
    const gl = this.gl;
    const n = parseInt(color.slice(1), 16);
    gl.clearColor(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  capa(img: Imagen, g: Geometria, opacidad = 1) {
    if ((g.rx && Math.abs(g.rx) > 0.01) || (g.ry && Math.abs(g.ry) > 0.01)) { this.capaPerspectiva(img, g, opacidad); return; }
    const gl = this.gl;
    const r = (g.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    const p = (dx: number, dy: number) => [g.cx + dx * c - dy * s, g.cy + dx * s + dy * c];
    const hw = g.w / 2, hh = g.h / 2;
    const [ax, ay] = p(-hw, -hh), [bx, by] = p(hw, -hh), [cx, cy] = p(-hw, hh), [dx, dy] = p(hw, hh);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    const [u0, v0, u1, v1] = g.uv ?? [0, 0, 1, 1];
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([ax, ay, u0, v0, bx, by, u1, v0, cx, cy, u0, v1, dx, dy, u1, v1]), gl.DYNAMIC_DRAW);
    const fija = this.texturaFija(img);
    if (fija) gl.bindTexture(gl.TEXTURE_2D, fija);
    else { gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img as TexImageSource); }
    gl.uniform1f(this.uOp, opacidad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (fija) gl.bindTexture(gl.TEXTURE_2D, this.tex);     // lo demás espera la textura de siempre ligada
  }

  // Cada capa subía su imagen entera a la gráfica en cada fotograma, también las que no cambian (fotos,
  // capturas de 3224x1964, rótulos ya dibujados). Con seis capas fijas eran más de 100 MB por fotograma y el tráiler
  // se reproducía a 5 f/s. Ahora una imagen que no cambia (un ImageBitmap, o un lienzo apuntado en lienzosFijos) se
  // sube una vez y se guarda su textura, con un tope de memoria de la gráfica y la menos usada fuera primero
  private fijas = new Map<object, { tex: WebGLTexture; bytes: number; w: number; h: number; uso: number }>();
  private fijasBytes = 0;
  private reloj = 0;
  private static readonly TOPE_FIJAS = 640 * 2 ** 20;
  private texturaFija(img: Imagen): WebGLTexture | null {
    const esBitmap = typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap;
    if (!esBitmap && !lienzosFijos.has(img)) return null;
    const w = (img as ImageBitmap).width, h = (img as ImageBitmap).height;
    let e = this.fijas.get(img);
    if (e && (e.w !== w || e.h !== h)) { this.soltarFija(img); e = undefined; }
    if (!w || !h) return null;                              // cerrada o vaciada: que la suba capa() como siempre
    if (!e) {
      const gl = this.gl, tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img as TexImageSource);
      e = { tex, bytes: w * h * 4, w, h, uso: 0 };
      this.fijas.set(img, e); this.fijasBytes += e.bytes;
      // fuera las que ya no valen (cerradas o vaciadas) y, si se pasa del tope, las menos usadas
      for (const [k, x] of this.fijas) if (x !== e && (!(k as ImageBitmap).width || !(k as ImageBitmap).height)) this.soltarFija(k);
      if (this.fijasBytes > Pintor.TOPE_FIJAS) {
        const orden = [...this.fijas.entries()].filter(([, x]) => x !== e).sort((a, b) => a[1].uso - b[1].uso);
        for (const [k] of orden) { if (this.fijasBytes <= Pintor.TOPE_FIJAS * 0.8) break; this.soltarFija(k); }
      }
    }
    e.uso = ++this.reloj;
    return e.tex;
  }
  private soltarFija(k: object) {
    const e = this.fijas.get(k); if (!e) return;
    this.gl.deleteTexture(e.tex); this.fijasBytes -= e.bytes; this.fijas.delete(k);
  }

  private progP?: { p: WebGLProgram; vao: WebGLVertexArrayObject; buf: WebGLBuffer; uOp: WebGLUniformLocation };
  /** tráiler: la capa inclinada en perspectiva. Las cuatro esquinas se giran en 3D alrededor de piv y se
   *  proyectan; la w de cada vértice hace que la GPU reparta la imagen con perspectiva correcta (sin la costura de los
   *  dos triángulos). Va con su propio programa y su propio VAO, así el camino plano de siempre no cambia nada */
  private capaPerspectiva(img: Imagen, g: Geometria, opacidad: number) {
    const gl = this.gl;
    if (!this.progP) {
      const sh = (tipo: number, src: string) => { const x = gl.createShader(tipo)!; gl.shaderSource(x, src); gl.compileShader(x);
        if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x) ?? 'perspectiva'); return x; };
      const p = gl.createProgram()!; gl.attachShader(p, sh(gl.VERTEX_SHADER, VS_P)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'perspectiva');
      const vao = gl.createVertexArray()!, buf = gl.createBuffer()!;
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      const aPos = gl.getAttribLocation(p, 'a_pos'), aUv = gl.getAttribLocation(p, 'a_uv'), aW = gl.getAttribLocation(p, 'a_w');
      gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 20, 0);
      gl.enableVertexAttribArray(aUv); gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 20, 8);
      gl.enableVertexAttribArray(aW); gl.vertexAttribPointer(aW, 1, gl.FLOAT, false, 20, 16);
      gl.bindVertexArray(null);
      gl.useProgram(p); gl.uniform2f(gl.getUniformLocation(p, 'u_lienzo'), this.ancho, this.alto);
      this.progP = { p, vao, buf, uOp: gl.getUniformLocation(p, 'u_op')! };
    }
    const P = this.progP;
    const r = (g.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    const ax = ((g.rx ?? 0) * Math.PI) / 180, ay = ((g.ry ?? 0) * Math.PI) / 180;
    const F = 1.6 * Math.max(this.ancho, this.alto);
    const [pvx, pvy] = g.piv ?? [0, 0];
    const giro = (x: number, y: number) => [x * c - y * s, x * s + y * c];
    const [qx, qy] = giro(pvx, pvy);
    // una esquina (dx, dy desde el centro, sin girar): giro en el plano, luego inclinación alrededor del pivote
    const esquina = (dx: number, dy: number) => {
      const [x0, y0] = giro(dx, dy);
      let x = x0 - qx, y = y0 - qy, z = 0;
      // ry: la derecha se aleja
      [x, z] = [x * Math.cos(ay) - z * Math.sin(ay), x * Math.sin(ay) + z * Math.cos(ay)];
      // rx: arriba se aleja
      [y, z] = [y * Math.cos(ax) + z * Math.sin(ax), -y * Math.sin(ax) + z * Math.cos(ax)];
      const w = Math.max(0.05, (F + z) / F);
      return [g.cx + qx + x / w, g.cy + qy + y / w, w];
    };
    const hw = g.w / 2, hh = g.h / 2;
    const [ax_, ay_, aw] = esquina(-hw, -hh), [bx, by, bw] = esquina(hw, -hh), [cx, cy, cw] = esquina(-hw, hh), [dx, dy, dw] = esquina(hw, hh);
    const [u0, v0, u1, v1] = g.uv ?? [0, 0, 1, 1];
    gl.useProgram(P.p);
    gl.bindVertexArray(P.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, P.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([ax_, ay_, u0, v0, aw, bx, by, u1, v0, bw, cx, cy, u0, v1, cw, dx, dy, u1, v1, dw]), gl.DYNAMIC_DRAW);
    gl.activeTexture(gl.TEXTURE0);
    const fija = this.texturaFija(img);
    if (fija) gl.bindTexture(gl.TEXTURE_2D, fija);
    else { gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img as TexImageSource); }
    gl.uniform1f(P.uOp, opacidad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (fija) gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.bindVertexArray(null);
    gl.useProgram(this.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
  }

  /** Foto en 3D (motor/foto3d.ts): la foto como una escena con fondo detrás, vista desde la cámara `cam`. Se
   *  dibuja en la misma geometría que la capa plana, así los efectos, el color y las animaciones siguen igual. Las
   *  cuatro imágenes se suben una vez a la gráfica y se reutilizan (la del color con niveles, para el desenfoque) */
  capa3D(t: { color: ImageBitmap; prof: ImageBitmap; fondo: ImageBitmap; fondoProf: ImageBitmap }, g: Geometria, opacidad: number, cam: Camara3D) {
    const gl = this.gl;
    if (!this.prog3D) {
      const sh = (tipo: number, src: string) => { const x = gl.createShader(tipo)!; gl.shaderSource(x, src); gl.compileShader(x);
        if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x) ?? 'foto3d'); return x; };
      const pr = gl.createProgram()!; gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS_3D)); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr) ?? 'foto3d');
      this.prog3D = pr;
    }
    const pr = this.prog3D;
    gl.useProgram(pr);
    const r = (g.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    const p = (dx: number, dy: number) => [g.cx + dx * c - dy * s, g.cy + dx * s + dy * c];
    const hw = g.w / 2, hh = g.h / 2;
    const [ax, ay] = p(-hw, -hh), [bx, by] = p(hw, -hh), [cx, cy] = p(-hw, hh), [dx, dy] = p(hw, hh);
    const [u0, v0, u1, v1] = g.uv ?? [0, 0, 1, 1];
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([ax, ay, u0, v0, bx, by, u1, v0, cx, cy, u0, v1, dx, dy, u1, v1]), gl.DYNAMIC_DRAW);
    const aPos = gl.getAttribLocation(pr, 'a_pos'), aUv = gl.getAttribLocation(pr, 'a_uv');
    gl.enableVertexAttribArray(aPos); gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8);
    const subir = (img: ImageBitmap, unidad: number, niveles: boolean) => {
      let tx = this.tex3D.get(img);
      gl.activeTexture(gl.TEXTURE0 + unidad);
      if (!tx) {
        tx = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, tx);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        if (niveles) gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, niveles ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        this.tex3D.set(img, tx);
      } else gl.bindTexture(gl.TEXTURE_2D, tx);
      gl.uniform1i(gl.getUniformLocation(pr, ['u_color', 'u_prof', 'u_fondo', 'u_fondoProf'][unidad]), unidad);
    };
    subir(t.color, 0, true); subir(t.prof, 1, false); subir(t.fondo, 2, true); subir(t.fondoProf, 3, false);
    const u = (n: string) => gl.getUniformLocation(pr, n);
    gl.uniform2f(u('u_lienzo'), this.ancho, this.alto);
    gl.uniform1f(u('u_op'), opacidad);
    gl.uniform2f(u('u_T'), cam.tx, cam.ty);
    gl.uniform1f(u('u_dz'), cam.dz); gl.uniform1f(u('u_zoom'), cam.zoom); gl.uniform1f(u('u_pivote'), cam.pivote);
    gl.uniform1f(u('u_foco'), cam.foco); gl.uniform1f(u('u_desenfoque'), cam.desenfoque);
    gl.uniform2f(u('u_texel'), 1 / t.prof.width, 1 / t.prof.height);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // lo deja como lo espera capa(): su programa, su textura en la unidad 0 y sus atributos
    gl.activeTexture(gl.TEXTURE0);
    gl.useProgram(this.prog);
    const aP = gl.getAttribLocation(this.prog, 'a_pos'), aU = gl.getAttribLocation(this.prog, 'a_uv');
    gl.vertexAttribPointer(aP, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(aU, 2, gl.FLOAT, false, 16, 8);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
  }
  private prog3D?: WebGLProgram;
  private tex3D = new WeakMap<ImageBitmap, WebGLTexture>();

  /** Un color liso sobre todo el lienzo (el blanco de una transición) */
  liso(color: string, opacidad: number) {
    if (opacidad <= 0) return;
    if (!this.lisos.has(color)) { const c = new OffscreenCanvas(2, 2); const x = c.getContext('2d')!; x.fillStyle = color; x.fillRect(0, 0, 2, 2); this.lisos.set(color, c); lienzosFijos.add(c); }
    this.capa(this.lisos.get(color)!, { cx: this.ancho / 2, cy: this.alto / 2, w: this.ancho, h: this.alto, rot: 0 }, opacidad);
  }
  private lisos = new Map<string, OffscreenCanvas>();

  /** Un fotograma de vídeo. El HDR (HLG o PQ) pasa antes por un lienzo 2D, que es donde el navegador lo convierte bien
   *  a sRGB. Subido directo a WebGL sale sin pasar de BT.2020 a BT.709 (lavado) y con ImageBitmap sale más claro, los
   *  tres caminos dan cosas distintas (`prueba_hdr.ts`). Así la vista previa y la exportación usan
   *  la misma conversión, que es la única regla que importa. */
  capaVideo(fr: VideoFrame, g: Geometria, opacidad = 1) {
    const tr = fr.colorSpace?.transfer as string | null | undefined;  // los tipos de TypeScript aún no traen hlg ni pq
    if (tr !== 'hlg' && tr !== 'pq') return this.capa(fr, g, opacidad);
    const w = fr.displayWidth, h = fr.displayHeight;
    if (!this.hdr || this.hdr.width !== w || this.hdr.height !== h) {
      this.hdr = new OffscreenCanvas(w, h);
      this.hdrCtx = this.hdr.getContext('2d', { alpha: false })!;
    }
    this.hdrCtx!.drawImage(fr, 0, 0, w, h);
    this.capa(this.hdr, g, opacidad);
  }
  private hdr?: OffscreenCanvas;
  private hdrCtx?: OffscreenCanvasRenderingContext2D;

  /** Solo al exportar, después de componer y antes de codificar. El codificador H.264 de WebCodecs en Windows pasa
   *  el lienzo a YUV de rango completo y no deja pedir otro. Las redes y el QC esperan rango de vídeo
   *  (16 a 235) marcado como BT.709. Se comprime aquí cada canal a c' = 16/255 + (224/255)·c − (5/255)·Y, que es
   *  la inversa exacta de lo que hace el codificador, y el servidor cambia la marca sin recodificar. */
  aRangoVideo() {
    const gl = this.gl;
    if (!this.progTv) {
      const VS2 = `#version 300 es
in vec2 a_pos; out vec2 v_uv;
void main() { v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }`;
      const FS2 = `#version 300 es
precision highp float; in vec2 v_uv; uniform sampler2D u_tex; out vec4 o;
void main() {
  vec3 c = texture(u_tex, v_uv).rgb;
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  o = vec4(16.0 / 255.0 + (224.0 / 255.0) * c - (5.0 / 255.0) * y, 1.0);
}`;
      const sh = (t: number, src: string) => { const x = gl.createShader(t)!; gl.shaderSource(x, src); gl.compileShader(x); return x; };
      const pr = gl.createProgram()!;
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS2)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS2)); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr) ?? 'rango');
      this.progTv = pr;
      this.bufTv = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufTv);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      this.texTv = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, this.texTv);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      // RGB y no RGBA. El lienzo no tiene alfa (alpha: false) y WebGL2 no deja copiar a una textura con más
      // canales que el lienzo: la copia falla en silencio y sale gris
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, this.ancho, this.alto, 0, gl.RGB, gl.UNSIGNED_BYTE, null);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.texTv!);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, this.ancho, this.alto);
    if (!this.tvComprobado) { this.tvComprobado = true; const e = gl.getError(); if (e) throw new Error(`WebGL ${e} al pasar a rango de vídeo`); }
    gl.useProgram(this.progTv);
    gl.disable(gl.BLEND);
    const aPos = gl.getAttribLocation(this.progTv, 'a_pos');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufTv!);
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 8, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // deja el estado como lo espera capa()
    gl.enable(gl.BLEND);
    gl.useProgram(this.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    const p0 = gl.getAttribLocation(this.prog, 'a_pos'), p1 = gl.getAttribLocation(this.prog, 'a_uv');
    gl.vertexAttribPointer(p0, 2, gl.FLOAT, false, 16, 0);
    gl.vertexAttribPointer(p1, 2, gl.FLOAT, false, 16, 8);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
  }
  private progTv?: WebGLProgram;
  private bufTv?: WebGLBuffer;
  private texTv?: WebGLTexture;
  private tvComprobado = false;

  // ---- Capas aparte y transiciones con sombreador --------------------------------------------------------------
  // Para una transición con sombreador se pinta el plano que sale en una textura, el que entra en otra, y se mezclan
  // con el sombreador de la transición sobre el lienzo. Las texturas tienen el tamaño del lienzo y alfa premultiplicado,
  // como todo lo demás, así que lo que no cubre el plano (un clip al 60 %) queda transparente y se ve el fondo.
  // Texturas aparte: 0 y 1 para las transiciones, 2 y 3 para la cadena de efectos, 4 para el desenfoque de movimiento,
  // 5 para los modos de fusión (motor/fusion.ts).

  private aparte: { fb: WebGLFramebuffer; tex: WebGLTexture }[] = [];

  /** dónde se pinta ahora: null el lienzo, o el número de una textura aparte */
  private actual: number | null = null;

  /** Lo que se pinte a partir de aquí va a la textura i, empezando transparente */
  aparteEmpezar(i: number) {
    this.ligar(i);
    const gl = this.gl;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  private nuevaTextura(w: number, h: number) {
    const gl = this.gl, tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { fb, tex, w, h };
  }

  /** Pinta en el lienzo (null) o en la textura i, sin borrar lo que haya */
  private ligar(i: number | null) {
    const gl = this.gl;
    while (i !== null && this.aparte.length <= i) this.aparte.push(this.nuevaTextura(this.ancho, this.alto));
    gl.bindFramebuffer(gl.FRAMEBUFFER, i === null ? null : this.aparte[i].fb);
    gl.viewport(0, 0, this.ancho, this.alto);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    this.actual = i;
  }

  /** Vuelve a pintar en el lienzo */
  aparteAcabar() { this.ligar(null); }

  // para los modos de fusión (motor/fusion.ts): dónde se pinta ahora, volver ahí, una textura aparte y el estado de capa()
  get destino(): number | null { return this.actual; }
  volverA(i: number | null) { this.ligar(i); }
  texturaAparte(i: number) { return this.aparte[i].tex; }
  dejarComoEstaba() { this.restaurar(); }

  // ---- programas a pantalla entera con uniformes por nombre ---------------------------------------------------
  private progs = new Map<string, { prog: WebGLProgram; loc: Map<string, WebGLUniformLocation | null> }>();
  private static VS_TODO = `#version 300 es
in vec2 a_pos; out vec2 v_uv;
void main() { v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }`;

  private programa(clave: string, fs: string) {
    let p = this.progs.get(clave);
    if (p) return p;
    const gl = this.gl;
    const sh = (t: number, src: string) => { const x = gl.createShader(t)!; gl.shaderSource(x, src); gl.compileShader(x);
      if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(`${clave}: ${gl.getShaderInfoLog(x)}`); return x; };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, Pintor.VS_TODO)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`${clave}: ${gl.getProgramInfoLog(prog)}`);
    p = { prog, loc: new Map() };
    this.progs.set(clave, p);
    return p;
  }

  /** Pone uniformes por nombre: números, vectores de 2 a 4, enteros si se pide. Los que el sombreador no usa se saltan */
  private uniformes(p: { prog: WebGLProgram; loc: Map<string, WebGLUniformLocation | null> }, u: Record<string, number | number[] | boolean>, enteros?: Set<string>) {
    const gl = this.gl;
    for (const [k, v] of Object.entries(u)) {
      let l = p.loc.get(k);
      if (l === undefined) { l = gl.getUniformLocation(p.prog, k); p.loc.set(k, l); }
      if (!l) continue;
      if (typeof v === 'boolean' || enteros?.has(k)) { gl.uniform1i(l, Number(v)); continue; }
      const a = Array.isArray(v) ? v : [v];
      if (a.length === 1) gl.uniform1f(l, a[0]);
      else if (a.length === 2) gl.uniform2f(l, a[0], a[1]);
      else if (a.length === 3) gl.uniform3f(l, a[0], a[1], a[2]);
      else gl.uniform4f(l, a[0], a[1], a[2], a[3]);
    }
  }

  private bufTodo?: WebGLBuffer;
  private cuadroEntero(prog: WebGLProgram) {
    const gl = this.gl;
    if (!this.bufTodo) {
      this.bufTodo = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufTodo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    }
    const aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufTodo);
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 8, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // ---- M2. Pirámide: desenfoques anchos a resolución reducida ---------------------------------------------------
  // Se baja a 1/2, 1/4… (cada paso promedia cuatro píxeles con el filtro lineal), se desenfoca en horizontal y en
  // vertical con una gaussiana en el nivel donde la sigma cae entre 3 y 6 píxeles, y se lee con filtro lineal. La sigma
  // va en fracción del alto, así la vista previa (otro tamaño de lienzo) y la exportación dan lo mismo. Dos huecos
  // (0 y 1) para que una transición desenfoque sus dos planos a la vez.
  private niveles: { a: ReturnType<Pintor['nuevaTextura']>; b: ReturnType<Pintor['nuevaTextura']> }[][] = [[], []];
  private nivel(hueco: number, k: number) {
    const n = this.niveles[hueco];
    while (n.length < k) {
      const i = n.length + 1, w = Math.max(1, Math.ceil(this.ancho / 2 ** i)), h = Math.max(1, Math.ceil(this.alto / 2 ** i));
      n.push({ a: this.nuevaTextura(w, h), b: this.nuevaTextura(w, h) });
    }
    return n[k - 1];
  }
  private static FS_COPIA = `#version 300 es
precision highp float; in vec2 v_uv; out vec4 o; uniform sampler2D tex; void main() { o = texture(tex, v_uv); }`;
  private static FS_GAUSS = `#version 300 es
precision highp float; in vec2 v_uv; out vec4 o; uniform sampler2D tex; uniform vec2 dir; uniform float sigma;
void main() {
  int r = int(ceil(sigma * 3.0)); vec4 s = vec4(0.0); float t = 0.0;
  for (int i = -20; i <= 20; i++) { if (i < -r || i > r) continue; float w = exp(-float(i * i) / (2.0 * sigma * sigma)); s += texture(tex, v_uv + dir * float(i)) * w; t += w; }
  o = s / t;
}`;

  /** La textura src desenfocada con sigma (fracción del alto). previo, el sombreador de la primera bajada (las luces
   *  del resplandor) con sus uniformes. Devuelve la textura, o src si la sigma es de menos de medio píxel */
  borrosa(src: WebGLTexture, sigma: number, hueco = 0, previo?: { clave: string; fs: string; u: Record<string, number | number[] | boolean> }): WebGLTexture {
    const gl = this.gl, sPx = sigma * this.alto;
    if (sPx < 0.5 && !previo) return src;
    const k = Math.max(1, Math.min(6, Math.ceil(Math.log2(Math.max(1, sPx / 6)))));
    const antes = this.actual;
    gl.disable(gl.BLEND);
    let de = src;
    for (let i = 1; i <= k; i++) {
      const L = this.nivel(hueco, i).a;
      gl.bindFramebuffer(gl.FRAMEBUFFER, L.fb); gl.viewport(0, 0, L.w, L.h);
      const p = i === 1 && previo ? this.programa(previo.clave, previo.fs) : this.programa('copia', Pintor.FS_COPIA);
      gl.useProgram(p.prog);
      if (i === 1 && previo) this.uniformes(p, { ...previo.u, tex: 0 }, new Set(['tex']));
      else this.uniformes(p, { tex: 0 }, new Set(['tex']));
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, de);
      this.cuadroEntero(p.prog);
      de = L.tex;
    }
    const N = this.nivel(hueco, k), sg = Math.max(0.5, Math.min(6.5, sPx / 2 ** k));
    const g = this.programa('gauss', Pintor.FS_GAUSS);
    gl.useProgram(g.prog);
    for (const [dst, srcT, dir] of [[N.b, N.a.tex, [1 / N.a.w, 0]], [N.a, N.b.tex, [0, 1 / N.a.h]]] as const) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb); gl.viewport(0, 0, dst.w, dst.h);
      this.uniformes(g, { tex: 0, dir: [...dir], sigma: sg }, new Set(['tex']));
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, srcT);
      this.cuadroEntero(g.prog);
    }
    gl.enable(gl.BLEND);
    this.ligar(antes);
    return N.a.tex;
  }

  /** Pinta lo que haga dibujar() pasado por una cadena de efectos (motor/efectos.ts). Se pinta aparte en la textura 2,
   *  cada efecto lee de una y escribe en la otra (2 y 3), y el último escribe donde se estuviera pintando, encima de lo
   *  que ya hubiera. Así un clip con efectos puede ir también dentro de una transición. Cada efecto recibe sus
   *  uniformes por nombre, la geometría de la capa (para los que van dentro del clip) y, si lo pide, la textura
   *  desenfocada de la pirámide */
  conEfectos(lista: { clave: string; fs: string; u: Record<string, number | number[] | boolean>; borrosa?: number; previo?: string }[], comun: Record<string, number | number[]>, dibujar: () => void) {
    if (!lista.length) { dibujar(); return; }
    const gl = this.gl, antes = this.actual;
    this.aparteEmpezar(2);
    dibujar();
    let de = 2;
    lista.forEach((e, k) => {
      const ultimo = k === lista.length - 1, a = ultimo ? antes : de === 2 ? 3 : 2;
      // la pirámide antes de ligar el destino, porque usa sus propios búferes
      const bor = e.borrosa !== undefined || e.previo
        ? this.borrosa(this.aparte[de].tex, e.borrosa ?? 0, 0, e.previo ? { clave: `${e.clave}·previo`, fs: e.previo, u: { ...comun, ...e.u, ratio: this.ancho / this.alto, px: [1 / this.ancho, 1 / this.alto], lienzo: [this.ancho, this.alto] } } : undefined)
        : this.aparte[de].tex;
      if (ultimo) this.ligar(a); else this.aparteEmpezar(a!);
      const p = this.programa(e.clave, e.fs);
      gl.useProgram(p.prog);
      this.uniformes(p, { ...comun, ...e.u, ratio: this.ancho / this.alto, px: [1 / this.ancho, 1 / this.alto], lienzo: [this.ancho, this.alto], tex: 0, borrosa: 1 }, new Set(['tex', 'borrosa', 'lut', 'lut2']));   // lut y lut2: las unidades de los LUT 3D (colorClip.ts)
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, bor);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.aparte[de].tex);
      this.cuadroEntero(p.prog);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      this.restaurar();
      de = a!;
    });
  }

  // ---- M3. Desenfoque de movimiento por la transformación de la capa ------------------------------------------------
  // La capa se pinta en la textura 4 con su colocación en el fotograma f. Para cada instante t del obturador, el
  // píxel P del lienzo enseña lo que en t estaba en P, que en la textura está en M(f)·M(t)⁻¹·P. pintar() da esas
  // matrices afines (dos filas de tres, en píxeles del lienzo) en n+1 instantes y el sombreador recorre los n tramos
  // con un poco de azar por píxel para que no se vean escalones.
  private static FS_RASTRO = `#version 300 es
precision highp float; in vec2 v_uv; out vec4 o; uniform sampler2D tex; uniform vec2 lienzo; uniform int n;
uniform vec3 fx[33], fy[33];
float hash12(vec2 p) { uvec2 q = uvec2(ivec2(floor(p))) * uvec2(1597334673U, 3812015801U); uint m = (q.x ^ q.y) * 1597334673U; return float(m) * (1.0 / 4294967295.0); }
void main() {
  vec3 P = vec3(v_uv.x * lienzo.x, (1.0 - v_uv.y) * lienzo.y, 1.0);
  float j = hash12(gl_FragCoord.xy);
  vec4 s = vec4(0.0);
  for (int k = 0; k < 32; k++) {
    if (k >= n) break;
    vec3 ax = mix(fx[k], fx[k + 1], j), ay = mix(fy[k], fy[k + 1], j);
    vec2 q = vec2(dot(ax, P), dot(ay, P));
    s += texture(tex, vec2(q.x / lienzo.x, 1.0 - q.y / lienzo.y));
  }
  o = s / float(n);
}`;

  /** Pinta lo que haga dibujar() con el desenfoque de movimiento de las matrices (6 números por instante, n+1
   *  instantes), encima de donde se estuviera pintando */
  conRastro(matrices: number[][], dibujar: () => void) {
    const gl = this.gl, antes = this.actual, n = Math.min(32, matrices.length - 1);
    this.aparteEmpezar(4);
    dibujar();
    this.ligar(antes);
    const p = this.programa('rastro', Pintor.FS_RASTRO);
    gl.useProgram(p.prog);
    this.uniformes(p, { tex: 0, n, lienzo: [this.ancho, this.alto] }, new Set(['tex', 'n']));
    const fx = new Float32Array(33 * 3), fy = new Float32Array(33 * 3);
    matrices.slice(0, n + 1).forEach((m, k) => { fx.set([m[0], m[1], m[2]], k * 3); fy.set([m[3], m[4], m[5]], k * 3); });
    gl.uniform3fv(gl.getUniformLocation(p.prog, 'fx[0]'), fx);
    gl.uniform3fv(gl.getUniformLocation(p.prog, 'fy[0]'), fy);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.aparte[4].tex);
    this.cuadroEntero(p.prog);
    this.restaurar();
  }

  /** Mezcla las texturas 0 y 1 con el sombreador de una transición (fs, de fuenteTransicion) en el punto p de 0 a 1,
   *  con sus uniformes de este fotograma. borroso: la sigma de las texturas desenfocadas que lee (desenfoque de lente) */
  mezclar(clave: string, fs: string, u: Record<string, number | number[] | boolean>, enteros: Set<string>, p: number, paso: number, borroso = 0) {
    const gl = this.gl;
    // las desenfocadas, antes de ligar el lienzo. Sin desenfoque, las mismas texturas
    const db = borroso > 0 ? this.borrosa(this.aparte[0].tex, borroso, 0) : this.aparte[0].tex;
    const ab = borroso > 0 ? this.borrosa(this.aparte[1].tex, borroso, 1) : this.aparte[1].tex;
    this.aparteAcabar();
    const m = this.programa(`tr·${clave}`, fs);
    gl.useProgram(m.prog);
    this.uniformes(m, { ...u, lua_de: 0, lua_a: 1, lua_de_b: 2, lua_a_b: 3, progress: Math.max(0, Math.min(1, p)), ratio: this.ancho / this.alto, paso, lienzo: [this.ancho, this.alto] },
      new Set([...enteros, 'lua_de', 'lua_a', 'lua_de_b', 'lua_a_b']));
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, ab);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, db);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.aparte[1].tex);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.aparte[0].tex);
    this.cuadroEntero(m.prog);
    for (const t of [gl.TEXTURE3, gl.TEXTURE2, gl.TEXTURE1]) { gl.activeTexture(t); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.activeTexture(gl.TEXTURE0);
    this.restaurar();
  }

  /** Deja el programa, el búfer y la textura como los espera capa() */
  private restaurar() {
    const gl = this.gl;
    gl.useProgram(this.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    const p0 = gl.getAttribLocation(this.prog, 'a_pos'), p1 = gl.getAttribLocation(this.prog, 'a_uv');
    gl.enableVertexAttribArray(p0); gl.enableVertexAttribArray(p1);
    gl.vertexAttribPointer(p0, 2, gl.FLOAT, false, 16, 0);
    gl.vertexAttribPointer(p1, 2, gl.FLOAT, false, 16, 8);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
  }

  /** Espera a que la GPU acabe (para medir tiempos de verdad). */
  terminar() {
    const px = new Uint8Array(4);
    this.gl.readPixels(0, 0, 1, 1, this.gl.RGBA, this.gl.UNSIGNED_BYTE, px);
  }

  /** Píxeles RGBA de arriba abajo. */
  leer(): Uint8Array {
    const gl = this.gl, w = this.ancho, h = this.alto;
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const fila = w * 4, out = new Uint8Array(px.length);
    for (let y = 0; y < h; y++) out.set(px.subarray((h - 1 - y) * fila, (h - y) * fila), y * fila);
    return out;
  }
}
