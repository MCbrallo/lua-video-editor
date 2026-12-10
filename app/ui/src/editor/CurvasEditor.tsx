// Lua · editor de curvas de los fotogramas clave. Un diálogo amplio,
// sin desplazamiento: a la izquierda la propiedad (desplegable), la clave elegida y su curva; a la derecha la gráfica
// del valor a lo largo del clip con sus claves y los tiradores Bézier de la clave elegida. Las curvas son las de
// motor/curvas.ts y los tiradores se guardan como «b:x1,y1,x2,y2», que valor() lee igual en la vista previa y en la
// exportación. Cada gesto es un paso de deshacer (arrastrar se junta en uno).
import { useMemo, useRef, useState, type PointerEvent as EvPuntero } from 'react';
import Dialogo from '../ui/Dialogo';
import Desplegable from '../ui/Desplegable';
import { leerNum, numTexto } from '../ui/Fila';
import { Ic } from './iconos';
import type { Clave, Curva, Transform } from '../motor/tipos';
import { valor } from '../motor/curvas';
import { EFECTO } from '../motor/efectos';
import { animable } from '../motor/efectosParams';
import type { Clip, Proyecto, SecuenciaP } from '../proyecto/modelo';
import * as op from '../proyecto/ops';
import '../estilos/tiempo.css';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;

/** Una propiedad que se puede animar: sus claves, su valor sin claves y cómo se enseña (vista = (v − desfase)·k) */
interface Prop { id: string; nombre: string; claves: Clave[] | undefined; def: number; k: number; desfase: number; unidad: string; poner: (c: Clip, cl: Clave[] | undefined) => void }

const TRANSFORM: [keyof Transform, string, number, number, number, string][] = [
  ['escala', 'Escala', 1, 0, 100, '%'], ['x', 'Horizontal', 0.5, 0.5, 100, '%'], ['y', 'Vertical', 0.5, 0.5, 100, '%'],
  ['rot', 'Rotación', 0, 0, 1, '°'], ['opacidad', 'Opacidad', 1, 0, 100, '%'], ['ancho', 'Ancho', 1, 0, 100, '%'],
];

/** Lo que se anima de un clip: su transformación y los parámetros de sus efectos */
export function propsDe(c: Clip): Prop[] {
  const o: Prop[] = [];
  for (const [k, nombre, def, desfase, esc, unidad] of TRANSFORM) {
    if (k === 'ancho' && !c.transform?.ancho) continue;
    o.push({ id: k, nombre, claves: c.transform?.[k], def, k: esc, desfase, unidad, poner: (x, cl) => {
      const t = { ...(x.transform ?? {}) };
      if (cl?.length) t[k] = cl; else delete t[k];
      if (Object.keys(t).length) x.transform = t; else delete x.transform;
    } });
  }
  (c.efectos ?? []).forEach((e, i) => {
    const d = EFECTO.get(e.tipo); if (!d || d.clase === 'obturador') return;
    o.push({ id: `ef${i}.intensidad`, nombre: `${d.nombre} · intensidad`, claves: e.p?.intensidad?.length ? e.p.intensidad : [[0, e.intensidad]], def: e.intensidad, k: 100, desfase: 0, unidad: '%',
      poner: (x, cl) => {
        const y = x.efectos?.[i]; if (!y) return;
        if (!cl || cl.length < 2) { if (cl?.length) y.intensidad = cl[0][1]; if (y.p) { const p = { ...y.p }; delete p.intensidad; y.p = p; } }
        else y.p = { ...(y.p ?? {}), intensidad: cl };
      } });
    for (const pa of d.params ?? []) {
      if (!animable(pa)) continue;
      o.push({ id: `ef${i}.${pa.id}`, nombre: `${d.nombre} · ${pa.nombre.toLowerCase()}`, claves: e.p?.[pa.id], def: pa.defecto, k: pa.escala ?? 1, desfase: 0, unidad: pa.unidad ?? '',
        poner: (x, cl) => { const y = x.efectos?.[i]; if (!y) return; const p = { ...(y.p ?? {}) }; if (cl?.length) p[pa.id] = cl; else delete p[pa.id]; y.p = p; } });
    }
  });
  return o;
}

