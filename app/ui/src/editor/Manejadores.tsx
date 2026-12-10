// Lua · manejadores del visor (flujo de colocar). Lo elegido (vídeo, imagen o rótulo) se mueve
// arrastrándolo, se escala por las esquinas (proporcional, o libre con Mayús, como en CapCut) y se gira con el tirador
// de arriba. Al mover se pega al centro y a los bordes de la zona segura, con una guía a la vista. Doble clic en un
// rótulo lo deja escribir en el sitio. Un clic sobre algo del visor lo elige.
//
// La geometría sale de las mismas cuentas que pintar() (efectoTransicion, animar y geometriaTexto), así el recuadro
// cae justo sobre lo pintado. Lo que se cambia va a la transformación del clip en el cabezal: si la propiedad ya tiene
// claves, cambia o pone la clave del cabezal, como el inspector (el cabezal pedido, no el pintado).
import { useEffect, useRef, useState } from 'react';
import type { Clave, Secuencia } from '../motor/tipos';
import { valor } from '../motor/curvas';
import { ease } from '../motor/curvas';
import { efectoTransicion, movimientoEfectos } from '../motor/pintar';
import { animar } from '../motor/animaciones';
import { animTexto, conAjustes, geometriaTexto, nombreFuente, type Textos } from '../motor/texto';
import { cajasFormas, puntasForma } from '../motor/formas';
import type { Proyecto, SecuenciaP } from '../proyecto/modelo';
import { clip as buscar, ponerValor } from '../proyecto/ops';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;
type PropT = 'x' | 'y' | 'escala' | 'ancho' | 'rot';

/** Lo que ocupa un elemento en el fotograma: centro, tamaño y giro en píxeles del lienzo */
export interface Caja {
  id: string; tipo: 'video' | 'imagen' | 'texto' | 'forma'; z: number;
  cx: number; cy: number; w: number; h: number; rot: number;
  /** solo en rótulos: para escribir en el sitio */
  letra?: { px: number; familia: string; color: string; mayus: boolean; alinear: string; texto: string };
}

