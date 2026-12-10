// Lua · velocidad en curva. Los preajustes de CapCut en un
// desplegable y la curva a mano con puntos en una gráfica de velocidad (de 0,1× a 10×, en escala logarítmica). Se ve
// lo que va a durar antes de aplicarla. La lógica y la regla del último fotograma están en proyecto/velocidad_curva.ts.
import { useRef, useState, type PointerEvent as EvPuntero } from 'react';
import Dialogo from '../ui/Dialogo';
import Desplegable from '../ui/Desplegable';
import { numTexto } from '../ui/Fila';
import { duracion } from '../ui/formatoTiempo';
import { Ic } from './iconos';
import type { CurvaVel, Proyecto, SecuenciaP } from '../proyecto/modelo';
import * as op from '../proyecto/ops';
import { PREAJUSTES_VEL, VEL_MAX, VEL_MIN, mediaDe, ponerCurva, velEn } from '../proyecto/velocidad_curva';
import '../estilos/tiempo.css';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;
const AN = 640, AL = 300, IZ = 46, DE = 16, AR = 14, AB = 24;
const LOG0 = Math.log10(VEL_MIN), LOG1 = Math.log10(VEL_MAX);
const velTexto = (v: number) => `${numTexto(v, v < 1 ? 0.01 : 0.1)}×`;

