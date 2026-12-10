// Lua · pestaña Imágenes. Arriba se busca en la web (la búsqueda,
// sin bancos de imágenes). Se eligen las que gustan y se pide la revisión, que enseña antes lo que cuesta. Claude mira
// marca de agua, texto encima, IA, collage, personas y calidad, y solo lo que pasa entra en Biblioteca\Imágenes. Lo
// que no, se ve con su motivo. Abajo, las de la biblioteca, para arrastrar a la línea de tiempo o añadir en el cabezal.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, puente, urlImagen } from '../api';
import { hay } from '../funciones';
import { Ic } from './iconos';
import { explicar, ErrorExplicado, MostrarError, type ErrorPanel } from '../ui/explicar';
import Desplegable from '../ui/Desplegable';

interface Candidato { cid: string; titulo?: string; url: string; pagina?: string; ancho?: number; alto?: number; dominio?: string; miniatura?: string | null; local?: string }
interface Guardada { ruta: string; nombre: string; carpeta: string; consulta?: string; pagina?: string; nota?: string; ancho?: number; alto?: number }
interface Trabajo {
  id: string; consulta: string; n: number; estado: 'revisando' | 'hecho' | 'error'; texto: string; usd_previsto: number; usd: number | null; error: string | null;
  buenas: { ruta: string; url: string; titulo?: string; nota?: string }[]; fuera: (Candidato & { motivos: string[]; nota?: string })[];
}

const dolares = (x: number) => (x < 0.01 ? 'menos de 1 céntimo' : `${x.toFixed(2).replace('.', ',')} $`);