/** Las cajas de todo lo que se ve en el fotograma f, de arriba abajo (la primera es la que tapa a las demás) */
export function cajas(sec: Secuencia, P: Proyecto, f: number, W: number, H: number, textos: Textos, sinMover = false): Caja[] {
  // los efectos que mueven la capa (zoom a una zona, cámara en mano) cuentan como en pintar(), salvo para colocar la
  // zona del zoom, que se hace sobre el clip sin acercar
  const mov = (efs: Parameters<typeof movimientoEfectos>[0], rel: number, dur: number) => (sinMover ? { dx: 0, dy: 0, k: 1, rot: 0 } : movimientoEfectos(efs, rel, sec.fps, dur));
  const out: Caja[] = [];
  for (const c of sec.video) {
    const [a, b] = [c.en - Math.floor((c.entra?.dur ?? 0) / 2), c.en + c.dur + Math.ceil((c.sale?.dur ?? 0) / 2)];
    if (f < a || f >= b) continue;
    const r = P.recursos[c.recurso]; if (!r || !r.medidas.ancho) continue;
    const rel = f - c.en, tr = c.transform ?? {}, ef = efectoTransicion(c, f), an0 = animar(c.animacion, rel, c.dur, sec.fps), mv = mov(c.efectos, rel, c.dur);
    const an = { dx: an0.dx + mv.dx, dy: an0.dy + mv.dy, k: an0.k * mv.k, rot: an0.rot + mv.rot };
    // las medidas del medio ya vienen giradas; el fotograma llega sin girar y lleva el giro aparte (como en pintar)
    const giroA = r.medidas.rotacion ?? 0, giro = giroA % 180 !== 0;
    const fw = giro ? r.medidas.alto : r.medidas.ancho, fh = giro ? r.medidas.ancho : r.medidas.alto;
    const cubrir = Math.max(W / (giro ? fh : fw), H / (giro ? fw : fh)) * valor(tr.escala, rel, 1) * ef.k * an.k;
    const est = valor(tr.ancho, rel, 1), ax = giro ? 1 : est, ay = giro ? est : 1;
    const [l, t, rr, bb] = c.recorte ?? [0, 0, 0, 0], vh = c.voltear?.h, vv = c.voltear?.v;
    const rotTotal = valor(tr.rot, rel, 0) + giroA + ef.rot + an.rot, ang = (rotTotal * Math.PI) / 180;
    const ox = ((l - rr) / 2) * fw * cubrir * ax * (vh ? -1 : 1), oy = ((t - bb) / 2) * fh * cubrir * ay * (vv ? -1 : 1);
    let w = fw * cubrir * ax * (1 - l - rr), h = fh * cubrir * ay * (1 - t - bb), rot = rotTotal;
    // el recuadro se enseña derecho para el usuario: con el archivo girado 90°, ancho y alto se cambian
    if (giro) { [w, h] = [h, w]; rot -= giroA; }
    out.push({ id: c.id, tipo: 'video', z: c.z ?? 0, rot,
      cx: (valor(tr.x, rel, 0.5) + ef.dx + an.dx) * W + ox * Math.cos(ang) - oy * Math.sin(ang),
      cy: (valor(tr.y, rel, 0.5) + ef.dy + an.dy) * H + ox * Math.sin(ang) + oy * Math.cos(ang), w, h });
  }
  for (const c of sec.imagenes ?? []) {
    if (f < c.en || f >= c.en + c.dur) continue;
    const pc = P.secuencias[0].clips.find((x) => x.id === c.id), r = pc?.recurso ? P.recursos[pc.recurso] : undefined;
    if (!r || !r.medidas.ancho) continue;
    const rel = f - c.en, tr = c.transform ?? {}, an0 = animar(c.animacion, rel, c.dur, sec.fps), mv = mov(c.efectos, rel, c.dur);
    const an = { dx: an0.dx + mv.dx, dy: an0.dy + mv.dy, k: an0.k * mv.k, rot: an0.rot + mv.rot };
    const cubrir = Math.max(W / r.medidas.ancho, H / r.medidas.alto) * valor(tr.escala, rel, 1) * an.k;
    out.push({ id: c.id, tipo: 'imagen', z: c.z ?? 0, cx: (valor(tr.x, rel, 0.5) + an.dx) * W, cy: (valor(tr.y, rel, 0.5) + an.dy) * H,
      w: r.medidas.ancho * cubrir * valor(tr.ancho, rel, 1), h: r.medidas.alto * cubrir, rot: valor(tr.rot, rel, 0) + an.rot });
  }
  for (const t of sec.textos) {
    if (f < t.en || f >= t.en + t.dur) continue;
    const d = textos.dibujado(t, W, H);
    const a = animTexto(t.estilo, f - t.en, t.en + t.dur - f, sec.fps, ease);
    const g = geometriaTexto(t, d, f - t.en, W, H, a.escala);
    const E = 'rotulo' in t.estilo ? conAjustes(t.estilo, t.ajustes) : null;
    const k = valor(t.transform?.escala, f - t.en, 1) * a.escala;
    // un poco de aire alrededor del texto, para poder agarrarlo
    const aire = Math.max(4, d.px * 0.12);
    out.push({ id: t.id, tipo: 'texto', z: t.z ?? 1e6, ...g.bloque, w: g.bloque.w + aire * 2, h: g.bloque.h + aire * 2,
      ...(E ? { letra: { px: d.px * k, familia: nombreFuente(E.fuente_inactiva ?? E.fuente), color: E.color, mayus: !!E.mayusculas, alinear: t.ajustes?.alinear ?? 'centro', texto: t.texto } } : {}) });
  }
  // texto: las formas para explicar se colocan igual que un rótulo (motor/formas.ts)
  out.push(...cajasFormas(sec.formas, f, W, H).map((x) => ({ ...x, tipo: 'forma' as const })));
  return out.sort((a, b) => b.z - a.z);
}

