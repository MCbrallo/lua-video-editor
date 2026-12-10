// Lua · inicio (Inicio). Barra de 44 con la marca, buscar, Preferencias y Ayuda. Las dos entradas
// (Editar y Conecta tu IA), la rejilla de proyectos con su menú, y la papelera de Lua al final. Soltar vídeos en
// cualquier parte crea un proyecto con ellos (lo hace App con window.luaSoltar).
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as KE, type ReactNode } from 'react';
import { api, puente, urlMedia } from './api';
import { hay } from './funciones';
import { Ic } from './editor/iconos';
import Menu, { type Ancla } from './ui/Menu';
import Dialogo from './ui/Dialogo';
import { confirmar } from './ui/Confirmar';
import { Preferencias } from './Preferencias';
import { DialogoAtajos } from './editor/LineaAtajos';
import { alCambiar, leer as leerApariencia, saludo, useLua } from './ui/apariencia';
import marcaLua from './img/lua_marca.png';
import Desplegable from './ui/Desplegable';
import { BotonPlantillas, GuardarPlantilla, Recoger } from './DialogosProyecto';
import { textoError } from './ui/explicar';
import { ConectarIA } from './editor/ConectarIA';
import type { Fuente } from './editor/FuenteVisor';
import { duracion } from './ui/formatoTiempo';

export interface ResumenProyecto {
  id: string; nombre: string; carpeta: string; cambiado: number; creado?: string; duracion: number; fps?: number;
  ancho?: number; alto?: number; formato: string; clips?: number; recursos?: number; exportados?: number; miniatura: string | null;
}
export interface EnPapelera extends ResumenProyecto { borrado: number | null; bytes?: number }
export interface Aviso { texto: string; error?: boolean; accion?: { texto: string; hacer: () => void } }

type Props = {
  lista: ResumenProyecto[] | null;
  papelera: EnPapelera[];
  recargar: () => Promise<void>;
  abrir: (id: string, fuente?: Fuente) => void;
  nuevo: () => void;
  soltando: boolean;
  avisar: (a: Aviso) => void;
  /** empezar un proyecto desde una plantilla (srv_plantillas.py) */
  desdePlantilla?: (id: string) => void;
};

