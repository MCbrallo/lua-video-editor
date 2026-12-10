// Lua · los dos planos de muestra de las vistas de transiciones. Se dibujan aquí por código, sin fotos ni
// personas. El plano A es un interior cálido al atardecer (ventana a la izquierda, mueble oscuro a la derecha). El
// plano B es una costa fría de día (faro y acantilado a la izquierda, mar y cielo abiertos). Son muy distintos en luz,
// color y composición para que se vea en un vistazo qué hace cada transición. Coordenadas en fracción del lienzo.

type Ctx = CanvasRenderingContext2D;

function lienzo(w: number, h: number, dibujar: (x: Ctx, w: number, h: number) => void): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d')!;
  dibujar(x, w, h);
  return c;
}

function poligono(x: Ctx, w: number, h: number, pts: [number, number][], color: string | CanvasGradient) {
  x.fillStyle = color; x.beginPath();
  pts.forEach(([u, v], i) => (i ? x.lineTo(u * w, v * h) : x.moveTo(u * w, v * h)));
  x.closePath(); x.fill();
}

function caja(x: Ctx, w: number, h: number, u0: number, v0: number, u1: number, v1: number, color: string | CanvasGradient) {
  x.fillStyle = color; x.fillRect(u0 * w, v0 * h, (u1 - u0) * w, (v1 - v0) * h);
}

function vertical(x: Ctx, h: number, v0: number, v1: number, paradas: [number, string][]) {
  const g = x.createLinearGradient(0, v0 * h, 0, v1 * h);
  paradas.forEach(([k, c]) => g.addColorStop(k, c));
  return g;
}

/** El plano A. Interior cálido al atardecer */
export function muestraA(w: number, h: number): HTMLCanvasElement {
  return lienzo(w, h, (x) => {
    // pared y luz que entra por la ventana
    caja(x, w, h, 0, 0, 1, 1, vertical(x, h, 0, 0.75, [[0, '#B8693F'], [1, '#8E4526']]));
    const r = x.createRadialGradient(0.27 * w, 0.4 * h, 0, 0.27 * w, 0.4 * h, 0.62 * w);
    r.addColorStop(0, 'rgba(255,205,140,0.62)'); r.addColorStop(1, 'rgba(255,205,140,0)');
    x.fillStyle = r; x.fillRect(0, 0, w, h);
    // ventana con su marco y sus cuarterones
    caja(x, w, h, 0.115, 0.13, 0.425, 0.63, '#4E2414');
    caja(x, w, h, 0.13, 0.155, 0.41, 0.605, vertical(x, h, 0.155, 0.605, [[0, '#FFF3D6'], [1, '#FFC979']]));
    caja(x, w, h, 0.263, 0.155, 0.277, 0.605, '#4E2414');
    caja(x, w, h, 0.13, 0.372, 0.41, 0.39, '#4E2414');
    // cuadro en la pared
    caja(x, w, h, 0.585, 0.15, 0.775, 0.36, '#4A2214');
    caja(x, w, h, 0.6, 0.172, 0.76, 0.338, '#D99A62');
    poligono(x, w, h, [[0.6, 0.338], [0.66, 0.25], [0.7, 0.3], [0.73, 0.26], [0.76, 0.32], [0.76, 0.338]], '#A65B33');
    // suelo y zócalo
    caja(x, w, h, 0, 0.75, 1, 1, vertical(x, h, 0.75, 1, [[0, '#6A331D'], [1, '#3F1C10']]));
    caja(x, w, h, 0, 0.738, 1, 0.758, '#3A190D');
    // la luz de la ventana en el suelo
    poligono(x, w, h, [[0.15, 0.775], [0.44, 0.775], [0.6, 0.99], [0.25, 0.99]], 'rgba(255,196,120,0.34)');
    // aparador oscuro con un jarrón y una planta
    caja(x, w, h, 0.56, 0.555, 0.95, 0.575, '#2E130A');
    caja(x, w, h, 0.575, 0.575, 0.935, 0.745, '#40190C');
    caja(x, w, h, 0.755, 0.6, 0.76, 0.72, '#2E130A');
    poligono(x, w, h, [[0.66, 0.555], [0.645, 0.48], [0.655, 0.44], [0.705, 0.44], [0.715, 0.48], [0.7, 0.555]], '#E4B07A');
    x.strokeStyle = '#3B4A22'; x.lineWidth = Math.max(1, 0.008 * w); x.lineCap = 'round';
    for (const [u, v] of [[0.6, 0.29], [0.68, 0.24], [0.75, 0.3], [0.64, 0.33], [0.73, 0.36]] as [number, number][]) {
      x.beginPath(); x.moveTo(0.68 * w, 0.44 * h); x.quadraticCurveTo(0.68 * w, v * h + 0.04 * h, u * w, v * h); x.stroke();
    }
  });
}

