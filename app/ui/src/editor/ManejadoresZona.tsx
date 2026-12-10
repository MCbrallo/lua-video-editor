// Lua · colocar en el visor los efectos que miran a una zona del clip. «Zoom a una zona» con dos
// rectángulos, el encuadre de partida y el de llegada, que se arrastran y se escalan por las esquinas. «Foco» con el
// rectángulo que queda iluminado y «Lupa» con su círculo. Escriben los parámetros del efecto en el cabezal: si el
// parámetro ya tiene claves, cambia o pone la del cabezal (como el inspector).
//
// Las zonas van en fracciones del clip (0 a 1, y hacia abajo), como las lee el sombreador con enCapa(). Se dibujan
// dentro de un recuadro con la caja del clip (girada si el clip gira), así un clip movido o girado lleva su zona.
// El zoom se coloca sobre el clip sin acercar: el visor pinta debajo la secuencia sin ese efecto (Visor.tsx).
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Caja } from './Manejadores';
import { EFECTO } from '../motor/efectos';
import { ponerParam, valoresEn, type Param } from '../motor/efectosParams';
import { intensidadEn } from '../motor/pintar';
import type { Clip, Proyecto, SecuenciaP } from '../proyecto/modelo';
import { clip as buscar } from '../proyecto/ops';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;
export type TipoZona = 'zona' | 'foco' | 'lupa';
export const ZONAS = new Set<string>(['zona', 'foco', 'lupa']);

// ---- qué herramienta está abierta: la abre el inspector (o la biblioteca de efectos) y la pinta el visor
let actual: { id: string; tipo: TipoZona } | null = null;
const oyentes = new Set<() => void>();
const avisar = () => oyentes.forEach((f) => f());
export function abrirZona(id: string, tipo: string) { if (ZONAS.has(tipo)) { actual = { id, tipo: tipo as TipoZona }; avisar(); } }
export function cerrarZona() { if (actual) { actual = null; avisar(); } }
export function useZona() {
  return useSyncExternalStore((f) => { oyentes.add(f); return () => { oyentes.delete(f); }; }, () => actual);
}

const NOMBRE: Record<TipoZona, string> = { zona: 'Zoom a una zona', foco: 'Foco', lupa: 'Lupa' };
const AYUDA: Record<TipoZona, string> = {
  zona: 'Arrastra los dos encuadres. Las esquinas acercan o alejan',
  foco: 'Arrastra la zona que queda iluminada. Las esquinas cambian su tamaño, con Mayús sin deformarla',
  lupa: 'Arrastra la lupa adonde mira. El tirador del borde cambia su tamaño',
};