export function Imagenes({ q, importar, arrastrar, cabeza, contexto }: {
  q: string;
  importar: (rutas: string[], colocar?: 'orden' | 'cabezal' | number) => Promise<void>;
  arrastrar: (dato: object) => (e: React.DragEvent) => void;
  /** la cabecera del panel; recibe el desplegable de dónde buscar, que va en ella (un solo buscador, HOJA 0.20) */
  cabeza: (donde: React.ReactNode) => JSX.Element;
  /** Lo que se dice en el cabezal, para que la revisión sepa si la imagen encaja */
  contexto?: () => string;
}) {
  const [lib, setLib] = useState<Guardada[] | null>(null);
  const [sitio, setSitio] = useState('');
  const [entrada, setEntrada] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [res, setRes] = useState<{ consulta: string; candidatos: Candidato[] } | null>(null);
  const [elegidas, setElegidas] = useState<Set<string>>(new Set());
  const [trabajo, setTrabajo] = useState<Trabajo | null>(null);
  const [error, setError] = useState<ErrorPanel>(null);
  const reloj = useRef<number | null>(null);
  // un solo buscador (HOJA 0.20): en tus imágenes filtra al escribir; en la web busca al pulsar Intro
  const [modoElegido, setModo] = useState<'mias' | 'web' | null>(null);
  const modo = modoElegido ?? (lib && !lib.length && hay('buscar_imagenes') ? 'web' : 'mias');

  const cargar = () => api<{ imagenes: Guardada[]; carpeta: string }>('/api/imagenes').then((r) => { setLib(r.imagenes); setSitio(r.carpeta); }).catch((e) => setError(explicar(e, 'leer tus imágenes')));
  useEffect(() => { void cargar(); return () => { if (reloj.current) clearInterval(reloj.current); }; }, []);

  const buscar = async () => {
    const t = entrada.trim(); if (!t || buscando) return;
    setBuscando(true); setError(null); setElegidas(new Set()); setTrabajo(null);
    try { const r = await api<{ consulta: string; candidatos: Candidato[] }>('/api/imagenes/buscar', { texto: t }); setRes(r); if (!r.candidatos.length) setError('Nada que valga para esa búsqueda. Prueba con otras palabras.'); }
    catch (e: any) { setError(explicar(e, 'buscar imágenes')); }
    setBuscando(false);
  };
  const elegir = (cid: string) => setElegidas((s) => { const n = new Set(s); if (n.has(cid)) n.delete(cid); else if (n.size < 12) n.add(cid); return n; });
  const costeN = (n: number) => (n ? (700 + 350 * n) * 2e-6 + (60 + 120 * n) * 10e-6 : 0);   // igual que imagenes.coste en el servidor

  const revisar = async () => {
    if (!res) return;
    const ims = res.candidatos.filter((c) => elegidas.has(c.cid));
    try {
      const T = await api<Trabajo>('/api/imagenes/revisar', { consulta: res.consulta, contexto: contexto?.() ?? '', imagenes: ims });
      setTrabajo(T);
      if (reloj.current) clearInterval(reloj.current);
      reloj.current = window.setInterval(async () => {
        const L = await api<{ trabajos: Trabajo[] }>('/api/imagenes/trabajos');
        const x = L.trabajos.find((y) => y.id === T.id); if (!x) return;
        setTrabajo(x);
        if (x.estado !== 'revisando') { clearInterval(reloj.current!); reloj.current = null; if (x.estado === 'hecho') void cargar(); }
      }, 700);
    } catch (e: any) { setError(explicar(e, 'guardar las imágenes')); }
  };

  const guardadas = useMemo(() => {
    const qq = (modo === 'mias' ? entrada : q).trim().toLowerCase();
    return (lib ?? []).filter((x) => !qq || `${x.nombre} ${x.carpeta} ${x.consulta ?? ''}`.toLowerCase().includes(qq));
  }, [lib, q, modo, entrada]);
  const fuera = new Set(trabajo?.fuera.map((f) => f.cid) ?? []);
  const n = elegidas.size;

  const pie = (
    <div className="img-pie">
      {trabajo?.estado === 'revisando' ? (
        <div className="img-prog" data-prueba="img-progreso"><span className="giro" /><span>{trabajo.texto}</span></div>
      ) : trabajo?.estado === 'hecho' ? (
        <>
          <div className="img-hecho" data-prueba="img-hecho">
            <span className="img-ok">{Ic.ok(12)}</span>
            <span className="img-hecho-t">{trabajo.texto}{trabajo.usd != null && <small className="num">La revisión costó {dolares(trabajo.usd)}</small>}</span>
          </div>
          <button className="btn contorno img-revisar" data-prueba="img-ver-guardadas" onClick={() => { setRes(null); setTrabajo(null); setElegidas(new Set()); }}>Ver tus imágenes</button>
        </>
      ) : trabajo?.estado === 'error' ? (
        <ErrorExplicado e={trabajo.error ?? 'sin detalle'} contexto="revisar las imágenes" />
      ) : (
        <>
          <button className="btn principal img-revisar" disabled={!n} data-prueba="img-revisar"
            data-tip="Claude mira cada una (marca de agua, texto, IA, personas, calidad). Solo lo que pasa se guarda"
            onClick={() => void revisar()}>
            {Ic.ok(13)}{n ? `Revisar y guardar ${n}` : 'Revisar y guardar'}
          </button>
          <span className="img-coste num" data-prueba="img-coste">{n ? `La revisión cuesta ${costeN(n) < 0.01 ? 'menos de 1 céntimo' : `unos ${dolares(costeN(n))}`}` : 'Hasta 12 cada vez'}</span>
        </>
      )}
    </div>
  );


  return (
    <div className="panel">
      {cabeza(!hay('buscar_imagenes') ? null : <><Desplegable className="campo peq mu-donde" aria-label="Dónde buscar" data-prueba="img-donde" value={modo}
          data-tip={modo === 'web' ? 'Busca en la web. Eliges las que te gustan y se revisan antes de guardarlas' : 'Filtra tus imágenes guardadas'}
          onChange={(e) => { setModo(e.target.value as 'mias' | 'web'); setEntrada(''); setError(null); }}>
          <option value="mias">Guardadas</option>
          <option value="web">En la web</option>
        </Desplegable></>)}
      <div className="mu-buscar">
        <form className="buscador" onSubmit={(e) => { e.preventDefault(); if (modo === 'web') void buscar(); }} data-prueba="img-buscar">
          <input value={entrada} onChange={(e) => { setEntrada(e.target.value); setError(null); }} placeholder={modo === 'web' ? 'Qué buscas' : 'Buscar'} spellCheck={false}
            aria-label={modo === 'web' ? 'Buscar imágenes en la web' : 'Buscar en mis imágenes'} data-prueba="img-entrada"
            onKeyDown={(e) => {
              if (e.key === 'Escape') { setEntrada(''); setRes(null); setError(null); }
              if (e.key === 'Enter') { e.preventDefault(); if (modo === 'web') void buscar(); }
            }} />
          {modo === 'web' && <button type="submit" className="btn mini" disabled={!entrada.trim() || buscando} aria-label="Buscar en la web" data-tip="Buscar en la web" data-prueba="img-ir">
            {buscando ? <span className="giro" /> : Ic.buscar(13)}</button>}
        </form>
      </div>
      <MostrarError v={error} className="buscador-error" />

      <div className="panel-cuerpo">
        {res && res.candidatos.length > 0 && (
          <div className="img-res" data-prueba="img-resultados">
            <div className="buscador-res-cab">
              <span>{trabajo?.estado === 'hecho' ? 'Revisadas' : n ? `${n} elegida${n === 1 ? '' : 's'}` : 'Elige las que te gusten'}</span>
              <button className="btn mini" aria-label="Cerrar la búsqueda" data-tip="Cerrar" onClick={() => { setRes(null); setTrabajo(null); setElegidas(new Set()); }}>{Ic.cerrar(12)}</button>
            </div>
            <div className="img-rejilla">
              {res.candidatos.map((c) => {
                const sel = elegidas.has(c.cid), malo = trabajo?.fuera.find((f) => f.cid === c.cid);
                const buena = trabajo?.estado === 'hecho' && trabajo.buenas.some((b) => b.url === c.url);
                return (
                  <button key={c.cid} className={`img-c ${sel ? 'sel' : ''} ${malo ? 'fuera' : ''}`} aria-pressed={sel} data-prueba="img-candidata"
                    disabled={trabajo?.estado === 'revisando'}
                    data-tip={malo ? `Fuera. ${malo.motivos.join(', ')}${malo.nota ? `. ${malo.nota}` : ''}` : [c.titulo, c.dominio, c.ancho ? `${c.ancho}×${c.alto}` : ''].filter(Boolean).join(' · ')}
                    onClick={() => elegir(c.cid)}>
                    {c.miniatura ? <img src={urlImagen(c.miniatura)} alt="" loading="lazy" draggable={false} /> : <span className="img-sin">{Ic.imagenes(16)}</span>}
                    {sel && !malo && <span className={`img-marca ${buena ? 'buena' : ''}`}>{Ic.ok(11)}</span>}
                    {malo && <span className="img-motivo">{malo.motivos[0]}</span>}
                  </button>
                );
              })}
            </div>
            {fuera.size > 0 && <span className="nota">{Ic.info(11)} Las tachadas no se guardan. Pasa el ratón para ver por qué.</span>}
          </div>
        )}

        {!res && <>
        <div className="img-sec">
          <span className="img-sec-t">Tus imágenes{lib && lib.length > 0 && <span className="cuenta">{lib.length}</span>}</span>
        </div>
        {lib && !lib.length && !res && (
          <div className="vacio-panel" data-prueba="img-vacio">
            <span className="vacio-ic">{Ic.imagenes(22)}</span>
            <span>{hay('buscar_imagenes') ? 'Busca arriba lo que necesites. Lo que pase la revisión se queda aquí, en tu carpeta de imágenes.' : 'Copia tus imágenes en la carpeta de imágenes de Lua y saldrán aquí. También puedes soltarlas en la línea de tiempo.'}</span>
            <button className="btn contorno" data-prueba="img-carpeta" disabled={!puente() || !sitio} onClick={() => void puente()?.mostrar_en_carpeta(sitio)}>{Ic.carpeta(14)} Enseñar la carpeta</button>
          </div>
        )}
        {lib && lib.length > 0 && !guardadas.length && <span className="nota">Ninguna se llama así.</span>}
        <div className="img-rejilla img-lib">
          {guardadas.map((x) => (
            <div key={x.ruta} className="img-g" draggable data-prueba="img-guardada" onDragStart={arrastrar({ tipo: 'ruta', ruta: x.ruta })}
              onDoubleClick={() => void importar([x.ruta], 'cabezal')}
              data-tip={[x.nombre, x.nota, x.pagina ? `De ${new URL(x.pagina).hostname}` : ''].filter(Boolean).join('. ')}>
              <img src={urlImagen(x.ruta, true)} alt={x.nombre} loading="lazy" draggable={false} />
              <button className="anadir" aria-label={`Añadir ${x.nombre}`} data-tip="Añadir en el cabezal" data-prueba="img-anadir"
                onClick={() => void importar([x.ruta], 'cabezal')}>{Ic.mas(13)}</button>
            </div>
          ))}
        </div>
        </>}
      </div>
      {res && res.candidatos.length > 0 && pie}
    </div>
  );
}
