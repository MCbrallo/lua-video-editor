// Lua · el mapa de documental. Una forma que llena el cuadro con un mapa vectorial y se acerca a un
// punto: empieza viendo `desde` km de ancho y acaba viendo `hasta`, con el punto siempre en el centro, donde la receta
// pone la chincheta y la etiqueta. Los datos son de Natural Earth (dominio público, naturalearthdata.com): costas,
// fronteras, lagos, ríos y las provincias de España y Portugal, en dos niveles, «mundo» (1:50 m) para las vistas
// grandes y «detalle» (1:10 m) para acercarse. Se sirven desde app\mapas y se cargan una vez, la primera vez que un
// mapa sale en el visor o al exportar (pintar() espera a cargarMapa()).
import type { Pintor } from './pintor';
import type { Forma } from './formas';
import { urlMapa } from '../api';

type Trazo = { caja: [number, number, number, number]; anillos: Float32Array[] };   // caja y puntos en grados (lon, lat)
type Nivel = Record<string, Trazo[]>;
let datos: { mundo: Nivel; detalle: Nivel } | null = null;
let cargando: Promise<void> | null = null;

/** Cuántos km de ancho ve el mapa a partir de los cuales se pinta el nivel «mundo» */
const KM_MUNDO = 1400;

function decodificar(q: number, capas: Record<string, [number[], number[][]][]>): Nivel {
  const out: Nivel = {};
  for (const [nombre, lista] of Object.entries(capas)) {
    out[nombre] = lista.map(([caja, anillos]) => ({
      caja: caja.map((v) => v / q) as Trazo['caja'],
      anillos: anillos.map((d) => {
        const a = new Float32Array(d.length);
        let x = 0, y = 0;
        for (let i = 0; i < d.length; i += 2) { x += d[i]; y += d[i + 1]; a[i] = x / q; a[i + 1] = y / q; }
        return a;
      }),
    }));
  }
  return out;
}

/** Carga los datos una vez. Si fallan, el mapa sale solo con el mar y se puede volver a intentar */
export function cargarMapa(): Promise<void> {
  if (datos) return Promise.resolve();
  if (!cargando) cargando = fetch(urlMapa()).then((r) => { if (!r.ok) throw new Error(`mapa ${r.status}`); return r.json(); })
    .then((j) => { datos = { mundo: decodificar(j.q, j.mundo), detalle: decodificar(j.q, j.detalle) }; })
    .catch((e) => { cargando = null; throw e; });
  return cargando;
}
export const mapaListo = () => !!datos;

/** «43.0121, -7.5558» (latitud, longitud, como lo copia cualquier mapa) en [lat, lon]. También vale con punto y coma */
export function leerLugar(s: string | undefined): [number, number] | null {
  const m = String(s ?? '').replace(/[°º]/g, '').match(/(-?\d+(?:[.,]\d+)?)\s*[,; ]\s*(-?\d+(?:[.,]\d+)?)/);
  if (!m) return null;
  const lat = Number(m[1].replace(',', '.')), lon = Number(m[2].replace(',', '.'));
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
}

/** Los km de ancho que se ven en u (0 a 1 de la duración): el acercamiento ocupa el 70 % y después se queda quieto.
 *  En escala logarítmica, que es como se ve un zoom continuo, con entrada y salida suaves */
export function kmEn(F: Pick<Forma, 'desde' | 'hasta'>, u: number): number {
  const a = Math.max(1, F.desde ?? 2500), b = Math.max(0.5, F.hasta ?? 250);
  const x = Math.max(0, Math.min(1, u / 0.7)), e = x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
  return Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * e);
}

const lienzos = new Map<string, OffscreenCanvas>();
/** Pinta el mapa a todo el cuadro en el instante u (0 a 1 de la duración del clip) */
export function pintarMapa(pintor: Pintor, F: Forma, u: number, m: { cx: number; cy: number; w: number; h: number; rot: number; op: number }) {
  const W = pintor.ancho, H = pintor.alto;
  const kz = `${W}x${H}`;
  let lz = lienzos.get(kz); if (!lz) { lz = new OffscreenCanvas(W, H); lienzos.set(kz, lz); }
  const ctx = lz.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  const mar = F.relleno2 ?? '#9DC3D9', tierra = F.relleno ?? '#ECE6D8', linea = F.trazo ?? '#6B7A86';
  ctx.fillStyle = mar; ctx.fillRect(0, 0, W, H);
  const [lat0, lon0] = leerLugar(F.lugar) ?? [0, 0];
  const km = kmEn(F, u), cosL = Math.max(0.05, Math.cos((lat0 * Math.PI) / 180));
  const k = W / (km / 111.32);            // píxeles por grado de latitud
  const kx = k * cosL;
  const s = Math.min(W, H) / 1080;        // grosores con 1080 de lado corto
  if (datos) {
    const N = km > KM_MUNDO ? datos.mundo : datos.detalle;
    const mx = W / 2 / kx + 0.5, my = H / 2 / k + 0.5;
    const ve = (t: Trazo) => t.caja[2] >= lon0 - mx && t.caja[0] <= lon0 + mx && t.caja[3] >= lat0 - my && t.caja[1] <= lat0 + my;
    const camino = (lista: Trazo[] | undefined, cerrar: boolean) => {
      const p = new Path2D();
      for (const t of lista ?? []) {
        if (!ve(t)) continue;
        for (const a of t.anillos) {
          // se salta los puntos que caen en el mismo píxel: a escala de mundo, el detalle no se ve y pesa
          let px = NaN, py = NaN;
          for (let i = 0; i < a.length; i += 2) {
            const x = W / 2 + (a[i] - lon0) * kx, y = H / 2 - (a[i + 1] - lat0) * k;
            if (i === 0) p.moveTo(x, y);
            else if (Math.abs(x - px) + Math.abs(y - py) >= 0.7 || i === a.length - 2) p.lineTo(x, y); else continue;
            px = x; py = y;
          }
          if (cerrar) p.closePath();
        }
      }
      return p;
    };
    const costa = camino(N.tierra, true);
    // la costa con un halo claro hacia el mar, y la tierra encima
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 7 * s; ctx.stroke(costa);
    ctx.fillStyle = tierra; ctx.fill(costa, 'evenodd');
    ctx.fillStyle = mar; ctx.fill(camino(N.lagos, true), 'evenodd');
    if (N.rios) { ctx.strokeStyle = mar; ctx.globalAlpha = 0.85; ctx.lineWidth = 2 * s; ctx.stroke(camino(N.rios, false)); ctx.globalAlpha = 1; }
    if (N.provincias && km < 900) { ctx.strokeStyle = linea; ctx.globalAlpha = 0.35; ctx.lineWidth = 1.6 * s; ctx.setLineDash([6 * s, 5 * s]); ctx.stroke(camino(N.provincias, false)); ctx.setLineDash([]); ctx.globalAlpha = 1; }
    ctx.strokeStyle = linea; ctx.globalAlpha = 0.7; ctx.lineWidth = 2.2 * s; ctx.stroke(camino(N.fronteras, false)); ctx.globalAlpha = 1;
    ctx.strokeStyle = linea; ctx.globalAlpha = 0.45; ctx.lineWidth = 1.4 * s; ctx.stroke(costa); ctx.globalAlpha = 1;
  }
  // un viñeteado suave que centra la mirada en el punto
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.hypot(W, H) * 0.6);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  pintor.capa(lz, { cx: m.cx, cy: m.cy, w: m.w, h: m.h, rot: m.rot }, m.op * (F.rellenoOp ?? 1));
}
