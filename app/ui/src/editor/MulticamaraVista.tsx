// Lua · vista de ángulos de un clip multicámara. Las cámaras del grupo en una rejilla de dos por dos, en el mismo
// instante que el cabezal. El ángulo que se ve en la secuencia lleva un marco azul. Se cambia pulsando su cuarto o con
// las teclas 1 a 4, parado o reproduciendo. La rejilla es otra secuencia del motor y se pinta con la misma pintar().
import { colorTema } from '../ui/tema';
import { textoError } from '../ui/explicar';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { urlMedia } from '../api';
import { Reproductor } from '../motor/reproductor';
import type { Secuencia } from '../motor/tipos';
import type { Proyecto, SecuenciaP } from '../proyecto/modelo';
import { angulos, rejillaAngulos, quienHabla, aplicarMontaje, tramoMulticam } from '../proyecto/sincronizar';
import { senalDe } from './MediosPanel';
import Desplegable from '../ui/Desplegable';
import { Ic } from './iconos';

const W = 960, H = 540;

export function MulticamaraVista(p: {
  P: Proyecto; grupo: string | null; t: number | null; angulo: number | null; fps: number; visible: boolean; conmutador: ReactNode;
  elegir: (angulo: number) => void;
  /** para montar por quién habla: la secuencia, deshacer de una vez, el cabezal y los avisos */
  s?: SecuenciaP; hacer?: (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void) => void; cabezal?: () => number; avisar?: (t: string) => void;
}) {
  const g = p.grupo ? p.P.grupos?.[p.grupo] : undefined;
  const lienzo = useRef<HTMLCanvasElement>(null);
  const rep = useRef<Reproductor | null>(null);
  const rej = g ? rejillaAngulos(p.P, g, p.fps, W, H) : null;
  const clave = g ? `${p.grupo}:${g.miembros.map((m) => `${m.recurso}@${m.d}`).join(',')}` : '';

  useEffect(() => {
    if (!g || !rej || !lienzo.current) return;
    const sec: Secuencia = { ancho: W, alto: H, fps: p.fps, duracion_f: rej.duracion_f, video: rej.video, imagenes: [], textos: [], audio: [], master_db: 0, fondo: colorTema('--oscuro2') };
    const R = new Reproductor(lienzo.current, sec, W, H, (rid) => urlMedia(rid, 'proxy'), () => null);
    rep.current = R;
    void R.actualizar(sec).then(() => R.irA(Math.round((p.t ?? 0) * p.fps))).catch(() => { /* sin imagen se queda gris */ });
    return () => { R.cerrar(); if (rep.current === R) rep.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, p.fps]);
  // sigue al cabezal de la secuencia. Si llega otro mientras pinta, el reproductor se queda solo con el último
  useEffect(() => { if (p.visible && p.t !== null) void rep.current?.irA(Math.round(p.t * p.fps)); }, [p.t, p.visible, p.fps]);

  const area = useRef<HTMLDivElement>(null);
  const [caja, setCaja] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = area.current; if (!el) return;
    const ro = new ResizeObserver(() => setCaja({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  let h = Math.max(0, caja.h - 24), w = (h * W) / H;
  if (w > caja.w - 24) { w = Math.max(0, caja.w - 24); h = (w * H) / W; }
  const cams = g ? angulos(p.P, g).slice(0, 4) : [];
  // montar por quién habla: plano mínimo y plano general para cuando hablan dos o nadie. Se recuerdan en este equipo
  const [minimo, setMinimo] = useState(() => { try { return Number(localStorage.getItem('montaxe.mcMinimo')) || 2; } catch { return 2; } });
  const [general, setGeneral] = useState('no');
  const [montando, setMontando] = useState(false);
  useEffect(() => { try { localStorage.setItem('montaxe.mcMinimo', String(minimo)); } catch { /* sin almacenamiento */ } }, [minimo]);
  const montar = async () => {
    if (!g || !p.s || !p.hacer || !p.cabezal) return;
    const f0 = p.cabezal(), r = tramoMulticam(p.s, p.P, f0, p.fps);
    if (!r) { p.avisar?.('Pon el cabezal sobre el clip multicámara'); return; }
    const todos = angulos(p.P, g);
    if (!todos.some((m) => p.P.recursos[m.recurso]?.medidas.tiene_audio)) { p.avisar?.('Las cámaras no tienen sonido propio. Hace falta para saber quién habla'); return; }
    setMontando(true);
    try {
      // el sonido de cada cámara, ya bajado a 2 kHz por el servidor (el mismo que para sincronizar)
      const sen = await Promise.all(todos.map((m) => (p.P.recursos[m.recurso]?.medidas.tiene_audio ? senalDe(m.recurso) : Promise.resolve(null))));
      const T1 = r.G0 + (r.F1 - r.F0) / p.fps;
      const cortes = quienHabla(sen.map((x) => x?.datos ?? null), todos.map((m) => m.d), todos.map((m) => p.P.recursos[m.recurso]?.medidas.duracion ?? 0), 2000, r.G0, T1,
        { minimo, general: general === 'no' ? null : Number(general) });
      let res = { planos: 0, saltados: 0 };
      // una sola transacción: Ctrl+Z lo deshace entero
      p.hacer('Montar por quién habla', (sq, PP) => { res = aplicarMontaje(sq, PP, f0, cortes, p.fps); });
      p.avisar?.(`${res.planos} ${res.planos === 1 ? 'plano' : 'planos'} por quién habla${res.saltados ? `. ${res.saltados} sin imagen se quedaron como estaban` : ''}. Retócalos con 1 a 4 o deshaz con Ctrl+Z`);
    } catch (e: any) { p.avisar?.(textoError(e, 'montar por quién habla')); }
    finally { setMontando(false); }
  };

  return (
    <section className="visor angulos" aria-label="Ángulos" data-prueba="vista-angulos" style={p.visible ? undefined : { visibility: 'hidden' }}>
      <div className="visor-barra">
        {p.conmutador}
        <span className="vf-nombre">{g ? `${g.nombre}, ${cams.length} ${cams.length === 1 ? 'cámara' : 'cámaras'}` : 'Sin clip multicámara'}</span>
        <div className="vb-der"><span className="vf-dato">Cambia con 1 a 4 o pulsando un ángulo</span></div>
      </div>
      <div className="visor-cuerpo">
        <div className="lienzo" ref={area}>
          <div className="marco" style={{ width: w, height: h }}>
            <canvas ref={lienzo} data-prueba="lienzo-angulos" />
            {rej && cams.map((m, i) => (
              <button key={m.recurso + i} className={`va-cuarto ${p.angulo === i ? 'activo' : ''}`} data-prueba={`angulo-${i + 1}`}
                style={{ left: `${((i % rej.cols) / rej.cols) * 100}%`, top: `${(Math.floor(i / rej.cols) / rej.filas) * 100}%`, width: `${100 / rej.cols}%`, height: `${100 / rej.filas}%` }}
                aria-label={`Ángulo ${i + 1}, ${p.P.recursos[m.recurso]?.nombre}`} data-tip={`Cortar a ${p.P.recursos[m.recurso]?.nombre} en el cabezal`} data-atajo={String(i + 1)}
                onClick={() => p.elegir(i)}>
                <span className="va-num num">{i + 1}</span>
                <span className="va-nombre">{p.P.recursos[m.recurso]?.nombre}</span>
                {p.t !== null && (p.t < m.d || p.t > m.d + (p.P.recursos[m.recurso]?.medidas.duracion ?? 0)) && <span className="va-sin">Sin imagen en este momento</span>}
              </button>
            ))}
          </div>
          {!g && <div className="va-vacio">Sincroniza dos cámaras en Medios y ponlas como clip multicámara. Luego elige aquí el ángulo.</div>}
        </div>
      </div>
      <div className="transporte va-pie">
        <span className="vf-dato va-estado cortar" data-tip={p.angulo === null ? 'Pon el cabezal sobre un clip multicámara para cortar entre ángulos' : undefined}>{p.angulo !== null ? `En la secuencia, ángulo ${p.angulo + 1}` : 'Fuera del clip'}</span>
        {g && p.hacer && (
          <div className="va-montar">
            <Desplegable className="campo peq" aria-label="Plano mínimo" data-prueba="mc-minimo" value={String(minimo)}
              data-tip="Lo que dura como poco cada plano antes de cortar a otro" onChange={(e) => setMinimo(Number(e.target.value))}>
              {[1, 1.5, 2, 3, 4, 5].map((x) => <option key={x} value={String(x)}>Mínimo {String(x).replace('.', ',')} s</option>)}
            </Desplegable>
            <Desplegable className="campo peq" aria-label="Plano general" data-prueba="mc-general" value={general}
              data-tip="Qué se ve cuando hablan dos a la vez o no habla nadie" onChange={(e) => setGeneral(e.target.value)}>
              <option value="no">Sin general</option>
              {cams.map((m, i) => <option key={i} value={String(i)}>General, ángulo {i + 1}</option>)}
            </Desplegable>
            <button className="btn bajo claro" data-prueba="montar-quien-habla" disabled={montando || p.angulo === null}
              data-tip="Corta el clip multicámara del cabezal al ángulo de quien habla en cada momento. Se deshace entero con Ctrl+Z"
              onClick={() => void montar()}>{montando ? <span className="giro" /> : Ic.microfono(14)} Montar por quién habla</button>
          </div>
        )}
      </div>
    </section>
  );
}
