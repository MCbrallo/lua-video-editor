// Lua · pestaña Música de la biblioteca (3.10 y 3.12). Arriba, YouTube: pegar un enlace
// de YouTube o escribir qué se busca, y bajar a Biblioteca\Música con su avance y Parar. Debajo, la música de la
// biblioteca con su duración, tempo y si acaba con un final claro, para escuchar al pasar, añadir en el cabezal o
// arrastrar. Se busca por nombre o, con «Por descripción», por cómo suena (CLAP).
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, urlMusica, urlPortada , puente } from '../api';
import { hay } from '../funciones';
import { Ic } from './iconos';
import Menu from '../ui/Menu';
import { confirmar } from '../ui/Confirmar';
import Desplegable from '../ui/Desplegable';
import { duracion, partible } from '../ui/formatoTiempo';
import { explicar, MostrarError, type ErrorPanel } from '../ui/explicar';

export interface Pieza {
  nombre: string; ruta: string; bytes: number; huella: string; carpeta: string;
  analisis: 'pendiente' | 'hecho' | 'error' | 'no'; error?: string;
  duracion?: number; tempo?: number; metro?: number; tonalidad?: string; final?: number; final_claro?: boolean;
  origen?: { url?: string; titulo?: string; autor?: string; portada?: string };
}
interface Lib { carpeta: string; piezas: Pieza[]; analizando: string | null; pendientes: number }
interface Ficha { id: string; titulo: string; autor?: string; duracion?: number; url: string; miniatura?: string | null; vistas?: number; lista?: boolean; n?: number }
interface Trabajo { id: string; url: string; titulo: string; estado: 'cola' | 'bajando' | 'hecho' | 'error' | 'parado'; pct: number; texto: string; archivos: string[]; error?: string; video?: boolean }