// ------------------------------------------------------------------ formatos de texto
export const hace = (t: number) => {
  const s = Date.now() / 1000 - t;
  if (s < 60) return 'ahora mismo';
  if (s < 3600) return `hace ${Math.max(1, Math.round(s / 60))} min`;
  const d = new Date(t * 1000), hoy = new Date();
  const dias = Math.round((new Date(hoy.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 864e5);
  if (dias === 0) return `hace ${Math.round(s / 3600)} h`;
  if (dias === 1) return 'ayer';
  if (dias < 7) return `hace ${dias} días`;
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', ...(d.getFullYear() !== hoy.getFullYear() ? { year: 'numeric' } : {}) }).replace('.', '');
};
export const duracionTexto = (s: number) => {
  const t = Math.round(s), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
};
const mcd = (a: number, b: number): number => (b ? mcd(b, a % b) : a);
export const aspecto = (p: { ancho?: number; alto?: number; formato: string }) => {
  if (!p.ancho || !p.alto) return p.formato;
  const g = mcd(p.ancho, p.alto), a = p.ancho / g, b = p.alto / g;
  return a <= 32 && b <= 32 ? `${a}:${b}` : p.formato;
};
export const megas = (b: number) => b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} kB` : b < 1e9 ? `${(b / 1e6).toFixed(b < 1e7 ? 1 : 0).replace('.', ',')} MB` : `${(b / 1e9).toFixed(1).replace('.', ',')} GB`;
const normal = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
/** Los datos de un proyecto, iguales en todas partes: 9:16 · 0:20 · hace 1 min (pulido I3) */
const resumen = (p: ResumenProyecto) => [aspecto(p), p.clips ? duracionTexto(p.duracion) : 'vacío', hace(p.cambiado)].join(' · ');

/** La marca de Lua. Usa Ic.marca cuando el sistema de iconos la tenga */
function Marca() {
  const m = (Ic as unknown as Record<string, ((t?: number) => ReactNode) | undefined>).marca;
  if (m) return <>{m(20)}</>;
  return (
    <svg width={20} height={20} viewBox="0 0 20 20" aria-hidden="true">
      <rect x="1" y="1" width="18" height="18" rx="5" fill="var(--azul)" />
      <path d="M5.5 13.5V7l4.5 4 4.5-4v6.5" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Miniatura de un proyecto. El fotograma va entero (un vertical se ve vertical) sobre él mismo desenfocado */
function Mini({ p, peq }: { p: ResumenProyecto; peq?: boolean }) {
  const [mal, setMal] = useState(false);
  const url = p.miniatura && !mal ? urlMedia(p.miniatura, 'miniatura') : null;
  return (
    <div className={`miniatura${peq ? ' peq' : ''}${url ? '' : ' vacia'}`}>
      {url ? (<>
        <div className="mini-fondo" style={{ backgroundImage: `url(${url})` }} />
        <img src={url} alt="" draggable={false} onError={() => setMal(true)} />
      </>) : !peq && <span className="mini-icono">{Ic.medios(20)}</span>}
    </div>
  );
}

// ------------------------------------------------------------------ inicio
export function Inicio({ lista, papelera, recargar, abrir: abrirProyecto, nuevo, soltando, avisar, desdePlantilla }: Props) {
  const abrir = (id: string) => abrirProyecto(id);
  const [buscar, setBuscar] = useState('');
  const [nombre, setNombre] = useState(() => leerApariencia().nombre.trim());
  useEffect(() => alCambiar((a) => setNombre(a.nombre.trim())), []);
  const [orden, setOrden] = useState<'reciente' | 'nombre'>(() => (localStorage.getItem('montaxe.orden') === 'nombre' ? 'nombre' : 'reciente'));
  const [menu, setMenu] = useState<{ p: ResumenProyecto; ancla: Ancla } | null>(null);
  const [renombrando, setRenombrando] = useState<string | null>(null);
  const [verPapelera, setVerPapelera] = useState(() => localStorage.getItem('montaxe.papelera') === '1');
  const [dialogo, setDialogo] = useState<'preferencias' | 'ayuda' | 'atajos' | 'conectar' | null>(null);
  // guardar como plantilla y recoger archivos, desde el menú de una tarjeta
  const [delProyecto, setDelProyecto] = useState<{ que: 'plantilla' | 'recoger'; p: ResumenProyecto } | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const [recien, setRecien] = useState<string | null>(null);
  const campoBuscar = useRef<HTMLInputElement>(null);
  const rejilla = useRef<HTMLDivElement>(null);

  useEffect(() => { localStorage.setItem('montaxe.orden', orden); }, [orden]);
  useEffect(() => { localStorage.setItem('montaxe.papelera', verPapelera ? '1' : '0'); }, [verPapelera]);
  useEffect(() => { if (!papelera.length) setVerPapelera(false); }, [papelera.length]);

  // Lo que se dice en los vídeos de todos los proyectos (srv_dicho.py). Desde 3 letras, al parar de escribir
  type DichoInicio = { pid: string; proyecto: string; rid: string; medio: string; t: number; fin: number; antes: string; dicho: string; despues: string };
  const [dichos, setDichos] = useState<DichoInicio[]>([]);
  useEffect(() => {
    const q = buscar.trim(); if (q.length < 3) { setDichos([]); return; }
    let vivo = true;
    const t = window.setTimeout(() => void api<{ resultados: DichoInicio[] }>(`/api/dicho?q=${encodeURIComponent(q)}`).then((r) => { if (vivo) setDichos(r.resultados); }).catch(() => { if (vivo) setDichos([]); }), 180);
    return () => { vivo = false; window.clearTimeout(t); };
  }, [buscar]);

  const vista = useMemo(() => {
    const q = normal(buscar.trim());
    const l = (lista ?? []).filter((p) => !q || normal(p.nombre).includes(q));
    return orden === 'nombre' ? [...l].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true, sensitivity: 'base' })) : l;
  }, [lista, buscar, orden]);

  // ----- acciones
  const fallo = (e: unknown, que = 'hacerlo') => avisar({ texto: textoError(e, que), error: true });
  async function aPapelera(p: ResumenProyecto) {
    try {
      await api(`/api/proyecto/${p.id}/papelera`, {});
      await recargar();
      avisar({ texto: `«${p.nombre}» está en la papelera`, accion: { texto: 'Deshacer', hacer: () => void restaurar(p.id, true) } });
    } catch (e) { fallo(e, 'mover el proyecto a la papelera'); }
  }
  async function restaurar(id: string, callado = false) {
    try {
      const r = await api<ResumenProyecto>(`/api/papelera/${id}/restaurar`, {});
      await recargar(); marcar(r.id);
      if (!callado) avisar({ texto: `«${r.nombre}» vuelve a estar en Proyectos` });
    } catch (e) { fallo(e, 'restaurar el proyecto'); }
  }
  async function duplicar(p: ResumenProyecto) {
    try {
      const r = await api<ResumenProyecto>(`/api/proyecto/${p.id}/duplicar`, {});
      await recargar(); marcar(r.id);
      avisar({ texto: `Duplicado como «${r.nombre}»` });
    } catch (e) { fallo(e, 'duplicar el proyecto'); }
  }
  async function renombrar(p: ResumenProyecto, nombre: string): Promise<boolean> {
    const n = nombre.replace(/\s+/g, ' ').trim();
    if (!n || n === p.nombre) { setRenombrando(null); return true; }
    try {
      await api(`/api/proyecto/${p.id}/renombrar`, { nombre: n });
      setRenombrando(null); await recargar(); return true;
    } catch (e) { fallo(e, 'renombrar el proyecto'); return false; }
  }
  async function borrarParaSiempre(p: EnPapelera) {
    const si = await confirmar({ titulo: `¿Borrar «${p.nombre}» para siempre?`, peligro: true, aceptar: 'Borrar para siempre',
      texto: `Se borra la carpeta del proyecto${p.exportados ? ` con ${plural(p.exportados, 'vídeo exportado', 'vídeos exportados')}` : ''}. No se puede deshacer.` });
    if (!si) return;
    try { await api(`/api/papelera/${p.id}`, undefined, 'DELETE'); await recargar(); } catch (e) { fallo(e, 'borrar el proyecto'); }
  }
  async function vaciar() {
    const total = papelera.reduce((a, p) => a + (p.bytes ?? 0), 0);
    const si = await confirmar({ titulo: '¿Vaciar la papelera?', peligro: true, aceptar: 'Vaciar la papelera',
      texto: `Se borran para siempre ${plural(papelera.length, 'proyecto', 'proyectos')} (${megas(total)}). No se puede deshacer.` });
    if (!si) return;
    try { await api('/api/papelera', undefined, 'DELETE'); await recargar(); avisar({ texto: 'Papelera vacía' }); } catch (e) { fallo(e, 'vaciar la papelera'); }
  }
  const mostrar = (ruta: string) => { const b = puente(); if (b) b.mostrar_en_carpeta(ruta); };
  function marcar(id: string) {
    setRecien(id);
    setTimeout(() => setRecien((x) => (x === id ? null : x)), 1600);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-prueba="proyecto-${id}"]`)?.scrollIntoView({ block: 'nearest' }));
  }

  // ----- teclado del inicio: Ctrl+N nuevo, Ctrl+F buscar, Ctrl+, preferencias
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (document.querySelector('.velo')) return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key.toLowerCase() === 'n') { e.preventDefault(); nuevo(); }
      else if (ctrl && e.key.toLowerCase() === 'f') { e.preventDefault(); campoBuscar.current?.focus(); campoBuscar.current?.select(); }
      else if (ctrl && e.key === ',') { e.preventDefault(); setDialogo('preferencias'); }
      else if (e.key === 'F1') { e.preventDefault(); setDialogo('ayuda'); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [nuevo]);

  // ----- soltar archivos en cualquier parte: el velo se ve mientras llegan dragover y se va al soltar o salir
  useEffect(() => {
    let t = 0;
    const sobre = (e: DragEvent) => {
      if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
      e.preventDefault(); setArrastrando(true);
      clearTimeout(t); t = window.setTimeout(() => setArrastrando(false), 160);
    };
    const suelta = (e: DragEvent) => { e.preventDefault(); clearTimeout(t); setArrastrando(false); };
    window.addEventListener('dragover', sobre); window.addEventListener('drop', suelta);
    return () => { window.removeEventListener('dragover', sobre); window.removeEventListener('drop', suelta); clearTimeout(t); };
  }, []);

  // ----- moverse por la rejilla con las flechas
  function teclaTarjeta(e: KE<HTMLDivElement>, p: ResumenProyecto) {
    if (renombrando) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Enter') { e.preventDefault(); abrir(p.id); return; }
    if (e.key === 'F2') { e.preventDefault(); setRenombrando(p.id); return; }
    if (e.key === 'Delete') { e.preventDefault(); void aPapelera(p); return; }
    if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); void duplicar(p); return; }
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault(); setMenu({ p, ancla: e.currentTarget.querySelector<HTMLElement>('.tarjeta-menu') ?? e.currentTarget }); return;
    }
    const t = [...(rejilla.current?.querySelectorAll<HTMLElement>('.tarjeta-p') ?? [])];
    const i = t.indexOf(e.currentTarget);
    if (i < 0) return;
    const cols = t.filter((x) => x.offsetTop === t[0].offsetTop).length || 1;
    const sig = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + cols, ArrowUp: i - cols, Home: 0, End: t.length - 1 }[e.key];
    if (sig !== undefined && t[sig]) { e.preventDefault(); t[sig].focus(); }
  }

  const n = lista?.length ?? 0;
  // «Seguir con» solo desde dos proyectos: con uno, la rejilla ya lo enseña justo debajo (pulido I2)
  const ultimo = lista && lista.length > 1 ? [...lista].sort((a, b) => b.cambiado - a.cambiado)[0] : null;
  const lua = useLua();
  const hoy = new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <div className="inicio">
      {/* Lua: la luz del último proyecto detrás de las islas, como en el editor */}
      {lua && ultimo?.miniatura && <div className="lua-luz lua-luz-img" aria-hidden="true"><b style={{ backgroundImage: `url(${urlMedia(ultimo.miniatura, 'miniatura')})` }} /><i /></div>}
      <header className="inicio-barra">
        <div className="marca"><span className="marca-lua"><Marca /><span>Lua</span></span><span className="lua-marca"><img src={marcaLua} alt="" /><b>LUA</b></span></div>
        <label className="campo buscar">
          {Ic.buscar(14)}
          <input ref={campoBuscar} type="search" placeholder={hay('transcribir') ? 'Buscar proyectos o lo que se dice' : 'Buscar proyectos'} aria-label="Buscar proyectos" value={buscar} spellCheck={false}
            onChange={(e) => setBuscar(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setBuscar(''); e.currentTarget.blur(); } }} />
          {buscar ? <button className="btn mini" aria-label="Borrar la búsqueda" onClick={() => { setBuscar(''); campoBuscar.current?.focus(); }}>{Ic.cerrar(12)}</button>
            : <kbd>Ctrl F</kbd>}
        </label>
        <div className="acciones">
          <button className="btn peq" aria-label="Preferencias" data-tip="Preferencias" data-atajo="Ctrl+," data-prueba="preferencias" onClick={() => setDialogo('preferencias')}>{Ic.ajustes(16)}</button>
          <button className="btn peq" aria-label="Ayuda" data-tip="Ayuda" data-atajo="F1" data-prueba="ayuda" onClick={() => setDialogo('ayuda')}>{Ic.ayuda(16)}</button>
        </div>
      </header>

      <main className="inicio-cuerpo">
        <div className="saludo">
          <h1 className="titulo">{saludo()}{nombre ? `, ${nombre}` : ''}</h1>
          <span className="saludo-sub">{hoy[0].toUpperCase() + hoy.slice(1)}{n ? ` · ${plural(n, 'proyecto', 'proyectos')}` : ''}</span>
        </div>
        {/* Editar siempre igual de grande; a su lado, Conecta tu IA y Seguir con */}
        <div className={`entradas${ultimo && !buscar ? ' tres' : ''}`}>
          <button className={`entrada editar${soltando ? ' soltando' : ''}`} data-prueba="editar" onClick={nuevo}>
            <span className="entrada-ico">{Ic.medios(20)}</span>
            <span className="entrada-txt">
              <span className="entrada-titulo">Editar</span>
              <span className="entrada-desc">Un proyecto nuevo. También vale soltar tus vídeos en cualquier parte.</span>
            </span>
            <kbd>Ctrl N</kbd>
          </button>
          <button className="entrada conia activa" data-prueba="conectar-ia" onClick={() => setDialogo('conectar')}>
            <span className="entrada-ico">{Ic.ia(20)}</span>
            <span className="entrada-txt">
              <span className="entrada-titulo">Conecta cualquier IA</span>
              <span className="entrada-desc">Claude, ChatGPT, Gemini o la que uses. Edita directamente dentro de Lua.</span>
            </span>
          </button>
          {ultimo && !buscar && (
            <button className="entrada continuar" data-prueba="continuar" onClick={() => abrir(ultimo.id)} aria-label={`Seguir con ${ultimo.nombre}`}>
              <span className="continuar-mini"><Mini p={ultimo} /></span>
              <span className="entrada-txt">
                <span className="etq mayus">Seguir con</span>
                <span className="entrada-titulo cortar">{ultimo.nombre}</span>
                <span className="entrada-desc">{resumen(ultimo)}</span>
              </span>
              <span className="continuar-ir">{Ic.chevronDerecha(16)}</span>
            </button>
          )}
        </div>

        {dichos.length > 0 && (
          <section className="dichos-inicio" data-prueba="dichos-inicio" aria-label="Dicho en tus vídeos">
            <div className="proyectos-cab"><h2>Dicho en tus vídeos</h2><span className="etq num">{dichos.length}</span></div>
            <div className="dichos-lista">
              {dichos.map((d, i) => (
                <button key={`${d.pid}-${d.rid}-${i}`} className="dicho-inicio" data-prueba={`dicho-inicio-${i}`}
                  onClick={() => abrirProyecto(d.pid, { rid: d.rid, en: d.t, sal: d.fin, t: Math.max(0, d.t - 0.3) })}
                  data-tip="Abrir el proyecto con ese vídeo en el visor de fuente y la frase marcada">
                  <span className="dicho-donde"><b>{d.proyecto}</b><span className="etq">{d.medio} · {duracion(d.t)}</span></span>
                  <span className="dicho-txt">{d.antes && <>…{d.antes} </>}<b>{d.dicho}</b>{d.despues && <> {d.despues}…</>}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="proyectos">
          <div className="proyectos-cab">
            <h2>Proyectos</h2>
            {n > 0 && <span className="etq num">{buscar ? `${vista.length} de ${n}` : n}</span>}
            <div className="derecha">
              {desdePlantilla && <BotonPlantillas desde={desdePlantilla} avisar={avisar} />}
              <Desplegable className="campo peq" aria-label="Ordenar" data-prueba="ordenar" value={orden} onChange={(e) => setOrden(e.target.value as typeof orden)}>
                <option value="reciente">Los más recientes primero</option>
                <option value="nombre">Por nombre</option>
              </Desplegable>
              <span className="sep" />
              <button className="btn peq" aria-label="Mostrar la carpeta de proyectos" data-tip={puente() ? 'Mostrar la carpeta de proyectos' : 'Mostrar la carpeta. Solo en la ventana de Lua'}
                disabled={!puente() || !lista?.length} onClick={() => lista?.[0] && mostrar(lista[0].carpeta)}>{Ic.carpeta(16)}</button>
            </div>
          </div>

          {lista && n === 0 && (
            <div className="vacio">
              <span className="vacio-ico">{Ic.proyecto(20)}</span>
              <b>Aún no hay proyectos</b>
              <span className="etq">Pulsa Editar o suelta tus vídeos aquí para empezar.</span>
            </div>
          )}
          {lista && n > 0 && vista.length === 0 && (
            <div className="vacio bajo"><span className="etq">{dichos.length ? 'Ningún proyecto se llama así, pero se dice en tus vídeos (arriba).' : 'Ningún proyecto se llama así.'}</span></div>
          )}
          {vista.length > 0 && (
            <div className="rejilla" ref={rejilla}>
              {vista.map((p) => (
                <Tarjeta key={p.id} p={p} recien={recien === p.id} renombrando={renombrando === p.id}
                  abrir={() => abrir(p.id)} onMenu={(ancla) => setMenu({ p, ancla })} onTecla={(e) => teclaTarjeta(e, p)}
                  empezarRenombrar={() => setRenombrando(p.id)} renombrar={(x) => renombrar(p, x)} cancelar={() => setRenombrando(null)} />
              ))}
            </div>
          )}
        </section>

        <Papelera lista={papelera} abierta={verPapelera} cambiar={() => setVerPapelera((v) => !v)}
          restaurar={(p) => void restaurar(p.id)} borrar={(p) => void borrarParaSiempre(p)} vaciar={() => void vaciar()} />
      </main>

      {menu && (
        <Menu ancla={menu.ancla} onCerrar={() => setMenu(null)} prueba="menu-proyecto" alinear="fin" minAncho={208}>
          <button onClick={() => abrir(menu.p.id)}>{Ic.abrir(14)} Abrir <kbd>Intro</kbd></button>
          <button onClick={() => setRenombrando(menu.p.id)}>{Ic.renombrar(14)} Renombrar <kbd>F2</kbd></button>
          <button onClick={() => void duplicar(menu.p)}>{Ic.duplicar(14)} Duplicar <kbd>Ctrl D</kbd></button>
          <button disabled={!puente()} onClick={() => mostrar(menu.p.carpeta)}
            data-tip={puente() ? undefined : 'Solo en la ventana de Lua'} data-tip-lado="derecha">{Ic.carpeta(14)} Mostrar en la carpeta</button>
          <button data-prueba="guardar-plantilla-menu" onClick={() => setDelProyecto({ que: 'plantilla', p: menu.p })}>{Ic.nuevo(14)} Guardar como plantilla…</button>
          <button data-prueba="recoger-menu" onClick={() => setDelProyecto({ que: 'recoger', p: menu.p })}>{Ic.descargar(14)} Recoger archivos…</button>
          <hr />
          <button className="peligro" data-prueba="mover-papelera" onClick={() => void aPapelera(menu.p)}>{Ic.papelera(14)} Mover a la papelera <kbd>Supr</kbd></button>
        </Menu>
      )}

      {(arrastrando || soltando) && (
        <div className="soltar-velo" aria-live="polite">
          <div className="soltar-caja">
            {Ic.descargar(20)}
            <b>{soltando ? 'Creando el proyecto…' : 'Suelta para crear un proyecto'}</b>
            <span>{soltando ? 'Enseguida se abre el editor con tus vídeos.' : 'Los vídeos y la música se importan al soltarlos.'}</span>
          </div>
        </div>
      )}

      {delProyecto?.que === 'plantilla' && <GuardarPlantilla p={delProyecto.p} cerrar={() => setDelProyecto(null)} avisar={avisar} />}
      {delProyecto?.que === 'recoger' && <Recoger p={delProyecto.p} cerrar={() => setDelProyecto(null)} avisar={avisar} />}
      {dialogo === 'preferencias' && <Preferencias cerrar={() => setDialogo(null)} papelera={papelera} />}
      {dialogo === 'ayuda' && <Ayuda cerrar={() => setDialogo(null)} atajos={() => setDialogo('atajos')} />}
      {dialogo === 'conectar' && <Dialogo titulo="Conecta cualquier IA" onCerrar={() => setDialogo(null)} ancho={620} prueba="dialogo-conectar"
        pie={<button className="btn alto principal" onClick={() => setDialogo(null)}>Hecho</button>}><ConectarIA /></Dialogo>}
      {dialogo === 'atajos' && <DialogoAtajos cerrar={() => setDialogo(null)} />}
    </div>
  );
}

// ------------------------------------------------------------------ tarjeta de proyecto
function Tarjeta({ p, recien, renombrando, abrir, onMenu, onTecla, empezarRenombrar, renombrar, cancelar }: {
  p: ResumenProyecto; recien: boolean; renombrando: boolean; abrir: () => void; onMenu: (a: Ancla) => void; onTecla: (e: KE<HTMLDivElement>) => void;
  empezarRenombrar: () => void; renombrar: (n: string) => Promise<boolean>; cancelar: () => void;
}) {
  const reloj = useRef(0);
  const vacio = !p.clips;
  const datos = [p.formato, p.fps ? `${Math.round(p.fps * 100) / 100} f/s` : '', p.clips ? plural(p.clips, 'clip', 'clips') : 'sin clips',
    p.exportados ? plural(p.exportados, 'exportado', 'exportados') : ''].filter(Boolean).join(' · ');
  return (
    <div className={`tarjeta-p${recien ? ' recien' : ''}`} role="button" tabIndex={0} data-prueba={`proyecto-${p.id}`} aria-label={`Abrir ${p.nombre}`}
      onClick={(e) => { if (!(e.target as HTMLElement).closest('.tarjeta-menu, .tarjeta-nombre, input')) abrir(); }}
      onContextMenu={(e) => { e.preventDefault(); onMenu({ x: e.clientX, y: e.clientY }); }}
      onKeyDown={onTecla}>
      <div className="tarjeta-mini">
        <Mini p={p} />
        {!vacio && <span className="duracion num">{duracionTexto(p.duracion)}</span>}
        <button className="btn mini tarjeta-menu" aria-label={`Más acciones de ${p.nombre}`} data-tip="Más acciones" tabIndex={-1}
          onClick={(e) => { e.stopPropagation(); onMenu(e.currentTarget); }}>{Ic.puntos(14)}</button>
      </div>
      {renombrando ? (
        <NombreEditable inicial={p.nombre} renombrar={renombrar} cancelar={cancelar} />
      ) : (
        <span className="tarjeta-nombre cortar" data-tip={p.nombre.length > 24 ? p.nombre : undefined}
          onClick={() => { clearTimeout(reloj.current); reloj.current = window.setTimeout(abrir, 240); }}
          onDoubleClick={(e) => { e.stopPropagation(); clearTimeout(reloj.current); empezarRenombrar(); }}>{p.nombre}</span>
      )}
      <span className="tarjeta-datos etq num" data-tip={datos}>
        {aspecto(p)}<i>·</i>{vacio ? 'vacío' : plural(p.clips ?? 0, 'clip', 'clips')}<i>·</i>{hace(p.cambiado)}
      </span>
    </div>
  );
}

function NombreEditable({ inicial, renombrar, cancelar }: { inicial: string; renombrar: (n: string) => Promise<boolean>; cancelar: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const ocupado = useRef(false);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  const hecho = async () => {
    if (ocupado.current) return;
    ocupado.current = true;
    const ok = await renombrar(ref.current?.value ?? inicial);
    ocupado.current = false;
    if (!ok) { ref.current?.focus(); ref.current?.select(); }
  };
  return (
    <input ref={ref} className="campo peq tarjeta-campo" defaultValue={inicial} aria-label="Nombre del proyecto" maxLength={120} spellCheck={false}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); void hecho(); }
        if (e.key === 'Escape') { e.preventDefault(); cancelar(); }
      }}
      onBlur={() => void hecho()} />
  );
}