/** ¿Cae el punto (en píxeles del lienzo) dentro de la caja girada? */
export function dentro(c: Caja, x: number, y: number): boolean {
  const r = (-c.rot * Math.PI) / 180, dx = x - c.cx, dy = y - c.cy;
  const lx = dx * Math.cos(r) - dy * Math.sin(r), ly = dx * Math.sin(r) + dy * Math.cos(r);
  return Math.abs(lx) <= c.w / 2 && Math.abs(ly) <= c.h / 2;
}

/** La zona segura en píxeles del lienzo: la de Reels y TikTok en vertical, y un 5 % por lado en lo demás */
export function zonaSegura(W: number, H: number): [number, number, number, number] {
  return H > W * 1.5 ? [0.055 * W, 0.115 * H, W - 0.13 * W, H - 0.22 * H] : [0.05 * W, 0.05 * H, 0.95 * W, 0.95 * H];
}

/** Pega el centro y los bordes de la caja al centro del lienzo y a los bordes de la zona segura. Devuelve cuánto hay
 *  que corregir en cada eje (en píxeles del lienzo) y dónde va la guía, si se pega */
export function pegar(c: Caja, W: number, H: number, umbral: number): { dx: number; dy: number; gx: number | null; gy: number | null } {
  const r = (c.rot * Math.PI) / 180;
  const ex = Math.abs((c.w / 2) * Math.cos(r)) + Math.abs((c.h / 2) * Math.sin(r)), ey = Math.abs((c.w / 2) * Math.sin(r)) + Math.abs((c.h / 2) * Math.cos(r));
  const [zl, zt, zr, zb] = zonaSegura(W, H);
  const mejor = (pares: [number, number][]) => {
    let d: number | null = null, g: number | null = null;
    for (const [desde, a] of pares) if (Math.abs(a - desde) <= umbral && (d === null || Math.abs(a - desde) < Math.abs(d))) { d = a - desde; g = a; }
    return [d ?? 0, g] as const;
  };
  const [dx, gx] = mejor([[c.cx, W / 2], [c.cx - ex, zl], [c.cx + ex, zr]]);
  const [dy, gy] = mejor([[c.cy, H / 2], [c.cy - ey, zt], [c.cy + ey, zb]]);
  return { dx, dy, gx, gy };
}

/** Cambia propiedades de la transformación de un clip en el fotograma rel del clip (clave si ya hay claves) */
export function ponerTransform(s: SecuenciaP, id: string, rel: number, cambios: Partial<Record<PropT, number>>) {
  const y = buscar(s, id); if (!y) return;
  const t = { ...(y.transform ?? {}) } as Record<PropT, Clave[] | undefined>;
  for (const [k, v] of Object.entries(cambios) as [PropT, number][]) {
    // el estirado vuelve a no existir si queda en 1 sin claves, así el inspector no enseña una fila de más
    if (k === 'ancho' && Math.abs(v - 1) < 0.005 && (t.ancho?.length ?? 0) <= 1) { delete t.ancho; continue; }
    t[k] = ponerValor(t[k], rel, Math.round(v * 10000) / 10000);
  }
  y.transform = t;
}

interface Arrastre { tipo: 'mover' | 'escalar' | 'girar' | 'punta'; id: string; caja: Caja; rel: number; sx: number; sy: number;
  base: Record<PropT, number>; clave: string; cx: number; cy: number;
  /** cabos: arrastrando una punta de una línea o flecha, cuál (1 la de la flecha), la otra, que se queda, y el largo con estirado 1 */
  punta?: { i: 0 | 1; fija: [number, number]; base: number } }

