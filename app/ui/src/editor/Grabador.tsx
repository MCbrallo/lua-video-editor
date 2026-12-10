// Lua · panel de grabar voz. Se abre sobre el visor. Elige micrófono, enseña el nivel, cuenta 3, 2, 1 y graba
// mientras corre el vídeo desde el cabezal. Al parar, la toma va a la carpeta del proyecto y a una pista de voz justo
// donde empezó. Escape cancela sin guardar nada.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { Reproductor } from '../motor/reproductor';
import { Grabadora, wav } from './grabar';
import { Ic } from './iconos';
import Desplegable from '../ui/Desplegable';
import { explicar, textoError, MostrarError, type ErrorPanel } from '../ui/explicar';

type Fase = 'abriendo' | 'listo' | 'cuenta' | 'grabando' | 'guardando' | 'error';

export function Grabador({ rep, pid, fps, cerrar, colocar, avisar }: {
  rep: Reproductor; pid: string; fps: number; cerrar: () => void;
  /** pone la toma guardada en `en` (fotograma de la secuencia) */
  colocar: (ruta: string, en: number) => Promise<void>;
  avisar: (t: string) => void;
}) {
  const [fase, setFase] = useState<Fase>('abriendo');
  const [error, setError] = useState<ErrorPanel>(null);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [mic, setMic] = useState<string>(() => { try { return localStorage.getItem('montaxe.microfono') ?? ''; } catch { return ''; } });
  const [oir, setOir] = useState(false);
  const [cuenta, setCuenta] = useState(3);
  const [seg, setSeg] = useState(0);
  const [nivel, setNivel] = useState(0);
  const g = useRef<Grabadora | null>(null);
  const inicio = useRef<{ t0: number; f0: number } | null>(null);
  const vivo = useRef(true);

  // abrir el micrófono (y volver a abrirlo al cambiar de micrófono)
  useEffect(() => {
    let cancelado = false;
    setFase('abriendo');
    Grabadora.abrir(rep.ctx, mic || undefined).then(async (x) => {
      if (cancelado) { x.cerrar(); return; }
      g.current?.cerrar(); g.current = x; setFase('listo'); setError(null);
      setMics(await Grabadora.microfonos());
    }).catch((e) => { if (!cancelado) { setFase('error'); setError(explicar(e, 'abrir el micrófono')); } });
    return () => { cancelado = true; };
  }, [mic, rep]);
  useEffect(() => () => { vivo.current = false; g.current?.cerrar(); if (rep.reproduciendo) rep.parar(); rep.salida.gain.value = 1; }, [rep]);

  // el medidor
  useEffect(() => {
    let id = 0;
    const mira = () => { setNivel(g.current?.pico ?? 0); if (g.current) g.current.pico *= 0.9; id = requestAnimationFrame(mira); };
    id = requestAnimationFrame(mira);
    return () => cancelAnimationFrame(id);
  }, []);

  const empezar = async () => {
    if (!g.current || fase !== 'listo') return;
    if (rep.reproduciendo) rep.parar();
    setFase('cuenta');
    for (let k = 3; k > 0; k--) { setCuenta(k); await new Promise((r) => setTimeout(r, 700)); if (!vivo.current) return; }
    g.current.empezar();
    rep.salida.gain.value = oir ? 1 : 0;        // sin auriculares, el vídeo se ve pero no suena: que no se cuele en la toma
    try { await rep.reproducir(); } catch (e: any) { avisar(textoError(e, 'reproducir el vídeo mientras grabas')); }
    inicio.current = rep.inicio ?? { t0: rep.ctx.currentTime, f0: rep.f };
    setFase('grabando');
    const t = Date.now();
    const reloj = () => { if (!vivo.current) return; setSeg((Date.now() - t) / 1000); if (g.current && inicio.current && fasRef.current === 'grabando') requestAnimationFrame(reloj); };
    fasRef.current = 'grabando'; requestAnimationFrame(reloj);
  };
  const fasRef = useRef<Fase>('abriendo');

  const parar = async () => {
    if (fase !== 'grabando' || !g.current || !inicio.current) return;
    fasRef.current = 'guardando'; setFase('guardando');
    const fin = rep.f;
    rep.parar(); rep.salida.gain.value = 1;
    const { t0, muestras, tasa } = await g.current.parar();
    // lo grabado antes de que arrancara el vídeo sobra: la toma empieza justo en el fotograma del cabezal
    const sobra = Math.max(0, Math.round((inicio.current.t0 - t0) * tasa));
    const toma = muestras.subarray(sobra);
    if (toma.length < tasa * 0.3) { avisar('La toma es demasiado corta'); setFase('listo'); fasRef.current = 'listo'; return; }
    try {
      const datos = new Uint8Array(await wav(toma, tasa).arrayBuffer());
      const r = await api<{ ruta: string }>(`/api/proyecto/${pid}/grabacion`, datos);
      await colocar(r.ruta, inicio.current.f0);
      avisar(`Toma de ${(toma.length / tasa).toFixed(1).replace('.', ',')} s en la pista de voz`);
      void rep.irA(fin);
      cerrar();
    } catch (e: any) { setFase('error'); setError(explicar(e, 'guardar la grabación')); }
  };

  const cancelar = async () => {
    if (fase === 'grabando' && g.current) { rep.parar(); await g.current.parar(); }
    cerrar();
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); void cancelar(); }
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (fase === 'listo') void empezar(); else if (fase === 'grabando') void parar(); }
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  });

  const db = nivel > 0 ? 20 * Math.log10(nivel) : -90, ancho = Math.max(0, Math.min(1, (db + 60) / 60));
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  return (
    <div className="grabador" role="dialog" aria-label="Grabar voz" data-prueba="grabador">
      <div className="grab-cab">
        <span className={`grab-punto ${fase === 'grabando' ? 'vivo' : ''}`} />
        <b>{fase === 'grabando' ? 'Grabando' : fase === 'cuenta' ? 'Prepárate' : fase === 'guardando' ? 'Guardando' : 'Grabar voz'}</b>
        {fase === 'grabando' && <span className="num grab-t" data-prueba="grab-tiempo">{mmss(seg)}</span>}
        <button className="btn mini" aria-label="Cerrar" data-tip="Cerrar sin grabar" onClick={() => void cancelar()}>{Ic.cerrar(12)}</button>
      </div>
      <MostrarError v={error} />
      {fase !== 'error' && (
        <>
          <div className="grab-nivel" aria-label="Nivel del micrófono" data-tip="Que la voz llegue al tramo verde. En rojo satura">
            <span style={{ width: `${ancho * 100}%` }} className={db > -3 ? 'rojo' : db > -18 ? 'bien' : ''} />
            <i style={{ left: '70%' }} /><i style={{ left: '95%' }} />
          </div>
          {fase === 'listo' && (
            <div className="grab-op">
              <Desplegable className="campo peq" aria-label="Micrófono" value={mic} data-prueba="grab-mic" onChange={(e) => { setMic(e.target.value); try { localStorage.setItem('montaxe.microfono', e.target.value); } catch { /* */ } }}>
                <option value="">Micrófono de Windows</option>
                {mics.filter((m) => m.deviceId && m.deviceId !== 'default').map((m) => <option key={m.deviceId} value={m.deviceId}>{m.label || 'Micrófono'}</option>)}
              </Desplegable>
              <label className="grab-oir" data-tip="Con auriculares puedes oír el vídeo mientras hablas. Sin ellos se colaría en la toma">
                <input type="checkbox" className="interruptor" checked={oir} onChange={(e) => setOir(e.target.checked)} /> Oír el vídeo
              </label>
            </div>
          )}
          <div className="grab-pie">
            {fase === 'cuenta' ? <span className="grab-cuenta num">{cuenta}</span>
              : fase === 'grabando' ? <button className="btn alto grab-parar" data-prueba="grab-parar" onClick={() => void parar()}><span className="cuadro" /> Parar y poner</button>
              : fase === 'guardando' ? <span className="giro" />
              : <button className="btn alto grab-ir" data-prueba="grab-empezar" disabled={fase !== 'listo'} onClick={() => void empezar()}><span className="punto" /> Grabar desde el cabezal</button>}
          </div>
          <span className="nota">{fase === 'grabando' ? 'Espacio para parar. Escape tira la toma' : 'Espacio para empezar. Cuenta 3 y arranca el vídeo'}</span>
        </>
      )}
    </div>
  );
}
