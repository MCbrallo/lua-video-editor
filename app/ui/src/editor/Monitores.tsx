// Lua · monitores de color (forma de onda, desfile RGB, vectorscopio e histograma). Miden el fotograma que enseña el
// visor (el del original si se está viendo a calidad completa), reducido a un lienzo pequeño, que para medir basta y
// cuesta un par de milisegundos. Van en una columna junto a la imagen, sin taparla, y en grises: el color solo donde
// hace falta para leer (los tres canales del desfile, apagados).
import { colorTema } from '../ui/tema';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Desplegable from '../ui/Desplegable';
import { Ic } from './iconos';

export type TipoMonitor = 'onda' | 'desfile' | 'vector' | 'histograma';
const TIPOS: [TipoMonitor, string, string][] = [
  ['onda', 'Forma de onda', 'La luz de cada columna de la imagen, de 0 a 100. Arriba de 100 se quema, abajo de 0 se empasta'],
  ['desfile', 'Desfile RGB', 'Lo mismo por canal. Si los tres se igualan en un blanco o un gris, el balance está bien'],
  ['vector', 'Vectorscopio', 'Hacia dónde tira el color y cuánto. La piel cae sobre la línea diagonal'],
  ['histograma', 'Histograma', 'Cuántos puntos hay de cada luz, de negro a blanco'],
];

/** Lo que miden: cada píxel del lienzo pequeño (RGBA de 0 a 255). Funciones puras para las pruebas */
export const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
/** Cb y Cr de BT.709 de un color de 0 a 255, cada uno de −0,5 a 0,5 */
export function cbcr(r: number, g: number, b: number): [number, number] {
  const y = luma(r, g, b);
  return [(b - y) / 255 / 1.8556, (r - y) / 255 / 1.5748];
}

// los colores del monitor, de las variables del tema. El trazo va en números porque se escribe píxel a píxel
const FONDO = () => colorTema('--mon-fondo'), REJILLA = () => colorTema('--mon-rejilla'), ETIQUETA = () => colorTema('--mon-etq');
const TRAZO = (): [number, number, number] => { const h = colorTema('--mon-trazo').replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) || 0) as [number, number, number]; };