export function Manejadores(p: {
  sec: Secuencia; P: Proyecto; f: number; W: number; H: number; escala: number; textos: Textos; activo: boolean;
  sel: string[]; setSel: (ids: string[]) => void; hacer: Hacer; cabezal: () => number; avisar: (t: string) => void;
}) {
  const capa = useRef<HTMLDivElement>(null);
  const [guias, setGuias] = useState<{ gx: number | null; gy: number | null } | null>(null);
  const [escribiendo, setEscribiendo] = useState<string | null>(null);
  const arr = useRef<Arrastre | null>(null);
  const todas = p.activo ? cajas(p.sec, p.P, p.f, p.W, p.H, p.textos) : [];
  const s = p.P.secuencias[0];
  const elegidas = todas.filter((c) => p.sel.includes(c.id));
  const bloqueado = (id: string) => { const c = buscar(s, id); return !!c && !!s.pistas.find((x) => x.id === c.pista)?.bloqueada; };
  useEffect(() => { if (escribiendo && !p.sel.includes(escribiendo)) setEscribiendo(null); }, [p.sel, escribiendo]);

  const empezar = (e: React.PointerEvent, tipo: Arrastre['tipo'], caja: Caja) => {
    const c = buscar(s, caja.id); if (!c || bloqueado(caja.id)) return false;
    // el fotograma del clip donde va el cambio: el del cabezal pedido, aunque aún no esté pintado
    const rel = Math.max(0, Math.min(c.dur - 1, p.cabezal() - c.en));
    const tr = c.transform ?? {};
    const r = capa.current!.getBoundingClientRect();
    arr.current = { tipo, id: caja.id, caja, rel, sx: e.clientX, sy: e.clientY, clave: `man-${tipo}-${caja.id}-${Date.now()}`,
      base: { x: valor(tr.x, rel, 0.5), y: valor(tr.y, rel, 0.5), escala: valor(tr.escala, rel, 1), ancho: valor(tr.ancho, rel, 1), rot: valor(tr.rot, rel, 0) },
      cx: r.left + caja.cx * p.escala, cy: r.top + caja.cy * p.escala };
    const mover = (ev: PointerEvent) => seguir(ev);
    const soltar = () => { window.removeEventListener('pointermove', mover); window.removeEventListener('pointerup', soltar); arr.current = null; setGuias(null); };
    window.addEventListener('pointermove', mover); window.addEventListener('pointerup', soltar);
    return true;
  };

  const seguir = (ev: PointerEvent) => {
    const a = arr.current; if (!a) return;
    const k = p.escala;
    if (a.tipo === 'mover') {
      let dx = (ev.clientX - a.sx) / k, dy = (ev.clientY - a.sy) / k;
      // con Mayús, solo en el eje en que más se ha movido
      if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      // Alt suelta las guías, para colocar fino cerca de ellas
      const g = ev.altKey ? { dx: 0, dy: 0, gx: null, gy: null } : pegar({ ...a.caja, cx: a.caja.cx + dx, cy: a.caja.cy + dy }, p.W, p.H, 6 / k);
      dx += g.dx; dy += g.dy;
      setGuias(g.gx !== null || g.gy !== null ? { gx: g.gx, gy: g.gy } : null);
      // nunca del todo fuera: el centro se queda a menos de medio lienzo del borde
      const lim = (v: number) => Math.max(-0.5, Math.min(1.5, v));
      p.hacer('Mover en el visor', (sq) => ponerTransform(sq, a.id, a.rel, { x: lim(a.base.x + dx / p.W), y: lim(a.base.y + dy / p.H) }), a.clave);
    } else if (a.tipo === 'punta' && a.punta) {
      // la punta va donde está el ratón y la otra se queda: el centro, el giro y el largo salen de las dos
      const r = capa.current!.getBoundingClientRect(), [fx, fy] = a.punta.fija, base = a.punta.base;
      let x = (ev.clientX - r.left) / k, y = (ev.clientY - r.top) / k;
      let ang = (Math.atan2(y - fy, x - fx) * 180) / Math.PI;
      const L = Math.max(6, Math.hypot(x - fx, y - fy));
      // con Mayús, de 15 en 15
      if (ev.shiftKey) { ang = Math.round(ang / 15) * 15; x = fx + L * Math.cos((ang * Math.PI) / 180); y = fy + L * Math.sin((ang * Math.PI) / 180); }
      const rot = ((((a.punta.i === 1 ? ang : ang + 180) + 540) % 360) - 180);
      p.hacer('Mover la punta', (sq) => ponerTransform(sq, a.id, a.rel, { x: (fx + x) / 2 / p.W, y: (fy + y) / 2 / p.H, rot: Math.round(rot * 10) / 10, ancho: Math.max(0.02, Math.min(20, L / base)) }), a.clave);
    } else if (a.tipo === 'escalar') {
      const d0x = a.sx - a.cx, d0y = a.sy - a.cy, d1x = ev.clientX - a.cx, d1y = ev.clientY - a.cy;
      if (!ev.shiftKey) {
        const ratio = Math.hypot(d1x, d1y) / Math.max(1, Math.hypot(d0x, d0y));
        p.hacer('Escalar en el visor', (sq) => ponerTransform(sq, a.id, a.rel, { escala: Math.max(0.05, Math.min(10, a.base.escala * ratio)) }), a.clave);
      } else {
        // libre: lo que crece cada eje en los ejes de la caja (girada)
        const r = (-a.caja.rot * Math.PI) / 180, loc = (x: number, y: number) => [Math.abs(x * Math.cos(r) - y * Math.sin(r)), Math.abs(x * Math.sin(r) + y * Math.cos(r))];
        const [l0x, l0y] = loc(d0x, d0y), [l1x, l1y] = loc(d1x, d1y);
        const sx = l1x / Math.max(1, l0x), sy = l1y / Math.max(1, l0y);
        const esc = Math.max(0.05, Math.min(10, a.base.escala * sy)), anc = Math.max(0.05, Math.min(10, a.base.ancho * sx / Math.max(0.01, sy)));
        p.hacer('Escalar en el visor', (sq) => ponerTransform(sq, a.id, a.rel, { escala: esc, ancho: anc }), a.clave);
      }
    } else {
      const ang0 = Math.atan2(a.sy - a.cy, a.sx - a.cx), ang1 = Math.atan2(ev.clientY - a.cy, ev.clientX - a.cx);
      let rot = a.base.rot + ((ang1 - ang0) * 180) / Math.PI;
      rot = ((rot + 540) % 360) - 180;
      // con Mayús de 15 en 15; sin ella se pega a los rectos si pasa cerca
      if (ev.shiftKey) rot = Math.round(rot / 15) * 15;
      else { const r90 = Math.round(rot / 90) * 90; if (Math.abs(rot - r90) < 3) rot = r90; }
      p.hacer('Girar en el visor', (sq) => ponerTransform(sq, a.id, a.rel, { rot: Math.round(rot * 10) / 10 }), a.clave);
    }
  };

  // un clic sobre algo lo elige y empieza a moverlo. Sin nada debajo, el clic sigue (arrastrar el visor ampliado)
  const abajo = (e: React.PointerEvent) => {
    if (e.button !== 0 || !p.activo || escribiendo) return;
    const r = capa.current!.getBoundingClientRect(), x = (e.clientX - r.left) / p.escala, y = (e.clientY - r.top) / p.escala;
    // primero lo ya elegido (aunque haya algo encima), luego lo de más arriba
    const c = elegidas.find((q) => dentro(q, x, y)) ?? todas.find((q) => dentro(q, x, y));
    if (!c) return;
    e.stopPropagation(); e.preventDefault();
    if (!p.sel.includes(c.id)) p.setSel([c.id]);
    empezar(e, 'mover', c);
  };

  const k = p.escala;
  return (
    <div className="manejadores" ref={capa} onPointerDown={abajo} data-prueba="manejadores"
      onDoubleClick={(e) => {
        const r = capa.current!.getBoundingClientRect(), x = (e.clientX - r.left) / k, y = (e.clientY - r.top) / k;
        const c = elegidas.find((q) => q.tipo === 'texto' && dentro(q, x, y));
        if (!c?.letra) return;
        // solo si se puede escribir cómodo en el sitio: letra de 10 px o más en la pantalla
        if (c.letra.px * k < 10 || c.w * k < 48) { p.avisar('El rótulo se ve pequeño. Escríbelo en el inspector, pestaña Texto'); return; }
        setEscribiendo(c.id);
      }}>
      {elegidas.map((c) => {
        const pos = { left: c.cx * k - (c.w * k) / 2, top: c.cy * k - (c.h * k) / 2, width: c.w * k, height: c.h * k, transform: `rotate(${c.rot}deg)` };
        if (escribiendo === c.id && c.letra) return <EscribirAqui key={c.id} c={c} k={k} hacer={p.hacer} salir={() => setEscribiendo(null)} />;
        const fijo = bloqueado(c.id);
        // cabos: una línea o una flecha se coloca arrastrando sus dos puntas
        const pc = c.tipo === 'forma' ? buscar(s, c.id) : undefined;
        const pt = pc?.forma ? puntasForma({ forma: pc.forma, transform: pc.transform }, p.f - pc.en, p.W, p.H) : null;
        if (pt) return (
          <div key={c.id} className="man-lineal">
            <div className={`man-caja ${fijo ? 'fijo' : ''}`} style={pos} data-prueba={`caja-${c.tipo}`} />
            {!fijo && ([pt.a, pt.b] as [number, number][]).map(([x, y], i) => (
              <span key={i} className="man-punta" style={{ left: x * k, top: y * k }} data-prueba={`punta-${i}`} data-tip={i ? 'La punta. Con Mayús, de 15 en 15' : 'El principio. Con Mayús, de 15 en 15'}
                onPointerDown={(e) => { if (e.button !== 0) return; e.stopPropagation(); e.preventDefault();
                  if (empezar(e, 'punta', c) && arr.current) arr.current.punta = { i: i as 0 | 1, fija: i ? pt.a : pt.b, base: pt.base }; }} />
            ))}
          </div>
        );
        return (
          <div key={c.id} className={`man-caja ${fijo ? 'fijo' : ''}`} style={pos} data-prueba={`caja-${c.tipo}`}>
            {!fijo && (['nw', 'ne', 'sw', 'se'] as const).map((q) => (
              <span key={q} className={`man-esq ${q}`} data-prueba={`esquina-${q}`}
                onPointerDown={(e) => { if (e.button !== 0) return; e.stopPropagation(); e.preventDefault(); empezar(e, 'escalar', c); }} />
            ))}
            {!fijo && <span className="man-giro" data-prueba="girar" data-tip="Girar. Con Mayús, de 15 en 15"
              onPointerDown={(e) => { if (e.button !== 0) return; e.stopPropagation(); e.preventDefault(); empezar(e, 'girar', c); }} />}
          </div>
        );
      })}
      {guias?.gx != null && <span className="man-guia v" style={{ left: guias.gx * k }} />}
      {guias?.gy != null && <span className="man-guia h" style={{ top: guias.gy * k }} />}
    </div>
  );
}

