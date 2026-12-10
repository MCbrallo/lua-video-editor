// Lua · J, K y L de verdad (línea de tiempo). L reproduce hacia delante y cada pulsación más va a 2× y
// a 4×. J lo mismo hacia atrás. K para. Con K pulsada, J o L van lentas mientras se tienen pulsadas, como en Premiere.
// Hacia delante va el reproductor de siempre con su reloj, y a otra velocidad suena a trocitos que conservan el tono
// (Reproductor.grano). Hacia atrás el reproductor no sabe ir, así que se salta al fotograma que toca a ritmo con irA
// y suena un trocito en cada paso, como al arrastrar el cabezal.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Reproductor } from '../motor/reproductor';

const PASOS = [1, 2, 4];
const LENTO = 0.25;

export type Marcha = { dir: 1 | -1; vel: number } | null;

export function useMarcha(p: {
  rep: React.MutableRefObject<Reproductor | null>;
  /** el cabezal de verdad: desde ahí arranca la marcha */
  cabezal: () => number;
  irA: (f: number) => void;
  fps: number;
  setSonando: (v: boolean) => void;
}) {
  const [marcha, setMarcha] = useState<Marcha>(null);
  const actual = useRef<Marcha>(null);
  const kPulsada = useRef(false);
  const atras = useRef<{ id: number; ultimo: number } | null>(null);
  const pr = useRef(p); pr.current = p;

  const pararAtras = () => { if (atras.current) { cancelAnimationFrame(atras.current.id); atras.current = null; } };
  const poner = (m: Marcha) => { actual.current = m; setMarcha(m); };

  /** Para cualquier marcha (K, espacio, o porque el cabezal se ha movido por otro lado) */
  const parar = useCallback(() => {
    pararAtras();
    const R = pr.current.rep.current;
    if (actual.current && R?.reproduciendo) { R.parar(); pr.current.setSonando(false); }
    poner(null);
  }, []);

  const arrancar = useCallback(async (m: NonNullable<Marcha>) => {
    const { rep, cabezal, irA, fps, setSonando } = pr.current;
    const R = rep.current; if (!R) return;
    pararAtras();
    if (R.reproduciendo) R.parar();
    const k = cabezal();
    poner(m);
    if (m.dir > 0) {
      if (R.f !== k) { irA(k); await R.irA(k); }
      if (R.f >= R.sec.duracion_f - 2) await R.irA(0);
      R.velocidad = m.vel;
      try { await R.reproducir(); setSonando(true); } catch { poner(null); return; }
      // al llegar al final el reproductor para solo: la marcha también
      const mira = () => { if (!R.reproduciendo) { setSonando(false); if (actual.current === m) poner(null); } else requestAnimationFrame(mira); };
      requestAnimationFrame(mira);
      return;
    }
    // hacia atrás: saltos a ritmo. Si otro mueve el cabezal (un clic en la regla), la marcha se suelta
    setSonando(false);
    const t0 = performance.now();
    const estado = { id: 0, ultimo: k, oido: 0 };
    atras.current = estado;
    const paso = () => {
      if (atras.current !== estado) return;
      if (R.destino !== null && R.destino !== estado.ultimo) { atras.current = null; poner(null); return; }
      const f = Math.max(0, k - Math.floor(((performance.now() - t0) / 1000) * fps * m.vel));
      if (f !== estado.ultimo) { estado.ultimo = f; void R.irA(f); }
      // el sonido hacia atrás, a trocitos al ritmo, como al arrastrar el cabezal
      const ahora = performance.now();
      if (ahora - estado.oido >= 45) { estado.oido = ahora; R.grano(f); }
      if (f <= 0) { atras.current = null; poner(null); return; }
      estado.id = requestAnimationFrame(paso);
    };
    estado.id = requestAnimationFrame(paso);
  }, []);

  /** J (dir −1) o L (dir 1). Otra pulsación en la misma dirección sube la velocidad; con K pulsada, lento */
  const tecla = useCallback((dir: 1 | -1, repetida: boolean) => {
    if (repetida) return;
    if (kPulsada.current) { void arrancar({ dir, vel: LENTO }); return; }
    const m = actual.current;
    const i = m && m.dir === dir ? PASOS.indexOf(m.vel) : -1;
    void arrancar({ dir, vel: PASOS[Math.min(PASOS.length - 1, i + 1)] });
  }, [arrancar]);

  // K repetida al tenerla pulsada no para la marcha lenta que se haya puesto con ella
  const k = useCallback((repetida: boolean) => { kPulsada.current = true; if (!repetida) parar(); }, [parar]);

  // soltar K, o soltar J o L con K pulsada, para la marcha lenta
  useEffect(() => {
    const suelta = (e: KeyboardEvent) => {
      const t = e.key.toLowerCase();
      if (t === 'k') kPulsada.current = false;
      if ((t === 'j' || t === 'l') && actual.current?.vel === LENTO) parar();
      if (t === 'k' && actual.current?.vel === LENTO) parar();
    };
    const fuera = () => { kPulsada.current = false; };
    window.addEventListener('keyup', suelta);
    window.addEventListener('blur', fuera);
    return () => { window.removeEventListener('keyup', suelta); window.removeEventListener('blur', fuera); pararAtras(); };
  }, [parar]);

  const texto = marcha ? `${marcha.dir < 0 ? 'Atrás' : 'Adelante'} ${marcha.vel === LENTO ? 'lento' : `${marcha.vel}×`}` : null;
  return { marcha, texto, tecla, k, parar };
}