/** Las curvas con nombre, en español. La curva de una clave rige el tramo que llega a ella */
const CURVAS: [string, [Curva, string][]][] = [
  ['Básicas', [['lineal', 'Recta'], ['ease_in_out', 'Suave en los dos lados'], ['ease_in', 'Arranca suave'], ['ease_out', 'Frena suave'], ['mantener', 'Se queda y salta']]],
  ['Más marcadas', [['ease_in_out_cubic', 'Suave en los dos, más marcada'], ['ease_in_cubic', 'Arranca muy suave'], ['ease_out_cubic', 'Frena muy suave'], ['ease_out_expo', 'Llega rápido y se posa']]],
  ['Con carácter', [['ease_out_back', 'Se pasa un poco y vuelve'], ['ease_out_elastic', 'Elástica'], ['ease_out_bounce', 'Rebota'], ['resorte', 'Resorte']]],
  ['Con nombre', [['suave', 'Suave'], ['salida_rapida', 'Salida rápida'], ['entrada_salida', 'Entrada y salida']]],
];

/** Los tiradores de una curva: los suyos si es «b:», y si no los de la cúbica que más se le parece (exactos para las
 *  polinómicas, que son Bézier con x recta) */
function tiradores(c: Curva | undefined): [number, number, number, number] {
  if (c && c.startsWith('b:')) return c.slice(2).split(',').map(Number) as [number, number, number, number];
  const t: Record<string, [number, number, number, number]> = {
    ease_in: [1 / 3, 0, 2 / 3, 1 / 3], ease_out: [1 / 3, 2 / 3, 2 / 3, 1], ease_in_out: [1 / 3, 0, 2 / 3, 1], ease_in_cubic: [1 / 3, 0, 2 / 3, 0],
    ease_out_cubic: [1 / 3, 1, 2 / 3, 1], ease_in_out_cubic: [0.65, 0, 0.35, 1], ease_out_expo: [0.16, 1, 0.3, 1], ease_out_back: [0.34, 1.56, 0.64, 1],
    suave: [0.25, 0.1, 0.25, 1], salida_rapida: [0.16, 1, 0.3, 1], entrada_salida: [0.65, 0, 0.35, 1],
  };
  return t[c ?? 'lineal'] ?? [1 / 3, 1 / 3, 2 / 3, 2 / 3];
}
/** Una clave más en fr (o la de fr con otro valor), en orden. A diferencia de ponerValor, con una sola clave añade otra:
 *  aquí se pone una clave para animar, no para cambiar el valor fijo */
const conOtraClave = (q: Clave[], fr: number, v: number): Clave[] => [...q.filter((k) => k[0] !== fr), [fr, v] as Clave].sort((a, b) => a[0] - b[0]);
const bez = (t: number[]) => `b:${t.map((x) => +x.toFixed(3)).join(',')}` as Curva;

// la gráfica, en unidades del SVG
const AN = 640, AL = 330, IZ = 46, DE = 14, AR = 14, AB = 24;

