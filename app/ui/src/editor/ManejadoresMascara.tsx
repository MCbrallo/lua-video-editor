// Lua · las máscaras y el cuentagotas del croma en el visor. Como ManejadoresZona: el
// inspector abre la herramienta, el visor la pinta encima del clip y cada arrastre escribe los parámetros en el cabezal
// (si ya tienen claves, cambia o pone la del cabezal).
//
// Máscaras. El centro se arrastra, el tirador redondo de arriba gira (en la lineal apunta al lado que se ve), los
// cuadrados cambian el tamaño (con Mayús sin deformar) y el de abajo, con dos flechas, difumina el borde. La pluma se
// dibuja pulsando en el visor (arrastrar al pulsar curva el punto), se cierra pulsando el primero, los puntos y sus
// tiradores se arrastran, doble clic en un punto lo pasa de curva a esquina y al revés, doble clic en la línea pone
// un punto y Supr quita el elegido.
//
// Cuentagotas. Mientras está abierto se ve el clip sin croma, pintado con la misma pintar() en un lienzo propio, y al
// pulsar se toma la media de tres por tres píxeles de ahí.
import { balanceDe } from '../motor/modelos';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { cajas, type Caja } from './Manejadores';
import { PintorAparte } from './VisorCompleto';
import { urlMedia } from '../api';
import { ponerParam, type Param } from '../motor/efectosParams';
import { PARAMS_MASCARA, cambiarForma, cambiarPuntos, centroPluma, geometriaMascara, mitadTramo, nombreForma, poligonoPluma, puntosEn, type Mascara, type PuntoPluma } from '../motor/mascaras';
import type { Reproductor } from '../motor/reproductor';
import type { Secuencia } from '../motor/tipos';
import type { Clip, Proyecto, SecuenciaP } from '../proyecto/modelo';
import { clip as buscar } from '../proyecto/ops';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;
// color: la máscara es la zona de la corrección de color del clip (cabos), no una del clip
// el cuentagotas sirve para el croma (el color que se quita) o para el balance de blancos (algo que debería ser
// blanco o gris)
export type HerrMascara = { id: string; modo: 'mascara'; mascara: string; color?: boolean } | { id: string; modo: 'gotero'; para?: 'croma' | 'balance' };

// ---- qué herramienta está abierta: la abre el inspector y la pinta el visor
let actual: HerrMascara | null = null;
const oyentes = new Set<() => void>();
const avisar = () => oyentes.forEach((f) => f());
export function abrirMascara(id: string, mascara: string, color?: boolean) { actual = { id, modo: 'mascara', mascara, ...(color ? { color } : {}) }; avisar(); }
/** Las máscaras que edita la herramienta: las del clip o las de la zona de su color */
const listaDe = (c: Clip | undefined, h: HerrMascara) => (h.modo === 'mascara' && h.color ? c?.correccion?.zona : c?.mascaras);
export function abrirGotero(id: string, para: 'croma' | 'balance' = 'croma') { actual = { id, modo: 'gotero', para }; avisar(); }
export function cerrarMascara() { if (actual) { actual = null; avisar(); } }
export function useHerrMascara() {
  return useSyncExternalStore((f) => { oyentes.add(f); return () => { oyentes.delete(f); }; }, () => actual);
}

/** Para el visor: la herramienta abierta y su clip si se puede usar ahora. Se cierra sola si el clip deja de estar
 *  elegido o pierde la máscara */
export function useMascaraEnVisor(P: Proyecto | undefined, sel: string[] | undefined): { h: HerrMascara; c: Clip } | null {
  const h = useHerrMascara();
  const c = h && P ? P.secuencias[0].clips.find((x) => x.id === h.id) : undefined;
  const vale = !!(h && c && (h.modo === 'gotero' || listaDe(c, h)?.some((m) => m.id === h.mascara)));
  const otro = !!h && (sel?.length ?? 0) > 0 && !sel!.includes(h.id);
  useEffect(() => { if (h && P && (!vale || otro)) cerrarMascara(); }, [h, P, vale, otro]);
  return h && c && vale && sel?.includes(h.id) ? { h, c } : null;
}

