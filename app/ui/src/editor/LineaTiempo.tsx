// Lua · línea de tiempo. Barra de herramientas, regla con el cabezal,
// cabeceras de pista y carriles. Los clips se mueven, se recortan por los bordes y se cortan con la cuchilla, con imán
// a cortes, marcadores y cabezal. Zoom con la rueda y Ctrl centrado en el ratón, encajar todo el montaje y tres
// alturas de pista que se recuerdan en este equipo. Todo lo que cambia el proyecto pasa por `hacer` y por proyecto/ops.
import { arrastreActual } from './arrastre';
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { urlMedia } from '../api';
import type { CapaSubtitulos } from '../motor/tipos';
import { valor } from '../motor/curvas';
import { COLOR, colorPista, fpsDe, segundosDesde, velocidad, type Clip, type MusicaA, type Papel, type Pista, type Proyecto, type SecuenciaP, type TipoPista } from '../proyecto/modelo';
import * as op from '../proyecto/ops';
import { ARRASTRE } from './Biblioteca';
import { tc } from './Editor';
import { Ic } from './iconos';
import { DialogoAtajos } from './LineaAtajos';
import { TramoIA } from './presenciaIA';
import { accion, atajo, type Herramienta } from './atajos';
import Menu, { type Ancla } from '../ui/Menu';
import { BotonMenuTiempo, entrarEn } from './CurvasTiempo';
import { velCorta, velTip } from '../proyecto/velocidad_curva';
import { nombreCompuesto } from '../proyecto/compuesto';
import { Minimapa } from './LineaMinimapa';
import { duracionF, reloj, tramo } from '../ui/formatoTiempo';
import { nombreForma } from '../motor/formas';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;
type Arrastre =
  // varios: se mueve toda la selección; alt: se suelta una copia y el original se queda
  | { tipo: 'mover'; id: string; x0: number; y0: number; en0: number; en: number; pista: string; movido: boolean; cx: number; cy: number; varios: boolean; alt: boolean }
  // audio: rodillo solo del audio entre los audios a y b, con izq el clip de delante del corte (cortes J y L)
  | { tipo: 'recortar'; id: string; x0: number; borde: 'ini' | 'fin'; delta: number; cx: number; cy: number; audio?: { a: string; b: string; izq: string; min: number; max: number } }
  // recuadro de selección arrastrando en vacío, en píxeles del contenido de los carriles
  | { tipo: 'recuadro'; x0: number; y0: number; x1: number; y1: number; base: string[]; movido: boolean; f: number }
  | { tipo: 'marcaDur'; id: string; x0: number; dur0: number; dur: number; cx: number; cy: number }
  | { tipo: 'fundido'; id: string; x0: number; lado: 0 | 1; v0: number; v: number; cx: number; cy: number }
  | { tipo: 'cabezal' };
type MenuLt = { tipo: 'pista' | 'clip' | 'marca'; id: string; ancla: Ancla } | { tipo: 'nueva'; ancla: Ancla } | { tipo: 'regla'; ancla: Ancla; f: number };

// ------------------------------------------------------------ medidas
export type Alturas = 'baja' | 'media' | 'alta';
const ALTURAS: Record<Alturas, { texto: number; video: number; audio: number }> = {
  baja: { texto: 22, video: 34, audio: 26 },
  media: { texto: 28, video: 48, audio: 34 },
  alta: { texto: 36, video: 68, audio: 48 },
};
const altoDe = (p: Pista, a: Alturas) => ALTURAS[a][p.tipo === 'audio' ? 'audio' : p.tipo === 'texto' || p.tipo === 'subtitulos' ? 'texto' : 'video'];
/** Color de la pista: el propio si tiene (una clave de COLOR) y si no el de su tipo */
const colorDe = (p: Pista) => (p.color && COLOR[p.color] ? COLOR[p.color] : colorPista(p));
const COLORES_PISTA: [string, string][] = [['principal', 'Azul'], ['video', 'Verde agua'], ['subtitulos', 'Verde'], ['musica', 'Oliva'], ['texto', 'Arena'], ['efectos', 'Malva'], ['voz', 'Celeste'], ['ambiente', 'Gris']];
// rojo: los fallos que quedan sin arreglar, «sin aprobar»
const COLOR_MARCA: Record<string, string> = { azul: 'var(--marca-azul)', arena: 'var(--marca-arena)', verde: 'var(--marca-verde)', coral: 'var(--marca-coral)', malva: 'var(--marca-malva)', rojo: 'var(--marca-rojo)' };
const NOMBRE_MARCA: Record<string, string> = { arena: 'Arena', azul: 'Azul', verde: 'Verde', coral: 'Coral', malva: 'Malva', rojo: 'Rojo' };
const X0 = 12;              // margen a la izquierda del fotograma 0, para que se vea el principio
const ZMIN = 0.01, ZMAX = 32;  // píxeles por fotograma
const HUECO_PISTA = 12;     // sitio bajo la última pista para soltar
/** Acciones de editor/atajos.ts que atiende la línea de tiempo con su propio manejador de teclado. El del editor no
 *  debe atenderlas también (o debe saltarse las pulsaciones con defaultPrevented). */
export const ACCIONES_LINEA = ['ojear', 'iman', 'zoomMas', 'zoomMenos', 'encajar', 'atajos', 'marcador', 'marcadorSig', 'marcadorAnt', 'corteSig', 'corteAnt', 'entrada', 'salida', 'quitarRango', 'activar'] as const;
type AccionLinea = typeof ACCIONES_LINEA[number];     // sitio bajo la última pista para el botón de añadir y para soltar

/** Un valor que se recuerda en este equipo */
function useRecordado<T extends string | boolean>(clave: string, inicial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try { const x = localStorage.getItem(clave); if (x === null) return inicial; return (typeof inicial === 'boolean' ? x === '1' : x) as T; } catch { return inicial; }
  });
  const poner = useCallback((x: T) => { setV(x); try { localStorage.setItem(clave, typeof x === 'boolean' ? (x ? '1' : '0') : String(x)); } catch { /* sin almacenamiento */ } }, [clave]);
  return [v, poner];
}

/** Tiempo corto para la regla y las etiquetas: m:ss, o m:ss:ff con fotogramas */
function corto(f: number, fps: number, conF = false) {
  const t = Math.floor(Math.abs(f) / fps + 1e-6), d = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
  const base = h ? `${h}:${d(m)}:${d(s)}` : `${m}:${d(s)}`;
  return conF ? `${base}:${d(Math.round(Math.abs(f) - t * fps))}` : base;
}

// ------------------------------------------------------------ onda de audio
// picos de cada audio, 100 por segundo, y el máximo del archivo para normalizar
const picos = new Map<string, Float32Array>();
const maximos = new Map<string, number>();
const PPS = 100;
function picosDe(rid: string, b: AudioBuffer) {
  let p = picos.get(rid);
  if (p) return p;
  const paso = Math.max(1, Math.floor(b.sampleRate / PPS)), n = Math.ceil(b.length / paso), d0 = b.getChannelData(0), d1 = b.numberOfChannels > 1 ? b.getChannelData(1) : d0;
  p = new Float32Array(n);
  let max = 1e-4;
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let j = i * paso, e = Math.min(b.length, j + paso); j < e; j += 2) { const a = Math.abs(d0[j]), c = Math.abs(d1[j]); if (a > m) m = a; if (c > m) m = c; }
    p[i] = m; if (m > max) max = m;
  }
  picos.set(rid, p); maximos.set(rid, max);
  return p;
}

type PropsOnda = { c: Clip; ancho: number; alto: number; fps: number; buf?: AudioBuffer; color: string; x0: number; x1: number };
/** Onda solo lee estos campos del clip. Quien la llama le pasa una copia nueva en cada pintado, así que el memo compara
 *  campo a campo: seleccionar, cortar o hacer zoom no repinta las ondas de los clips que no cambian. */
const igualOnda = (a: PropsOnda, b: PropsOnda) => a.ancho === b.ancho && a.alto === b.alto && a.fps === b.fps && a.buf === b.buf && a.color === b.color && a.x0 === b.x0 && a.x1 === b.x1
  && a.c.recurso === b.c.recurso && a.c.dur === b.c.dur && a.c.velocidad === b.c.velocidad && a.c.volumen?.[0]?.[1] === b.c.volumen?.[0]?.[1]
  && a.c.desde?.[0] === b.c.desde?.[0] && a.c.desde?.[1] === b.c.desde?.[1];
const Onda = memo(function Onda({ c, ancho, alto, fps, buf, color, x0, x1 }: PropsOnda) {
  if (!buf || !c.recurso || ancho < 4 || alto < 6) return null;
  const p = picosDe(c.recurso, buf), max = maximos.get(c.recurso) ?? 1, t0 = segundosDesde(c), dur = c.dur / fps * velocidad(c);
  // solo el tramo que se ve, a una muestra cada 2 píxeles, con el pico de cada tramo para que no parpadee al hacer zoom
  const a = Math.max(0, Math.floor(x0)), b = Math.min(ancho, Math.ceil(x1));
  if (b - a < 2) return null;
  const paso = 2, vol = Math.pow(10, (c.volumen?.[0]?.[1] ?? 0) / 20), medio = alto / 2, amp = medio - 1;
  const arriba: string[] = [], abajo: string[] = [];
  for (let x = a; x <= b; x += paso) {
    const k0 = Math.floor((t0 + (dur * x) / ancho) * PPS), k1 = Math.max(k0 + 1, Math.floor((t0 + (dur * (x + paso)) / ancho) * PPS));
    let m = 0; for (let k = k0; k < k1 && k < p.length; k++) if (p[k] > m) m = p[k];
    // en raíz, como CapCut, para que la voz baja también se lea; nunca menos de medio píxel para que el silencio se vea como una línea
    const y = Math.max(0.5, Math.min(1, Math.sqrt((m * vol) / max)) * amp);
    arriba.push(`${x} ${(medio - y).toFixed(1)}`); abajo.push(`${x} ${(medio + y).toFixed(1)}`);
  }
  const d = `M${arriba.join(' L')} L${abajo.reverse().join(' L')}Z`;
  return <svg className="onda" width={ancho} height={alto} viewBox={`0 0 ${ancho} ${alto}`}><path d={d} fill={color} /></svg>;
}, igualOnda);

/** Los fundidos de un clip: una línea del suelo al techo y la parte apagada encima */
const Fundidos = memo(function Fundidos({ w, h, fi, fo, color }: { w: number; h: number; fi: number; fo: number; color: string }) {
  if ((!fi && !fo) || w < 6) return null;
  const a = Math.min(fi, w), b = Math.min(fo, w);
  return (
    <svg className="fundidos" width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      {a > 0 && <><path d={`M0 0 L${a} 0 L0 ${h}Z`} fill="var(--lt-fundido)" /><path d={`M0 ${h} L${a} 0`} stroke={color} strokeWidth={1} fill="none" /></>}
      {b > 0 && <><path d={`M${w} 0 L${w - b} 0 L${w} ${h}Z`} fill="var(--lt-fundido)" /><path d={`M${w} ${h} L${w - b} 0`} stroke={color} strokeWidth={1} fill="none" /></>}
    </svg>
  );
});

// iconos de las tres alturas de pista (provisionales, pedidos al sistema en peticiones.md)
const icAltura = (n: 1 | 2 | 3) => (
  <svg width={14} height={14} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" aria-hidden="true">
    {n === 1 && <><rect x="3" y="4" width="14" height="3" rx="1" /><rect x="3" y="8.5" width="14" height="3" rx="1" /><rect x="3" y="13" width="14" height="3" rx="1" /></>}
    {n === 2 && <><rect x="3" y="3.5" width="14" height="5.5" rx="1.2" /><rect x="3" y="11" width="14" height="5.5" rx="1.2" /></>}
    {n === 3 && <rect x="3" y="4" width="14" height="12" rx="1.5" />}
  </svg>
);

/** La curva de volumen de un clip. Arriba +12 dB, abajo −40 dB. Se ve siempre en los clips de audio y,
 *  con el clip elegido, se toca: arrastrar la línea sube o baja ese tramo (o todo si no hay puntos), Ctrl+clic pone un
 *  punto, arrastrar un punto lo mueve, doble clic o Supr lo quita. Las claves van en fotogramas de la fuente (d0 es el
 *  fotograma de la fuente en el borde izquierdo del clip). Con el clip sin elegir no coge el ratón, para no quitarle el
 *  gesto de mover el clip */
