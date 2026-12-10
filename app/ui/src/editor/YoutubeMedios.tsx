// Lua · YouTube en Medios. Pegar un enlace de YouTube (o buscar) y bajar el vídeo con su sonido, entero o solo un
// tramo, como recurso del proyecto. Va a Biblioteca\Vídeos y entra solo en Medios al acabar. Las licencias de lo que se
// baja son del usuario, como en la música
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { Ic } from './iconos';
import { duracion } from '../ui/formatoTiempo';
import { explicar, MostrarError, type ErrorPanel } from '../ui/explicar';

interface Ficha { id: string; titulo: string; autor?: string; duracion?: number; url: string; lista?: boolean; n?: number }
interface Trabajo { id: string; url: string; titulo: string; estado: 'cola' | 'bajando' | 'hecho' | 'error' | 'parado'; pct: number; texto: string; archivos: string[]; error?: string; video?: boolean }
const esEnlace = (t: string) => /^https?:\/\//i.test(t.trim()) || /^(www\.)?(youtube\.com|youtu\.be)\//i.test(t.trim());
const enlace = (t: string) => (/^https?:\/\//i.test(t.trim()) ? t.trim() : `https://${t.trim()}`);

export function YoutubeMedios({ importar, avisar, yaEsta }: { importar: (rutas: string[]) => Promise<void>; avisar: (t: string) => void; yaEsta: (ruta: string) => boolean }) {
  const [entrada, setEntrada] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [resultados, setResultados] = useState<Ficha[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [trabajos, setTrabajos] = useState<Trabajo[]>([]);
  const [error, setError] = useState<ErrorPanel>(null);
  const metiendo = useRef(new Set<string>());

  // las descargas de vídeo: al abrir Medios y cada segundo mientras alguna sigue. Lo terminado entra solo en Medios,
  // también si acabó con Medios cerrado; lo que ya está en el proyecto no se mete dos veces
  const revisar = useRef<() => Promise<void>>(async () => {});
  revisar.current = async () => {
    try {
      const r = await api<{ trabajos: Trabajo[] }>('/api/youtube/trabajos');
      const mios = r.trabajos.filter((x) => x.video);
      setTrabajos(mios);
      for (const T of mios) {
        const nuevos = T.estado === 'hecho' ? T.archivos.filter((a) => !yaEsta(a)) : [];
        if (!nuevos.length || metiendo.current.has(T.id)) continue;
        metiendo.current.add(T.id);
        try { await importar(nuevos); avisar(`${T.titulo} está en Medios`); } finally { metiendo.current.delete(T.id); }
      }
    } catch { /* el siguiente intento */ }
  };
  useEffect(() => { void revisar.current(); }, []);
  const activos = trabajos.some((t) => t.estado === 'cola' || t.estado === 'bajando');
  useEffect(() => {
    if (!activos) return;
    const t = window.setInterval(() => void revisar.current(), 1000);
    return () => window.clearInterval(t);
  }, [activos]);

  const ir = async () => {
    const t = entrada.trim(); if (!t) return;
    setError(null); setBuscando(true);
    try {
      if (esEnlace(t)) setResultados([await api<Ficha>('/api/youtube/info', { url: enlace(t) })]);
      else {
        const r = await api<{ resultados: Ficha[] }>('/api/youtube/buscar', { texto: t, n: 5 });
        setResultados(r.resultados);
        if (!r.resultados.length) setError(`YouTube no da nada para «${t}»`);
      }
    } catch (e: any) { setError(explicar(e, 'buscar en YouTube')); setResultados(null); }
    finally { setBuscando(false); }
  };
  const bajar = async (f: Ficha) => {
    try {
      const T = await api<Trabajo>('/api/youtube/bajar', { url: f.url, titulo: f.titulo, video: true, desde: desde || undefined, hasta: hasta || undefined });
      setTrabajos((x) => [T, ...x.filter((y) => y.id !== T.id)]);
      setResultados(null); setEntrada(''); setDesde(''); setHasta('');
    } catch (e: any) { setError(explicar(e, 'bajar el vídeo')); }
  };
  const parar = async (T: Trabajo) => { try { await api(`/api/youtube/parar/${T.id}`, {}); } catch { /* ya acabó */ } };
  const vivos = trabajos.filter((t) => t.estado !== 'hecho' || t.archivos.some((a) => !yaEsta(a)));

  return (
    <div className="buscador-medios" data-prueba="youtube-medios">
      <form className="buscador" onSubmit={(e) => { e.preventDefault(); void ir(); }}>
        <span className="buscador-ic">{Ic.descargar(13)}</span>
        <input value={entrada} onChange={(e) => { setEntrada(e.target.value); setError(null); }} spellCheck={false}
          placeholder="Vídeo de YouTube" aria-label="Buscar un vídeo en YouTube o pegar un enlace" data-prueba="bm-entrada"
          onKeyDown={(e) => { if (e.key === 'Escape') { setEntrada(''); setResultados(null); setError(null); } }} />
        {entrada.trim() && <button type="submit" className="btn mini" disabled={buscando} aria-label={esEnlace(entrada) ? 'Mirar el enlace' : 'Buscar en YouTube'}
          data-tip={esEnlace(entrada) ? 'Mirar el enlace' : 'Buscar en YouTube'} data-prueba="bm-ir">
          {buscando ? <span className="giro" /> : esEnlace(entrada) ? Ic.chevronDerecha(14) : Ic.buscar(13)}</button>}
      </form>
      <MostrarError v={error} className="buscador-error" />
      {resultados && resultados.length > 0 && (
        <div className="buscador-res bm-res" data-prueba="bm-resultados">
          <div className="buscador-res-cab"><span>{resultados.length === 1 && esEnlace(entrada) ? 'El enlace' : 'En YouTube'}</span>
            <button className="btn mini" aria-label="Cerrar" data-tip="Cerrar" onClick={() => setResultados(null)}>{Ic.cerrar(12)}</button></div>
          {resultados.map((f) => (
            <div key={f.id ?? f.url} className="buscador-f">
              <div className="buscador-f-t">
                <span className="buscador-f-n" data-tip={f.titulo}>{f.titulo}</span>
                <span className="buscador-f-d">{[f.autor, f.lista ? `lista de ${f.n}` : f.duracion ? duracion(f.duracion) : null].filter(Boolean).join(' · ')}</span>
              </div>
              <button className="btn mini azul" disabled={!!f.lista} aria-label={`Bajar ${f.titulo}`} data-tip={f.lista ? 'Las listas se bajan desde Música' : 'Bajar el vídeo y ponerlo en Medios'}
                data-prueba="bm-bajar" onClick={() => void bajar(f)}>{Ic.descargar(13)}</button>
            </div>
          ))}
          <div className="bm-tramo">
            <span className="buscador-f-d">Solo un tramo</span>
            <input className="campo peq" value={desde} onChange={(e) => setDesde(e.target.value)} placeholder="desde 1:02" aria-label="Desde" spellCheck={false} />
            <input className="campo peq" value={hasta} onChange={(e) => setHasta(e.target.value)} placeholder="hasta 1:40" aria-label="Hasta" spellCheck={false} />
          </div>
        </div>
      )}
      {vivos.map((T) => (
        <div key={T.id} className={`buscador-t ${T.estado}`} data-prueba={`bm-trabajo-${T.estado}`}>
          <div className="buscador-f-t">
            <span className="buscador-f-n" data-tip={T.titulo}>{T.titulo}</span>
            <span className="buscador-f-d">{T.estado === 'error' ? T.error ?? 'No se pudo bajar' : T.texto}</span>
            {(T.estado === 'bajando' || T.estado === 'cola') && <div className="barra-p"><div style={{ width: `${Math.max(3, T.pct)}%` }} /></div>}
          </div>
          {(T.estado === 'bajando' || T.estado === 'cola') && <button className="btn mini" aria-label="Parar" data-tip="Parar la descarga" onClick={() => void parar(T)}>{Ic.cerrar(12)}</button>}
        </div>
      ))}
    </div>
  );
}