const lim = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const coma = (x: number) => String(x).replace('.', ',');
// lo que dice el cuentagotas del balance al terminar, para el aviso del editor (lo recoge el panel de color)
let oyenteBalance: ((t: string) => void) | null = null;
export function alBalance(f: ((t: string) => void) | null) { oyenteBalance = f; }
const avisoBalance = (t: string) => oyenteBalance?.(t);
const rotar = (x: number, y: number, a: number) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

export function MascaraVisor(p: {
  h: HerrMascara; c: Clip; sec: Secuencia; P: Proyecto; f: number; rep: Reproductor; escala: number; hacer: Hacer; cabezal: () => number;
}) {
  const W = p.rep.pintor.ancho, H = p.rep.pintor.alto;
  // una capa de ajuste cubre todo el lienzo (su zona se coloca sobre el fotograma entero)
  const caja = cajas(p.sec, p.P, p.f, W, H, p.rep.textos).find((x) => x.id === p.c.id)
    ?? (p.c.ajuste && p.f >= p.c.en && p.f < p.c.en + p.c.dur ? { id: p.c.id, tipo: 'video' as const, z: 0, cx: W / 2, cy: H / 2, w: W, h: H, rot: 0 } : null);
  useEffect(() => {
    const t = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && !(ev.target as HTMLElement).closest?.('input, textarea')) { ev.preventDefault(); cerrarMascara(); } };
    window.addEventListener('keydown', t); return () => window.removeEventListener('keydown', t);
  }, []);
  if (p.h.modo === 'gotero') return <Gotero {...p} caja={caja} para={p.h.para ?? 'croma'} />;
  const m = listaDe(p.c, p.h)!.find((x) => x.id === (p.h as { mascara: string }).mascara)!;
  // con su clave: al pasar a otra máscara el estado (dibujando, punto elegido) empieza de nuevo
  return <EditarMascara key={`${m.id}-${m.forma}`} {...p} m={m} caja={caja} color={p.h.color} />;
}

function Barra({ titulo, ayuda, children }: { titulo: string; ayuda: string; children?: React.ReactNode }) {
  return (
    <div className="zn-barra" onPointerDown={(ev) => ev.stopPropagation()}>
      <b>{titulo}</b>
      <span className="zn-ayuda">{ayuda}</span>
      {children}
      <button className="btn mini" data-prueba="mascara-listo" onClick={cerrarMascara}>Listo</button>
    </div>
  );
}

// ---- el cuentagotas del croma ------------------------------------------------------------------------------------