let claveElegida: { clip: string; i: number } | null = null;
const CurvaVolumen = memo(function CurvaVolumen({ c, d0, w, h, z, vel = 1, elegido, hacer }: { c: Clip; d0: number; w: number; h: number; z: number; vel?: number; elegido: boolean; hacer: Hacer }) {
  const [, repintar] = useState(0);
  const [etq, setEtq] = useState<{ x: number; y: number; t: string } | null>(null);
  const claves = c.volumen?.length ? c.volumen : [[0, 0] as [number, number]];
  const alto = h - 6, y = (db: number) => 3 + ((op.VOL_MAX - Math.min(op.VOL_MAX, Math.max(op.VOL_MIN, db))) / (op.VOL_MAX - op.VOL_MIN)) * alto;
  // medio decibelio por píxel, sea cual sea el alto de la pista: en una pista baja la escala dibujada daría saltos de 2 dB
  const aDb = (dy: number) => -dy * 0.5;
  const xDe = (k: number) => ((k - d0) / vel) * z, kDe = (x: number) => d0 + (x / z) * vel;
  const val = (k: number) => valor(claves, k, 0);   // la misma curva que suena (motor/curvas.ts)
  const una = claves.length <= 1;
  // la línea cruza todo el clip: su valor en los bordes y los puntos que caen dentro
  const dentro = claves.map((k, i) => ({ i, x: xDe(k[0]), db: k[1] })).filter((p) => p.x > 0.5 && p.x < w - 0.5 && (!una || p.x > 2));
  const pts = [[0, y(val(d0))], ...dentro.map((p) => [p.x, y(p.db)]), [w, y(val(kDe(w)))]];
  const linea = pts.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ');
  const elegida = elegido && claveElegida?.clip === c.id ? claveElegida.i : -1;
  const fmt = (d: number) => `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d).toFixed(1).replace('.', ',')} dB`;
  // Supr quita el punto elegido antes de que llegue al editor (que borraría el clip)
  useEffect(() => {
    if (elegida < 0) return;
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      if ((e.target as HTMLElement).closest?.('input, textarea, [contenteditable]')) return;
      e.preventDefault(); e.stopImmediatePropagation();
      hacer('Quitar punto de volumen', (sq) => op.quitarClaveVolumen(sq, c.id, elegida));
      claveElegida = null; repintar((n) => n + 1);
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [elegida, c.id, hacer]);
  const arrastrar = (e: React.PointerEvent, mover: (dx: number, dy: number) => void, fin?: () => void) => {
    const x0 = e.clientX, y0 = e.clientY;
    const m = (ev: PointerEvent) => mover(ev.clientX - x0, ev.clientY - y0);
    const u = () => { window.removeEventListener('pointermove', m); window.removeEventListener('pointerup', u); setEtq(null); fin?.(); };
    window.addEventListener('pointermove', m); window.addEventListener('pointerup', u);
  };
  const tocarPunto = (e: React.PointerEvent, i: number) => {
    if (e.button !== 0) return;
    e.stopPropagation(); e.preventDefault();
    claveElegida = { clip: c.id, i }; repintar((n) => n + 1);
    const orig = structuredClone(claves), [k0, v0] = orig[i], unir = `vk-${c.id}-${Date.now()}`;
    arrastrar(e, (dx, dy) => {
      // Mayús deja el punto en su sitio y solo cambia el volumen
      const k = e.shiftKey ? k0 : k0 + (dx / z) * vel, d = v0 + aDb(dy);
      hacer('Mover punto de volumen', (sq) => { const x = op.clip(sq, c.id); if (!x) return; x.volumen = structuredClone(orig); op.moverClaveVolumen(sq, c.id, i, k, d); }, unir);
      setEtq({ x: xDe(k), y: y(d), t: fmt(Math.max(op.VOL_MIN, Math.min(op.VOL_MAX, Math.round(d * 10) / 10))) });
    });
  };
  const tocarLinea = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation(); e.preventDefault();
    const r = (e.currentTarget as SVGElement).ownerSVGElement!.getBoundingClientRect(), x = e.clientX - r.left;
    if (e.ctrlKey || e.metaKey) {
      // Ctrl+clic: un punto nuevo, con el valor que ya tiene la línea ahí, y se puede arrastrar sin soltar
      let i = -1;
      hacer('Punto de volumen', (sq) => { i = op.ponerClaveVolumen(sq, c.id, kDe(x)); });
      const k = kDe(x), v0 = val(k), unir = `vk-${c.id}-${Date.now()}`;
      claveElegida = { clip: c.id, i }; repintar((n) => n + 1);
      arrastrar(e, (dx, dy) => {
        if (i < 0) return;
        hacer('Mover punto de volumen', (sq) => op.moverClaveVolumen(sq, c.id, i, k + (dx / z) * vel, v0 + aDb(dy)), unir);
        setEtq({ x: xDe(k + (dx / z) * vel), y: y(v0 + aDb(dy)), t: fmt(Math.max(op.VOL_MIN, Math.min(op.VOL_MAX, Math.round((v0 + aDb(dy)) * 10) / 10))) });
      });
      return;
    }
    // arrastrar la línea: el tramo entre los dos puntos que la rodean, o toda si no hay puntos
    const k = kDe(x), orig = structuredClone(claves);
    let i = 0; for (let j = 0; j < orig.length; j++) if (orig[j][0] <= k) i = j;
    const unir = `vt-${c.id}-${Date.now()}`;
    claveElegida = null;
    arrastrar(e, (_, dy) => {
      const d = Math.round(aDb(dy) * 2) / 2;
      hacer('Volumen', (sq) => { const x2 = op.clip(sq, c.id); if (!x2) return; x2.volumen = structuredClone(orig); op.moverTramoVolumen(sq, c.id, i, d); }, unir);
      setEtq({ x, y: y(val(k) + d), t: fmt(Math.max(op.VOL_MIN, Math.min(op.VOL_MAX, val(k) + d))) });
    });
  };
  return (
    <>
      <svg className={`curva-vol ${elegido ? 'viva' : ''} ${una ? 'plana' : ''}`} width={w} height={h} data-prueba="curva-volumen" aria-hidden>
        <polyline points={linea} />
        {elegido && <polyline className="cv-toque" points={linea} onPointerDown={tocarLinea}
          data-tip="Arrastra para subir o bajar el volumen. Ctrl+clic pone un punto" />}
        {elegido && dentro.map((p) => (
          <circle key={p.i} className={`cv-punto ${p.i === elegida ? 'sel' : ''}`} cx={p.x} cy={y(p.db)} r={3.5} data-prueba="punto-volumen"
            onPointerDown={(e) => tocarPunto(e, p.i)}
            onDoubleClick={(e) => { e.stopPropagation(); hacer('Quitar punto de volumen', (sq) => op.quitarClaveVolumen(sq, c.id, p.i)); claveElegida = null; }} />
        ))}
      </svg>
      {etq && <span className="cv-etq num" style={{ left: Math.max(2, Math.min(w - 60, etq.x + 6)), top: Math.max(1, Math.min(h - 16, etq.y - 18)) }}>{etq.t}</span>}
    </>
  );
});
/** Los golpes de una pieza que no son primer tiempo de compás: cada compás partido en su metro, y tras
 *  el último, al tempo. En segundos de la pieza */
export function golpes(M: MusicaA): number[] {
  const D = M.downbeats, n = Math.max(1, Math.round(M.metro ?? 4)), out: number[] = [];
  for (let i = 0; i + 1 < D.length; i++) { const p = (D[i + 1] - D[i]) / n; for (let k = 1; k < n; k++) out.push(D[i] + k * p); }
  const p = M.tempo ? 60 / M.tempo : D.length > 1 ? (D[D.length - 1] - D[D.length - 2]) / n : 0;
  if (p > 0 && D.length) { const fin = M.final ?? D[D.length - 1] + n * p; for (let t = D[D.length - 1] + p, k = 1; t < fin; t += p, k++) if (k % n) out.push(t); }
  return out;
}
/** Los primeros tiempos de compás de una pieza de música dentro de su clip, los golpes de en medio (más finos) y su
 *  final real. Se aclaran si quedan a menos de 7 px (los golpes, a menos de 6), para que no se vuelva una mancha al
 *  alejar */
function Compases({ M, desde, dur, fps, z, w, x0, x1 }: { M: MusicaA; desde: number; dur: number; fps: number; z: number; w: number; x0: number; x1: number }) {
  const xs: number[] = []; let ult = -1e9;
  for (const t of M.downbeats) {
    const x = (t - desde) * fps * z;
    if (x < 2 || x > w - 2 || x < x0 - 10 || x > x1 + 10) continue;
    if (x - ult < 7) continue;
    xs.push(x); ult = x;
  }
  const gs: number[] = [];
  const G = golpes(M), paso = G.length > 1 ? (G[1] - G[0]) * fps * z : 0;
  if (paso >= 6) for (const t of G) {
    const x = (t - desde) * fps * z;
    if (x < 2 || x > w - 2 || x < x0 - 10 || x > x1 + 10) continue;
    gs.push(x);
  }
  const xf = M.final !== undefined ? (M.final - desde) * fps * z : -1;
  return (
    <div className="compases" aria-hidden>
      {xs.map((x) => <i key={x} style={{ left: x }} />)}
      {gs.map((x) => <i key={'g' + x} className="golpe" style={{ left: x }} />)}
      {xf >= 0 && xf <= w + 1 && <b className="fin-real" style={{ left: Math.min(xf, w - 2) }} data-tip={M.final_claro ? 'Final real de la pieza' : 'Aquí la pieza acaba en fundido'} />}
    </div>
  );
}

/** Lo que los clips guardados (memo) llaman siempre en su versión de ahora */
type ManejaClip = { abajoClip: (e: React.PointerEvent, c: Clip, borde?: 'ini' | 'fin') => void; abajoFundido: (e: React.PointerEvent, c: Clip, lado: 0 | 1) => void;
  hacer: Hacer; menuClip: (e: React.MouseEvent, id: string) => void; clip: (id: string) => Clip | undefined };
/** Un clip de menos de 5 px, solo su caja. Con props sencillas, React no lo vuelve a pintar si no
 *  cambia (con 1 h encajada son 3.000 y cada cambio los recorría todos) */
const ClipMini = memo(function ClipMini({ id, left, w, bg, bd, clase, H }: { id: string; left: number; w: number; bg: string; bd: string; clase: string; H: React.MutableRefObject<ManejaClip> }) {
  return <div className={clase} style={{ left, width: w, background: bg, borderColor: bd }} data-clip={id}
    onPointerDown={(e) => { const c = H.current.clip(id); if (c) H.current.abajoClip(e, c); }}
    onContextMenu={(e) => H.current.menuClip(e, id)} />;
});