/** clave e inicial: la vista Color de Lua pone dos monitores, cada uno con lo suyo guardado. Sin cerrar no hay aspa */
export function Monitores({ leer, activo, cerrar, clave = 'montaxe.monitor', inicial = 'onda' }: { leer: () => HTMLCanvasElement | null; activo: boolean; cerrar?: () => void; clave?: string; inicial?: TipoMonitor }) {
  const [tipo, setTipo] = useState<TipoMonitor>(() => { try { return (localStorage.getItem(clave) as TipoMonitor) || inicial; } catch { return inicial; } });
  useEffect(() => { try { localStorage.setItem(clave, tipo); } catch { /* sin almacenamiento */ } }, [tipo, clave]);
  const caja = useRef<HTMLDivElement>(null);
  const lienzo = useRef<HTMLCanvasElement>(null);
  const [tam, setTam] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = caja.current; if (!el) return;
    const ro = new ResizeObserver(() => setTam({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  // se mide cada poco: al parar, 5 veces por segundo (lo que cambia al editar o al ir a otro fotograma); al reproducir, 10
  const leerRef = useRef(leer); leerRef.current = leer;
  useEffect(() => {
    const c = lienzo.current; if (!c || !tam.w || !tam.h) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(tam.w * dpr); c.height = Math.round(tam.h * dpr);
    const muestra = new OffscreenCanvas(1, 1);
    const mctx = muestra.getContext('2d', { willReadFrequently: true })!;
    const pintarUna = () => {
      const src = leerRef.current();
      const ctx = c.getContext('2d')!;
      if (!src || !src.width || !src.height) { ctx.fillStyle = FONDO(); ctx.fillRect(0, 0, c.width, c.height); return; }
      // el lienzo pequeño: 384 de lado largo, con las proporciones del fotograma
      const k = 384 / Math.max(src.width, src.height), w = Math.max(8, Math.round(src.width * k)), h = Math.max(8, Math.round(src.height * k));
      if (muestra.width !== w || muestra.height !== h) { muestra.width = w; muestra.height = h; }
      mctx.drawImage(src, 0, 0, w, h);
      const px = mctx.getImageData(0, 0, w, h).data;
      dibujar(ctx, c.width, c.height, dpr, tipo, px, w, h);
    };
    pintarUna();
    const id = window.setInterval(pintarUna, activo ? 100 : 200);
    return () => clearInterval(id);
  }, [tipo, tam, activo]);
  const t = TIPOS.find((x) => x[0] === tipo)!;
  return (
    <aside className="monitores" aria-label="Monitores de color" data-prueba="monitores">
      <div className="mon-cab">
        <Desplegable className="campo peq" aria-label="Monitor" data-prueba="monitor-tipo" value={tipo} data-tip={t[2]}
          onChange={(e) => setTipo(e.target.value as TipoMonitor)}>
          {TIPOS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </Desplegable>
        {cerrar && <button className="btn peq" aria-label="Cerrar los monitores" data-tip="Cerrar los monitores" onClick={cerrar}>{Ic.cerrar(14)}</button>}
      </div>
      <div className="mon-cuerpo" ref={caja}><canvas ref={lienzo} data-prueba="monitor-lienzo" /></div>
    </aside>
  );
}

function dibujar(ctx: CanvasRenderingContext2D, W: number, H: number, dpr: number, tipo: TipoMonitor, px: Uint8ClampedArray, w: number, h: number) {
  ctx.fillStyle = FONDO(); ctx.fillRect(0, 0, W, H);
  const m = 8 * dpr, et = 22 * dpr;   // margen y sitio de las etiquetas a la izquierda
  ctx.font = `${9 * dpr}px ${colorTema('--letra')}`;
  ctx.textBaseline = 'middle';
  if (tipo === 'vector') return vectorscopio(ctx, W, H, dpr, px);
  if (tipo === 'histograma') return histograma(ctx, W, H, dpr, px, m);
  // forma de onda y desfile: la rejilla de 0 a 100 y las columnas
  const x0 = et, y0 = m, ancho = W - et - m, alto = H - 2 * m;
  ctx.strokeStyle = REJILLA(); ctx.fillStyle = ETIQUETA(); ctx.lineWidth = dpr; ctx.textAlign = 'right';
  for (const v of [0, 25, 50, 75, 100]) {
    const y = Math.round(y0 + alto * (1 - v / 100)) + 0.5;
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + ancho, y); ctx.stroke();
    ctx.fillText(String(v), x0 - 4 * dpr, y);
  }
  const filas = 256;
  const canales: { f: (i: number) => number; color: [number, number, number] }[] = tipo === 'onda'
    ? [{ f: (i) => luma(px[i], px[i + 1], px[i + 2]), color: TRAZO() }]
    : [{ f: (i) => px[i], color: [222, 160, 160] }, { f: (i) => px[i + 1], color: [160, 206, 170] }, { f: (i) => px[i + 2], color: [160, 180, 222] }];
  const n = canales.length, hueco = n > 1 ? 4 * dpr : 0, anchoC = (ancho - hueco * (n - 1)) / n;
  canales.forEach((ca, k) => {
    const cuenta = new Float32Array(w * filas);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, v = ca.f(i);
      cuenta[Math.min(filas - 1, Math.max(0, Math.round((1 - v / 255) * (filas - 1)))) * w + x]++;
    }
    // cada columna reparte h puntos en filas: con tres en la misma fila ya se ve claro
    const img = new ImageData(w, filas), d = img.data, kx = 2.2 / Math.max(1, h / filas);
    for (let i = 0; i < cuenta.length; i++) {
      const a = 1 - Math.exp(-cuenta[i] * kx);
      d[i * 4] = ca.color[0]; d[i * 4 + 1] = ca.color[1]; d[i * 4 + 2] = ca.color[2]; d[i * 4 + 3] = Math.round(a * 235);
    }
    const tmp = new OffscreenCanvas(w, filas); tmp.getContext('2d')!.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(tmp, x0 + k * (anchoC + hueco), y0, anchoC, alto);
  });
}

function vectorscopio(ctx: CanvasRenderingContext2D, W: number, H: number, dpr: number, px: Uint8ClampedArray) {
  const lado = Math.min(W, H) - 16 * dpr, cx = W / 2, cy = H / 2, R = lado / 2;
  // escala: Cb o Cr de ±0,5 llega al borde del círculo
  const pos = (cb: number, cr: number): [number, number] => [cx + cb * 2 * R, cy - cr * 2 * R];
  ctx.strokeStyle = REJILLA(); ctx.lineWidth = dpr;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, R * 0.5, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();
  // la línea de la piel (eje I, a 123° del eje de azul)
  const a = (123 * Math.PI) / 180;
  ctx.strokeStyle = colorTema('--mon-guia');
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * R, cy - Math.sin(a) * R); ctx.stroke();
  // las dianas de los colores primarios y secundarios al 75 %, con su letra
  ctx.fillStyle = ETIQUETA(); ctx.textAlign = 'center';
  for (const [n, r, g, b] of [['R', 191, 0, 0], ['Mg', 191, 0, 191], ['B', 0, 0, 191], ['Cy', 0, 191, 191], ['G', 0, 191, 0], ['Yl', 191, 191, 0]] as [string, number, number, number][]) {
    const [x, y] = pos(...cbcr(r, g, b)), s = 4 * dpr;
    ctx.strokeStyle = colorTema('--mon-caja'); ctx.strokeRect(x - s, y - s, 2 * s, 2 * s);
    const k = 1 + 11 * dpr / Math.max(1, Math.hypot(x - cx, y - cy));
    ctx.fillText(n, cx + (x - cx) * k, cy + (y - cy) * k);
  }
  // los puntos de la imagen, acumulados en una rejilla y pintados con más luz donde caen más
  const N = 160, cuenta = new Float32Array(N * N);
  for (let i = 0; i < px.length; i += 4) {
    const [cb, cr] = cbcr(px[i], px[i + 1], px[i + 2]);
    const x = Math.round((0.5 + cb) * (N - 1)), y = Math.round((0.5 - cr) * (N - 1));
    if (x >= 0 && x < N && y >= 0 && y < N) cuenta[y * N + x]++;
  }
  const img = new ImageData(N, N), d = img.data, total = px.length / 4, k = 400 / Math.max(1, total), tz = TRAZO();
  for (let i = 0; i < cuenta.length; i++) {
    const v = 1 - Math.exp(-cuenta[i] * k * 6);
    d[i * 4] = tz[0]; d[i * 4 + 1] = tz[1]; d[i * 4 + 2] = tz[2]; d[i * 4 + 3] = Math.round(v * 240);
  }
  const tmp = new OffscreenCanvas(N, N); tmp.getContext('2d')!.putImageData(img, 0, 0);
  ctx.drawImage(tmp, cx - R, cy - R, 2 * R, 2 * R);
}

function histograma(ctx: CanvasRenderingContext2D, W: number, H: number, dpr: number, px: Uint8ClampedArray, m: number) {
  const bins = 64, L = new Float32Array(bins), C = [new Float32Array(bins), new Float32Array(bins), new Float32Array(bins)];
  for (let i = 0; i < px.length; i += 4) {
    L[Math.min(bins - 1, Math.floor(luma(px[i], px[i + 1], px[i + 2]) / 256 * bins))]++;
    for (let c = 0; c < 3; c++) C[c][Math.min(bins - 1, Math.floor(px[i + c] / 256 * bins))]++;
  }
  // la escala sin los extremos, que con un fondo negro o un cielo quemado aplastarían todo lo demás
  const tope = Math.max(1, ...Array.from(L).slice(1, -1), ...C.flatMap((x) => Array.from(x).slice(1, -1)));
  const x0 = m, y0 = m, ancho = W - 2 * m, alto = H - 2 * m - 12 * dpr;
  ctx.strokeStyle = REJILLA(); ctx.lineWidth = dpr; ctx.fillStyle = ETIQUETA(); ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (const v of [0, 25, 50, 75, 100]) {
    const x = Math.round(x0 + ancho * v / 100) + 0.5;
    ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y0 + alto); ctx.stroke();
    ctx.fillText(String(v), Math.min(W - 8 * dpr, Math.max(8 * dpr, x)), y0 + alto + 3 * dpr);
  }
  const y = (v: number) => y0 + alto * (1 - Math.min(1, v / tope));
  ctx.beginPath(); ctx.moveTo(x0, y0 + alto);
  for (let b = 0; b < bins; b++) { ctx.lineTo(x0 + ancho * b / bins, y(L[b])); ctx.lineTo(x0 + ancho * (b + 1) / bins, y(L[b])); }
  ctx.lineTo(x0 + ancho, y0 + alto); ctx.closePath();
  ctx.fillStyle = colorTema('--mon-suma'); ctx.fill();
  [colorTema('--mon-r'), colorTema('--mon-g'), colorTema('--mon-b')].forEach((col, c) => {
    ctx.strokeStyle = col; ctx.beginPath();
    for (let b = 0; b < bins; b++) { const xx = x0 + ancho * (b + 0.5) / bins; if (b) ctx.lineTo(xx, y(C[c][b])); else ctx.moveTo(xx, y(C[c][b])); }
    ctx.stroke();
  });
}