function Gotero(p: { c: Clip; sec: Secuencia; f: number; rep: Reproductor; escala: number; hacer: Hacer; caja: Caja | null; para: 'croma' | 'balance' }) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const pa = useRef<PintorAparte | null>(null);
  const [listo, setListo] = useState(false);
  const W = p.rep.pintor.ancho, H = p.rep.pintor.alto;
  useEffect(() => () => { pa.current?.cerrar(); pa.current = null; }, [W, H]);
  useEffect(() => {
    if (!lienzo.current) return;
    if (!pa.current) pa.current = new PintorAparte(lienzo.current, W, H, (rid) => urlMedia(rid, 'proxy'));
    setListo(false);
    // para el croma, el clip sin croma; para el balance, sin su corrección de color: se mide lo que entra en el básico
    const quitar = <T extends { id: string; croma?: unknown; correccion?: unknown }>(c: T): T =>
      (c.id !== p.c.id ? c : p.para === 'balance' ? { ...c, correccion: undefined } : { ...c, croma: undefined });
    pa.current.soltar(p.sec);
    void pa.current.pintar({ ...p.sec, video: p.sec.video.map(quitar), imagenes: p.sec.imagenes?.map(quitar) }, p.f).then((ok) => { if (ok) setListo(true); });
  }, [p.sec, p.f, p.c.id, W, H, p.para]);
  const elegir = (ev: React.PointerEvent) => {
    if (ev.button !== 0 || !pa.current || !listo) return;
    ev.stopPropagation(); ev.preventDefault();
    const r = lienzo.current!.getBoundingClientRect();
    const x = Math.round(((ev.clientX - r.left) / r.width) * W), y = Math.round(((ev.clientY - r.top) / r.height) * H);
    const gl = pa.current.pintor.gl, px = new Uint8Array(9 * 4);
    // WebGL lee de abajo arriba
    gl.readPixels(lim(x - 1, 0, W - 3), lim(H - 1 - y - 1, 0, H - 3), 3, 3, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const media = [0, 1, 2].map((k) => { let s = 0; for (let i = 0; i < 9; i++) s += px[i * 4 + k]; return Math.round(s / 9); });
    if (p.para === 'balance') {
      const b = balanceDe(media as [number, number, number]);
      p.hacer('Balance de blancos con el cuentagotas', (sq) => {
        const y2 = buscar(sq, p.c.id); if (!y2) return;
        const q = { ...(y2.correccion?.p ?? {}) };
        for (const k of ['temperatura', 'tinte'] as const) { if (b[k]) q[k] = [[0, b[k]]]; else delete q[k]; }
        y2.correccion = { ...(y2.correccion ?? {}), p: q };
      });
      avisoBalance(b.fuera ? 'La dominante es más fuerte de lo que corrige el balance: queda al máximo. Termina con las ruedas.' : `Balance puesto: temperatura ${coma(b.temperatura)}, tinte ${coma(b.tinte)}.`);
      cerrarMascara(); return;
    }
    const color = (media[0] << 16) | (media[1] << 8) | media[2];
    p.hacer('Color del croma', (sq) => { const y2 = buscar(sq, p.c.id); if (y2) y2.croma = { ...(y2.croma ?? {}), color }; });
    cerrarMascara();
  };
  return (
    <div className="zn-capa">
      <canvas ref={lienzo} className="mk-gotero" data-prueba="croma-gotero" onPointerDown={elegir} style={{ opacity: listo ? 1 : 0 }} />
      <Barra titulo={p.para === 'balance' ? 'Balance de blancos' : 'Croma'}
        ayuda={!p.caja ? 'Pon el cabezal sobre el clip' : p.para === 'balance' ? 'Pulsa en algo que debería ser blanco o gris: una pared, un papel, una camiseta' : 'Pulsa en el color del fondo que quieres quitar'} />
    </div>
  );
}

// ---- editar una máscara ------------------------------------------------------------------------------------------