// ------------------------------------------------------------------ papelera de Lua
function Papelera({ lista, abierta, cambiar, restaurar, borrar, vaciar }: {
  lista: EnPapelera[]; abierta: boolean; cambiar: () => void; restaurar: (p: EnPapelera) => void; borrar: (p: EnPapelera) => void; vaciar: () => void;
}) {
  const total = lista.reduce((a, p) => a + (p.bytes ?? 0), 0);
  return (
    <section className={`papelera${abierta ? ' abierta' : ''}`} data-prueba="papelera">
      <div className="papelera-cab">
        <button className="btn bajo papelera-boton" aria-expanded={abierta} disabled={!lista.length} onClick={cambiar} data-prueba="ver-papelera">
          {Ic.papelera(14)} Papelera
          <span className="etq num">{lista.length ? plural(lista.length, 'proyecto', 'proyectos') : 'vacía'}</span>
          {lista.length > 0 && <span className="chev">{Ic.chevronDerecha(12)}</span>}
        </button>
        {abierta && lista.length > 0 && (
          <button className="btn bajo peligro" data-prueba="vaciar-papelera" onClick={vaciar}>Vaciar la papelera</button>
        )}
      </div>
      {abierta && lista.length > 0 && (
        <div className="papelera-lista">
          {lista.map((p) => (
            <div key={p.id} className="papelera-fila" data-prueba={`papelera-${p.id}`}>
              <Mini p={p} peq />
              <span className="papelera-nombre cortar">{p.nombre}</span>
              <span className="etq num cortar">{aspecto(p)} · {p.clips ? duracionTexto(p.duracion) : 'vacío'}</span>
              <span className="etq num cortar">{p.borrado ? `Borrado ${hace(p.borrado)}` : ''}</span>
              <div className="papelera-acc">
                <button className="btn bajo claro" data-prueba="restaurar" onClick={() => restaurar(p)}>{Ic.restaurar(14)} Restaurar</button>
                <button className="btn bajo peligro" data-tip="Se pide confirmación. No se puede deshacer" data-prueba="borrar-siempre" onClick={() => borrar(p)}>{Ic.papelera(14)} Borrar</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ ayuda
function Ayuda({ cerrar, atajos }: { cerrar: () => void; atajos: () => void }) {
  const fila = (texto: string, teclas: string[]) => (
    <div className="ayuda-fila"><span>{texto}</span><span className="teclas">{teclas.map((t) => <kbd key={t}>{t}</kbd>)}</span></div>
  );
  return (
    <Dialogo titulo="Ayuda" onCerrar={cerrar} ancho="estrecho" prueba="dialogo-ayuda"
      pie={<><button className="btn alto contorno izq" onClick={atajos}>{Ic.teclado(16)} Atajos del editor</button><button className="btn alto principal" onClick={cerrar}>Entendido</button></>}>
      <ol className="ayuda-pasos">
        <li><b>Editar</b> abre un proyecto vacío. Importa tus vídeos o suéltalos encima de la ventana.</li>
        <li>Monta en la línea de tiempo. Todo se guarda solo y se puede deshacer siempre, aunque cierres.</li>
        <li><b>Conecta cualquier IA</b> y pídele los cambios en su chat. Edita directamente dentro de Lua y lo suyo se deshace.</li>
        <li><b>Exportar</b> deja el vídeo comprobado en la carpeta «exportado» de cada proyecto.</li>
      </ol>
      <div className="ayuda-atajos">
        <span className="etq mayus">En el inicio</span>
        {fila('Proyecto nuevo', ['Ctrl', 'N'])}
        {fila('Buscar proyectos', ['Ctrl', 'F'])}
        {fila('Abrir el proyecto elegido', ['Intro'])}
        {fila('Renombrar', ['F2'])}
        {fila('Duplicar', ['Ctrl', 'D'])}
        {fila('Mover a la papelera', ['Supr'])}
        {fila('Preferencias', ['Ctrl', ','])}
      </div>
    </Dialogo>
  );
}