export function CurvasEditor({ P, cid, hacer, f, irA, cerrar }: { P: Proyecto; cid: string; hacer: Hacer; f: number; irA: (f: number) => void; cerrar: () => void }) {
  const s = P.secuencias[0], c = op.clip(s, cid);
  const props = useMemo(() => (c ? propsDe(c) : []), [c]);
  const [pid, setPid] = useState<string | null>(null);
  const prop = props.find((x) => x.id === pid) ?? props.find((x) => (x.claves?.length ?? 0) > 1) ?? props[0];
  const [sel, setSel] = useState(0);
  const svg = useRef<SVGSVGElement>(null);
  const arr = useRef<{ tipo: 'clave' | 'tir'; i: number; lado?: 0 | 1 } | null>(null);
  const rango = useRef<[number, number] | null>(null);
  if (!c || !prop) return (
    <Dialogo titulo="Curvas de las claves" onCerrar={cerrar} prueba="curvas" pie={<button className="btn principal alto" onClick={cerrar}>Listo</button>}>
      <p>Elige un clip de vídeo, imagen o rótulo para ver sus curvas.</p>
    </Dialogo>
  );
  const cl = prop.claves ?? [], n = cl.length, dur = Math.max(2, c.dur), i = Math.min(sel, Math.max(0, n - 1));
  const vista = (v: number) => (v - prop.desfase) * prop.k, deVista = (x: number) => x / prop.k + prop.desfase;
  // el rango vertical: las claves y lo que hace la curva entre ellas (un rebote se pasa), con aire
  const muestras = Array.from({ length: 161 }, (_, k) => { const fr = (k / 160) * (dur - 1); return [fr, valor(cl, fr, prop.def)] as const; });
  let lo = Math.min(...muestras.map((m) => vista(m[1]))), hi = Math.max(...muestras.map((m) => vista(m[1])));
  if (hi - lo < 1e-6) { const m = Math.max(10, Math.abs(lo) * 0.25); lo -= m; hi += m; }
  const aire = (hi - lo) * 0.14; lo -= aire; hi += aire;
  // mientras se arrastra, la escala se queda quieta: si siguiera al valor, la clave apenas se movería bajo el ratón
  if (rango.current) [lo, hi] = rango.current;
  const X = (fr: number) => IZ + (fr / (dur - 1)) * (AN - IZ - DE), Y = (v: number) => AR + (1 - (vista(v) - lo) / (hi - lo)) * (AL - AR - AB);
  const deX = (x: number) => ((x - IZ) / (AN - IZ - DE)) * (dur - 1), deY = (y: number) => deVista(lo + (1 - (y - AR) / (AL - AR - AB)) * (hi - lo));
  const ruta = muestras.map(([fr, v], k) => `${k ? 'L' : 'M'}${X(fr).toFixed(1)} ${Y(v).toFixed(1)}`).join('');
  const rel = f - c.en;
  const fps = s.formato.fps[0] / s.formato.fps[1];

  /** Cambia las claves de la propiedad en el clip de verdad (el de la secuencia de ahora) */
  const cambiar = (etiqueta: string, fn: (cl: Clave[]) => Clave[] | undefined, unir?: string) =>
    hacer(etiqueta, (sq) => { const x = op.clip(sq, cid); if (!x) return; const p = propsDe(x).find((y) => y.id === prop.id); if (!p) return; p.poner(x, fn(structuredClone(p.claves ?? []))); }, unir);
  const punto = (e: { clientX: number; clientY: number }) => { const r = svg.current!.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * AN, ((e.clientY - r.top) / r.height) * AL]; };

  const mover = (e: EvPuntero) => {
    const a = arr.current; if (!a) return;
    const [x, y] = punto(e);
    if (a.tipo === 'clave') {
      cambiar('Mover clave', (q) => {
        const ant = a.i > 0 ? q[a.i - 1][0] + 1 : 0, sig = a.i < q.length - 1 ? q[a.i + 1][0] - 1 : dur - 1;
        // la primera clave puede quedarse en 0 y la última llegar al final; sin cruzarse con las vecinas
        const fr = q.length === 1 ? q[0][0] : Math.round(Math.max(ant, Math.min(sig, deX(x))));
        q[a.i] = [fr, deY(y), ...q[a.i].slice(2)] as Clave;
        return q;
      }, `curva-${cid}-${prop.id}-${a.i}`);
      return;
    }
    // un tirador: el 1 sale de la clave de antes del tramo y el 2 llega a la clave del final
    const k = a.i, A = cl[k - 1], B = cl[k];
    if (!A || !B || B[0] === A[0] || Math.abs(B[1] - A[1]) < 1e-9) return;
    const tx = Math.max(0, Math.min(1, (deX(x) - A[0]) / (B[0] - A[0]))), ty = Math.max(-1.5, Math.min(2.5, (deY(y) - A[1]) / (B[1] - A[1])));
    cambiar('Curva a mano', (q) => {
      const t = tiradores(q[k][2] as Curva | undefined);
      if (a.lado === 0) { t[0] = tx; t[1] = ty; } else { t[2] = tx; t[3] = ty; }
      q[k] = [q[k][0], q[k][1], bez(t)];
      return q;
    }, `tir-${cid}-${prop.id}-${k}-${a.lado}`);
  };
  const soltar = () => { arr.current = null; rango.current = null; };

  // la curva elegida y los tiradores de los dos tramos que tocan la clave elegida
  const curvaSel = (cl[i]?.[2] as Curva | undefined) ?? 'lineal';
  const tramoTir = (k: number, lado: 0 | 1) => {
    const A = cl[k - 1], B = cl[k]; if (!A || !B || Math.abs(B[1] - A[1]) < 1e-9) return null;
    const t = tiradores(B[2] as Curva | undefined), o = lado === 0 ? A : B;
    const hx = A[0] + t[lado * 2] * (B[0] - A[0]), hy = A[1] + t[lado * 2 + 1] * (B[1] - A[1]);
    return { k, lado, x: X(hx), y: Y(hy), ox: X(o[0]), oy: Y(o[1]) };
  };
  const tirs = [tramoTir(i, 1), tramoTir(i + 1, 0)].filter((x): x is NonNullable<typeof x> => !!x);
  const conClave = cl.findIndex((x) => x[0] === rel) >= 0;
  const dentro = rel >= 0 && rel < c.dur;
  const unidad = (v: number) => `${numTexto(vista(v), Math.abs(prop.k) >= 100 ? 1 : 0.01)}${prop.unidad === '°' ? '°' : prop.unidad ? ` ${prop.unidad}` : ''}`;

  // la rejilla: cinco líneas de valor y una por segundo (o por cada pocos, si el clip es largo)
  const pasoS = [1, 2, 5, 10, 30, 60].find((x) => (dur / fps) / x <= 10) ?? 120;
  const segs = Array.from({ length: Math.floor((dur - 1) / fps / pasoS) + 1 }, (_, k) => k * pasoS);
  const lineasV = Array.from({ length: 5 }, (_, k) => lo + ((k + 0.5) / 5) * (hi - lo));
  return (
    <Dialogo titulo="Curvas de las claves" onCerrar={cerrar} ancho={900} prueba="curvas"
      pie={<>
        <span className="izq tc-pista">Doble clic en la gráfica pone una clave. Arrastra los tiradores para la curva a mano</span>
        <button className="btn principal alto" data-prueba="curvas-listo" onClick={cerrar}>Listo</button>
      </>}>
      <div className="tc-cuerpo">
        <div className="tc-lado">
          <div>
            <div className="etq">Propiedad</div>
            <Desplegable className="campo" aria-label="Propiedad" data-prueba="curvas-prop" value={prop.id} onChange={(e) => { setPid(e.target.value); setSel(0); }}>
              {props.map((x) => <option key={x.id} value={x.id}>{x.nombre}{(x.claves?.length ?? 0) > 1 ? `, ${x.claves!.length} claves` : ''}</option>)}
            </Desplegable>
          </div>
          {n > 1 ? <>
            <div>
              <div className="etq">Clave {i + 1} de {n}</div>
              <div className="tc-par">
                <input className="campo" aria-label="Segundo de la clave" data-prueba="curvas-tiempo" key={`t${prop.id}${i}${cl[i][0]}`} defaultValue={numTexto(cl[i][0] / fps, 0.01)}
                  onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                  onBlur={(e) => { const v = leerNum(e.target.value); if (v === null) return; cambiar('Mover clave', (q) => {
                    const ant = i > 0 ? q[i - 1][0] + 1 : 0, sig = i < q.length - 1 ? q[i + 1][0] - 1 : dur - 1;
                    q[i] = [Math.round(Math.max(ant, Math.min(sig, v * fps))), ...q[i].slice(1)] as Clave; return q; }); }} />
                <input className="campo" aria-label="Valor de la clave" data-prueba="curvas-valor" key={`v${prop.id}${i}${cl[i][1]}`} defaultValue={numTexto(vista(cl[i][1]), 0.01)}
                  onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                  onBlur={(e) => { const v = leerNum(e.target.value); if (v === null) return; cambiar('Valor de la clave', (q) => { q[i] = [q[i][0], deVista(v), ...q[i].slice(2)] as Clave; return q; }); }} />
              </div>
            </div>
            <div>
              <div className="etq">{i === 0 ? 'Curva, desde la primera clave no hay tramo' : 'Curva del tramo que llega a esta clave'}</div>
              <Desplegable className="campo" aria-label="Curva del tramo" data-prueba="curvas-curva" disabled={i === 0}
                value={curvaSel.startsWith('b:') ? 'mano' : curvaSel}
                onChange={(e) => { const v = e.target.value; if (v !== 'mano') cambiar('Curva', (q) => { q[i] = v === 'lineal' ? [q[i][0], q[i][1]] : [q[i][0], q[i][1], v as Curva]; return q; }); }}>
                {CURVAS.map(([g, xs]) => <optgroup key={g} label={g}>{xs.map(([id, nom]) => <option key={id} value={id}>{nom}</option>)}</optgroup>)}
                {curvaSel.startsWith('b:') && <option value="mano">A mano, con los tiradores</option>}
              </Desplegable>
            </div>
          </> : <div className="tc-dato">{n === 1 ? <>Tiene un valor fijo, <b>{unidad(cl[0][1])}</b>. Pon otra clave para animarlo.</> : <>Sin claves vale <b>{unidad(prop.def)}</b>. Pon dos claves para animarlo.</>}</div>}
          <div className="tc-botones">
            <button className="btn" data-prueba="curvas-poner" disabled={!dentro || conClave}
              data-tip={!dentro ? 'Pon el cabezal dentro del clip' : conClave ? 'Ya hay una clave en el cabezal' : undefined}
              onClick={() => { cambiar('Poner clave', (q) => conOtraClave(q, rel, valor(q, rel, prop.def))); setSel(cl.filter((x) => x[0] < rel).length); }}>
              {Ic.mas(14)}Clave en el cabezal</button>
            <button className="btn" data-prueba="curvas-quitar" disabled={!n}
              onClick={() => { cambiar('Quitar clave', (q) => { q.splice(i, 1); return q.length ? q : undefined; }); setSel(Math.max(0, i - 1)); }}>{Ic.papelera(14)}Quitar esta clave</button>
            <button className="btn" disabled={!n} onClick={() => irA(c.en + cl[i][0])}>{Ic.cursor(14)}Llevar el cabezal a la clave</button>
          </div>
        </div>
        <div className="tc-grafica">
          <svg ref={svg} viewBox={`0 0 ${AN} ${AL}`} data-prueba="curvas-grafica" onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar}
            onDoubleClick={(e) => {
              const [x] = punto(e), fr = Math.round(Math.max(0, Math.min(dur - 1, deX(x))));
              if (cl.some((q) => q[0] === fr)) return;
              cambiar('Poner clave', (q) => conOtraClave(q, fr, valor(q, fr, prop.def)));
              setSel(cl.filter((q) => q[0] < fr).length);
            }}>
            {lineasV.map((v, k) => <g key={`h${k}`}><line className="rej" x1={IZ} x2={AN - DE} y1={Y(deVista(v))} y2={Y(deVista(v))} />
              <text className="eje" x={IZ - 6} y={Y(deVista(v)) + 3.5} textAnchor="end">{numTexto(v, Math.abs(hi - lo) < 5 ? 0.01 : 1)}</text></g>)}
            {segs.map((t) => <g key={`v${t}`}><line className="rej" x1={X(t * fps)} x2={X(t * fps)} y1={AR} y2={AL - AB} />
              <text className="eje" x={X(t * fps)} y={AL - 8} textAnchor="middle">{t} s</text></g>)}
            {dentro && <line className="cabezal" x1={X(rel)} x2={X(rel)} y1={AR} y2={AL - AB} />}
            <path className="relleno" d={`${ruta}L${X(dur - 1)} ${AL - AB}L${X(0)} ${AL - AB}z`} />
            <path className="curva" d={ruta} />
            {tirs.map((t) => <g key={`t${t.k}${t.lado}`}>
              <line className="brazo" x1={t.ox} y1={t.oy} x2={t.x} y2={t.y} />
              <rect className="tirador" x={t.x - 4.5} y={t.y - 4.5} width={9} height={9} rx={2} data-prueba={`curvas-tir-${t.lado}`}
                onPointerDown={(e) => { e.stopPropagation(); svg.current!.setPointerCapture(e.pointerId); arr.current = { tipo: 'tir', i: t.k, lado: t.lado as 0 | 1 }; rango.current = [lo, hi]; }} />
            </g>)}
            {cl.map((q, k) => <circle key={k} className={`clave ${k === i ? 'sel' : ''}`} cx={X(q[0])} cy={Y(q[1])} r={6} data-prueba={`curvas-clave-${k}`}
              onPointerDown={(e) => { e.stopPropagation(); setSel(k); svg.current!.setPointerCapture(e.pointerId); arr.current = { tipo: 'clave', i: k }; rango.current = [lo, hi]; }} />)}
          </svg>
        </div>
      </div>
    </Dialogo>
  );
}