function EditarMascara(p: { c: Clip; m: Mascara; f: number; escala: number; hacer: Hacer; cabezal: () => number; caja: Caja | null; color?: boolean }) {
  const capa = useRef<HTMLDivElement>(null);
  const { c, m, escala: k } = p;
  const [dibujando, setDibujando] = useState(() => m.forma === 'pluma' && (m.puntos?.length ?? 0) < 3);
  const [elegido, setElegido] = useState<number | null>(null);
  const relAhora = () => lim(p.cabezal() - c.en, 0, c.dur - 1);
  // cabos: la forma de la pluma en el cabezal, que puede tener claves
  const pluma = m.forma === 'pluma', pts = puntosEn(m, relAhora());
  // Supr quita el punto elegido de la pluma
  useEffect(() => {
    if (!pluma) return;
    const t = (ev: KeyboardEvent) => {
      if ((ev.key !== 'Delete' && ev.key !== 'Backspace') || elegido === null || (ev.target as HTMLElement).closest?.('input, textarea')) return;
      ev.preventDefault(); ev.stopPropagation();
      const rel = relAhora();
      p.hacer('Quitar un punto', (sq) => { const x = mascaraDe(sq, c.id, m.id); if (x) cambiarPuntos(x, rel, (l) => l.filter((_, i) => i !== elegido)); });
      setElegido(null);
    };
    window.addEventListener('keydown', t, true); return () => window.removeEventListener('keydown', t, true);
  }, [pluma, elegido, c.id, m.id, p]);
  const titulo = `${p.color ? 'Zona del color' : 'Máscara'} · ${nombreForma(m.forma)}`;
  if (!p.caja) return <div className="zn-capa" ref={capa}><Barra titulo={titulo} ayuda="Pon el cabezal sobre el clip para colocarla" /></div>;
  const caja = p.caja, w = caja.w, h = caja.h, S = Math.min(w, h);
  const g = geometriaMascara(m, relAhora(), w, h), v = g.v;
  const params = PARAMS_MASCARA[m.forma], param = (id: string) => params.find((x) => x.id === id)!;
  const poner = (etiqueta: string, cambios: Record<string, number>, unir: string) => {
    const rel = relAhora();
    p.hacer(etiqueta, (sq) => {
      const y = mascaraDe(sq, c.id, m.id); if (!y) return;
      let o = y.p;
      for (const [id, x] of Object.entries(cambios)) { const q: Param = param(id); if (q) o = ponerParam(o, q, rel, lim(x, q.min ?? -Infinity, q.max ?? Infinity)); }
      if (o) y.p = o; else delete y.p;
    }, unir);
  };
  // la forma en el cabezal (con claves, la de su clave) y, aparte, poner o quitar puntos, que toca todas las claves
  const ponerPuntos = (etiqueta: string, fn: (q: PuntoPluma[]) => PuntoPluma[], unir?: string) => {
    const rel = relAhora();
    p.hacer(etiqueta, (sq) => { const y = mascaraDe(sq, c.id, m.id); if (y) cambiarForma(y, rel, fn); }, unir);
  };
  const ponerEstructura = (etiqueta: string, fn: (q: PuntoPluma[], actual: boolean) => PuntoPluma[], unir?: string) => {
    const rel = relAhora();
    p.hacer(etiqueta, (sq) => { const y = mascaraDe(sq, c.id, m.id); if (y) cambiarPuntos(y, rel, fn); }, unir);
  };
  /** El ratón en píxeles de la capa, desde su centro y sin el giro del clip */
  const local = (ev: { clientX: number; clientY: number }) => {
    const r = capa.current!.getBoundingClientRect(), a = (-caja.rot * Math.PI) / 180;
    const dx = (ev.clientX - (r.left + caja.cx * k)) / k, dy = (ev.clientY - (r.top + caja.cy * k)) / k;
    const [x, y] = rotar(dx, dy, a);
    return { x, y };
  };
  const arrastrar = (ev: React.PointerEvent, mover: (q: { x: number; y: number }, q0: { x: number; y: number }, e2: PointerEvent) => void, fin?: (movio: boolean) => void) => {
    if (ev.button !== 0) return;
    ev.stopPropagation(); ev.preventDefault();
    const q0 = local(ev);
    let movio = false;
    const mv = (e2: PointerEvent) => { const q = local(e2); if (Math.hypot(q.x - q0.x, q.y - q0.y) * k > 2) movio = true; if (movio) mover(q, q0, e2); };
    const s = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', s); fin?.(movio); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', s);
  };
  const unir = (n: string) => `mk-${n}-${c.id}-${m.id}-${Date.now()}`;
  // del espacio de la capa (desde su centro) a la caja del visor (desde su esquina), en píxeles de pantalla
  const X = (x: number) => (w / 2 + x) * k, Y = (y: number) => (h / 2 + y) * k;
  const ag = g.giro, R = (x: number, y: number) => rotar(x, y, ag);
  /** el punto de la capa en el sistema de la máscara (sin su giro, desde su centro) */
  const enMascara = (q: { x: number; y: number }, cx = g.cx, cy = g.cy) => rotar(q.x - cx, q.y - cy, -ag);
  const tirador = (cls: string, x: number, y: number, prueba: string, onDown: (ev: React.PointerEvent) => void, extra?: React.ReactNode) => (
    <span key={prueba} className={`mk-tir ${cls}`} style={{ left: X(x), top: Y(y) }} data-prueba={prueba} onPointerDown={onDown}>{extra}</span>
  );

  // el centro, el giro y el borde, para todas menos la pluma, que se mueve arrastrándola entera
  const centroX = pluma ? (centroPluma(pts)[0] - 0.5 + v.x) * w : g.cx, centroY = pluma ? (centroPluma(pts)[1] - 0.5 + v.y) * h : g.cy;
  const alto = m.forma === 'lineal' ? 26 / k : m.forma === 'espejo' ? g.hw : pluma ? Math.max(12 / k, polExtension(m, relAhora(), v, w, h, centroX, centroY, ag)) : g.hh;
  const mover = (ev: React.PointerEvent) => { const x0 = v.x, y0 = v.y, kc = unir('mover');
    arrastrar(ev, (q, q0) => poner('Mover la máscara', { x: x0 + (q.x - q0.x) / w, y: y0 + (q.y - q0.y) / h }, kc)); };
  const girar = (ev: React.PointerEvent) => { const kc = unir('giro');
    arrastrar(ev, (q, _q0, e2) => { let a = (Math.atan2(q.x - centroX, -(q.y - centroY)) * 180) / Math.PI; if (e2.shiftKey) a = Math.round(a / 15) * 15; poner('Girar la máscara', { giro: a }, kc); }); };
  const borde = (ev: React.PointerEvent) => { const f0 = v.pluma, kc = unir('borde');
    arrastrar(ev, (q, q0) => { const [, d] = rotar(q.x - q0.x, q.y - q0.y, -ag); poner('Borde de la máscara', { pluma: f0 + (2 * d) / S }, kc); }); };
  const [gx, gy] = R(0, -(alto + 22 / k)), [bx, by] = R(0, alto + g.pluma / 2 + 16 / k);
  const comunes = [
    !pluma && tirador('centro', g.cx, g.cy, 'mk-centro', mover),
    tirador('giro', centroX + gx, centroY + gy, 'mk-giro', girar),
    tirador('borde', centroX + bx, centroY + by, 'mk-borde', borde, <i />),
  ];

  let dibujo: React.ReactNode = null, tiradores: React.ReactNode[] = [];
  let alPulsar: ((ev: React.PointerEvent) => void) | undefined;
  const largo = Math.hypot(w, h) * 1.2;
  if (m.forma === 'lineal' || m.forma === 'espejo') {
    const linea = (d: number, cls: string, key: string) => { const [ax, ay] = R(-largo, d), [bx2, by2] = R(largo, d);
      return <line key={key} className={cls} x1={X(g.cx + ax)} y1={Y(g.cy + ay)} x2={X(g.cx + bx2)} y2={Y(g.cy + by2)} />; };
    const d = m.forma === 'espejo' ? g.hw : 0;
    dibujo = <>{m.forma === 'espejo' ? <>{linea(-d, 'mk-l', 'a')}{linea(d, 'mk-l', 'b')}</> : linea(0, 'mk-l', 'a')}
      {g.pluma > 1 && <>{linea(-d - g.pluma / 2, 'mk-l suave', 'c')}{linea(d + g.pluma / 2, 'mk-l suave', 'e')}</>}</>;
    if (m.forma === 'espejo') {
      const [ex, ey] = R(0, g.hw);
      tiradores = [tirador('lado', g.cx + ex, g.cy + ey, 'mk-ancho', (ev) => { const kc = unir('ancho');
        arrastrar(ev, (q) => { const [, yy] = enMascara(q); poner('Ancho de la máscara', { ancho: (2 * Math.abs(yy)) / S }, kc); }); })];
    }
  } else if (m.forma === 'elipse' || m.forma === 'rect') {
    const forma = m.forma === 'elipse'
      ? <ellipse className="mk-l" cx={0} cy={0} rx={g.hw * k} ry={g.hh * k} />
      : <rect className="mk-l" x={-g.hw * k} y={-g.hh * k} width={2 * g.hw * k} height={2 * g.hh * k} rx={g.redondeo * k} />;
    dibujo = <g transform={`translate(${X(g.cx)} ${Y(g.cy)}) rotate(${(ag * 180) / Math.PI})`}>{forma}
      {g.pluma > 1 && (m.forma === 'elipse' ? <ellipse className="mk-l suave" cx={0} cy={0} rx={(g.hw + g.pluma / 2) * k} ry={(g.hh + g.pluma / 2) * k} />
        : <rect className="mk-l suave" x={-(g.hw + g.pluma / 2) * k} y={-(g.hh + g.pluma / 2) * k} width={(2 * g.hw + g.pluma) * k} height={(2 * g.hh + g.pluma) * k} rx={(g.redondeo + g.pluma / 2) * k} />)}</g>;
    // las esquinas cambian los dos lados, los lados uno
    for (const [sx, sy, n] of [[-1, -1, 'nw'], [1, -1, 'ne'], [-1, 1, 'sw'], [1, 1, 'se'], [1, 0, 'e'], [-1, 0, 'o'], [0, -1, 'n'], [0, 1, 's']] as [number, number, string][]) {
      const [ox, oy] = R(sx * g.hw, sy * g.hh);
      tiradores.push(tirador(sx && sy ? 'esq' : 'lado', g.cx + ox, g.cy + oy, `mk-${n}`, (ev) => {
        const kc = unir(n), a0 = v.ancho, b0 = v.alto;
        arrastrar(ev, (q, _q0, e2) => {
          const [xx, yy] = enMascara(q);
          let an = sx ? (2 * Math.abs(xx)) / S : a0, al = sy ? (2 * Math.abs(yy)) / S : b0;
          // con Mayús guarda la forma que tenía
          if (e2.shiftKey && sx && sy) { const r = a0 / Math.max(0.001, b0), s = Math.max(an / r, al); an = s * r; al = s; }
          poner('Tamaño de la máscara', { ancho: an, alto: al }, kc);
        });
      }));
    }
  } else {
    // la pluma: el polígono para ver y agarrar, y cada punto con sus tiradores
    const pol = pts.length >= 2 ? poligonoPluma(pts, v, w, h, 24) : [];
    const camino = pol.length ? `M${pol.map((q) => `${X(q[0])} ${Y(q[1])}`).join('L')}${pts.length >= 3 ? 'Z' : ''}` : '';
    const [ox, oy] = centroPluma(pts), kk = v.escala ?? 1, cxp = (ox - 0.5 + v.x) * w, cyp = (oy - 0.5 + v.y) * h;
    /** de la capa a la fracción del clip sin la posición, escala y giro de la pluma (lo que se guarda) */
    const aBruto = (q: { x: number; y: number }) => { const [dx, dy] = rotar(q.x - cxp, q.y - cyp, -ag); return [ox + dx / (w * kk), oy + dy / (h * kk)]; };
    /** de la fracción del clip guardada a la capa */
    const aCapa = (x: number, y: number) => { const [dx, dy] = R((x - ox) * w * kk, (y - oy) * h * kk); return [cxp + dx, cyp + dy]; };
    // un desplazamiento del tirador, de la capa a fracciones del clip (sin giro ni escala)
    const aRel = (dx: number, dy: number) => { const [a, b] = rotar(dx, dy, -ag); return [a / (w * kk), b / (h * kk)]; };
    const enCapa = pts.map((q) => aCapa(q[0], q[1]));
    // pulsar en el clip mientras se dibuja pone un punto al final; arrastrar al pulsar lo curva
    const poniendo = (ev: React.PointerEvent) => {
      if (!dibujando) return;
      const q = local(ev), [bx0, by0] = aBruto(q), kc = unir('punto'), n = pts.length;
      ponerEstructura('Poner un punto', (lista) => [...lista, [lim(bx0, -0.5, 1.5), lim(by0, -0.5, 1.5), 0, 0, 0, 0]], kc);
      setElegido(n);
      arrastrar(ev, (q2) => {
        const [sx, sy] = aRel(q2.x - q.x, q2.y - q.y);
        ponerPuntos('Poner un punto', (lista) => { if (lista[n]) { lista[n][2] = -sx; lista[n][3] = -sy; lista[n][4] = sx; lista[n][5] = sy; } return lista; }, kc);
      });
    };
    alPulsar = poniendo;
    const lineaDoble = (ev: React.MouseEvent) => {
      if (dibujando || pol.length < 2) return;
      ev.stopPropagation();
      // el punto nuevo va en el tramo más cercano: el polígono tiene los tramos en orden
      const q = local(ev); let mejor = 0, dm = Infinity;
      pol.forEach((a, i) => { const d = Math.hypot(a[0] - q.x, a[1] - q.y); if (d < dm) { dm = d; mejor = i; } });
      const tramo = tramoDe(pts, mejor, 24), [bx0, by0] = aBruto(q);
      ponerEstructura('Poner un punto', (lista, actual) => { lista.splice(tramo + 1, 0, actual ? [bx0, by0, 0, 0, 0, 0] : mitadTramo(lista, tramo)); return lista; });
      setElegido(tramo + 1);
    };
    dibujo = <>
      {camino && <path className={`mk-l pluma ${dibujando ? '' : 'agarra'}`} d={camino} data-prueba="mk-pluma"
        onPointerDown={(ev) => { if (!dibujando && pts.length >= 3) mover(ev); }} onDoubleClick={lineaDoble} />}
      {pts.map((q, i) => (q[2] || q[3] || q[4] || q[5]) && (i === elegido || dibujando) ? <g key={`t${i}`}>
        <line className="mk-l fino" x1={X(enCapa[i][0])} y1={Y(enCapa[i][1])} x2={X(aCapa(q[0] + q[2], q[1] + q[3])[0])} y2={Y(aCapa(q[0] + q[2], q[1] + q[3])[1])} />
        <line className="mk-l fino" x1={X(enCapa[i][0])} y1={Y(enCapa[i][1])} x2={X(aCapa(q[0] + q[4], q[1] + q[5])[0])} y2={Y(aCapa(q[0] + q[4], q[1] + q[5])[1])} />
      </g> : null)}
    </>;
    tiradores = pts.flatMap((q, i) => {
      const [px, py] = enCapa[i], o: React.ReactNode[] = [];
      o.push(tirador(`punto ${i === elegido ? 'sel' : ''} ${i === 0 && dibujando && pts.length >= 3 ? 'cerrar' : ''}`, px, py, `mk-punto-${i}`, (ev) => {
        if (dibujando && i === 0 && pts.length >= 3) { ev.stopPropagation(); setDibujando(false); return; }
        setElegido(i);
        const kc = unir(`p${i}`), x0 = q[0], y0 = q[1];
        arrastrar(ev, (q2, q0) => { const [dx, dy] = aRel(q2.x - q0.x, q2.y - q0.y);
          ponerPuntos('Mover un punto', (lista) => { if (lista[i]) { lista[i][0] = x0 + dx; lista[i][1] = y0 + dy; } return lista; }, kc); });
      }));
      if ((q[2] || q[3] || q[4] || q[5]) && (i === elegido || dibujando)) {
        for (const lado of [0, 1]) {
          const [tx, ty] = aCapa(q[0] + q[2 + lado * 2], q[1] + q[3 + lado * 2]);
          o.push(tirador('asa', tx, ty, `mk-asa-${i}-${lado}`, (ev) => {
            const kc = unir(`a${i}`);
            arrastrar(ev, (q2, _q0, e2) => {
              const [rx, ry] = aRel(q2.x - px, q2.y - py);
              // los dos tiradores van juntos (curva suave) salvo con Alt
              ponerPuntos('Curvar un punto', (lista) => { const z = lista[i]; if (!z) return lista;
                z[2 + lado * 2] = rx; z[3 + lado * 2] = ry; if (!e2.altKey) { z[4 - lado * 2] = -rx; z[5 - lado * 2] = -ry; } return lista; }, kc);
            });
          }));
        }
      }
      return o;
    });
  }
  // doble clic en un punto de la pluma: de curva a esquina y al revés
  const dobleEnPunto = (ev: React.MouseEvent) => {
    const el = (ev.target as HTMLElement).closest('[data-prueba^="mk-punto-"]'); if (!el || !pluma) return;
    const i = Number(el.getAttribute('data-prueba')!.slice(9)), q = pts[i]; if (!q) return;
    ev.stopPropagation();
    const curva = q[2] || q[3] || q[4] || q[5];
    ponerPuntos(curva ? 'Punto en esquina' : 'Punto en curva', (lista) => {
      const z = lista[i]; if (!z) return lista;
      if (curva) { z[2] = z[3] = z[4] = z[5] = 0; return lista; }
      // la tangente va del punto de antes al de después
      const a = lista[(i - 1 + lista.length) % lista.length], b = lista[(i + 1) % lista.length];
      const tx = (b[0] - a[0]) / 6, ty = (b[1] - a[1]) / 6;
      z[2] = -tx; z[3] = -ty; z[4] = tx; z[5] = ty; return lista;
    });
  };
  const ayuda = pluma
    ? (dibujando ? (pts.length >= 3 ? 'Pulsa el primer punto para cerrar' : 'Pulsa para poner puntos, arrastra para curvar')
      : 'Doble clic en un punto lo curva, en la línea añade otro')
    : m.forma === 'lineal' ? 'El tirador redondo gira y apunta a lo que se ve' : 'Arrastra el centro y los bordes. Abajo, el borde suave';
  return (
    <div className="zn-capa" ref={capa}>
      <div className={`zn-clip mk-clip ${dibujando ? 'dibujando' : ''}`} data-prueba="mk-clip" onPointerDown={dibujando ? alPulsar : undefined} onDoubleClick={dobleEnPunto}
        style={{ left: caja.cx * k - (w * k) / 2, top: caja.cy * k - (h * k) / 2, width: w * k, height: h * k, transform: `rotate(${caja.rot}deg)` }}>
        <svg className="mk-svg" width={w * k} height={h * k}>{dibujo}</svg>
        {comunes}{tiradores}
      </div>
      <Barra titulo={titulo} ayuda={ayuda}>
        {pluma && <button className="btn mini" data-prueba="mk-dibujar" onClick={() => setDibujando(!dibujando)}>{dibujando ? 'Dejar de poner puntos' : 'Poner puntos'}</button>}
      </Barra>
    </div>
  );
}