// un solo formato de duración en toda la app (HOJA 0.8): el medio y su clip dicen lo mismo
const mmss = duracion;
const esEnlace = (t: string) => /^https?:\/\//i.test(t.trim()) || /^(www\.)?(youtube\.com|youtu\.be|music\.youtube\.com)\//i.test(t.trim());
const enlace = (t: string) => (/^https?:\/\//i.test(t.trim()) ? t.trim() : `https://${t.trim()}`);
export const nombrePieza = (p: Pieza) => p.origen?.titulo || p.nombre;

export function Musica({ q, importar, arrastrar, cabeza, limpiar }: {
  q: string;
  /** borra lo escrito arriba: al salir de buscar por descripción, la frase no se queda como filtro y vacía la lista */
  limpiar?: () => void;
  importar: (rutas: string[], colocar?: 'orden' | 'cabezal' | number) => Promise<void>;
  arrastrar: (dato: object) => (e: React.DragEvent) => void;
  /** la cabecera del panel; recibe el desplegable de dónde buscar, que va en ella (un solo buscador, HOJA 0.20) */
  cabeza: (donde: React.ReactNode) => JSX.Element;
}) {
  const [lib, setLib] = useState<Lib | null>(null);
  const [trabajos, setTrabajos] = useState<Trabajo[]>([]);
  const [entrada, setEntrada] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [resultados, setResultados] = useState<Ficha[] | null>(null);
  const [error, setError] = useState<ErrorPanel>(null);
  const [suena, setSuena] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ p: Pieza; x: number; y: number } | null>(null);
  // Un solo buscador (HOJA 0.20): el desplegable de al lado dice dónde se busca. Sin música guardada, en YouTube
  const [modoElegido, setModo] = useState<'nombre' | 'youtube' | 'descripcion' | null>(null);
  const modo = modoElegido ?? (lib && !lib.piezas.length && hay('youtube') ? 'youtube' : 'nombre');
  const porDescripcion = modo === 'descripcion';
  const [orden, setOrden] = useState<Map<string, number> | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  // la biblioteca y las descargas, más a menudo mientras algo se mueve
  const activos = trabajos.some((t) => t.estado === 'cola' || t.estado === 'bajando');
  const ocupado = activos || (lib?.pendientes ?? 0) > 0 || trabajos.some((t) => t.estado === 'hecho' && t.texto !== 'En la biblioteca');
  useEffect(() => {
    let vivo = true;
    const mira = async () => {
      try {
        const [l, t] = await Promise.all([api<Lib>('/api/musica'), api<{ trabajos: Trabajo[] }>('/api/youtube/trabajos')]);
        if (vivo) { setLib(l); setTrabajos(t.trabajos.filter((x) => !x.video)); }   // los vídeos van en Medios
      } catch { /* la siguiente vuelta */ }
    };
    void mira();
    const k = window.setInterval(() => void mira(), activos ? 800 : ocupado ? 2500 : 4000);
    return () => { vivo = false; clearInterval(k); };
  }, [activos, ocupado]);
  useEffect(() => () => { audio.current?.pause(); }, []);

  const escuchar = (p: Pieza) => {
    if (!audio.current) { audio.current = new Audio(); audio.current.onended = () => setSuena(null); }
    const a = audio.current;
    if (suena === p.ruta) { a.pause(); setSuena(null); return; }
    a.src = urlMusica(p.ruta); a.currentTime = 0; void a.play(); setSuena(p.ruta);
  };

  const enviar = async () => {
    const t = entrada.trim(); if (!t) return;
    setError(null); setBuscando(true);
    try {
      if (esEnlace(t)) {
        const f = await api<Ficha>('/api/youtube/info', { url: enlace(t) });
        setResultados([f]);
      } else {
        const r = await api<{ resultados: Ficha[] }>('/api/youtube/buscar', { texto: t, n: 6 });
        setResultados(r.resultados);
        if (!r.resultados.length) setError(`YouTube no da nada para «${t}»`);
      }
    } catch (e: any) { setError(explicar(e, 'buscar en YouTube')); setResultados(null); }
    finally { setBuscando(false); }
  };
  const bajar = async (f: Ficha, lista = false) => {
    try {
      const T = await api<Trabajo>('/api/youtube/bajar', { url: f.url, titulo: f.titulo, lista });
      setTrabajos((x) => [T, ...x.filter((y) => y.id !== T.id)]);
      setResultados(null); setEntrada('');
    } catch (e: any) { setError(explicar(e, 'bajar la pieza')); }
  };
  const parar = async (T: Trabajo) => { try { await api(`/api/youtube/parar/${T.id}`, {}); } catch { /* ya acabó */ } };

  const [describiendo, setDescribiendo] = useState(false);
  const describir = async () => {
    const t = entrada.trim();
    if (!t) { setOrden(null); return; }
    setDescribiendo(true);
    try {
      const r = await api<{ orden: { ruta: string; parecido: number }[] }>('/api/musica/describir', { texto: t });
      setOrden(new Map(r.orden.map((x, i) => [x.ruta, i])));
    } catch (e: any) { setError(explicar(e, 'buscar por cómo suena')); }
    finally { setDescribiendo(false); }
  };
  // al cambiar dónde se busca, el campo se vacía: una frase de «cómo suena» no puede quedarse filtrando por nombre
  const cambiarModo = (m: 'nombre' | 'youtube' | 'descripcion') => { setModo(m); setEntrada(''); setResultados(null); setOrden(null); setError(null); limpiar?.(); };
  const enlaceEscrito = hay('youtube') && esEnlace(entrada);
  const ir = () => { if (enlaceEscrito || modo === 'youtube') void enviar(); else if (modo === 'descripcion') void describir(); };

  const piezas = useMemo(() => {
    const L = lib?.piezas ?? [];
    if (porDescripcion && orden) return [...L].filter((p) => orden.has(p.ruta)).sort((a, b) => orden.get(a.ruta)! - orden.get(b.ruta)!);
    const qq = (modo === 'nombre' && !enlaceEscrito ? entrada : q).trim().toLowerCase();
    return L.filter((p) => !qq || `${nombrePieza(p)} ${p.origen?.autor ?? ''} ${p.carpeta}`.toLowerCase().includes(qq));
  }, [lib, q, porDescripcion, orden, modo, entrada, enlaceEscrito]);
  const vivos = trabajos.filter((t) => t.estado !== 'hecho' || t.texto !== 'En la biblioteca');

  const papelera = async (p: Pieza) => {
    if (!(await confirmar({ titulo: '¿Mandar a la papelera?', texto: `«${nombrePieza(p)}» sale de la biblioteca y va a la papelera de Windows, de donde se puede sacar.`, aceptar: 'A la papelera', peligro: true }))) return;
    try { await api('/api/musica/papelera', { ruta: p.ruta }); setLib((l) => (l ? { ...l, piezas: l.piezas.filter((x) => x.ruta !== p.ruta) } : l)); }
    catch (e: any) { setError(explicar(e, 'mandar la pieza a la papelera')); }
  };

  return (
    <div className="panel">
      {cabeza(!hay('youtube') && !hay('describir_musica') ? null : <><Desplegable className="campo peq mu-donde" aria-label="Dónde buscar" data-prueba="buscar-por" value={modo}
          data-tip={modo === 'youtube' ? 'Busca en YouTube y baja la pieza a tu carpeta de música' : modo === 'descripcion' ? 'Ordena tu música por cómo suena: «tranquila con piano». La primera vez tarda unos 15 s' : 'Filtra tu música por el nombre'}
          onChange={(e) => cambiarModo(e.target.value as 'nombre' | 'youtube' | 'descripcion')}>
          <option value="nombre">Mi música</option>
          {hay('youtube') && <option value="youtube">YouTube</option>}
          {hay('describir_musica') && <option value="descripcion">Cómo suena</option>}
        </Desplegable></>)}
      {/* YouTube */}
      <div className="mu-buscar">
        <form className="buscador" onSubmit={(e) => { e.preventDefault(); ir(); }} data-prueba="youtube">
          <input value={entrada} onChange={(e) => { setEntrada(e.target.value); setError(null); }} spellCheck={false}
            placeholder={modo === 'youtube' ? 'Busca o pega un enlace' : modo === 'descripcion' ? 'Tranquila con piano…' : hay('youtube') ? 'Buscar o pegar enlace' : 'Buscar en tu música'}
            aria-label={modo === 'youtube' ? 'Buscar en YouTube o pegar un enlace' : modo === 'descripcion' ? 'Cómo suena lo que buscas' : hay('youtube') ? 'Buscar en mi música o pegar un enlace de YouTube' : 'Buscar en mi música'} data-prueba="youtube-entrada"
            onKeyDown={(e) => {
              if (e.key === 'Escape') { setEntrada(''); setResultados(null); setError(null); setOrden(null); }
              if (e.key === 'Enter') { e.preventDefault(); ir(); }
            }} />
          {(enlaceEscrito || modo !== 'nombre') && (
            <button type="submit" className="btn mini" disabled={!entrada.trim() || buscando || describiendo}
              aria-label={enlaceEscrito ? 'Mirar el enlace' : modo === 'youtube' ? 'Buscar en YouTube' : 'Ordenar por cómo suena'}
              data-tip={enlaceEscrito ? 'Mirar el enlace' : modo === 'youtube' ? 'Buscar en YouTube' : 'Ordenar por cómo suena'} data-prueba="youtube-ir">
              {buscando || describiendo ? <span className="giro" /> : enlaceEscrito ? Ic.chevronDerecha(14) : Ic.buscar(13)}</button>
          )}
        </form>
      </div>
      <MostrarError v={error} className="buscador-error" />

      <div className="panel-cuerpo">
        {resultados && (
          <div className="buscador-res" data-prueba="youtube-resultados">
            <div className="buscador-res-cab"><span>{resultados.length === 1 && esEnlace(entrada) ? 'El enlace' : 'En YouTube'}</span>
              <button className="btn mini" aria-label="Cerrar" data-tip="Cerrar" onClick={() => setResultados(null)}>{Ic.cerrar(12)}</button></div>
            {resultados.map((f) => (
              <div key={f.id ?? f.url} className="buscador-f">
                <div className="buscador-f-t">
                  <span className="buscador-f-n" data-tip={f.titulo}>{f.titulo}</span>
                  <span className="buscador-f-d">{[f.autor, f.lista ? `lista de ${f.n}` : mmss(f.duracion)].filter(Boolean).join(' · ')}</span>
                </div>
                {f.lista && <button className="btn mini" aria-label="Bajar la lista entera" data-tip={`Bajar las ${f.n} en una carpeta`} onClick={() => void bajar(f, true)}>{Ic.lista(13)}</button>}
                <button className="btn mini azul" aria-label={`Bajar ${f.titulo}`} data-tip="Bajar a la biblioteca" data-prueba="youtube-bajar" onClick={() => void bajar(f)}>{Ic.descargar(13)}</button>
              </div>
            ))}
          </div>
        )}

        {vivos.map((T) => (
          <div key={T.id} className={`buscador-t ${T.estado}`} data-prueba={`youtube-trabajo-${T.estado}`}>
            <div className="buscador-f-t">
              <span className="buscador-f-n" data-tip={T.titulo}>{T.titulo}</span>
              <span className="buscador-f-d">{T.estado === 'error' ? T.error : T.texto}</span>
              {(T.estado === 'bajando' || T.estado === 'cola') && <div className="barra-p"><div style={{ width: `${Math.max(3, T.pct)}%` }} /></div>}
            </div>
            {(T.estado === 'bajando' || T.estado === 'cola') && <button className="btn mini" aria-label="Parar" data-tip="Parar la descarga" onClick={() => void parar(T)}>{Ic.cerrar(12)}</button>}
          </div>
        ))}

        {lib && lib.piezas.length > 0 && (
          <div className="musica-cab">
            <span className="etq">Tu música{piezas.length !== lib.piezas.length ? `, ${piezas.length} de ${lib.piezas.length}` : `, ${lib.piezas.length}`}</span>
          </div>
        )}
        {(lib?.pendientes ?? 0) > 0 && <span className="nota">{Ic.reloj(11)} Analizando {lib!.pendientes === 1 ? 'una pieza' : `${lib!.pendientes} piezas`} (tempo, compases y final)</span>}

        {lib && lib.piezas.length === 0 && vivos.length === 0 && !resultados && (
          <div className="vacio-p">
            <span className="vacio-p-ic">{Ic.musica(18)}</span>
            <b>Sin música todavía</b>
            <span>{hay('youtube') ? 'Busca arriba en YouTube o pega un enlace y se baja a tu carpeta de música. También vale copiar archivos en esa carpeta.' : 'Copia tus canciones en la carpeta de música de Lua y saldrán aquí.'}</span>
            <button className="btn contorno" data-prueba="musica-carpeta" disabled={!puente()} onClick={() => void puente()?.mostrar_en_carpeta(lib.carpeta)}>{Ic.carpeta(14)} Enseñar la carpeta</button>
          </div>
        )}
        {lib && lib.piezas.length > 0 && piezas.length === 0 && <span className="nota">{porDescripcion && !orden ? 'Escribe cómo suena y pulsa Intro.' : 'Nada se llama así.'}</span>}
        <div className="lista">
          {piezas.map((p) => (
            <div key={p.ruta} className={`fila-mu ${suena === p.ruta ? 'suena' : ''}`} draggable onDragStart={arrastrar({ tipo: 'ruta', ruta: p.ruta, segundos: p.duracion, audio: true })}
              onDoubleClick={() => void importar([p.ruta], 'cabezal')} data-prueba="pieza"
              onContextMenu={(e) => { e.preventDefault(); setMenu({ p, x: e.clientX, y: e.clientY }); }}>
              <button className="mu-play" aria-label={suena === p.ruta ? 'Parar' : `Escuchar ${nombrePieza(p)}`} data-tip={suena === p.ruta ? 'Parar' : 'Escuchar'}
                onClick={() => escuchar(p)}>
                {p.origen?.portada ? <span className="mu-portada" style={{ backgroundImage: `url(${urlPortada(p.origen.portada)})` }} /> : null}
                <span className="mu-play-ic">{suena === p.ruta ? Ic.pausa(12) : Ic.play(12)}</span>
              </button>
              <div className="mu-t" data-tip={[nombrePieza(p), p.origen?.autor, p.carpeta].filter(Boolean).join(' · ')}>
                <span className="mu-n">{partible(nombrePieza(p))}</span>
                <span className="mu-d num">
                  {p.analisis === 'no' ? mmss(p.duracion) : p.analisis === 'hecho' ? (
                    <>{mmss(p.duracion)}{p.tempo ? ` · ${Math.round(p.tempo)} bpm` : ''}
                      {p.final_claro !== undefined && <span className={`mu-fin ${p.final_claro ? 'claro' : ''}`} data-tip={p.final_claro ? `Acaba con un final claro a los ${mmss(p.final)}` : 'Acaba en fundido'}>{p.final_claro ? 'final' : 'fundido'}</span>}</>
                  ) : p.analisis === 'error' ? <span className="mu-mal" data-tip={p.error}>Sin analizar</span> : <span>Analizando</span>}
                </span>
              </div>
              <button className="anadir" aria-label={`Añadir ${nombrePieza(p)}`} data-tip="Añadir en el cabezal" data-prueba="pieza-anadir" onClick={() => void importar([p.ruta], 'cabezal')}>{Ic.mas(13)}</button>
            </div>
          ))}
        </div>
        {menu && (
          <Menu ancla={{ x: menu.x, y: menu.y }} onCerrar={() => setMenu(null)} prueba="menu-pieza">
            <button onClick={() => void importar([menu.p.ruta], 'cabezal')}>{Ic.mas(14)}<span>Añadir en el cabezal</span></button>
            <button onClick={() => escuchar(menu.p)}>{Ic.play(14)}<span>{suena === menu.p.ruta ? 'Parar' : 'Escuchar'}</span></button>
            {menu.p.origen?.url && <button onClick={() => void navigator.clipboard?.writeText(menu.p.origen!.url!)}>{Ic.enlace(14)}<span>Copiar el enlace de YouTube</span></button>}
            <hr />
            <button className="peligro" onClick={() => void papelera(menu.p)}>{Ic.papelera(14)}<span>A la papelera de Windows</span></button>
          </Menu>
        )}
      </div>
    </div>
  );
}