/** El plano B. Costa fría de día, con un faro */
export function muestraB(w: number, h: number): HTMLCanvasElement {
  return lienzo(w, h, (x) => {
    // cielo, del azul de arriba al blanco del horizonte
    caja(x, w, h, 0, 0, 1, 0.58, vertical(x, h, 0, 0.58, [[0, '#2C5E8A'], [0.55, '#86BCD9'], [1, '#D6EBF2']]));
    // sol pálido con su halo
    const r = x.createRadialGradient(0.78 * w, 0.22 * h, 0, 0.78 * w, 0.22 * h, 0.16 * w);
    r.addColorStop(0, 'rgba(255,255,255,0.95)'); r.addColorStop(0.28, 'rgba(255,255,255,0.9)'); r.addColorStop(0.32, 'rgba(255,255,255,0.35)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = r; x.fillRect(0, 0, w, 0.58 * h);
    // islas lejanas
    poligono(x, w, h, [[0.52, 0.58], [0.58, 0.545], [0.66, 0.535], [0.72, 0.56], [0.8, 0.55], [0.88, 0.58]], '#6F94AB');
    // mar con algunas olas
    caja(x, w, h, 0, 0.58, 1, 1, vertical(x, h, 0.58, 1, [[0, '#3A7FA3'], [1, '#0D3550']]));
    x.strokeStyle = 'rgba(225,242,250,0.45)'; x.lineWidth = Math.max(1, 0.006 * w); x.lineCap = 'round';
    for (const [u, v, l] of [[0.5, 0.64, 0.08], [0.7, 0.68, 0.1], [0.86, 0.63, 0.06], [0.58, 0.76, 0.12], [0.82, 0.8, 0.09], [0.66, 0.9, 0.14]] as [number, number, number][]) {
      x.beginPath(); x.moveTo(u * w, v * h); x.lineTo((u + l) * w, v * h); x.stroke();
    }
    // acantilado con hierba
    poligono(x, w, h, [[0, 0.44], [0.09, 0.42], [0.2, 0.455], [0.29, 0.53], [0.35, 0.66], [0.39, 0.84], [0.42, 1], [0, 1]], '#1C2F3A');
    poligono(x, w, h, [[0, 0.44], [0.09, 0.42], [0.2, 0.455], [0.24, 0.49], [0.12, 0.465], [0, 0.475]], '#3E5E4A');
    // faro blanco con dos franjas
    poligono(x, w, h, [[0.118, 0.43], [0.132, 0.2], [0.168, 0.2], [0.182, 0.43]], '#F2F5F7');
    poligono(x, w, h, [[0.1225, 0.355], [0.1255, 0.31], [0.1745, 0.31], [0.1775, 0.355]], '#2E5872');
    poligono(x, w, h, [[0.1275, 0.27], [0.1295, 0.24], [0.1705, 0.24], [0.1725, 0.27]], '#2E5872');
    caja(x, w, h, 0.124, 0.188, 0.176, 0.2, '#22303A');
    caja(x, w, h, 0.134, 0.135, 0.166, 0.188, '#FFF6CF');
    poligono(x, w, h, [[0.126, 0.137], [0.15, 0.1], [0.174, 0.137]], '#22303A');
  });
}

/** Los dos planos del corte suave: el mismo interior con un jarrón que «salta» entre los dos (como la cabeza de quien
 *  habla al quitar una frase). Sin caras, por orden del usuario. La caja del jarrón hace de caja de la cara */
export const SALTO = { a: { x: 0.5, y: 0.52, alto: 0.42 }, b: { x: 0.57, y: 0.49, alto: 0.47 } };
function salto(w: number, h: number, o: { x: number; y: number; alto: number }): HTMLCanvasElement {
  const c = muestraA(w, h), x = c.getContext('2d')!;
  const cx = o.x * w, cy = o.y * h, a = o.alto * h, an = a * 0.62;
  // sombra en el suelo, cuerpo con su luz, cuello y una franja
  x.fillStyle = 'rgba(30,12,6,0.35)'; x.beginPath(); x.ellipse(cx + an * 0.08, cy + a * 0.5, an * 0.55, a * 0.06, 0, 0, 7); x.fill();
  const g = x.createRadialGradient(cx - an * 0.18, cy - a * 0.05, an * 0.05, cx, cy + a * 0.08, an * 0.62);
  g.addColorStop(0, '#F4F1EA'); g.addColorStop(0.55, '#7FA6B8'); g.addColorStop(1, '#2F5466');
  x.fillStyle = g; x.beginPath(); x.ellipse(cx, cy + a * 0.12, an * 0.5, a * 0.36, 0, 0, 7); x.fill();
  x.fillStyle = '#3B6577'; x.fillRect(cx - an * 0.16, cy - a * 0.48, an * 0.32, a * 0.32);
  x.fillStyle = '#2B4C5A'; x.fillRect(cx - an * 0.21, cy - a * 0.5, an * 0.42, a * 0.05);
  x.fillStyle = 'rgba(244,241,234,0.85)'; x.fillRect(cx - an * 0.47, cy + a * 0.08, an * 0.94, a * 0.04);
  return c;
}
export const muestraSaltoA = (w: number, h: number) => salto(w, h, SALTO.a);
export const muestraSaltoB = (w: number, h: number) => salto(w, h, SALTO.b);