/** La máscara de un clip dentro de la secuencia que se está cambiando */
function mascaraDe(s: SecuenciaP, clipId: string, id: string): Mascara | undefined {
  const c = buscar(s, clipId);
  return c?.mascaras?.find((x) => x.id === id) ?? c?.correccion?.zona?.find((x) => x.id === id);
}

/** Hasta dónde llega la pluma por arriba y por abajo desde su centro, en el sentido de su giro (para los tiradores) */
function polExtension(m: Mascara, rel: number, v: Record<string, number>, w: number, h: number, cx: number, cy: number, giro: number): number {
  const pts = puntosEn(m, rel);
  const pol = pts.length >= 2 ? poligonoPluma(pts, v, w, h, 8) : [];
  let e = 0;
  for (const [x, y] of pol) e = Math.max(e, Math.abs(rotar(x - cx, y - cy, -giro)[1]));
  return e;
}

/** El tramo de la pluma (el punto donde empieza) al que pertenece el vértice i del polígono hecho con `por` trozos */
function tramoDe(pts: PuntoPluma[], i: number, por: number): number {
  let n = 0;
  for (let t = 0; t < pts.length; t++) {
    const a = pts[t], b = pts[(t + 1) % pts.length];
    n += a[4] === 0 && a[5] === 0 && b[2] === 0 && b[3] === 0 ? 1 : por;
    if (i < n) return t;
  }
  return pts.length - 1;
}