export function CurvasVelocidad({ P, cid, hacer, avisar, cerrar }: { P: Proyecto; cid: string; hacer: Hacer; avisar: (t: string) => void; cerrar: () => void }) {
  const s = P.secuencias[0], c0 = op.clip(s, cid);
  // el vídeo manda: si se eligió su audio, la curva va al vídeo
  const c = c0?.enlace && s.pistas.find((x) => x.id === c0.pista)?.tipo === 'audio' ? op.clip(s, c0.enlace) ?? c0 : c0;
  const fps = s.formato.fps[0] / s.formato.fps[1];
  const [tipo, setTipo] = useState(c?.curvaVel?.tipo ?? 'montaje');
  const [puntos, setPuntos] = useState<[number, number][]>(() => c?.curvaVel?.puntos.map((x) => [...x] as [number, number]) ?? PREAJUSTES_VEL[0].puntos.map((x) => [...x] as [number, number]));
  const [audio, setAudio] = useState<'tono' | 'silencio'>(c?.curvaVel?.audio ?? 'tono');
  const [sel, setSel] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const arr = useRef<number | null>(null);
  if (!c) return null;
  const r = c.recurso ? P.recursos[c.recurso] : undefined;
  const vale = r?.tipo === 'video' && !c.congelado && c.dur >= 2;
  // lo que lee el clip no cambia: la duración nueva sale de la velocidad media
  const tramo = (c.dur - 1) * (c.velocidad ?? 1);
  const durNueva = Math.max(2, Math.round(tramo / Math.max(0.01, mediaDe(puntos))) + 1);
  const X = (u: number) => IZ + u * (AN - IZ - DE), Y = (v: number) => AR + (1 - (Math.log10(v) - LOG0) / (LOG1 - LOG0)) * (AL - AR - AB);
  const deX = (x: number) => Math.max(0, Math.min(1, (x - IZ) / (AN - IZ - DE)));
  const deY = (y: number) => Math.max(VEL_MIN, Math.min(VEL_MAX, 10 ** (LOG0 + (1 - (y - AR) / (AL - AR - AB)) * (LOG1 - LOG0))));
  const ruta = Array.from({ length: 201 }, (_, k) => `${k ? 'L' : 'M'}${X(k / 200).toFixed(1)} ${Y(velEn(puntos, k / 200)).toFixed(1)}`).join('');
  const punto = (e: { clientX: number; clientY: number }) => { const b = svg.current!.getBoundingClientRect(); return [((e.clientX - b.left) / b.width) * AN, ((e.clientY - b.top) / b.height) * AL]; };
  const aMano = (p: [number, number][]) => { setPuntos(p); setTipo('mano'); };
  const mover = (e: EvPuntero) => {
    const k = arr.current; if (k === null) return;
    const [x, y] = punto(e), p = puntos.map((q) => [...q] as [number, number]);
    // los de los extremos se quedan en el principio y el final; los de en medio, sin cruzarse
    const u = k === 0 ? 0 : k === p.length - 1 ? 1 : Math.max(p[k - 1][0] + 0.02, Math.min(p[k + 1][0] - 0.02, deX(x)));
    p[k] = [u, Math.round(deY(y) * 100) / 100];
    aMano(p);
  };
  const aplicar = (curva: CurvaVel | null) => {
    hacer(curva ? 'Velocidad en curva' : 'Quitar la curva de velocidad', (sq, PP) => ponerCurva(sq, c.id, curva, PP.recursos, fps));
    avisar(curva ? `Velocidad en curva. Dura ${duracion(durNueva / fps)}` : 'Velocidad constante otra vez');
    cerrar();
  };
  const marcas = [0.1, 0.25, 0.5, 1, 2, 4, 10];
  return (
    <Dialogo titulo="Velocidad en curva" onCerrar={cerrar} ancho={900} prueba="vel-curva"
      pie={<>
        {c.curvaVel && <button className="btn izq" data-prueba="vel-curva-quitar" onClick={() => aplicar(null)}>{Ic.restaurar(14)} Quitar la curva</button>}
        <button className="btn alto" onClick={cerrar}>Cancelar</button>
        <button className="btn principal alto" data-prueba="vel-curva-aplicar" disabled={!vale} onClick={() => aplicar({ tipo, puntos, audio })}>Aplicar</button>
      </>}>
      <div className="tc-cuerpo">
        <div className="tc-lado">
          <div>
            <div className="etq">Forma</div>
            <Desplegable className="campo" aria-label="Forma de la curva" data-prueba="vel-curva-forma" value={tipo}
              onChange={(e) => { const p = PREAJUSTES_VEL.find((x) => x.id === e.target.value); if (p) { setTipo(p.id); setPuntos(p.puntos.map((x) => [...x] as [number, number])); setSel(null); } }}>
              {PREAJUSTES_VEL.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
              {tipo === 'mano' && <option value="mano">A mano</option>}
            </Desplegable>
            <div className="tc-pista">{PREAJUSTES_VEL.find((x) => x.id === tipo)?.tip ?? 'Tus puntos. Arrástralos, o doble clic para poner otro'}</div>
          </div>
          <div>
            <div className="etq">Sonido</div>
            <Desplegable className="campo" aria-label="Sonido con la curva" data-prueba="vel-curva-audio" value={audio} onChange={(e) => setAudio(e.target.value as 'tono' | 'silencio')}>
              <option value="tono">Sigue la curva, el tono cambia</option>
              <option value="silencio">Sin sonido en este clip</option>
            </Desplegable>
          </div>
          <div className="tc-dato" data-prueba="vel-curva-dura">
            Ahora dura <b>{duracion(c.dur / fps)}</b>. Con la curva, <b>{duracion(durNueva / fps)}</b>.<br />
            Lee el mismo tramo del vídeo, de {velTexto(Math.min(...puntos.map((x) => x[1])))} a {velTexto(Math.max(...puntos.map((x) => x[1])))}.
          </div>
          {sel !== null && puntos[sel] && <div className="tc-dato">Punto {sel + 1}: <b>{velTexto(puntos[sel][1])}</b> al {Math.round(puntos[sel][0] * 100)} % del clip</div>}
          <div className="tc-botones">
            <button className="btn" data-prueba="vel-curva-quitar-punto" disabled={sel === null || sel === 0 || sel === puntos.length - 1}
              onClick={() => { if (sel === null) return; aMano(puntos.filter((_, k) => k !== sel)); setSel(null); }}>{Ic.papelera(14)}Quitar el punto</button>
            <button className="btn" onClick={() => { aMano([[0, 1], [1, 1]]); setSel(null); }}>{Ic.restaurar(14)}Empezar recta, a 1×</button>
          </div>
          {!vale && <div className="tc-dato">La curva va en clips de vídeo que no estén congelados.</div>}
        </div>
        <div className="tc-grafica">
          <svg ref={svg} viewBox={`0 0 ${AN} ${AL}`} data-prueba="vel-curva-grafica" onPointerMove={mover} onPointerUp={() => { arr.current = null; }} onPointerCancel={() => { arr.current = null; }}
            onDoubleClick={(e) => {
              const [x, y] = punto(e), u = deX(x);
              if (puntos.some((q) => Math.abs(q[0] - u) < 0.03)) return;
              const p = [...puntos, [u, Math.round(deY(y) * 100) / 100] as [number, number]].sort((a, b) => a[0] - b[0]);
              aMano(p); setSel(p.findIndex((q) => q[0] === u));
            }}>
            {marcas.map((v) => <g key={v}><line className={`rej ${v === 1 ? 'cero' : ''}`} x1={IZ} x2={AN - DE} y1={Y(v)} y2={Y(v)} />
              <text className="eje" x={IZ - 6} y={Y(v) + 3.5} textAnchor="end">{velTexto(v)}</text></g>)}
            {[0, 0.25, 0.5, 0.75, 1].map((u) => <g key={`u${u}`}><line className="rej" x1={X(u)} x2={X(u)} y1={AR} y2={AL - AB} />
              <text className="eje" x={X(u)} y={AL - 8} textAnchor="middle">{numTexto((u * durNueva) / fps, 0.1)} s</text></g>)}
            <path className="relleno" d={`${ruta}L${X(1)} ${AL - AB}L${X(0)} ${AL - AB}z`} />
            <path className="curva" d={ruta} />
            {puntos.map((q, k) => <circle key={k} className={`clave ${k === sel ? 'sel' : ''}`} cx={X(q[0])} cy={Y(q[1])} r={6} data-prueba={`vel-punto-${k}`}
              onPointerDown={(e) => { e.stopPropagation(); setSel(k); svg.current!.setPointerCapture(e.pointerId); arr.current = k; }} />)}
          </svg>
        </div>
      </div>
    </Dialogo>
  );
}