export function LineaTiempo(p: {
  P: Proyecto; f: number; irA: (f: number) => void;
  /** donde está o va a estar el cabezal: el fotograma pintado puede ir por detrás */
  cabezal?: () => number; sel: string[]; setSel: (s: string[]) => void; hacer: Hacer;
  subtitulos?: CapaSubtitulos[]; verTexto?: (clave?: string) => void;
  herramienta: Herramienta; setHerramienta: (h: Herramienta) => void; cortar: () => void; borrar: () => void;
  poner: (rid: string, en?: number, pid?: string) => void; ponerTexto: (estilo: string, en?: number, pid?: string) => void; ponerPlantilla?: (id: string, en?: number, pid?: string) => void;
  /** Un efecto o un look soltado encima de un clip se le pone a ese clip */
  efecto?: (id: string, receta: boolean, clip: string) => void; buffers?: Map<string, AudioBuffer>;
  /** pista de destino de insertar y sobrescribir, que se elige pulsando su cabecera (null: la principal) */
  pistaDestino?: string | null; setPistaDestino?: (id: string | null) => void;
  /** «Atrás 2×» mientras J, K y L van a otra velocidad (LineaMarcha) */
  marcha?: string | null; avisar?: (t: string) => void;
  /** pone un tramo guardado (P.subclips) en el fotograma en, y en la pista pid si le vale */
  ponerTramo?: (id: string, en: number, pid?: string) => void;
  /** Una propuesta a la vista. Sus clips nuevos o cambiados van en fantasma (borde a rayas y medio
   *  transparentes) y la banda, con Aceptar y Descartar, tapa la barra de herramientas, que en esa vista no sirve */
  fantasmas?: Set<string>; banda?: React.ReactNode;
  /** lo que la revisión ve ahora, para la franja de debajo de la regla */
  problemas?: { a: number; b: number; gravedad: 'error' | 'aviso'; texto: string }[];
  importar: (rutas: string[], colocar?: 'orden' | 'cabezal' | number, sonido?: { sync: number; volumen: number }) => Promise<void>;
  acciones: { copiar: () => void; pegar: () => void; duplicar: () => void; separarAudio: () => void; puedePegar: boolean;
    congelar: () => void; copiarAtributos: () => void; pegarAtributos: () => void; hayAtributos: boolean };
  /** Eje de vista previa: el visor enseña el fotograma bajo el ratón sin mover el cabezal (null al salir) */
  ojear?: (f: number | null) => void;
  alto: (px: number) => void;
}) {
  const s = p.P.secuencias[0], fps = fpsDe(s);
  const seccion = useRef<HTMLElement>(null);
  const carriles = useRef<HTMLDivElement>(null);
  const cabeceras = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(900);
  const [altoVisible, setAltoVisible] = useState(0);
  const [zoom, setZoom] = useState<number | null>(null);      // píxeles por fotograma; null es encajado a la ventana
  const [arr, setArr] = useState<Arrastre | null>(null);
  const [iman, setIman] = useState<number | null>(null);      // dónde se ha pegado lo que se arrastra
  const [guia, setGuia] = useState<number | null>(null);      // dónde cortaría la cuchilla
  const [scroll, setScroll] = useState(0);
  const [menu, setMenu] = useState<MenuLt | null>(null);
  const [altoVivo, setAltoVivo] = useState<{ id: string; h: number } | null>(null);   // alto de una pista mientras se arrastra su borde
  const [destino, setDestino] = useState<string | null>(null);
  // Dónde caerá lo que se arrastra desde la biblioteca (el fantasma), ya pegado con el imán, o el clip al que irá un efecto
  const [caera, setCaera] = useState<{ pid: string; en: number; dur: number; clip?: string } | null>(null);
  const [ayuda, setAyuda] = useState(false);
  const [renombrando, setRenombrando] = useState<string | null>(null);
  const [nombrando, setNombrando] = useState<string | null>(null);        // marcador al que se le escribe el nombre
  const [verMarcas, setVerMarcas] = useState<HTMLElement | null>(null);   // lista de marcadores abierta
  /** el cabezal de verdad, no el último fotograma pintado */
  const cab = () => p.cabezal?.() ?? p.f;
  const [conIman, setConIman] = useRecordado<boolean>('montaxe.lt.iman', true);
  const [ojeando, setOjeando] = useRecordado<boolean>('montaxe.lt.ojear', false);
  const imanP = op.conIman(s);
  const [alturas, setAlturas] = useRecordado<Alturas>('montaxe.lt.alturas', 'media');
  // el alto propio de una pista (arrastrando el borde de su cabecera) manda sobre los tres tamaños
  const altoPropio = (x: Pista) => (altoVivo?.id === x.id ? altoVivo.h : x.alto ?? altoDe(x, ALTURAS[alturas] ? alturas : 'media'));
  // sin barra vertical: si las pistas no caben en el panel se encogen todas a la vez hasta un mínimo legible. Solo
  // cuando ni así caben aparece el desplazamiento
  const MIN_ALTO = (x: Pista) => (x.tipo === 'audio' ? 24 : x.tipo === 'texto' || x.tipo === 'subtitulos' ? 20 : 30);
  const sumaPropia = s.pistas.reduce((a, x) => a + altoPropio(x), 0);
  const cabe = altoVisible > 0 ? altoVisible - HUECO_PISTA - 2 : Infinity;
  const encoge = sumaPropia > cabe && !altoVivo ? Math.max(0, cabe - s.pistas.reduce((a, x) => a + MIN_ALTO(x), 0)) / Math.max(1, sumaPropia - s.pistas.reduce((a, x) => a + MIN_ALTO(x), 0)) : 1;
  const ALTO = (x: Pista) => { const h = altoPropio(x); return encoge >= 1 ? h : Math.round(MIN_ALTO(x) + Math.max(0, h - MIN_ALTO(x)) * encoge); };
  // dónde empieza cada pista en el contenido de los carriles (recuadro de selección y copias en fantasma)
  const pistaY = new Map<string, { y: number; h: number }>();
  { let y = 0; for (const x of s.pistas) { const h = ALTO(x); pistaY.set(x.id, { y, h }); y += h; } }
  const enContenido = (e: { clientX: number; clientY: number }) => {
    const el = carriles.current, r = el?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0) + (el?.scrollLeft ?? 0), y: e.clientY - (r?.top ?? 0) + (el?.scrollTop ?? 0) };
  };
  const tipoDe = (pid?: string) => s.pistas.find((x) => x.id === pid)?.tipo;
  /** el audio enlazado de un vídeo cuenta como su vídeo: así un vídeo elegido con su audio sigue siendo un clip */
  const unidad = (id: string) => { const x = op.clip(s, id); return x?.enlace && tipoDe(x.pista) === 'audio' && tipoDe(op.clip(s, x.enlace)?.pista) === 'video' ? x.enlace : id; };

  const dur = Math.max(0, ...s.clips.map((c) => c.en + c.dur));
  // encajado: crece con el montaje pero no se acerca solo al acortarlo, para que recortar el final no cambie la escala
  // bajo el ratón. Encajar lo vuelve a ajustar al montaje de ahora
  const durFit = useRef(0);
  const [, forzar] = useState(0);
  if (dur > durFit.current || dur === 0) durFit.current = dur;
  const zEncajado = Math.max(ZMIN, Math.min(ZMAX, (ancho - X0 - 16) / (durFit.current > 0 ? Math.max(durFit.current, fps) : 30 * fps)));
  const z = zoom ?? zEncajado;
  const total = Math.max((ancho - X0) / z, dur + (zoom === null ? 0 : 10 * fps));
  const aF = (x: number) => Math.max(0, Math.round((x - X0 + (carriles.current?.scrollLeft ?? 0)) / z));
  const xRel = (e: { clientX: number }) => e.clientX - (carriles.current?.getBoundingClientRect().left ?? 0);

  useLayoutEffect(() => {
    const el = carriles.current; if (!el) return;
    const ro = new ResizeObserver(() => { setAncho(el.clientWidth); setAltoVisible(el.clientHeight); }); ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ------------------------------------------------------------ zoom
  // al cambiar el zoom, el fotograma que estaba bajo el ancla (el ratón, o el cabezal si se ve) sigue en su sitio
  const pendiente = useRef<number | null>(null);
  const scrollVivo = useRef(0);
  const zoomA = useCallback((nz: number | null, anclaX?: number) => {
    const el = carriles.current; if (!el) { setZoom(nz); return; }
    const nuevo = nz === null ? zEncajado : Math.max(ZMIN, Math.min(ZMAX, nz));
    if (nz === null) { durFit.current = dur; pendiente.current = 0; el.scrollLeft = 0; setScroll(0); setZoom(null); forzar((n) => n + 1); return; }
    const xc = X0 + p.f * z - el.scrollLeft;
    const ax = anclaX ?? (xc >= 0 && xc <= el.clientWidth ? xc : el.clientWidth / 2);
    const k = (el.scrollLeft + ax - X0) / z;
    pendiente.current = Math.max(0, k * nuevo + X0 - ax);
    // El desplazamiento nuevo va en el mismo repintado que el zoom. Antes se leía de la página después
    // (obligaba a recolocarla entera) y su cambio pedía un segundo repintado de todos los clips por cada golpe de rueda
    setScroll(pendiente.current); scrollVivo.current = pendiente.current;
    setZoom(nuevo);
  }, [z, zEncajado, p.f, dur]);
  useLayoutEffect(() => {
    const el = carriles.current;
    if (el && pendiente.current !== null) { el.scrollLeft = pendiente.current; pendiente.current = null; }
  }, [z]);
  const zRef = useRef(zoomA); zRef.current = zoomA;
  // rueda: con Ctrl es zoom en el ratón; sin Ctrl desplaza en vertical si hay pistas de más y si no en horizontal
  const zActual = useRef(z); zActual.current = z;
  useEffect(() => {
    const el = carriles.current, cab = cabeceras.current; if (!el || !cab) return;
    // Los golpes de rueda que llegan en el mismo fotograma se suman y el zoom se aplica una vez por fotograma (un
    // panel táctil manda decenas por segundo y cada uno repintaba la línea de tiempo entera)
    let acum = 0, ax = 0, raf = 0;
    const rueda = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        ax = e.clientX - el.getBoundingClientRect().left; acum += e.deltaY;
        if (!raf) raf = requestAnimationFrame(() => { raf = 0; const d = acum; acum = 0; zRef.current(zActual.current * Math.pow(1.0018, -d), ax); });
        return;
      }
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (el.scrollHeight > el.clientHeight + 1) return;
      e.preventDefault(); el.scrollLeft += e.deltaY;
    };
    const ruedaCab = (e: WheelEvent) => { if (!e.ctrlKey) { el.scrollTop += e.deltaY; e.preventDefault(); } };
    el.addEventListener('wheel', rueda, { passive: false }); cab.addEventListener('wheel', ruedaCab, { passive: false });
    return () => { cancelAnimationFrame(raf); el.removeEventListener('wheel', rueda); cab.removeEventListener('wheel', ruedaCab); };
  }, []);

  // el cabezal no se sale de la vista: al reproducir, cuando sale por la derecha, la vista pasa de página
  // (con el ancho y el desplazamiento que ya se saben, sin leerlos de la página. Leer scrollLeft y clientWidth en
  // cada fotograma obligaba a recolocar la página entera después de cada repintado al reproducir)
  useEffect(() => {
    const el = carriles.current; if (!el || arr) return;
    const x = X0 + p.f * z, sl = scrollVivo.current;
    if (x > sl + ancho - 16 || x < sl) { const n = Math.max(0, x - 48); el.scrollLeft = n; scrollVivo.current = n; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.f]);

  // ------------------------------------------------------------ imán
  // puntos a los que se pega lo que se mueve: principio, cabezal, bordes de los clips y marcadores
  // (sin el cabezal, que va aparte en pegar; con él se rehacía la lista en cada fotograma al reproducir)
  const puntos = useMemo(() => {
    const out = new Set<number>([0]);
    for (const c of s.clips) { out.add(c.en); out.add(c.en + c.dur); }
    for (const m of s.marcadores ?? []) out.add(m.f);
    if (s.rango?.en !== undefined) out.add(s.rango.en);
    if (s.rango?.sal !== undefined) out.add(s.rango.sal);
    return [...out];
  }, [s.clips, s.marcadores, s.rango]);
  // los primeros tiempos de compás de la música puesta, para cortar o encajar el vídeo a compás
  const compases = useMemo(() => {
    const out: { f: number; de: string }[] = [];
    for (const c of s.clips) {
      const M = c.recurso ? p.P.recursos[c.recurso]?.musica : undefined; if (!M) continue;
      const d = segundosDesde(c);
      for (const t of M.downbeats) { const f = Math.round(c.en + (t - d) * fps); if (f > c.en && f < c.en + c.dur) out.push({ f, de: c.id }); }
      // los golpes también atraen, pero solo con zoom suficiente para verlos separados (16 px), si no el imán se
      // pegaría a todo. Sirve para cortar a mano al pulso
      const G = golpes(M);
      if (G.length > 1 && (G[1] - G[0]) * fps * z >= 16) for (const t of G) { const f = Math.round(c.en + (t - d) * fps); if (f > c.en && f < c.en + c.dur) out.push({ f, de: c.id }); }
    }
    return out;
  }, [s.clips, p.P.recursos, fps, z]);
  const pegar = (k: number, salvo: string | null, durK = 0, guardar = true) => {
    if (!conIman) { if (guardar) setIman(null); return k; }
    const umbral = 8 / z, propio = salvo ? op.clip(s, salvo) : undefined, enlazado = propio?.enlace;
    // los bordes del propio clip y su enlazado no atraen (cierre: un conjunto, no recorrer todos los clips en cada punto)
    const suyos = new Set(s.clips.filter((c) => c.id === salvo || c.id === enlazado).flatMap((c) => [c.en, c.en + c.dur]));
    const otros = [p.f, ...puntos.filter((x) => x !== p.f && !suyos.has(x))]
      .concat(compases.filter((b) => b.de !== salvo && b.de !== enlazado).map((b) => b.f));
    let mejor: { d: number; k: number; en: number } | null = null;
    for (const x of otros) {
      for (const [borde, off] of [[k, 0], [k + durK, durK]] as const) {
        const d = Math.abs(borde - x);
        if (d < umbral && (!mejor || d < mejor.d)) mejor = { d, k: x - off, en: x };
      }
    }
    if (guardar) setIman(mejor ? mejor.en : null);
    return mejor ? mejor.k : k;
  };

  // ------------------------------------------------------------ ratón
  const abajoClip = (e: React.PointerEvent, c: Clip, borde?: 'ini' | 'fin') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const pista = s.pistas.find((x) => x.id === c.pista);
    if (p.herramienta === 'cuchilla') {
      if (pista?.bloqueada) return;
      // el punto se calcula con este mismo evento: la guía en pantalla puede ir un movimiento por detrás
      const k = pegar(aF(xRel(e)), null, 0, false);
      p.hacer('Cortar', (sq) => { op.cortar(sq, [c.id], k); });
      return;
    }
    const ya = p.sel.includes(c.id);
    const nueva = e.shiftKey || e.ctrlKey ? (ya ? p.sel.filter((x) => x !== c.id) : [...p.sel, c.id]) : ya ? p.sel : [c.id];
    p.setSel(nueva);
    const varios = nueva.includes(c.id) && new Set(nueva.map(unidad)).size > 1;
    // un rótulo que se elige fuera del cabezal se pone a la vista, ya entrado, para escribirlo viéndolo
    if (!e.shiftKey && c.texto !== undefined && (p.f < c.en || p.f >= c.en + c.dur)) p.irA(c.en + Math.min(15, Math.floor(c.dur / 2)));
    if (pista?.bloqueada) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    // Alt en el borde de un vídeo o de su audio: rodillo solo del audio (cortes J y L)
    if (borde && e.altKey) {
      const izq = borde === 'fin' ? c.id : op.videoDelante(s, c.id), par = izq ? op.audiosDelCorte(s, izq) : null;
      const lim = izq ? op.limitesRodilloAudio(s, izq, p.P.recursos, fps) : null;
      if (izq && par && lim) { setArr({ tipo: 'recortar', id: c.id, x0: e.clientX, borde, delta: 0, cx: e.clientX, cy: e.clientY, audio: { ...par, izq, min: lim.min, max: lim.max } }); return; }
      if (izq && par) { p.avisar?.('Ese corte no tiene material de audio de sobra para moverlo'); return; }
    }
    setArr(borde ? { tipo: 'recortar', id: c.id, x0: e.clientX, borde, delta: 0, cx: e.clientX, cy: e.clientY }
      : { tipo: 'mover', id: c.id, x0: e.clientX, y0: e.clientY, en0: c.en, en: c.en, pista: c.pista, movido: false, cx: e.clientX, cy: e.clientY, varios, alt: e.altKey });
  };
  const abajoFundido = (e: React.PointerEvent, c: Clip, lado: 0 | 1) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (!p.sel.includes(c.id)) p.setSel([c.id]);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const v0 = c.fundidos?.[lado] ?? 0;
    setArr({ tipo: 'fundido', id: c.id, x0: e.clientX, lado, v0, v: v0, cx: e.clientX, cy: e.clientY });
  };
  const abajoVacio = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (p.herramienta === 'cuchilla') { p.setSel([]); p.irA(pegar(aF(xRel(e)), null, 0, false)); return; }
    // arrastrar en vacío dibuja un recuadro que elige lo que toca; un clic sin arrastrar mueve el cabezal al soltar
    const q = enContenido(e);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setArr({ tipo: 'recuadro', x0: q.x, y0: q.y, x1: q.x, y1: q.y, base: e.shiftKey || e.ctrlKey ? p.sel : [], movido: false, f: aF(xRel(e)) });
  };
  /** Los clips que toca el recuadro, más los que ya estaban elegidos con Mayús o Ctrl */
  const enRecuadro = (xa: number, ya: number, xb: number, yb: number, base: string[]) => {
    const l = Math.min(xa, xb), r = Math.max(xa, xb), t = Math.min(ya, yb), b = Math.max(ya, yb);
    const out = new Set(base);
    for (const c of s.clips) {
      const g = pistaY.get(c.pista); if (!g || s.pistas.find((x) => x.id === c.pista)?.bloqueada) continue;
      if (X0 + (c.en + c.dur) * z > l && X0 + c.en * z < r && g.y + g.h > t && g.y < b) out.add(c.id);
    }
    return [...out];
  };
  // Recuadro en el borde: mientras el ratón está cerca del borde izquierdo o derecho de los carriles (o fuera), la vista
  // corre hacia ese lado, más deprisa cuanto más cerca, y el recuadro sigue al ratón por el contenido
  const ratonRecuadro = useRef<{ x: number; y: number } | null>(null);
  const recuadroVivo = useRef<() => void>(() => {});
  recuadroVivo.current = () => {
    const el = carriles.current, m = ratonRecuadro.current;
    if (!el || !m || arr?.tipo !== 'recuadro' || !arr.movido) return;
    const r = el.getBoundingClientRect(), borde = 28;
    const v = m.x > r.right - borde ? (m.x - (r.right - borde)) / borde : m.x < r.left + borde ? (m.x - (r.left + borde)) / borde : 0;
    if (!v) return;
    const antes = el.scrollLeft;
    el.scrollLeft = Math.max(0, antes + Math.max(-1.5, Math.min(1.5, v)) * 14);
    if (el.scrollLeft === antes) return;
    setScroll(el.scrollLeft);
    const q = enContenido({ clientX: m.x, clientY: m.y });
    p.setSel(enRecuadro(arr.x0, arr.y0, q.x, q.y, arr.base));
    setArr({ ...arr, x1: q.x, y1: q.y });
  };
  const enRecuadroActivo = arr?.tipo === 'recuadro';
  useEffect(() => {
    if (!enRecuadroActivo) { ratonRecuadro.current = null; return; }
    let id = 0;
    const paso = () => { recuadroVivo.current(); id = requestAnimationFrame(paso); };
    id = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(id);
  }, [enRecuadroActivo]);
  const abajoMarcaFin = (e: React.PointerEvent, id: string, dur: number) => {
    if (e.button !== 0) return;
    e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setArr({ tipo: 'marcaDur', id, x0: e.clientX, dur0: dur, dur, cx: e.clientX, cy: e.clientY });
  };
  const abajoRegla = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setArr({ tipo: 'cabezal' });
    p.irA(aF(xRel(e)));
  };
  const mueve = (e: React.PointerEvent) => {
    if (!arr && ojeando && p.ojear && (e.target as HTMLElement).closest?.('.carriles')) p.ojear(Math.max(0, aF(xRel(e))));
    if (!arr) {
      if (p.herramienta === 'cuchilla' && (e.target as HTMLElement).closest?.('.carriles')) setGuia(pegar(aF(xRel(e)), null, 0, false));
      return;
    }
    if (arr.tipo === 'cabezal') { p.irA(aF(xRel(e))); return; }
    if (arr.tipo === 'recuadro') {
      ratonRecuadro.current = { x: e.clientX, y: e.clientY };
      const q = enContenido(e), movido = arr.movido || Math.abs(q.x - arr.x0) > 4 || Math.abs(q.y - arr.y0) > 4;
      if (movido) p.setSel(enRecuadro(arr.x0, arr.y0, q.x, q.y, arr.base));
      setArr({ ...arr, x1: q.x, y1: q.y, movido });
      return;
    }
    if (arr.tipo === 'marcaDur') { setArr({ ...arr, dur: Math.max(0, arr.dur0 + Math.round((e.clientX - arr.x0) / z)), cx: e.clientX, cy: e.clientY }); return; }
    const c = op.clip(s, arr.id); if (!c) return;
    if (arr.tipo === 'fundido') {
      const max = Math.min(5 * fps, c.dur);
      const d = Math.round((e.clientX - arr.x0) / z) * (arr.lado === 0 ? 1 : -1);
      setArr({ ...arr, v: Math.max(0, Math.min(max, arr.v0 + d)), cx: e.clientX, cy: e.clientY });
      return;
    }
    if (arr.tipo === 'recortar' && arr.audio) {
      // el rodillo del audio se ve ya con sus límites: lo que se suelta es lo que queda
      const d = Math.max(arr.audio.min, Math.min(arr.audio.max, Math.round((e.clientX - arr.x0) / z)));
      setArr({ ...arr, delta: d, cx: e.clientX, cy: e.clientY });
      return;
    }
    if (arr.tipo === 'recortar') {
      let d = Math.round((e.clientX - arr.x0) / z);
      const borde = arr.borde === 'ini' ? c.en + d : c.en + c.dur + d;
      d += pegar(borde, c.id) - borde;
      setArr({ ...arr, delta: d, cx: e.clientX, cy: e.clientY });
      return;
    }
    const movido = arr.movido || Math.abs(e.clientX - arr.x0) > 3 || Math.abs(e.clientY - arr.y0) > 3;
    const en = pegar(Math.max(0, arr.en0 + Math.round((e.clientX - arr.x0) / z)), c.id, c.dur);
    // la pista que hay bajo el ratón, si es del mismo tipo
    const bajo = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest('[data-pista]') as HTMLElement | null;
    // con varios elegidos cada uno se queda en su pista; uno solo cambia a la que hay bajo el ratón
    const pid = arr.varios ? arr.pista : bajo?.dataset.pista ?? arr.pista;
    setArr({ ...arr, en, pista: pid, movido, alt: e.altKey, cx: e.clientX, cy: e.clientY });
  };
  const arriba = () => {
    if (!arr) return;
    setIman(null);
    if (arr.tipo === 'recuadro') { if (!arr.movido) { p.setSel(arr.base); p.irA(arr.f); } setArr(null); return; }
    if (arr.tipo === 'marcaDur') {
      const { id, dur, dur0 } = arr;
      if (dur !== dur0) p.hacer('Duración del marcador', (sq) => op.cambiarMarcador(sq, id, { dur: dur || null }));
      setArr(null); return;
    }
    if (arr.tipo === 'recortar' && arr.delta !== 0 && arr.audio) {
      const { izq } = arr.audio, delta = arr.delta;
      p.hacer(delta < 0 ? 'Corte J' : 'Corte L', (sq, PP) => { op.rodilloAudio(sq, izq, delta, PP.recursos, fps); });
    } else if (arr.tipo === 'recortar' && arr.delta !== 0) {
      const { id, borde, delta } = arr;
      // Si se pide más medio del que hay, el recorte se queda en el límite y ahora lo dice
      const c0 = s.clips.find((x) => x.id === id);
      if (c0) {
        const cc = op.conEnlace(s, c0), m = op.margenFuente(cc, cc.recurso ? p.P.recursos[cc.recurso] : undefined, fps);
        if (borde === 'fin' && delta > m.despues) p.avisar?.('No hay más de este medio por detrás. El clip ya llega al final de lo grabado');
        else if (borde === 'ini' && delta < -m.antes) p.avisar?.('No hay más de este medio por delante. El clip ya empieza donde empieza lo grabado');
      }
      if (p.herramienta === 'rizo') p.hacer('Recortar con rizo', (sq, PP) => op.recortarRizo(sq, id, borde, delta, PP.recursos, fps));
      else if (p.herramienta === 'rodillo') p.hacer('Rodillo', (sq, PP) => {
        // el corte de la izquierda del clip es el borde final de su vecino
        const c = op.clip(sq, id); if (!c) return;
        const izq = borde === 'fin' ? c : sq.clips.find((x) => x.pista === c.pista && x.en + x.dur === c.en);
        if (izq) op.rodillo(sq, izq.id, delta, PP.recursos, fps);
      });
      else p.hacer('Recortar', (sq, PP) => op.recortar(sq, id, borde, delta, PP.recursos, fps));
    }
    if (arr.tipo === 'mover' && arr.movido) {
      const { id, en, pista } = arr;
      const d = Math.round((arr.cx - arr.x0) / z);
      if (p.herramienta === 'desplazar') { if (d) p.hacer('Desplazar', (sq, PP) => op.desplazar(sq, id, -d, PP.recursos, fps)); }
      else if (p.herramienta === 'deslizar') { if (d) p.hacer('Deslizar', (sq, PP) => op.deslizar(sq, id, d, PP.recursos, fps)); }
      else if (arr.alt) {
        // Alt: se suelta una copia y el original se queda
        const ids = arr.varios ? p.sel : [id], dd = en - arr.en0, varios = arr.varios;
        let n: string[] = [];
        p.hacer(ids.length > 1 ? 'Duplicar los clips' : 'Duplicar', (sq) => { n = op.duplicarMovido(sq, ids, dd, varios ? undefined : pista); });
        if (n.length) p.setSel(n);
      } else if (arr.varios) {
        const ids = p.sel, dd = en - arr.en0;
        let hecho = true;
        p.hacer(`Mover ${new Set(ids.map(unidad)).size} clips`, (sq) => { hecho = op.moverVarios(sq, ids, dd); });
        if (!hecho && dd) p.avisar?.('No caben ahí: chocan con otro clip');
      }
      else p.hacer('Mover', (sq) => { op.mover(sq, id, en, pista); });
    }
    if (arr.tipo === 'fundido' && arr.v !== arr.v0) {
      const { id, lado, v } = arr;
      p.hacer(lado === 0 ? 'Fundido de entrada' : 'Fundido de salida', (sq) => {
        const x = op.clip(sq, id); if (!x) return;
        const f2: [number, number] = [x.fundidos?.[0] ?? 0, x.fundidos?.[1] ?? 0]; f2[lado] = v; x.fundidos = f2;
      });
    }
    setArr(null);
  };

  // ------------------------------------------------------------ soltar desde la biblioteca
  /** cuántos fotogramas ocupará lo arrastrado, para dibujar su fantasma */
  const durArrastre = (d: Record<string, unknown>): number => {
    const seg = (x: unknown) => (typeof x === 'number' && x > 0 ? Math.round(x * fps) : 0);
    if (d.tipo === 'recurso') { const R = p.P.recursos[d.rid as string]; return R?.tipo === 'imagen' ? 3 * fps : seg(R?.medidas?.duracion) || 3 * fps; }
    if (d.tipo === 'ruta' || d.tipo === 'sonido') return seg(d.segundos) || (d.tipo === 'sonido' ? fps : 3 * fps);
    return 3 * fps;
  };
  /** mientras se arrastra sobre una pista: el fantasma de lo que caerá ahí, pegado con el imán */
  const verCaera = (e: React.DragEvent, pid: string) => {
    const d = arrastreActual(); if (!d) return;
    const k = aF(xRel(e));
    let nuevo: typeof caera = null;
    if (d.tipo === 'efecto') {
      const visual = (c: Clip) => { const t = s.pistas.find((q) => q.id === c.pista)?.tipo; return t === 'video' || t === 'imagen'; };
      const c = s.clips.find((c) => c.pista === pid && k >= c.en && k < c.en + c.dur && visual(c))
        ?? s.clips.find((c) => c.pista === op.pistaPrincipal(s).id && k >= c.en && k < c.en + c.dur);
      nuevo = c ? { pid: c.pista, en: c.en, dur: c.dur, clip: c.id } : null;
      setIman(null);
    } else if (d.tipo === 'transicion') {
      const corte = op.corteCerca(s, k, Math.max(3, Math.round(40 / z)));
      setIman(corte ?? null);
    } else {
      const dur = durArrastre(d);
      nuevo = { pid, en: Math.max(0, pegar(k, null, dur)), dur };
    }
    if (nuevo?.pid !== caera?.pid || nuevo?.en !== caera?.en || nuevo?.clip !== caera?.clip || nuevo?.dur !== caera?.dur) setCaera(nuevo);
  };
  const sinCaera = () => { if (caera) setCaera(null); setIman(null); };

  const soltar = (e: React.DragEvent) => {
    const d = e.dataTransfer.getData(ARRASTRE); setDestino(null);
    if (!d) return;
    e.preventDefault();
    // va a la pista que señala el ratón si le vale (un vídeo soltado en V2 se queda en V2)
    const pid = (e.currentTarget as HTMLElement).dataset.pista, x = JSON.parse(d);
    // Cae donde se veía el fantasma (ya pegado con el imán), no en el píxel exacto del ratón
    const k = caera && caera.pid === pid && !caera.clip ? caera.en : aF(xRel(e));
    setCaera(null); setIman(null);
    if (x.tipo === 'recurso') p.poner(x.rid, k, pid);
    else if (x.tipo === 'subclip') p.ponerTramo?.(x.id, k, pid);
    else if (x.tipo === 'estilo') p.ponerTexto(x.id, k, pid);
    else if (x.tipo === 'plantilla') p.ponerPlantilla?.(x.id, k, pid);   // texto: plantillas y formas
    else if (x.tipo === 'ruta') void p.importar([x.ruta], k);
    // Un efecto va al clip de vídeo o imagen que hay debajo del ratón; si en esa pista no hay, al de la principal
    else if (x.tipo === 'efecto') {
      const visual = (c: (typeof s.clips)[number]) => { const t = s.pistas.find((q) => q.id === c.pista)?.tipo; return t === 'video' || t === 'imagen'; };
      const bajo = s.clips.find((c) => c.pista === pid && k >= c.en && k < c.en + c.dur && visual(c))
        ?? s.clips.find((c) => c.pista === op.pistaPrincipal(s).id && k >= c.en && k < c.en + c.dur);
      if (bajo) p.efecto?.(x.id, !!x.receta, bajo.id);
      else p.avisar?.('Aquí no hay un clip de imagen. Suelta el efecto sobre un clip de vídeo o de imagen');
    }
    // un sonido pega en el corte que tenga cerca (a menos de 12 px), y si no, donde se suelta
    else if (x.tipo === 'sonido') void p.importar([x.ruta], op.corteCerca(s, k, Math.max(2, Math.round(12 / z))) ?? k, { sync: x.sync, volumen: x.volumen });
    // una transición va al corte de la principal más cercano a donde se suelta (a menos de 40 px)
    else if (x.tipo === 'transicion') {
      const id = op.corteDeTransicion(s, k, Math.max(3, Math.round(40 / z)));
      if (id) { p.hacer('Transición', (sq) => { op.ponerTransicion(sq, id, x.transicion, x.dur); }); p.setSel([id]); }
      else p.avisar?.('No hay un corte cerca. Suelta la transición sobre el corte entre dos clips de la pista principal');
    }
  };

  // ------------------------------------------------------------ pistas
  const cerrarMenu = useCallback(() => setMenu(null), []);
  const pistaOp = (etiqueta: string, fn: (sq: SecuenciaP) => void) => { p.hacer(etiqueta, fn); setMenu(null); };
  const nuevaPista = (tipo: TipoPista, papel?: Papel) => pistaOp('Añadir pista', (sq) => { op.anadirPista(sq, tipo, papel); });
  const alternar = (id: string, campo: 'oculta' | 'bloqueada' | 'silenciada' | 'solo') =>
    p.hacer({ oculta: 'Ocultar pista', bloqueada: 'Bloquear pista', silenciada: 'Silenciar pista', solo: 'Solo de la pista' }[campo], (sq) => op.alternarPista(sq, id, campo));
  const renombrar = (id: string, nombre: string) => {
    const n = nombre.trim(); setRenombrando(null);
    if (n && n !== s.pistas.find((x) => x.id === id)?.nombre) p.hacer('Renombrar pista', (sq) => op.cambiarPista(sq, id, { nombre: n }));
  };
  // alto de una pista arrastrando el borde de abajo de su cabecera; doble clic lo devuelve al tamaño general
  const abajoAltoPista = (e: React.PointerEvent, x: Pista) => {
    if (e.button !== 0) return;
    e.stopPropagation(); e.preventDefault();
    const y0 = e.clientY, h0 = ALTO(x);
    let h = h0;
    const mover = (ev: PointerEvent) => { h = Math.round(Math.max(20, Math.min(160, h0 + ev.clientY - y0))); setAltoVivo({ id: x.id, h }); };
    const soltarB = () => {
      window.removeEventListener('pointermove', mover); window.removeEventListener('pointerup', soltarB);
      if (h !== h0) p.hacer('Alto de la pista', (sq) => op.cambiarPista(sq, x.id, { alto: h }));
      setAltoVivo(null);
    };
    window.addEventListener('pointermove', mover); window.addEventListener('pointerup', soltarB);
  };

  // ------------------------------------------------------------ marcadores y saltos
  // en orden de tiempo: con Lua llevan su número de capítulo (un contador del CSS) y el número tiene que ir en orden
  const marcadores = [...(s.marcadores ?? [])].sort((a, b) => a.f - b.f);
  const marcador = useCallback((k: number) => {
    const ya = (s.marcadores ?? []).find((m) => m.f === k);
    if (ya) p.hacer('Quitar marcador', (sq) => op.quitarMarcador(sq, ya.id));
    else p.hacer('Poner marcador', (sq) => { op.ponerMarcador(sq, k, '', 'arena'); });
  }, [p, s.marcadores]);
  const rango = s.rango;

  // atajos propios de la línea de tiempo (los del editor siguen en Editor.tsx)
  const teclas = useRef<(e: KeyboardEvent) => void>(() => {});
  teclas.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (e.defaultPrevented || t.closest?.('input, textarea, select, [contenteditable], [role=dialog], .menu')) return;
    if (e.key === 'Escape') { setMenu(null); setRenombrando(null); return; }
    // las acciones salen de editor/atajos.ts con el perfil activo; '=' es el + sin Mayús de los teclados ingleses
    const a = e.key === '=' && !e.ctrlKey ? 'zoomMas' : accion(e);
    if (!a || !(ACCIONES_LINEA as readonly string[]).includes(a)) return;
    const hecho = hacerAccion(a as AccionLinea);
    if (hecho) e.preventDefault();
  };
  const hacerAccion = (a: AccionLinea): boolean => {
    switch (a) {
      case 'iman': setConIman(!conIman); return true;
      case 'ojear': setOjeando(!ojeando); if (ojeando) p.ojear?.(null); return true;
      case 'zoomMas': zoomA(z * 1.5); return true;
      case 'zoomMenos': zoomA(z / 1.5); return true;
      case 'encajar': zoomA(null); return true;
      case 'atajos': setAyuda(true); return true;
      case 'marcador': marcador(cab()); return true;
      case 'marcadorSig': case 'marcadorAnt': { const m = op.marcadorJunto(s, p.cabezal?.() ?? p.f, a === 'marcadorSig' ? 1 : -1); if (m) p.irA(m.f); return true; }
      case 'corteSig': case 'corteAnt': { const k = op.corteJunto(s, p.cabezal?.() ?? p.f, a === 'corteSig' ? 1 : -1); if (k !== undefined) p.irA(k); return true; }
      case 'entrada': { const k = cab(); p.hacer('Poner entrada', (sq) => op.ponerEntrada(sq, k)); return true; }
      case 'salida': { const k = cab(); p.hacer('Poner salida', (sq) => op.ponerSalida(sq, k)); return true; }
      case 'quitarRango': if (s.rango) p.hacer('Quitar entrada y salida', (sq) => op.quitarRango(sq)); return true;
      case 'activar': if (p.sel.length) p.hacer('Activar o desactivar', (sq) => op.activar(sq, p.sel)); return true;
    }
    return false;
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => teclas.current(e);
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  // ------------------------------------------------------------ regla
  // marcas mayores a 72 píxeles o más con su tiempo, y menores que dividen el paso; fotogramas con mucho zoom
  const regla = useMemo(() => {
    const F = Math.round(fps);
    const pasos = [1, 2, 5, 10, F / 2, F, 2 * F, 5 * F, 10 * F, 15 * F, 30 * F, 60 * F, 120 * F, 300 * F, 600 * F, 900 * F, 1800 * F, 3600 * F];
    const mayor = pasos.find((x) => x * z >= 72) ?? 7200 * F;
    const menor = [mayor / 10, mayor / 6, mayor / 5, mayor / 4, mayor / 3, mayor / 2].find((x) => Number.isInteger(x) && x >= 1 && x * z >= 7) ?? mayor;
    const conF = mayor < F;
    const desde = Math.max(0, Math.floor((scroll - X0) / (menor * z)) - 1), hasta = Math.ceil((scroll + ancho) / (menor * z)) + 1;
    const out: { x: number; t?: string; may: boolean }[] = [];
    for (let i = desde; i <= hasta && i - desde < 2000; i++) {
      const k = i * menor, may = k % mayor === 0;
      // con fotogramas, los segundos llevan su tiempo y lo de en medio solo el fotograma (15f)
      out.push({ x: X0 + k * z, may, t: may ? (conF && k % F !== 0 ? `${k % F}f` : corto(k, fps)) : undefined });
    }
    return out;
  }, [z, fps, scroll, ancho]);

  const selEnlazados = useMemo(() => new Set(p.sel.map((id) => op.clip(s, id)?.enlace).filter((x): x is string => !!x)), [p.sel, s]);
  // las transiciones con clip pegado delante, una vez por cambio y no en cada repintado del zoom o del arrastre (cierre)
  const trPegadas = useMemo(() => { const peg = op.conPegadoAntes(s); return new Set(s.clips.filter((c) => c.transicion && peg.has(c.id)).map((c) => c.id)); }, [s]);
  // lo que se mueve con la selección (cada clip con su enlazado) y, con Alt, las copias que se ven en fantasma
  const moviendo = useMemo(() => new Set([...p.sel, ...selEnlazados]), [p.sel, selEnlazados]);
  const fantasmas = arr?.tipo === 'mover' && arr.movido && arr.alt && p.herramienta !== 'desplazar' && p.herramienta !== 'deslizar'
    ? s.clips.filter((c) => (arr.varios ? moviendo.has(c.id) : c.id === arr.id || c.enlace === arr.id))
      .map((c) => ({ c, en: Math.max(0, c.en + arr.en - arr.en0), pista: !arr.varios && c.id === arr.id ? arr.pista : c.pista }))
    : [];
  const destinoIns = p.pistaDestino && s.pistas.some((x) => x.id === p.pistaDestino) ? p.pistaDestino : op.pistaPrincipal(s).id;

  // cómo se ve un clip mientras se arrastra o se recorta
  const vista = (c: Clip) => {
    // con Alt los originales se quedan quietos y las copias van en fantasma
    if (arr?.tipo === 'mover' && arr.movido && arr.alt) return { en: c.en, dur: c.dur, pista: c.pista, arrastrando: false };
    if (arr?.tipo === 'mover' && arr.movido && arr.varios && p.herramienta !== 'desplazar' && p.herramienta !== 'deslizar' && moviendo.has(c.id))
      return { en: Math.max(0, c.en + arr.en - arr.en0), dur: c.dur, pista: c.pista, arrastrando: true };
    if (arr?.tipo === 'recortar' && arr.audio) {
      if (c.id === arr.audio.a) return { en: c.en, dur: Math.max(1, c.dur + arr.delta), pista: c.pista, arrastrando: true };
      if (c.id === arr.audio.b) { const d = Math.min(arr.delta, c.dur - 1); return { en: Math.max(0, c.en + d), dur: c.dur - d, pista: c.pista, arrastrando: true }; }
      return { en: c.en, dur: c.dur, pista: c.pista, arrastrando: false };
    }
    if (arr?.tipo === 'mover' && p.herramienta === 'desplazar') return { en: c.en, dur: c.dur, pista: c.pista, arrastrando: arr.id === c.id && arr.movido };
    if (arr?.tipo === 'mover' && arr.id === c.id && arr.movido && p.herramienta !== 'deslizar')  return { en: arr.en, dur: c.dur, pista: arr.pista, arrastrando: true };
    if (arr?.tipo === 'mover' && arr.id === c.id && arr.movido) return { en: c.en + Math.round((arr.cx - arr.x0) / z), dur: c.dur, pista: c.pista, arrastrando: true };
    // el audio enlazado se ve moverse con su vídeo, y el vídeo con su audio
    if (arr?.tipo === 'mover' && arr.movido && c.enlace === arr.id) return { en: arr.en, dur: c.dur, pista: c.pista, arrastrando: true };
    if (arr?.tipo === 'recortar' && (arr.id === c.id || c.enlace === arr.id)) {
      const r = c.recurso ? p.P.recursos[c.recurso] : undefined, m = op.margenFuente(c, r, fps);
      if (arr.borde === 'ini') { const d = Math.max(-m.antes, Math.min(c.dur - 1, arr.delta)); return { en: c.en + d, dur: c.dur - d, pista: c.pista, arrastrando: true }; }
      const d = Math.max(1 - c.dur, Math.min(m.despues, arr.delta)); return { en: c.en, dur: c.dur + d, pista: c.pista, arrastrando: true };
    }
    return { en: c.en, dur: c.dur, pista: c.pista, arrastrando: false };
  };

  // Los clips de cada carril, aparte y guardados. No dependen del cabezal, así que al reproducir o
  // al mover el cabezal React no vuelve a pintar ni a comparar los 3.000 clips de un proyecto de 1 h: antes, cada
  // fotograma repintaba la línea de tiempo entera. Los manejadores van por H, siempre los de ahora. El
  // desplazamiento cuenta por tramos de 400 px y lo que se dibuja llega 600 px más allá de lo que se ve
  const H = useRef<ManejaClip>(null!);
  H.current = { abajoClip, abajoFundido, hacer: p.hacer,
    menuClip: (e, id) => { e.preventDefault(); if (!p.sel.includes(id)) p.setSel([id]); setMenu({ tipo: 'clip', id, ancla: { x: e.clientX, y: e.clientY } }); },
    clip: (id) => op.clip(s, id) };
  const hacerH = useCallback<Hacer>((et, fn, unir) => H.current.hacer(et, fn, unir), []);
  const tramoScroll = Math.floor(scroll / 400);
  const altos = s.pistas.map((x) => ALTO(x)).join(',');
  const capas = useMemo(() => {
    const scroll = tramoScroll * 400, MARGEN = 600;
    const porPista = new Map<string, Clip[]>(), porVista = new Map<string, [Clip, ReturnType<typeof vista>][]>();
    for (const c of s.clips) {
      let l = porPista.get(c.pista); if (!l) porPista.set(c.pista, (l = [])); l.push(c);
      const v = vista(c); let m = porVista.get(v.pista); if (!m) porVista.set(v.pista, (m = [])); m.push([c, v]);
    }
    const out = new Map<string, React.ReactNode>();
    for (const x of s.pistas) {
      const [bg, bd, fg] = colorDe(x), h = ALTO(x);
      const audio = x.tipo === 'audio', texto = x.tipo === 'texto' || x.tipo === 'subtitulos';
      out.set(x.id, <>
        {x.tipo === 'video' && (porPista.get(x.id) ?? []).filter((c) => trPegadas.has(c.id)).map((c) => {
          const d = c.transicion!.dur, l = X0 + (c.en - Math.floor(d / 2)) * z;
          return (
            <div key={`tr-${c.id}`} className={`tr-zona ${p.sel.includes(c.id) ? 'sel' : ''}`} style={{ left: l, width: Math.max(14, d * z) }} data-prueba="tr-marca"
              data-tip={`Transición, ${(d / fps).toFixed(1).replace('.', ',')} s. Pulsa para cambiarla`}
              onPointerDown={(e) => { e.stopPropagation(); p.setSel([c.id]); }}>
              <span>{Ic.transiciones(11)}</span>
            </div>
          );
        })}
        {(porVista.get(x.id) ?? []).map(([c, v]) => {
          const r = c.recurso ? p.P.recursos[c.recurso] : undefined;
          const left = X0 + v.en * z, w = Math.max(3, v.dur * z - 2), hc = h - 5;
          // fuera de la vista no se dibuja (ni una caja vacía; con 3.000 clips, cada zoom movía 3.000 cajas que no se
          // veían). Lo elegido y lo que se arrastra se dibuja siempre
          if ((left > scroll + ancho + MARGEN || left + w < scroll - MARGEN) && !p.sel.includes(c.id) && !v.arrastrando) return null;
          const elegido = p.sel.includes(c.id), enlazado = !elegido && selEnlazados.has(c.id);
          // Un clip de menos de 5 px (1 h encajada en la pantalla) no puede enseñar ni su nombre ni su
          // onda ni sus bordes. Va solo su caja, que se elige y se arrastra igual: un elemento en vez de seis o siete
          if (w < 5 && !elegido && !v.arrastrando) {
            return <ClipMini key={c.id} id={c.id} left={left} w={w} bg={bg} bd={bd} H={H}
              clase={`clip ${audio ? 'audio' : texto ? 'texto' : 'video'} mini ${enlazado ? 'enlazado' : ''} ${x.oculta || x.silenciada ? 'oculto' : ''} ${c.desactivado ? 'desactivado' : ''} estrecho ${c.por?.autor === 'ia' && !c.por.fijado ? 'de-ia' : ''}`} />;
          }
          const nombre = c.texto !== undefined ? c.texto.split('\n')[0] || 'Rótulo' : c.forma ? nombreForma(c.forma) : c.ajuste ? 'Capa de ajuste' : r?.nombre ?? nombreCompuesto(p.P, c);
          const rot = r && (r.medidas.rotacion === 90 || r.medidas.rotacion === 270);
          const asp = r ? (rot ? r.medidas.alto / r.medidas.ancho : r.medidas.ancho / r.medidas.alto) : 16 / 9;
          const tw = Math.max(12, Math.round((hc - 2) * asp));
          const fad = arr?.tipo === 'fundido' && arr.id === c.id ? (arr.lado === 0 ? [arr.v, c.fundidos?.[1] ?? 0] : [c.fundidos?.[0] ?? 0, arr.v]) : c.fundidos ?? [0, 0];
          const conFundidos = audio && !!c.recurso;
          return (
            <div key={c.id} className={`clip ${audio ? 'audio' : texto ? 'texto' : 'video'} ${elegido ? 'sel' : ''} ${enlazado ? 'enlazado' : ''} ${v.arrastrando ? 'arrastrando' : ''} ${x.oculta || x.silenciada ? 'oculto' : ''} ${p.fantasmas?.has(c.id) ? 'fantasma' : ''} ${caera?.clip === c.id ? 'objetivo' : ''} ${c.desactivado ? 'desactivado' : ''} ${w < 40 ? 'estrecho' : ''} ${c.por?.autor === 'ia' && !c.por.fijado ? 'de-ia' : ''}`}
              style={{ left, width: w, background: bg, borderColor: bd, color: fg, '--bd': bd } as React.CSSProperties} data-clip={c.id}
              // conversor: por qué lo puso la IA, al pasar el ratón
              data-tip={c.por?.autor === 'ia' && c.por.motivo ? `Lo puso la IA. ${c.por.motivo}` : undefined}
              onPointerDown={(e) => H.current.abajoClip(e, c)}
              onDoubleClick={c.compuesto ? () => entrarEn(hacerH, c) : undefined}
              onContextMenu={(e) => {
                e.preventDefault();
                if (!p.sel.includes(c.id)) p.setSel([c.id]);
                setMenu({ tipo: 'clip', id: c.id, ancla: { x: e.clientX, y: e.clientY } });
              }}>
              {!audio && !texto && (r?.tipo === 'video' || r?.tipo === 'imagen') && (
                <div className="tira" style={{ backgroundImage: `url(${urlMedia(c.recurso!, 'miniatura')})`, '--tw': `${tw}px` } as React.CSSProperties} />
              )}
              {audio && <Onda c={{ ...c, en: v.en, dur: v.dur, desde: c.desde && v.en !== c.en ? [c.desde[0] + Math.round((v.en - c.en) * velocidad(c)), c.desde[1]] : c.desde }} ancho={w} alto={hc - 2} fps={fps}
                buf={c.recurso ? p.buffers?.get(c.recurso) : undefined} color={bd} x0={scroll - left - MARGEN} x1={scroll + ancho - left + MARGEN} />}
              {audio && !!c.recurso && <CurvaVolumen c={c} d0={segundosDesde(c) * fps + (v.en - c.en) * velocidad(c)} vel={velocidad(c)} w={w} h={hc - 2} z={z} elegido={elegido && !x.bloqueada && !v.arrastrando} hacer={hacerH} />}
              {audio && r?.musica && <Compases M={r.musica} desde={(c.desde && v.en !== c.en ? (c.desde[0] + (v.en - c.en)) / c.desde[1] : segundosDesde(c))} dur={v.dur} fps={fps} z={z} w={w} x0={scroll - left - MARGEN} x1={scroll + ancho - left + MARGEN} />}
              <Fundidos w={w} h={hc - 2} fi={fad[0] * z} fo={fad[1] * z} color={fg} />
              {/* un rótulo estrecho lleva al menos su T, y su texto en la ayuda */}
              {w < 24 && w >= 10 && texto && <span className="placa placa-mini" data-tip={nombre}>{c.forma ? Ic.forma(10) : Ic.texto(10)}</span>}
              {w >= 24 && (
                <span className="placa">
                  {texto && (c.forma ? Ic.forma(11) : Ic.texto(11))}
                  {c.compuesto && <span className="enl" aria-label="Clip compuesto" data-tip="Clip compuesto. Doble clic para editar lo de dentro">{Ic.compuesto(11)}</span>}
                  {c.enlace && !texto && <span className="enl" aria-label="Enlazado">{Ic.enlace(10)}</span>}
                  {c.ajuste && <span className="enl" aria-label="Capa de ajuste">{Ic.capaAjuste(11)}</span>}
                  {c.correccion && !c.ajuste && w > 36 && <span className="enl" data-prueba="marca-color" aria-label="Con color" data-tip="Con corrección de color">{Ic.paleta(11)}</span>}
                  {(c.efectos?.length || c.animacion) && w > 36 && <span className="enl" data-prueba="marca-efectos" aria-label="Con efectos o animación"
                    data-tip={[c.efectos?.length ? `${c.efectos.length} ${c.efectos.length === 1 ? 'efecto' : 'efectos'}` : '', c.animacion ? 'animación' : ''].filter(Boolean).join(' y ')}>{Ic.efectos(11)}</span>}
                  {c.multicam && w > 36 && <span className="enl mc" data-prueba="marca-multicam" aria-label={`Multicámara, ángulo ${c.multicam.angulo + 1}`}
                    data-tip={`Multicámara${p.P.grupos?.[c.multicam.grupo]?.nombre ? ` «${p.P.grupos[c.multicam.grupo].nombre}»` : ''}, ángulo ${c.multicam.angulo + 1}. Cambia de ángulo con 1 a 4`}>
                    {Ic.camaras(11)}<span className="num">{c.multicam.angulo + 1}</span></span>}
                  <span className="nom-c">{nombre}</span>
                  {w > 150 && <span className="dur num">{duracionF(v.dur, fps)}</span>}
                  {c.velocidad && w > 70 && <span className="vel-c num" data-tip={velTip(c)}>{velCorta(c)}</span>}
                </span>
              )}
              {conFundidos && w > 40 && hc > 22 && <>
                <div className="asa-f ini" style={{ left: Math.max(0, fad[0] * z) }} data-tip="Fundido de entrada" onPointerDown={(e) => H.current.abajoFundido(e, c, 0)} />
                <div className="asa-f fin" style={{ right: Math.max(0, fad[1] * z) }} data-tip="Fundido de salida" onPointerDown={(e) => H.current.abajoFundido(e, c, 1)} />
              </>}
              <div className="borde ini" data-borde="ini" data-tip={c.enlace ? 'Arrastra para recortar. Con Alt, solo el audio (corte J o L)' : undefined} onPointerDown={(e) => H.current.abajoClip(e, c, 'ini')} />
              <div className="borde fin" data-borde="fin" data-tip={c.enlace ? 'Arrastra para recortar. Con Alt, solo el audio (corte J o L)' : undefined} onPointerDown={(e) => H.current.abajoClip(e, c, 'fin')} />
            </div>
          );
        })}
        {fantasmas.filter((g) => g.pista === x.id).map((g) => (
          <div key={`f-${g.c.id}`} className="clip fantasma" style={{ left: X0 + g.en * z, width: Math.max(3, g.c.dur * z - 2), background: bg, borderColor: bd }} />
        ))}
      </>);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, p.P.recursos, p.P.grupos, z, tramoScroll, ancho, altos, p.herramienta, p.sel, selEnlazados, trPegadas, moviendo, arr, p.fantasmas, p.buffers, p.buffers?.size, fps, hacerH]);

  // etiqueta que acompaña al ratón al arrastrar
  const etiqueta = (() => {
    if (!arr || arr.tipo === 'cabezal' || arr.tipo === 'recuadro') return null;
    if (arr.tipo === 'marcaDur') return { x: arr.cx, y: arr.cy, a: arr.dur ? 'Marcador de' : 'Marcador sin duración', b: arr.dur ? tramo(arr.dur, fps) : '' };
    const c = op.clip(s, arr.id); if (!c) return null;
    if (arr.tipo === 'mover') {
      if (!arr.movido) return null;
      const d = arr.en - arr.en0;
      return { x: arr.cx, y: arr.cy, a: `${arr.alt ? 'Copia en ' : ''}${tc(arr.en, fps)}`, b: `${d < 0 ? '−' : '+'}${tramo(d, fps)}` };
    }
    if (arr.tipo === 'recortar' && arr.audio) {
      const d = arr.delta;
      return { x: arr.cx, y: arr.cy, a: d < 0 ? 'Corte J. El audio de detrás entra antes' : d > 0 ? 'Corte L. El audio sigue sobre el plano siguiente' : 'Rodillo del audio', b: `${d < 0 ? '−' : '+'}${tramo(d, fps)}` };
    }
    if (arr.tipo === 'recortar') {
      const v = vista(c), d = v.dur - c.dur;
      return { x: arr.cx, y: arr.cy, a: `Duración ${tramo(v.dur, fps)}`, b: `${d < 0 ? '−' : '+'}${tramo(d, fps)}` };
    }
    return { x: arr.cx, y: arr.cy, a: arr.lado === 0 ? 'Fundido de entrada' : 'Fundido de salida', b: `${(arr.v / fps).toFixed(1).replace('.', ',')} s` };
  })();

  const puedeSeparar = p.sel.some((id) => op.clip(s, id)?.enlace);
  const fc = cab(), puedeDividir = s.clips.some((c) => fc > c.en && fc < c.en + c.dur);
  const vacio = s.clips.length === 0;
  const zv = `${((Math.log(z) - Math.log(ZMIN)) / (Math.log(ZMAX) - Math.log(ZMIN))) * 100}%`;
  const altoTotal = s.pistas.reduce((a, x) => a + ALTO(x), 0);

  return (
    <section ref={seccion} className={`lt ${p.herramienta === 'cuchilla' ? 'cuchilla' : ''} ${arr ? 'arrastrando' : ''}`} aria-label="Línea de tiempo"
      onPointerMove={mueve} onPointerUp={arriba} onPointerLeave={() => { setGuia(null); if (ojeando) p.ojear?.(null); }}>
      {p.banda && <div className="lt-propuesta" role="status" data-prueba="lt-propuesta">{p.banda}</div>}
      <div className="asa-lt" onPointerDown={(e) => {
        e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        const y0 = e.clientY, h0 = seccion.current!.getBoundingClientRect().height;
        const mover = (ev: PointerEvent) => p.alto(h0 - (ev.clientY - y0));
        const soltarAsa = () => { window.removeEventListener('pointermove', mover); window.removeEventListener('pointerup', soltarAsa); };
        window.addEventListener('pointermove', mover); window.addEventListener('pointerup', soltarAsa);
      }} />

      {/* ------------------------------------------------ barra de herramientas */}
      <div className="herr">
        <div className="segm" role="group" aria-label="Herramienta">
          <button className={`btn peq ${p.herramienta === 'seleccion' ? 'activo' : ''}`} aria-label="Selección" aria-pressed={p.herramienta === 'seleccion'}
            data-tip="Selección" data-atajo={atajo('seleccion')} onClick={() => p.setHerramienta('seleccion')}>{Ic.seleccion(16)}<span className="herr-nom">Selección</span></button>
          <button className={`btn peq ${p.herramienta === 'cuchilla' ? 'activo' : ''}`} aria-label="Cuchilla" aria-pressed={p.herramienta === 'cuchilla'}
            data-tip="Cuchilla. Pulsa un clip para cortarlo ahí" data-atajo={atajo('cuchilla')} data-prueba="cuchilla" onClick={() => p.setHerramienta('cuchilla')}>{Ic.cuchilla(16)}<span className="herr-nom">Cuchilla</span></button>
          {([['rizo', 'Rizo. Al recortar un borde, lo de detrás corre con él', Ic.rizo],
            ['rodillo', 'Rodillo. Mueve el corte entre dos clips sin cambiar la duración', Ic.rodillo],
            ['desplazar', 'Desplazar. Arrastra un clip para cambiar qué parte de su vídeo se ve', Ic.desplazar],
            ['deslizar', 'Deslizar. Arrastra un clip entre sus vecinos', Ic.deslizar]] as const).map(([h, tip, ic]) => (
            <button key={h} className={`btn peq ${p.herramienta === h ? 'activo' : ''}`} aria-label={tip.split('.')[0]} aria-pressed={p.herramienta === h}
              data-tip={tip} data-atajo={atajo(h)} data-prueba={`herr-${h}`} onClick={() => p.setHerramienta(h)}>{ic(16)}</button>
          ))}
        </div>
        <span className="sep" />
        <div className="grupo-btn">
          <button className="btn peq" aria-label="Dividir en el cabezal" data-tip="Dividir en el cabezal" data-atajo={atajo('dividir')} data-prueba="dividir" disabled={!puedeDividir} onClick={p.cortar}>{Ic.dividir(16)}<span className="herr-nom">Dividir</span></button>
          <button className="btn peq" aria-label="Borrar lo elegido" data-tip="Borrar lo elegido" data-atajo={atajo('borrar')} data-prueba="borrar" disabled={!p.sel.length} onClick={p.borrar}>{Ic.papelera(16)}<span className="herr-nom">Borrar</span></button>
          <button className="btn peq" aria-label="Separar el audio" data-tip="Separar el audio del vídeo" data-atajo={atajo('separarAudio')} disabled={!puedeSeparar} onClick={p.acciones.separarAudio}>{Ic.desenlazar(16)}</button>
          <button className="btn peq" aria-label="Marcador" data-tip="Poner o quitar un marcador en el cabezal. Doble clic en él para ponerle nombre" data-atajo={atajo('marcador')} onClick={() => marcador(cab())}>{Ic.marcador(16)}<span className="herr-nom">Marcador</span></button>
          <button className={`btn bajo lista-marcas ${verMarcas ? 'activo' : ''}`} aria-haspopup="menu" aria-expanded={!!verMarcas} data-prueba="lista-marcadores"
            data-tip="Lista de marcadores para saltar a uno" onClick={(e) => setVerMarcas(verMarcas ? null : e.currentTarget)}>
            {Ic.lista(15)}<span className="num">{marcadores.length}</span>{Ic.chevronAbajo(11)}</button>
        </div>
        <span className="sep" />
        <button className={`btn peq ${conIman ? 'activo' : ''}`} aria-label="Imán" aria-pressed={conIman} data-prueba="iman"
          data-tip={conIman ? 'Imán encendido. Los clips se pegan a cortes, marcadores y cabezal' : 'Imán apagado'} data-atajo={atajo('iman')} onClick={() => setConIman(!conIman)}>{Ic.iman(16)}<span className="herr-nom">Imán</span></button>
        <button className={`btn peq ${imanP ? 'activo' : ''}`} aria-label="Imán de la pista principal" aria-pressed={imanP} data-prueba="iman-principal"
          data-tip={imanP ? 'Imán de la principal encendido. Sin huecos: al quitar algo, lo de detrás corre' : 'Imán de la principal apagado. Puedes dejar huecos en la principal'}
          data-atajo={atajo('imanPrincipal')} onClick={() => p.hacer(imanP ? 'Apagar el imán de la principal' : 'Encender el imán de la principal', (sq) => op.alternarIman(sq))}>{Ic.imanPrincipal(16)}<span className="herr-nom">Sin huecos</span></button>
        <button className={`btn peq ${s.enganche !== false ? 'activo' : ''}`} aria-label="Enganche a la principal" aria-pressed={s.enganche !== false} data-prueba="enganche"
          data-tip={s.enganche !== false ? 'Enganche encendido. Rótulos, capas y efectos siguen al clip de la principal que tienen debajo' : 'Enganche apagado. Nada sigue a la principal'}
          onClick={() => p.hacer(s.enganche !== false ? 'Apagar el enganche' : 'Encender el enganche', (sq) => op.alternarEnganche(sq))}>{Ic.enganche(16)}<span className="herr-nom">Enganche</span></button>
        <button className={`btn peq ${ojeando ? 'activo' : ''}`} aria-label="Eje de vista previa" aria-pressed={ojeando} data-prueba="ojear"
          data-tip={ojeando ? 'Eje de vista previa encendido. El visor enseña lo que hay bajo el ratón' : 'Eje de vista previa apagado'}
          data-atajo={atajo('ojear')} onClick={() => { setOjeando(!ojeando); if (ojeando) p.ojear?.(null); }}>{Ic.ojear(16)}</button>
        <span className="tiempo num" data-tip="Tiempo del cabezal">{reloj(p.f, fps)}</span>
        {p.marcha && <span className="marcha" data-prueba="marcha" role="status">{p.marcha}</span>}

        <div className="derecha">
          <button className={`btn bajo ${ayuda ? 'activo' : ''}`} onClick={() => setAyuda(!ayuda)} data-tip="Atajos de teclado" data-atajo={atajo('atajos')} data-prueba="atajos">{Ic.teclado(16)}<span className="herr-etq"> Atajos</span></button>
          <span className="sep" />
          <div className="segm" role="group" aria-label="Alto de las pistas">
            {(['baja', 'media', 'alta'] as const).map((a, i) => (
              <button key={a} className={`btn mini ${alturas === a ? 'activo' : ''}`} aria-label={['Pistas bajas', 'Pistas medianas', 'Pistas altas'][i]} aria-pressed={alturas === a}
                data-tip={['Pistas bajas', 'Pistas medianas', 'Pistas altas'][i]} onClick={() => setAlturas(a)}>{icAltura((i + 1) as 1 | 2 | 3)}</button>
            ))}
          </div>
          <span className="sep" />
          <button className="btn mini" aria-label="Alejar" data-tip="Alejar" data-atajo={atajo('zoomMenos')} onClick={() => zoomA(z / 1.5)}>{Ic.zoomMenos(15)}</button>
          <input type="range" className="zoom" aria-label="Zoom" min={Math.log(ZMIN)} max={Math.log(ZMAX)} step={0.01} value={Math.log(z)}
            style={{ '--v': zv } as React.CSSProperties} onChange={(e) => zoomA(Math.exp(+e.target.value))} />
          <button className="btn mini" aria-label="Acercar" data-tip="Acercar" data-atajo={atajo('zoomMas')} onClick={() => zoomA(z * 1.5)}>{Ic.zoomMas(15)}</button>
          <button className={`btn bajo ${zoom === null ? 'activo' : ''}`} data-tip="Ver todo el montaje" data-atajo={atajo('encajar')} data-prueba="encajar" onClick={() => zoomA(null)}>{Ic.encajar(15)}<span className="herr-etq"> Encajar</span></button>
        </div>
      </div>

      <Minimapa s={s} anchoContenido={X0 + total * z} ancho={ancho} scroll={scroll} xCabezal={X0 + p.f * z} x0={X0} z={z}
        irScroll={(px) => { const el = carriles.current; if (el) { el.scrollLeft = px; setScroll(el.scrollLeft); } }} />

      {/* ------------------------------------------------ regla */}
      <div className="regla-fila">
        <div className="esquina">
          <button className={`btn bajo mas-pista ${menu?.tipo === 'nueva' ? 'activo' : ''}`} data-prueba="mas-pista" data-tip="Añadir una pista"
            onClick={(e) => { const el = e.currentTarget; setMenu(menu?.tipo === 'nueva' ? null : { tipo: 'nueva', ancla: el }); }}>
            {Ic.mas(14)} Pista</button>
        </div>
        <div className="regla" onPointerDown={abajoRegla} data-prueba="regla"
          onContextMenu={(e) => { e.preventDefault(); setMenu({ tipo: 'regla', ancla: { x: e.clientX, y: e.clientY }, f: aF(xRel(e)) }); }}>
          <div className="regla-mov" style={{ transform: `translateX(${-scroll}px)` }}>
            {rango && (rango.en !== undefined || rango.sal !== undefined) && (
              <div className="rango" style={{ left: X0 + (rango.en ?? 0) * z, width: Math.max(1, ((rango.sal ?? dur) - (rango.en ?? 0)) * z) }}
                data-tip={`Entrada ${tc(rango.en ?? 0, fps)}, salida ${tc(rango.sal ?? dur, fps)}`} />
            )}
            <TramoIA X0={X0} z={z} />
            {/* la revisión siempre encendida: gris si todo va bien, ámbar o coral donde hay algo. Clic, allí */}
            {dur > 0 && <div className="franja-rev" style={{ left: X0, width: dur * z }} data-prueba="franja-revision"
              data-tip={p.problemas?.length ? `${p.problemas.length} ${p.problemas.length === 1 ? 'cosa' : 'cosas'} que mirar` : 'La revisión no ve nada raro'}>
              {(p.problemas ?? []).map((q, i) => (
                <b key={i} className={q.gravedad} style={{ left: q.a * z, width: Math.max(4, (q.b - q.a) * z) }} data-tip={q.texto}
                  onPointerDown={(e) => { e.stopPropagation(); p.irA(q.a); }} />
              ))}
            </div>}
            {regla.map((m) => <i key={m.x} className={m.may ? 'may' : ''} style={{ left: m.x }} />)}
            {regla.filter((m) => m.t).map((m) => <span key={`t${m.x}`} className="num" style={{ left: m.x }}>{m.t}</span>)}
            {marcadores.map((m) => {
              const col = COLOR_MARCA[m.color] ?? COLOR_MARCA.arena;
              const dm = arr?.tipo === 'marcaDur' && arr.id === m.id ? arr.dur : m.dur ?? 0;
              return (
                <Fragment key={m.id}>
                  {dm > 0 && <b className="marca-tramo" style={{ left: X0 + m.f * z, width: Math.max(2, dm * z), background: col }} />}
                  {dm > 0 && <b className="marca-fin" style={{ left: X0 + (m.f + dm) * z, background: col }} data-tip="Arrastra para cambiar lo que abarca"
                    onPointerDown={(e) => abajoMarcaFin(e, m.id, dm)} />}
                  <b className="marca" style={{ left: X0 + m.f * z, background: col }} data-prueba={`marca-${m.id}`}
                    data-tip={`${m.texto || 'Marcador'} · ${tc(m.f, fps)}${m.dur ? `, ${tramo(m.dur, fps)}` : ''}. Doble clic para ponerle nombre`}
                    onPointerDown={(e) => { e.stopPropagation(); if (e.button === 0) p.irA(m.f); }}
                    onDoubleClick={(e) => { e.stopPropagation(); setNombrando(m.id); }}
                    onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ tipo: 'marca', id: m.id, ancla: { x: e.clientX, y: e.clientY } }); }} />
                  {(() => {
                    // el nombre cabe hasta el marcador siguiente (o el final de su tramo): si no hay sitio, solo en la etiqueta
                    const sig = marcadores.find((x) => x.f > m.f), hueco = Math.min(sig ? (sig.f - m.f) * z : Infinity, Math.max(m.dur ?? 0, 4 * fps) * z) - 12;
                    return m.texto && hueco >= 44 ? <span className="marca-n" style={{ left: X0 + m.f * z + 7, maxWidth: hueco }}>{m.texto}</span> : null;
                  })()}
                </Fragment>
              );
            })}
            {nombrando && (() => {
              const m = marcadores.find((x) => x.id === nombrando); if (!m) return null;
              return <input className="marca-nombre" autoFocus defaultValue={m.texto} aria-label="Nombre del marcador" placeholder="Nombre del marcador" data-prueba="nombre-marcador"
                style={{ left: X0 + m.f * z + 6 }} maxLength={80} onPointerDown={(e) => e.stopPropagation()}
                onBlur={(e) => { const v = e.target.value.trim(); setNombrando(null); if (v !== m.texto) p.hacer('Nombre del marcador', (sq) => op.cambiarMarcador(sq, m.id, { texto: v })); }}
                onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { (e.target as HTMLInputElement).value = m.texto; (e.target as HTMLInputElement).blur(); } }} />;
            })()}
            <div className="cabezal-asa" style={{ transform: `translateX(${X0 + p.f * z}px)` }}>
              <svg width="11" height="14" viewBox="0 0 11 14" aria-hidden="true"><path d="M0 2.2A2.2 2.2 0 0 1 2.2 0h6.6A2.2 2.2 0 0 1 11 2.2v6.3L5.5 14 0 8.5z" /></svg>
            </div>
          </div>
        </div>
      </div>

      {/* ------------------------------------------------ cabeceras y carriles */}
      <div className="cuerpo">
        <div className="cabeceras" ref={cabeceras}>
          {s.pistas.map((x) => {
            const [, bd] = colorDe(x), h = ALTO(x), audio = x.tipo === 'audio';
            const off = audio ? x.silenciada : x.oculta;
            return (
              <div key={x.id} className={`cab-p ${h < 30 ? 'baja' : ''} ${x.principal ? 'principal' : ''} ${off ? 'apagada' : ''} ${destinoIns === x.id ? 'destino-ins' : ''}`} style={{ height: h, ['--c' as any]: bd }} data-tipo={x.tipo} data-prueba={`cab-${x.id}`}
                // pulsar la cabecera la hace pista de destino de insertar y sobrescribir (coma y punto); otra vez, vuelve a la principal
                onClick={(e) => { if ((e.target as HTMLElement).closest('button, input, .asa-p') || x.tipo === 'subtitulos' || x.tipo === 'texto') return; p.setPistaDestino?.(x.principal || p.pistaDestino === x.id ? null : x.id); }}
                onContextMenu={(e) => { e.preventDefault(); setMenu({ tipo: 'pista', id: x.id, ancla: { x: e.clientX, y: e.clientY } }); }}>
                <span className="color" style={{ background: bd }} />
                {renombrando === x.id
                  ? <input className="campo peq renombrar" autoFocus defaultValue={x.nombre} aria-label="Nombre de la pista"
                      onBlur={(e) => renombrar(x.id, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenombrando(null); e.stopPropagation(); }} />
                  : <span className="nom" onDoubleClick={() => setRenombrando(x.id)} data-tip={`${x.nombre}${x.principal ? '. Pista principal, sin huecos' : ''}${destinoIns === x.id ? '. Insertar y sobrescribir van aquí' : x.tipo === 'texto' || x.tipo === 'subtitulos' ? '' : '. Pulsa para que insertar y sobrescribir vayan aquí'}`}>{x.nombre}</span>}
                <div className="botones">
                  {x.solo && <button className="btn mini solo on" aria-label="Quitar el solo" aria-pressed data-tip="Solo. Solo suenan las pistas con solo" onClick={() => alternar(x.id, 'solo')}>S</button>}
                  {audio
                    ? <button className={`btn mini ${x.silenciada ? 'on' : ''}`} aria-label={x.silenciada ? 'Activar sonido' : 'Silenciar pista'} aria-pressed={!!x.silenciada}
                        data-tip={x.silenciada ? 'Pista en silencio. Pulsa para oírla' : 'Silenciar'} data-prueba={`son-${x.id}`} onClick={() => alternar(x.id, 'silenciada')}>{x.silenciada ? Ic.mudo(14) : Ic.sonido(14)}</button>
                    : <button className={`btn mini ${x.oculta ? 'on' : ''}`} aria-label={x.oculta ? 'Mostrar pista' : 'Ocultar pista'} aria-pressed={!!x.oculta}
                        data-tip={x.oculta ? 'Pista oculta. Pulsa para verla' : 'Ocultar'} data-prueba={`ojo-${x.id}`} onClick={() => alternar(x.id, 'oculta')}>{x.oculta ? Ic.ojoNo(14) : Ic.ojo(14)}</button>}
                  <button className={`btn mini ${x.bloqueada ? 'on' : ''}`} aria-label={x.bloqueada ? 'Desbloquear pista' : 'Bloquear pista'} aria-pressed={!!x.bloqueada}
                    data-tip={x.bloqueada ? 'Pista bloqueada. Pulsa para soltarla' : 'Bloquear'} data-prueba={`bloq-${x.id}`} onClick={() => alternar(x.id, 'bloqueada')}>{x.bloqueada ? Ic.candado(14) : Ic.abierto(14)}</button>
                  <button className={`btn mini ${menu?.tipo === 'pista' && menu.id === x.id ? 'activo' : ''}`} aria-label="Más opciones de la pista" data-tip="Más opciones"
                    onClick={(e) => { const el = e.currentTarget; setMenu(menu?.tipo === 'pista' && menu.id === x.id ? null : { tipo: 'pista', id: x.id, ancla: el }); }}>{Ic.puntos(14)}</button>
                </div>
                <div className="asa-p" data-tip="Arrastra para cambiar el alto de esta pista. Doble clic lo devuelve" onPointerDown={(e) => abajoAltoPista(e, x)}
                  onDoubleClick={() => { if (x.alto) p.hacer('Alto de la pista', (sq) => op.cambiarPista(sq, x.id, { alto: null })); }} />
              </div>
            );
          })}
          <div style={{ height: HUECO_PISTA + 10, flex: 'none' }} />
        </div>

        <div className="carriles" ref={carriles} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) sinCaera(); }} onScroll={(e) => { const el = e.currentTarget; scrollVivo.current = el.scrollLeft; setScroll(el.scrollLeft); if (cabeceras.current) cabeceras.current.scrollTop = el.scrollTop; }}>
          <div className="contenido" style={{ width: X0 + total * z, height: altoTotal + HUECO_PISTA }}>
            {s.pistas.map((x) => {
              const [bg, bd, fg] = colorDe(x), h = ALTO(x);
              return (
                <div key={x.id} className={`carril ${x.principal ? 'principal' : ''} ${destino === x.id ? 'destino' : ''} ${x.bloqueada ? 'bloq' : ''}`} style={{ height: h }} data-pista={x.id}
                  onPointerDown={abajoVacio}
                  onDragOver={(e) => { if (e.dataTransfer.types.includes(ARRASTRE)) { e.preventDefault(); setDestino(x.id); verCaera(e, x.id); } }}
                  onDragLeave={() => setDestino(null)} onDrop={soltar}>
                  {x.tipo === 'subtitulos' && p.subtitulos?.find((k) => k.id === x.id)?.bloques.map((b, n) => {
                    const capa = p.subtitulos!.find((k) => k.id === x.id)!;
                    const left = X0 + b.f0 * z, w = Math.max(2, (b.f1 - b.f0) * z - 1);
                    if (left > scroll + ancho + 100 || left + w < scroll - 100) return null;
                    const dentro = p.f >= b.f0 && p.f < b.f1;
                    return (
                      <div key={n} className={`bloque-sub ${dentro ? 'dentro' : ''} ${x.oculta ? 'oculto' : ''}`} style={{ left, width: w, background: bg, borderColor: bd, color: fg }}
                        data-tip={w < 60 ? b.i.map((i) => capa.palabras[i].t).join(' ') : undefined}
                        onPointerDown={(e) => { if (e.button === 0 && p.herramienta === 'seleccion') { e.stopPropagation(); p.irA(Math.min(b.f1 - 1, b.f0 + Math.ceil(((capa.estilo.entrada?.ms ?? 0) / 1000) * fps))); p.verTexto?.(capa.palabras[b.i[0]]?.clave); } }}>
                        {w >= 18 && <span>{b.i.map((i) => capa.palabras[i].t).join(' ')}</span>}
                      </div>
                    );
                  })}
                  {caera && caera.pid === x.id && !caera.clip && <div className="caera" style={{ left: X0 + caera.en * z, width: Math.max(6, caera.dur * z) }} aria-hidden />}
                  {capas.get(x.id)}
                </div>
              );
            })}
            <div className="carril-pie" style={{ height: HUECO_PISTA }} onPointerDown={abajoVacio} onDragOver={(e) => { if (e.dataTransfer.types.includes(ARRASTRE)) e.preventDefault(); }} onDrop={soltar} />
            {marcadores.map((m) => <div key={m.id} className="marca-l" style={{ left: X0 + m.f * z, background: COLOR_MARCA[m.color] ?? COLOR_MARCA.arena }} />)}
            {marcadores.filter((m) => m.dur).map((m) => <div key={`b${m.id}`} className="marca-banda" style={{ left: X0 + m.f * z, width: m.dur! * z, background: COLOR_MARCA[m.color] ?? COLOR_MARCA.arena }} />)}
            {arr?.tipo === 'recuadro' && arr.movido && <div className="recuadro" style={{ left: Math.min(arr.x0, arr.x1), top: Math.min(arr.y0, arr.y1), width: Math.abs(arr.x1 - arr.x0), height: Math.abs(arr.y1 - arr.y0) }} />}
            {rango?.en !== undefined && <div className="fuera-rango" style={{ left: 0, width: X0 + rango.en * z }} />}
            {rango?.sal !== undefined && <div className="fuera-rango" style={{ left: X0 + rango.sal * z, right: 0 }} />}
            <div className="cabezal" style={{ transform: `translateX(${X0 + p.f * z}px)` }} />
            {iman !== null && <div className="iman" style={{ left: X0 + iman * z }} />}
            {p.herramienta === 'cuchilla' && guia !== null && !arr && <div className="guia" style={{ left: X0 + guia * z }} />}
          </div>
          {vacio && (
            <div className="lt-vacio">
              {Ic.medios(16)} <span>Arrastra aquí vídeos, música o rótulos de la biblioteca</span>
            </div>
          )}
        </div>
      </div>

      {/* ------------------------------------------------ menús, diálogo y etiqueta de arrastre */}
      {menu?.tipo === 'clip' && (() => {
        const c = op.clip(s, menu.id);
        if (!c) return null;
        const conAudio = !!c.enlace;
        return (
          <Menu ancla={menu.ancla} onCerrar={cerrarMenu} prueba="menu-clip" className="menu-clip">
            <button onClick={p.cortar} disabled={!(p.f > c.en && p.f < c.en + c.dur)}>{Ic.dividir(14)} Dividir en el cabezal <kbd>{atajo('dividir')}</kbd></button>
            <button onClick={p.acciones.duplicar}>{Ic.duplicar(14)} Duplicar <kbd>{atajo('duplicar')}</kbd></button>
            <button onClick={p.acciones.copiar}>{Ic.copiar(14)} Copiar <kbd>{atajo('copiar')}</kbd></button>
            <button onClick={p.acciones.pegar} disabled={!p.acciones.puedePegar}>{Ic.pegar(14)} Pegar en el cabezal <kbd>{atajo('pegar')}</kbd></button>
            <button onClick={p.acciones.separarAudio} disabled={!conAudio}>{Ic.desenlazar(14)} Separar el audio <kbd>{atajo('separarAudio')}</kbd></button>
            <button data-prueba="menu-congelar" onClick={p.acciones.congelar} disabled={!((p.cabezal?.() ?? p.f) >= c.en && (p.cabezal?.() ?? p.f) < c.en + c.dur) || s.pistas.find((x) => x.id === c.pista)?.tipo !== 'video'}>
              {Ic.pausa(14)} Congelar el fotograma <kbd>{atajo('congelar')}</kbd></button>
            <button data-prueba="menu-copiar-atributos" onClick={p.acciones.copiarAtributos}>{Ic.copiar(14)} Copiar cómo se ve y suena <kbd>{atajo('copiarAtributos')}</kbd></button>
            <button data-prueba="menu-pegar-atributos" onClick={p.acciones.pegarAtributos} disabled={!p.acciones.hayAtributos}>{Ic.pegar(14)} Pegar cómo se ve y suena <kbd>{atajo('pegarAtributos')}</kbd></button>
            <BotonMenuTiempo cid={c.id} />
            <button className="peligro" onClick={p.borrar}>{Ic.papelera(14)} Borrar <kbd>{atajo('borrar')}</kbd></button>
            <button onClick={() => { const ids = p.sel.includes(c.id) ? p.sel : [c.id]; p.hacer('Borrar y cerrar el hueco', (sq) => op.borrarConRizo(sq, ids)); p.setSel([]); }}>{Ic.rizo(14)} Borrar y cerrar el hueco <kbd>{atajo('borrarRizo')}</kbd></button>
            <button onClick={() => { const ids = p.sel.includes(c.id) ? p.sel : [c.id]; p.hacer(c.desactivado ? 'Activar clip' : 'Desactivar clip', (sq) => op.activar(sq, ids)); }}>
              {c.desactivado ? Ic.ojo(14) : Ic.ojoNo(14)} {c.desactivado ? 'Activar' : 'Desactivar'} <kbd>{atajo('activar')}</kbd></button>
          </Menu>
        );
      })()}
      {menu?.tipo === 'pista' && (() => {
        const i = s.pistas.findIndex((y) => y.id === menu.id), x = s.pistas[i];
        if (!x) return null;
        const audio = x.tipo === 'audio', [, actual] = colorDe(x);
        return (
          <Menu ancla={menu.ancla} onCerrar={cerrarMenu} className="menu-pista">
            <div className="titulo-m">{x.nombre}{x.principal && x.nombre.trim().toLowerCase() !== 'principal' ? ' · principal' : ''}</div>
            <button onClick={() => setRenombrando(x.id)}>{Ic.renombrar(14)} Renombrar</button>
            {audio
              ? <>
                  <button onClick={() => alternar(x.id, 'silenciada')}>{x.silenciada ? Ic.sonido(14) : Ic.mudo(14)} {x.silenciada ? 'Activar el sonido' : 'Silenciar'}</button>
                  <button className={x.solo ? 'marcado' : ''} onClick={() => alternar(x.id, 'solo')}>{Ic.auriculares(14)} {x.solo ? 'Quitar el solo' : 'Solo esta pista'}</button>
                </>
              : <button onClick={() => alternar(x.id, 'oculta')}>{x.oculta ? Ic.ojo(14) : Ic.ojoNo(14)} {x.oculta ? 'Mostrar' : 'Ocultar'}</button>}
            <button onClick={() => alternar(x.id, 'bloqueada')}>{x.bloqueada ? Ic.abierto(14) : Ic.candado(14)} {x.bloqueada ? 'Desbloquear' : 'Bloquear'}</button>
            <hr />
            <div className="titulo-m">Color</div>
            <div className="colores" role="group" aria-label="Color de la pista">
              {COLORES_PISTA.map(([k, n]) => (
                <button key={k} className={`muestra ${COLOR[k][1] === actual ? 'elegida' : ''}`} style={{ background: COLOR[k][0], borderColor: COLOR[k][1] }} aria-label={n} data-tip={n}
                  onClick={() => p.hacer('Color de la pista', (sq) => op.cambiarPista(sq, x.id, { color: k }))} />
              ))}
            </div>
            <hr />
            <button disabled={i === 0} onClick={() => pistaOp('Subir pista', (sq) => op.moverPista(sq, x.id, -1))}>{Ic.subir(14)} Subir</button>
            <button disabled={i === s.pistas.length - 1} onClick={() => pistaOp('Bajar pista', (sq) => op.moverPista(sq, x.id, 1))}>{Ic.bajar(14)} Bajar</button>
            <hr />
            <button className="peligro" disabled={x.principal} onClick={() => pistaOp('Quitar pista', (sq) => op.quitarPista(sq, x.id))}>
              {Ic.papelera(14)} {x.principal ? 'La principal no se quita' : 'Quitar pista'}</button>
          </Menu>
        );
      })()}
      {menu?.tipo === 'nueva' && (
        <Menu ancla={menu.ancla} onCerrar={cerrarMenu}>
          <div className="titulo-m">Añadir pista</div>
          <button onClick={() => nuevaPista('video')}>{Ic.pistaVideo(14)} Vídeo</button>
          <button onClick={() => nuevaPista('texto')}>{Ic.pistaTexto(14)} Rótulos</button>
          <hr />
          <button onClick={() => nuevaPista('audio', 'voz')}>{Ic.sonido(14)} Voz</button>
          <button onClick={() => nuevaPista('audio', 'musica')}>{Ic.musica(14)} Música</button>
          <button onClick={() => nuevaPista('audio', 'efectos')}>{Ic.sonidos(14)} Efectos</button>
        </Menu>
      )}
      {menu?.tipo === 'regla' && (() => {
        const k = menu.f, hay = marcadores.find((m) => m.f === k);
        return (
          <Menu ancla={menu.ancla} onCerrar={cerrarMenu}>
            <div className="titulo-m num">{tc(k, fps)}</div>
            <button onClick={() => marcador(k)}>{Ic.marcador(14)} {hay ? 'Quitar el marcador' : 'Poner un marcador'} <kbd>{atajo('marcador')}</kbd></button>
            <hr />
            <button onClick={() => p.hacer('Poner entrada', (sq) => op.ponerEntrada(sq, k))}>{Ic.entrada(14)} Poner la entrada aquí <kbd>{atajo('entrada')}</kbd></button>
            <button onClick={() => p.hacer('Poner salida', (sq) => op.ponerSalida(sq, k))}>{Ic.salida(14)} Poner la salida aquí <kbd>{atajo('salida')}</kbd></button>
            <button disabled={!rango} onClick={() => p.hacer('Quitar entrada y salida', (sq) => op.quitarRango(sq))}>{Ic.cerrar(14)} Quitar entrada y salida <kbd>{atajo('quitarRango')}</kbd></button>
          </Menu>
        );
      })()}
      {menu?.tipo === 'marca' && (() => {
        const m = marcadores.find((x) => x.id === menu.id);
        if (!m) return null;
        return (
          <Menu ancla={menu.ancla} onCerrar={cerrarMenu}>
            <div className="titulo-m num">{m.texto || 'Marcador'} · {tc(m.f, fps)}</div>
            <button data-prueba="marca-nombrar" onClick={() => setNombrando(m.id)}>{Ic.renombrar(14)} {m.texto ? 'Cambiar el nombre' : 'Ponerle nombre'}</button>
            <button disabled={cab() <= m.f} onClick={() => { const d = cab() - m.f; p.hacer('Duración del marcador', (sq) => op.cambiarMarcador(sq, m.id, { dur: d })); }}
              data-tip={cab() <= m.f ? 'Pon el cabezal después del marcador' : undefined}>{Ic.salida(14)} Que abarque hasta el cabezal</button>
            {!!m.dur && <button onClick={() => p.hacer('Duración del marcador', (sq) => op.cambiarMarcador(sq, m.id, { dur: null }))}>{Ic.marcador(14)} Dejarlo en un punto</button>}
            <hr />
            {Object.keys(COLOR_MARCA).map((k) => (
              <button key={k} className={m.color === k ? 'marcado' : ''} onClick={() => p.hacer('Color del marcador', (sq) => op.cambiarMarcador(sq, m.id, { color: k }))}>
                <span className="punto-m" style={{ background: COLOR_MARCA[k] }} /> {NOMBRE_MARCA[k]}</button>
            ))}
            <hr />
            <button className="peligro" onClick={() => p.hacer('Quitar marcador', (sq) => op.quitarMarcador(sq, m.id))}>{Ic.papelera(14)} Quitar el marcador</button>
          </Menu>
        );
      })()}
      {verMarcas && (
        <Menu ancla={verMarcas} onCerrar={() => setVerMarcas(null)} className="menu-marcas" minAncho={280} prueba="menu-marcadores">
          <div className="titulo-m">Marcadores</div>
          {!marcadores.length && <div className="lm-vacio">Aún no hay marcadores. {atajo('marcador')} pone uno en el cabezal.</div>}
          {marcadores.map((m) => (
            <button key={m.id} onClick={() => p.irA(m.f)} data-prueba={`ir-marca-${m.id}`}>
              <span className="punto-m" style={{ background: COLOR_MARCA[m.color] ?? COLOR_MARCA.arena }} />
              <span className="cortar">{m.texto || 'Sin nombre'}</span>
              <kbd className="num">{tc(m.f, fps)}{m.dur ? ` · ${tramo(m.dur, fps)}` : ''}</kbd>
            </button>
          ))}
        </Menu>
      )}
      {ayuda && <DialogoAtajos cerrar={() => setAyuda(false)} />}
      {etiqueta && (
        <div className="lt-etq num" style={{ left: etiqueta.x + 14, top: etiqueta.y - 34 }}>
          <span>{etiqueta.a}</span><span className="d">{etiqueta.b}</span>
        </div>
      )}
    </section>
  );
}