/** Escribir un rótulo en el sitio: un campo encima del rótulo con su letra y su tamaño. Cada tecla cambia el rótulo
 *  (un solo paso de deshacer, como en el inspector). Esc o un clic fuera acaban; Intro hace otra línea */
function EscribirAqui({ c, k, hacer, salir }: { c: Caja; k: number; hacer: Hacer; salir: () => void }) {
  const L = c.letra!;
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const t = ref.current; if (t) { t.focus(); t.select(); } }, []);
  return (
    <textarea ref={ref} className="man-escribir" data-prueba="escribir-rotulo" aria-label="Texto del rótulo" spellCheck={false} defaultValue={L.texto}
      style={{ left: c.cx * k - (c.w * k) / 2, top: c.cy * k - (c.h * k) / 2, width: c.w * k, minHeight: c.h * k, transform: `rotate(${c.rot}deg)`,
        // el texto centrado en alto, como en el rótulo
        paddingTop: Math.max(2, (c.h * k - L.texto.split('\n').length * L.px * k * 1.05) / 2),
        fontFamily: `"${L.familia}"`, fontSize: L.px * k, color: L.color, textTransform: L.mayus ? 'uppercase' : 'none',
        textAlign: L.alinear === 'izquierda' ? 'left' : L.alinear === 'derecha' ? 'right' : 'center' }}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); salir(); } }}
      onChange={(e) => { const v = e.target.value; hacer('Escribir rótulo', (sq) => { const x = buscar(sq, c.id); if (x) x.texto = v; }, `txt-${c.id}`); }}
      onBlur={salir} />
  );
}