const lim = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function ZonaEfecto(p: {
  caja: Caja | null; escala: number; W: number; H: number; c: Clip; tipo: TipoZona; hacer: Hacer; cabezal: () => number; cerrar: () => void;
}) {
  const capa = useRef<HTMLDivElement>(null);
  const { c, tipo, escala: k } = p;
  const e = c.efectos?.find((x) => x.tipo === tipo), def = EFECTO.get(tipo);
  useEffect(() => {
    const t = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); p.cerrar(); } };
    window.addEventListener('keydown', t); return () => window.removeEventListener('keydown', t);
  }, [p]);
  const barra = (
    <div className="zn-barra" onPointerDown={(ev) => ev.stopPropagation()}>
      <b>{NOMBRE[tipo]}</b>
      <span className="zn-ayuda">{p.caja ? AYUDA[tipo] : 'Pon el cabezal sobre el clip para colocarlo'}</span>
      <button className="btn mini" data-prueba="zona-listo" onClick={p.cerrar}>Listo</button>
    </div>
  );
  if (!e || !def || !p.caja) return <div className="zn-capa" ref={capa}>{barra}</div>;
  const caja = p.caja;
  // el fotograma del clip donde se escribe: el del cabezal pedido
  const relAhora = () => lim(p.cabezal() - c.en, 0, c.dur - 1);
  const v = valoresEn(def.params, e.p, relAhora());
  const i = Math.max(0.01, intensidadEn(e, relAhora()));
  const param = (id: string) => def.params!.find((x) => x.id === id)!;
  const poner = (etiqueta: string, cambios: Record<string, number>, clave: string) => {
    const rel = relAhora();
    p.hacer(etiqueta, (sq) => {
      const y = buscar(sq, c.id)?.efectos?.find((x) => x.tipo === tipo); if (!y) return;
      let o = y.p;
      for (const [id, x] of Object.entries(cambios)) { const q: Param = param(id); o = ponerParam(o, q, rel, lim(x, q.min ?? -Infinity, q.max ?? Infinity)); }
      if (o) y.p = o; else delete y.p;
    }, clave);
  };
  /** El punto del ratón dentro del clip, de 0 a 1 en cada eje (quitando el giro del clip) */
  const local = (ev: { clientX: number; clientY: number }) => {
    const r = capa.current!.getBoundingClientRect(), a = (-caja.rot * Math.PI) / 180;
    const dx = ev.clientX - (r.left + caja.cx * k), dy = ev.clientY - (r.top + caja.cy * k);
    return { x: (dx * Math.cos(a) - dy * Math.sin(a)) / (caja.w * k) + 0.5, y: (dx * Math.sin(a) + dy * Math.cos(a)) / (caja.h * k) + 0.5 };
  };
  const arrastrar = (ev: React.PointerEvent, mover: (q: { x: number; y: number }, q0: { x: number; y: number }, e2: PointerEvent) => void) => {
    if (ev.button !== 0) return;
    ev.stopPropagation(); ev.preventDefault();
    const q0 = local(ev);
    const m = (e2: PointerEvent) => mover(local(e2), q0, e2);
    const s = () => { window.removeEventListener('pointermove', m); window.removeEventListener('pointerup', s); };
    window.addEventListener('pointermove', m); window.addEventListener('pointerup', s);
  };
  const clave = (n: string) => `zona-${n}-${c.id}-${Date.now()}`;
  const esquinas = (al: (q: { x: number; y: number }, e2: PointerEvent) => void, n: string) => (['nw', 'ne', 'sw', 'se'] as const).map((q) => (
    <span key={q} className={`man-esq ${q}`} data-prueba={`zona-${n}-${q}`} onPointerDown={(ev) => arrastrar(ev, (pt, _q0, e2) => al(pt, e2))} />
  ));
  const pct = (x: number) => `${x * 100}%`;
  let cuerpo: React.ReactNode = null;

  if (tipo === 'zona') {
    /** un encuadre: centro y aumento, con el centro donde el efecto lo deja (sin ver bordes) */
    const encuadre = (n: 'partida' | 'llegada') => {
      const ida = n === 'partida', ax = ida ? 'x0' : 'x', ay = ida ? 'y0' : 'y', az = ida ? 'aumento0' : 'aumento';
      const Z = Math.max(1, 1 + (v[az] - 1) * i), m = 0.5 / Z;
      const cx = lim(v[ax], m, 1 - m), cy = lim(v[ay], m, 1 - m);
      const kc = clave(n);
      const mover = (ev: React.PointerEvent) => { const x0 = cx, y0 = cy; arrastrar(ev, (q, q0) => {
        poner(ida ? 'Mover la partida del zoom' : 'Mover la llegada del zoom', { [ax]: lim(x0 + q.x - q0.x, m, 1 - m), [ay]: lim(y0 + q.y - q0.y, m, 1 - m) }, kc); }); };
      // la mitad del lado en fracción del clip es 0,5/Z en los dos ejes (el encuadre tiene la forma del lienzo)
      const escalar = (q: { x: number }, _e: PointerEvent) => {
        const mitad = Math.max(Math.abs(q.x - cx), 0.01), Zn = lim(0.5 / mitad, 1, 1 + (4 - 1) * i);
        poner(ida ? 'Acercar la partida del zoom' : 'Acercar la llegada del zoom', { [az]: 1 + (Zn - 1) / i }, kc);
      };
      return (
        <div key={n} className={`zn-rect ${n}`} data-prueba={`zona-${n}`} style={{ left: pct(cx - m), top: pct(cy - m), width: pct(2 * m), height: pct(2 * m) }} onPointerDown={mover}>
          <span className="zn-etq">{ida ? 'Partida' : 'Llegada'}</span>
          {esquinas(escalar, n)}
        </div>
      );
    };
    cuerpo = <>{encuadre('partida')}{encuadre('llegada')}</>;
  } else if (tipo === 'foco') {
    const kc = clave('foco');
    cuerpo = (
      <div className="zn-rect llegada" data-prueba="zona-foco" style={{ left: pct(v.x - v.ancho / 2), top: pct(v.y - v.alto / 2), width: pct(v.ancho), height: pct(v.alto) }}
        onPointerDown={(ev) => { const x0 = v.x, y0 = v.y; arrastrar(ev, (q, q0) => poner('Mover el foco', { x: lim(x0 + q.x - q0.x, 0, 1), y: lim(y0 + q.y - q0.y, 0, 1) }, kc)); }}>
        {esquinas((q, e2) => {
          let an = Math.abs(q.x - v.x) * 2, al = Math.abs(q.y - v.y) * 2;
          // con Mayús guarda la forma que tenía
          if (e2.shiftKey) { const r = v.ancho / Math.max(0.01, v.alto), s = Math.max(an / r, al); an = s * r; al = s; }
          poner('Tamaño del foco', { ancho: an, alto: al }, kc);
        }, 'foco')}
      </div>
    );
  } else {
    // la lupa: un círculo de radio tamaño × lado corto del lienzo, en fracciones del clip en cada eje
    const U = Math.min(p.W, p.H), R = v.tamano * U, rx = R / caja.w, ry = R / caja.h, kc = clave('lupa');
    cuerpo = (
      <div className="zn-rect llegada redonda" data-prueba="zona-lupa" style={{ left: pct(v.x - rx), top: pct(v.y - ry), width: pct(2 * rx), height: pct(2 * ry) }}
        onPointerDown={(ev) => { const x0 = v.x, y0 = v.y; arrastrar(ev, (q, q0) => poner('Mover la lupa', { x: lim(x0 + q.x - q0.x, 0, 1), y: lim(y0 + q.y - q0.y, 0, 1) }, kc)); }}>
        <span className="man-esq e" data-prueba="zona-lupa-borde" onPointerDown={(ev) => arrastrar(ev, (q) => {
          const r = Math.hypot((q.x - v.x) * caja.w, (q.y - v.y) * caja.h);
          poner('Tamaño de la lupa', { tamano: r / U }, kc);
        })} />
      </div>
    );
  }
  return (
    <div className="zn-capa" ref={capa}>
      <div className="zn-clip" style={{ left: caja.cx * k - (caja.w * k) / 2, top: caja.cy * k - (caja.h * k) / 2, width: caja.w * k, height: caja.h * k, transform: `rotate(${caja.rot}deg)` }}>
        {cuerpo}
      </div>
      {barra}
    </div>
  );
}
