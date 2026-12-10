// Lua · quitar el fondo en pintar(). La máscara de persona es un vídeo gris preparado en el servidor
// (blanco la persona) con los mismos tiempos, medidas y giro que lo que enseña el clip. Aquí se junta con el fotograma
// en un lienzo WebGL propio (la imagen con el gris como alfa) y ese lienzo entra en el Pintor como cualquier capa,
// antes de los efectos del clip. Va en su propio contexto para no tocar los sombreadores del Pintor y es
// el mismo camino en la vista previa y en la exportación: lo que se ve es lo que sale.
import type { VideoSample } from 'mediabunny';
import type { ClipVideo } from './tipos';
import type { Geometria, Pintor } from './pintor';
import type { ClipConModelos } from './modelos';

const VS = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() { v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5); gl_Position = vec4(a_pos, 0.0, 1.0); }`;

// El gris de la máscara llega en rango de vídeo y comprimido: el «duro» abre el contraste alrededor de 0,5 para
// limpiar el borde (0 lo deja como sale del modelo, 1 casi binario)
const FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_img;
uniform sampler2D u_mas;
uniform float u_inv;
uniform float u_duro;
// Los bordes de la fuente que se ven dentro del lienzo se funden (izquierda, arriba, derecha y abajo, en uv) en
// lo que dice u_anchos. Así un recorte que toca el borde de su vídeo no deja una línea recta (la mano cortada)
uniform vec4 u_lados;
uniform vec4 u_anchos;
out vec4 o;
void main() {
  vec4 c = texture(u_img, v_uv);
  float m = texture(u_mas, v_uv).g;
  m = clamp((m - 0.5) * (1.0 + 9.0 * u_duro) + 0.5, 0.0, 1.0);
  if (u_inv > 0.5) m = 1.0 - m;
  vec4 dd = abs(vec4(v_uv.x, v_uv.y, v_uv.x, v_uv.y) - u_lados);
  for (int i = 0; i < 4; i++) if (u_anchos[i] > 0.0) m *= smoothstep(0.0, u_anchos[i], dd[i]);
  o = vec4(c.rgb, c.a * m);
}`;

class Recortador {
  readonly lienzo = new OffscreenCanvas(2, 2);
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private tex: WebGLTexture[];
  private u: Record<string, WebGLUniformLocation | null> = {};
  private hdr?: OffscreenCanvas;

  constructor() {
    // sin premultiplicar: el Pintor sube la capa tal cual y premultiplica en su sombreador
    const gl = this.lienzo.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('Este equipo no tiene WebGL2');
    this.gl = gl;
    const sh = (t: number, src: string) => { const s = gl.createShader(t)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'sombreador'); return s; };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
    this.prog = p; gl.useProgram(p);
    const b = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const ap = gl.getAttribLocation(p, 'a_pos'); gl.enableVertexAttribArray(ap); gl.vertexAttribPointer(ap, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['u_img', 'u_mas', 'u_inv', 'u_duro', 'u_lados', 'u_anchos']) this.u[n] = gl.getUniformLocation(p, n);
    gl.uniform1i(this.u.u_img, 0); gl.uniform1i(this.u.u_mas, 1);
    this.tex = [0, 1].map(() => {
      const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    });
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.disable(gl.BLEND);
  }

  /** El fotograma con la máscara como alfa, al tamaño del fotograma */
  recortar(fr: VideoFrame, mas: VideoFrame, invertir: boolean, duro: number, lados: number[] = [0, 0, 1, 1], anchos: number[] = [0, 0, 0, 0]): OffscreenCanvas {
    const gl = this.gl, w = fr.displayWidth, h = fr.displayHeight;
    if (this.lienzo.width !== w || this.lienzo.height !== h) { this.lienzo.width = w; this.lienzo.height = h; }
    gl.viewport(0, 0, w, h);
    // el HDR (HLG o PQ) por un lienzo 2D, como Pintor.capaVideo, para que se convierta igual que sin máscara
    const tr = fr.colorSpace?.transfer as string | null | undefined;
    let img: TexImageSource = fr;
    if (tr === 'hlg' || tr === 'pq') {
      if (!this.hdr || this.hdr.width !== w || this.hdr.height !== h) this.hdr = new OffscreenCanvas(w, h);
      this.hdr.getContext('2d', { alpha: false })!.drawImage(fr, 0, 0, w, h);
      img = this.hdr;
    }
    gl.useProgram(this.prog);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.tex[1]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mas);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex[0]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.uniform1f(this.u.u_inv, invertir ? 1 : 0); gl.uniform1f(this.u.u_duro, Math.max(0, Math.min(1, duro)));
    gl.uniform4fv(this.u.u_lados, lados); gl.uniform4fv(this.u.u_anchos, anchos);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return this.lienzo;
  }
}

// uno por Pintor (la vista previa y la exportación tienen el suyo)
const recortadores = new WeakMap<Pintor, Recortador>();

/** pintar(): el plano de vídeo, con su máscara de persona si la tiene. Sin máscara, Pintor.capaVideo como siempre.
 *  La muestra de la máscara la cierra pintar() al final (si es de las que se cierran) */
export function capaVideoMascara(pintor: Pintor, frame: VideoFrame, mascara: VideoSample | null, clip: ClipVideo, g: Geometria, op = 1) {
  const m = (clip as ClipConModelos).mascara;
  if (!m || !mascara) { pintor.capaVideo(frame, g, op); return; }
  let R = recortadores.get(pintor);
  if (!R) { R = new Recortador(); recortadores.set(pintor, R); }
  const mf = mascara.toVideoFrame();
  const { lados, anchos } = bordesVistos(g, pintor.ancho, pintor.alto, m.bordes ?? 0.06);
  try { pintor.capa(R.recortar(frame, mf, m.invertir, m.borde, lados, anchos), g, op); }
  finally { mf.close(); }
}

/** Qué bordes de la fuente caen dentro del lienzo y cuánto se funden. lados son las uv de los bordes que se dibujan a
 *  la izquierda, arriba, a la derecha y abajo (con el recorte y el volteo de la geometría). Un borde que cae fuera del
 *  lienzo no se funde. Con giro, se funden los cuatro */
export function bordesVistos(g: Geometria, W: number, H: number, ancho: number) {
  const [u0, v0, u1, v1] = g.uv ?? [0, 0, 1, 1];
  const lados = [u0, v0, u1, v1];
  if (!(ancho > 0)) return { lados, anchos: [0, 0, 0, 0] };
  const giro = Math.abs(((g.rot % 360) + 360) % 360) > 0.5;
  const dentro = [g.cx - g.w / 2 > 0.5, g.cy - g.h / 2 > 0.5, g.cx + g.w / 2 < W - 0.5, g.cy + g.h / 2 < H - 0.5];
  // el ancho en uv: la misma fracción del lado corto del dibujo, a lo ancho y a lo alto
  const lc = Math.min(g.w, g.h), au = Math.abs(u1 - u0) * (ancho * lc) / Math.max(1, g.w), av = Math.abs(v1 - v0) * (ancho * lc) / Math.max(1, g.h);
  return { lados, anchos: dentro.map((d, i) => (d || giro ? (i % 2 ? av : au) : 0)) };
}
