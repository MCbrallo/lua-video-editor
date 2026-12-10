// Lua · preferencias (Preferencias). Solo lo que es verdad hoy: dónde viven los proyectos, la biblioteca
// y la papelera, el espacio libre y las versiones. Nada de opciones que no hagan nada.
import { useEffect, useState } from 'react';
import { api, puente } from './api';
import { hay } from './funciones';
import { ConectarIA } from './editor/ConectarIA';
import { Componentes } from './editor/componentes';
import { Ic } from './editor/iconos';
import Dialogo from './ui/Dialogo';
import { megas, type EnPapelera } from './Inicio';
import { atajo, perfil, ponerPerfil, type Perfil } from './editor/atajos';
import { DialogoAtajos } from './editor/LineaAtajos';
import { ACENTOS, ESCALAS, TEMAS, guardar, leer, temaElegido, useEscala, type Acento, type Densidad, type Tema } from './ui/apariencia';
import Desplegable from './ui/Desplegable';
import { ponerPref, usePref, type FormatoTiempo } from './ui/prefEdicion';
import { explicar, MostrarError, type ErrorPanel } from './ui/explicar';
import { ponerOcultos, useOcultos } from './ui/galeria';
import { DE_SERIE, plantillasForma } from './proyecto/textoPlantillas';
import { ANIM_DURANTE, ANIM_ENTRADA, ANIM_SALIDA } from './motor/animaciones';
import { ANIM_TEXTO } from './motor/textoAnim';
import { LUTS_LUA } from './motor/colorClip';

interface Ajustes { proyectos: string; biblioteca: string; papelera: string; version: string; ffmpeg: string; python: string; libre: number | null }

/** Una ruta larga se acorta por el medio, así se ven el disco y la carpeta final (C:\Users\…\Lua\Proyectos) */
const gigas = (b: number) => `${(b / 1e9).toFixed(b < 1e10 ? 1 : 0).replace('.', ',')} GB`;

export function Preferencias({ cerrar, papelera }: { cerrar: () => void; papelera: EnPapelera[] }) {
  const [a, setA] = useState<Ajustes | null>(null);
  const [error, setError] = useState<ErrorPanel>(null);
  const [p, setP] = useState<Perfil>(perfil);
  const [verAtajos, setVerAtajos] = useState(false);
  const cambiarPerfil = (x: Perfil) => { ponerPerfil(x); setP(x); };
  const [ap, setAp] = useState(leer);
  const escala = useEscala();
  const [sec, setSec] = useState<'apariencia' | 'edicion' | 'palabras' | 'galeria' | 'carpetas' | 'atajos' | 'equipo' | 'copias' | 'ia' | 'componentes'>('apariencia');
  const ed = usePref();
  const cambiarAp = (c: Parameters<typeof guardar>[0]) => setAp(guardar(c));
  useEffect(() => { api<Ajustes>('/api/ajustes').then(setA).catch((e) => setError(explicar(e, 'leer los ajustes'))); }, []);
  // la caché de proxies a la vista y liberable (QUEJAS.md: en CapCut no hay botón y llega a comerse el disco)
  const [cache, setCache] = useState<{ carpeta: string; recursos: number; liberable: number; sin_uso: number } | null>(null);
  const [liberando, setLiberando] = useState(false);
  const leerCache = () => api<typeof cache>('/api/cache').then(setCache).catch(() => setCache(null));
  useEffect(() => { void leerCache(); }, []);
  const liberar = async () => {
    setLiberando(true);
    try { await api('/api/cache/liberar', {}); await leerCache(); } catch (e: any) { setError(explicar(e, 'liberar la caché')); }
    finally { setLiberando(false); }
  };
  const b = puente();
  const ocupa = papelera.reduce((s, p) => s + (p.bytes ?? 0), 0);

  const carpeta = (nombre: string, ruta: string | undefined, nota: string) => (
    <div className="pref-fila">
      <span className="etq">{nombre}</span>
      <div className="pref-valor">
        <span className="pref-ruta">{ruta ?? '…'}</span>
        <span className="etq">{nota}</span>
      </div>
      <button className="btn bajo contorno" disabled={!b || !ruta} onClick={() => ruta && b?.mostrar_en_carpeta(ruta)}
        data-tip={b ? undefined : 'Solo en la ventana de Lua'}>{Ic.carpeta(14)} Mostrar</button>
    </div>
  );

  return (
    <>
    <Dialogo titulo="Preferencias" onCerrar={cerrar} prueba="dialogo-preferencias" pie={<button className="btn alto principal" onClick={cerrar}>Hecho</button>}>
      <MostrarError v={error} />
      <div className="pref-pestanas">
        <nav className="pref-nav" role="tablist" aria-label="Secciones">
          {([['apariencia', 'Apariencia', Ic.paleta], ['edicion', 'Edición', Ic.cuchilla], ...(hay('transcribir') ? [['palabras', 'Palabras', Ic.transcripcion]] : []) as [typeof sec, string, typeof Ic.paleta][], ['galeria', 'Galería', Ic.imagenes], ['carpetas', 'Carpetas', Ic.carpeta], ['atajos', 'Atajos', Ic.teclado], ['copias', 'Caché y copias', Ic.reloj], ['componentes', 'Componentes', Ic.descargar], ['ia', 'Tu IA', Ic.ia], ['equipo', 'Este equipo', Ic.monitor]] as const).map(([k, n, ic]) => (
            <button key={k} role="tab" aria-selected={sec === k} className={sec === k ? 'sel' : ''} data-prueba={`pref-${k}`} onClick={() => setSec(k)}>{ic(15)}<span>{n}</span></button>
          ))}
        </nav>
        <div className="pref-sec">
          {sec === 'apariencia' && (
      <div className="pref-grupo">
        <h3 className="etq mayus">Apariencia</h3>
        <div className="pref-fila">
          <span className="etq">Diseño</span>
          <div className="pref-valor">
            <Desplegable className="campo peq pref-sel" aria-label="Diseño de la interfaz" data-prueba="tema" value={temaElegido(ap)} onChange={(e) => cambiarAp({ tema: e.target.value as Tema })}>
              {TEMAS.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </Desplegable>
            <span className="etq">{TEMAS.find((x) => x.id === temaElegido(ap))?.nota}</span>
          </div>
        </div>
        <div className="pref-fila">
          <span className="etq">Color</span>
          <div className="pref-valor">
            <div className="pref-color">
              <span className="pref-color-m" style={{ background: ACENTOS.find((x) => x.id === ap.acento)?.color }} aria-hidden />
              <Desplegable className="campo peq" aria-label="Color de la interfaz" data-prueba="acentos" value={ap.acento} onChange={(e) => cambiarAp({ acento: e.target.value as Acento })}>
                {ACENTOS.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
              </Desplegable>
            </div>
            <span className="etq">{ACENTOS.find((x) => x.id === ap.acento)?.nota}. Es el de los botones, la selección y el cabezal. El verde de la IA no cambia.</span>
          </div>
        </div>
        <div className="pref-fila">
          <span className="etq">Tamaño</span>
          <div className="pref-valor">
            <Desplegable className="campo peq pref-sel" aria-label="Tamaño de la interfaz" data-prueba="densidad" value={ap.densidad} onChange={(e) => cambiarAp({ densidad: e.target.value as Densidad })}>
              <option value="comoda">Cómodo</option>
              <option value="compacta">Compacto</option>
            </Desplegable>
            <span className="etq">Compacto cabe más en pantallas pequeñas.</span>
          </div>
        </div>
        <div className="pref-fila">
          <span className="etq">Ampliación</span>
          <div className="pref-valor">
            <Desplegable className="campo peq pref-sel" aria-label="Ampliación de la interfaz" data-prueba="escala" value={String(ap.escala ?? 'auto')}
              onChange={(e) => cambiarAp({ escala: e.target.value === 'auto' ? 'auto' : Number(e.target.value) })}>
              {ESCALAS.map((x) => <option key={String(x.id)} value={String(x.id)}>{x.nombre}</option>)}
            </Desplegable>
            <span className="etq">{(ap.escala ?? 'auto') === 'auto'
              ? `Lua se amplía sola en pantallas grandes para verse igual que en cualquier otra. Ahora va al ${Math.round(escala * 100)} %.`
              : 'Fija, sea cual sea la pantalla.'}</span>
          </div>
        </div>
        <div className="pref-fila">
          <span className="etq">Tu nombre</span>
          <div className="pref-valor">
            <input className="campo peq pref-nombre" value={ap.nombre} maxLength={24} aria-label="Tu nombre" placeholder="Tu nombre"
              onChange={(e) => cambiarAp({ nombre: e.target.value })} />
            <span className="etq">Para el saludo del inicio.</span>
          </div>
        </div>
      </div>
          )}
          {sec === 'edicion' && (
      <div className="pref-grupo" data-prueba="pref-edicion-grupo">
        <h3 className="etq mayus">Edición</h3>
        <div className="pref-fila">
          <span className="etq">Avance</span>
          <div className="pref-valor">
            <Desplegable className="campo peq pref-sel" aria-label="Fotogramas que salta Mayús con las flechas" data-prueba="pref-paso" value={String(ed.pasoAvance)}
              onChange={(e) => ponerPref({ pasoAvance: Number(e.target.value) })}>
              {[5, 10, 15, 25, 30, 60].map((x) => <option key={x} value={String(x)}>{x} fotogramas</option>)}
            </Desplegable>
            <span className="etq">Con Mayús y las flechas.</span>
          </div>
        </div>
        <div className="pref-fila">
          <span className="etq">Imágenes</span>
          <div className="pref-valor">
            <Desplegable className="campo peq pref-sel" aria-label="Duración de una imagen al ponerla" data-prueba="pref-imagen" value={String(ed.durImagen)}
              onChange={(e) => ponerPref({ durImagen: Number(e.target.value) })}>
              {[1, 2, 3, 4, 5, 8, 10].map((x) => <option key={x} value={String(x)}>{x === 1 ? '1 segundo' : `${x} segundos`}</option>)}
            </Desplegable>
            <span className="etq">Al ponerla. Luego se alarga por su borde.</span>
          </div>
        </div>
        <div className="pref-fila">
          <span className="etq">Tiempo</span>
          <div className="pref-valor">
            <Desplegable className="campo peq pref-sel" aria-label="Cómo se escribe el tiempo" data-prueba="pref-tiempo" value={ed.formatoTiempo}
              onChange={(e) => ponerPref({ formatoTiempo: e.target.value as FormatoTiempo })}>
              <option value="codigo">Código de tiempo</option>
              <option value="segundos">Minutos y segundos</option>
              <option value="fotogramas">Fotogramas</option>
            </Desplegable>
            <span className="etq num">{ed.formatoTiempo === 'codigo' ? '00:00:14:19, con los fotogramas al final' : ed.formatoTiempo === 'segundos' ? '0:14,63' : '439, contando desde el principio'}</span>
          </div>
        </div>
        <label className="pref-fila">
          <span className="etq">Al arrastrar</span>
          <span className="pref-valor"><span className="pref-casilla"><input type="checkbox" className="interruptor" data-prueba="pref-oir" checked={ed.oirArrastre} onChange={(e) => ponerPref({ oirArrastre: e.target.checked })} /> Oír el sonido</span>
            <span className="etq">Suena un trocito al mover el cabezal.</span></span>
        </label>
        <label className="pref-fila">
          <span className="etq">Al exportar</span>
          <span className="pref-valor"><span className="pref-casilla"><input type="checkbox" className="interruptor" data-prueba="pref-aviso" checked={ed.avisoExportar} onChange={(e) => ponerPref({ avisoExportar: e.target.checked })} /> Avisar al acabar</span>
            <span className="etq">Un sonido y, si estás en otra ventana, un aviso.</span></span>
        </label>
      </div>
          )}
          {sec === 'carpetas' && (
      <div className="pref-grupo">
        <h3 className="etq mayus">Carpetas</h3>
        {carpeta('Proyectos', a?.proyectos, 'Cada proyecto es una carpeta .montaxe con lo exportado dentro.')}
        {carpeta('Biblioteca', a?.biblioteca, 'Música, sonidos, imágenes y fuentes que salen en el editor.')}
        <CarpetaRevision />
        {carpeta('Papelera', a?.papelera, papelera.length ? `${papelera.length} ${papelera.length === 1 ? 'proyecto' : 'proyectos'}, ${megas(ocupa)}. Se vacía solo cuando tú lo pides.` : 'Vacía. Lo que borras va aquí y se puede restaurar.')}
      </div>
          )}
          {sec === 'atajos' && (
      <div className="pref-grupo">
        <h3 className="etq mayus">Atajos de teclado</h3>
        <div className="pref-fila">
          <span className="etq">Teclas como</span>
          <div className="pref-valor">
            <Desplegable className="campo peq pref-sel" aria-label="Perfil de atajos" data-prueba="perfil-atajos" value={p} onChange={(e) => cambiarPerfil(e.target.value as Perfil)}>
              <option value="capcut">Como en CapCut</option>
              <option value="premiere">Como en Premiere</option>
            </Desplegable>
            <span className="etq num">Dividir con {atajo('dividir', p)}, exportar con {atajo('exportar', p)}. Cambia en el editor al momento.</span>
          </div>
          <button className="btn bajo contorno" onClick={() => setVerAtajos(true)}>{Ic.teclado(14)} Ver todos</button>
        </div>
      </div>
          )}
          {sec === 'copias' && <CacheYCopias cache={cache?.recursos ?? null} />}
          {sec === 'palabras' && <Glosario />}
          {sec === 'galeria' && <Galeria />}
          {sec === 'componentes' && <Componentes />}
          {sec === 'ia' && <div className="pref-grupo"><h3 className="etq mayus">Conecta cualquier IA</h3><ConectarIA /></div>}
          {sec === 'equipo' && (
      <div className="pref-grupo">
        <h3 className="etq mayus">Este equipo</h3>
        <div className="pref-datos">
          <span className="etq">Espacio libre</span><span className="num">{a?.libre != null ? `${gigas(a.libre)} en el disco de los proyectos` : '…'}</span>
          <span className="etq">Caché</span>
          <span className="pref-cache">
            <span className="num">{cache ? `${cache.recursos < 1e9 ? megas(cache.recursos) : gigas(cache.recursos)} en vistas ligeras y audios preparados` : '…'}</span>
            {cache && cache.liberable > 50 * 2 ** 20
              ? <button className="btn bajo contorno" disabled={liberando} data-prueba="liberar-cache" onClick={() => void liberar()}
                  data-tip="Borra lo preparado de los medios que no usa ningún proyecto. Tus vídeos no se tocan">{Ic.papelera(14)} Liberar {cache.liberable < 1e9 ? megas(cache.liberable) : gigas(cache.liberable)}</button>
              : cache && <span className="etq">Nada que liberar</span>}
          </span>
          <span className="etq">Lua</span><span className="num" data-tip={a ? `Por dentro: ffmpeg ${a.ffmpeg || 'no encontrado'} y Python ${a.python}` : undefined}>{a ? `Versión ${a.version || 'sin número'}` : '…'}{a && !a.ffmpeg ? '. Falta una pieza para leer vídeo: reinstala Lua' : ''}</span>
        </div>
      </div>
          )}
        </div>
      </div>
    </Dialogo>
    {verAtajos && <DialogoAtajos cerrar={() => setVerAtajos(false)} />}
    </>
  );
}

/** Dónde se copian las revisiones para verlas y comentarlas en el móvil (movil_notas.py). Sin elegir, no se copian */
function CarpetaRevision() {
  const [ruta, setRuta] = useState<string | null>(null);
  const [error, setError] = useState<ErrorPanel>(null);
  useEffect(() => { api<{ carpeta_revision: string }>('/api/preferencias').then((r) => setRuta(r.carpeta_revision)).catch(() => {}); }, []);
  const poner = async (c: string) => {
    try { setRuta((await api<{ carpeta_revision: string }>('/api/preferencias', { carpeta_revision: c }, 'PUT')).carpeta_revision); setError(null); } catch (e) { setError(explicar(e, 'guardar la carpeta')); }
  };
  const b = puente();
  return (
    <>
      <div className="pref-fila" data-prueba="pref-revision">
        <span className="etq">Revisiones</span>
        <div className="pref-valor">
          <span className="pref-ruta">{ruta || 'Sin elegir'}</span>
          <span className="etq">Una carpeta que se vea en tu móvil, como la de Drive. Ahí se copian las exportaciones de revisión.</span>
        </div>
        {ruta ? <button className="btn bajo contorno" onClick={() => void poner('')}>{Ic.cerrar(14)} Quitar</button>
          : <button className="btn bajo contorno" disabled={!b} onClick={() => void b?.elegir_carpeta('').then((c: string) => c && poner(c))}>{Ic.carpeta(14)} Elegir</button>}
      </div>
      <MostrarError v={error} />
    </>
  );
}

// ------------------------------------------------------------------ el glosario de correcciones
// Lo que se corrigió una vez en una transcripción y sale bien en las siguientes (srv_glosario.py). Todo a la vista, con
// su borrar, y se puede añadir a mano antes de transcribir
interface EntradaG { de: string; a: string; veces?: number }
/** Fase 4: lo que trae Lua en sus galerías, para quitar lo que no guste. No se borra, se
 *  esconde (ui/galeria.ts): deja de salir en sus listas y lo que ya está puesto en un clip se queda */
type ItemG = { k: string; nombre: string; explica?: string; grupo?: string };
const GALERIA: Record<'texto' | 'anim' | 'look', { nombre: string; items: () => ItemG[] }> = {
  texto: { nombre: 'Plantillas de texto', items: () => [
    ...DE_SERIE.map((d) => ({ k: `texto:serie:${d.id}`, nombre: d.nombre, explica: d.explica, grupo: 'Rótulos' })),
    ...plantillasForma().map((f) => ({ k: `texto:${f.id}`, nombre: f.nombre, explica: f.explica, grupo: 'Formas' }))] },
  anim: { nombre: 'Animaciones', items: () => [
    ...ANIM_ENTRADA.map(([id, n, e]) => ({ k: `anim:entra:${id}`, nombre: n, explica: e, grupo: 'Entrada de un clip' })),
    ...ANIM_SALIDA.map(([id, n, e]) => ({ k: `anim:sale:${id}`, nombre: n, explica: e, grupo: 'Salida de un clip' })),
    ...ANIM_DURANTE.map(([id, n, e]) => ({ k: `anim:durante:${id}`, nombre: n, explica: e, grupo: 'Durante un clip' })),
    ...ANIM_TEXTO.map((t) => ({ k: `animtexto:${t.id}`, nombre: t.entrada, explica: t.explica, grupo: 'Rótulos y formas' }))] },
  look: { nombre: 'Looks', items: () => LUTS_LUA.map((x) => ({ k: `look:${x.id}`, nombre: x.nombre, explica: x.explica })) },
};
function Galeria() {
  const ocultos = useOcultos();
  const [g, setG] = useState<keyof typeof GALERIA>('texto');
  const [error, setError] = useState<ErrorPanel>(null);
  const items = GALERIA[g].items();
  const quitadas = items.filter((x) => ocultos.has(x.k));
  const cambiar = (c: Record<string, boolean>) => ponerOcultos(c).then(() => setError(null)).catch((e) => setError(explicar(e, 'guardar la galería')));
  return (
    <div className="pref-grupo" data-prueba="pref-galeria">
      <h3 className="etq mayus">Galería</h3>
      <p className="etq pref-nota">Quita lo que no te guste de lo que trae Lua. Deja de salir en su lista y en sus desplegables. Lo que ya está puesto en un clip se queda como está.</p>
      <MostrarError v={error} />
      <div className="pref-galeria-cab">
        <Desplegable className="campo peq" aria-label="Qué galería" data-prueba="galeria-grupo" value={g} onChange={(e) => setG(e.target.value as typeof g)}>
          {(Object.keys(GALERIA) as (keyof typeof GALERIA)[]).map((k) => {
            const its = GALERIA[k].items(), q = its.filter((x) => ocultos.has(x.k)).length;
            return <option key={k} value={k}>{q ? `${GALERIA[k].nombre}, ${its.length - q} de ${its.length}` : `${GALERIA[k].nombre}, ${its.length}`}</option>;
          })}
        </Desplegable>
        <button className="btn bajo contorno" disabled={!quitadas.length} data-prueba="galeria-todo" data-tip={quitadas.length ? `Vuelven las ${quitadas.length} que quitaste de aquí` : 'No has quitado nada de aquí'} onClick={() => void cambiar(Object.fromEntries(quitadas.map((x) => [x.k, false])))}>
          {Ic.restaurar(14)} Enseñar todo</button>
      </div>
      <div className="pref-galeria-lista" role="list" aria-label={GALERIA[g].nombre}>
        {items.map((x, i) => <div key={x.k} role="listitem">
          {x.grupo && x.grupo !== items[i - 1]?.grupo && <p className="etq mayus pref-galeria-grupo">{x.grupo}</p>}
          <label className={`pref-galeria-item${ocultos.has(x.k) ? ' fuera' : ''}`}>
            <input type="checkbox" checked={!ocultos.has(x.k)} data-prueba={`galeria-${x.k}`} onChange={(e) => void cambiar({ [x.k]: !e.target.checked })} />
            <span className="cortar"><b>{x.nombre}</b>{x.explica && <span className="etq"> · {x.explica}</span>}</span>
          </label>
        </div>)}
      </div>
    </div>
  );
}

function Glosario() {
  const [E, setE] = useState<EntradaG[] | null>(null);
  const [error, setError] = useState<ErrorPanel>(null);
  const [de, setDe] = useState(''); const [a, setA] = useState('');
  useEffect(() => { api<{ entradas: EntradaG[] }>('/api/glosario').then((r) => setE(r.entradas)).catch((e) => setError(explicar(e, 'leer el glosario'))); }, []);
  const anadir = async () => {
    try { const r = await api<{ entradas: EntradaG[] }>('/api/glosario', { de, a }); setE(r.entradas); setDe(''); setA(''); setError(null); }
    catch (e) { setError(explicar(e, 'añadirlo al glosario')); }
  };
  const quitar = (x: EntradaG) => api<{ entradas: EntradaG[] }>('/api/glosario/quitar', { de: x.de }).then((r) => setE(r.entradas)).catch((e) => setError(explicar(e, 'quitarlo del glosario')));
  return (
    <div className="pref-grupo" data-prueba="pref-glosario">
      <h3 className="etq mayus">Glosario</h3>
      <p className="etq pref-nota">Lo que corriges una vez en una transcripción sale bien en las siguientes. Se apunta solo lo que parece un nombre o un término (con mayúscula, apóstrofo o número). Lo demás, con Al glosario en la palabra elegida, o aquí.</p>
      <MostrarError v={error} />
      <div className="pref-glosa-nueva">
        <input className="campo peq" placeholder="Lo que sale" aria-label="Como lo escribe la transcripción" value={de} onChange={(e) => setDe(e.target.value)} data-prueba="glosa-de" />
        <span className="etq">sale</span>
        <input className="campo peq" placeholder="Lo correcto" aria-label="Como debe salir" value={a} onChange={(e) => setA(e.target.value)} data-prueba="glosa-a"
          onKeyDown={(e) => { if (e.key === 'Enter' && de.trim() && a.trim()) void anadir(); }} />
        <button className="btn bajo contorno" disabled={!de.trim() || !a.trim()} onClick={() => void anadir()} data-prueba="glosa-anadir">{Ic.mas(14)} Añadir</button>
      </div>
      {E && !E.length && <p className="etq pref-nota">Todavía no hay nada. Corrige una palabra en la pestaña Transcripción.</p>}
      {E && E.length > 0 && (
        <div className="pref-glosa-lista" role="list" aria-label="Glosario">
          {E.map((x) => (
            <div className="pref-glosa" role="listitem" key={x.de}>
              <span className="cortar">{x.de}</span><span className="etq">sale</span><b className="cortar">{x.a}</b>
              <button className="btn mini" aria-label={`Quitar ${x.de}`} data-tip="Quitar del glosario" onClick={() => void quitar(x)}>{Ic.papelera(14)}</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ caché y copias
// El tope de la caché (srv_preferencias.py y mantenimiento.podar) y las copias de seguridad de cada día (srv_copias.py)
interface PrefServidor { cache_tope_gb: number; copias: boolean; copias_n: number; topes: number[] }
interface Copias { carpeta: string; copias: { dia: string; t: number | null; proyectos: number | null }[]; haciendo: boolean; error: string | null }

function CacheYCopias({ cache }: { cache: number | null }) {
  const [x, setX] = useState<PrefServidor | null>(null);
  const [c, setC] = useState<Copias | null>(null);
  const [haciendo, setHaciendo] = useState(false);
  const [error, setError] = useState<ErrorPanel>(null);
  const b = puente();
  const leerCopias = () => api<Copias>('/api/copias').then(setC).catch(() => setC(null));
  useEffect(() => { api<PrefServidor>('/api/preferencias').then(setX).catch((e) => setError(explicar(e, 'leer las preferencias'))); void leerCopias(); }, []);
  const poner = (cambio: Partial<PrefServidor>) => api<PrefServidor>('/api/preferencias', cambio, 'PUT').then(setX).catch((e) => setError(explicar(e, 'guardar la preferencia')));
  const ahora = async () => {
    setHaciendo(true);
    try { await api('/api/copias/ahora', {}); await leerCopias(); } catch (e) { setError(explicar(e, 'hacer la copia')); }
    finally { setHaciendo(false); }
  };
  const ultima = c?.copias[0];
  const copiasValor = !x ? '' : x.copias ? String(x.copias_n) : 'no';
  return (
    <div className="pref-grupo">
      <MostrarError v={error} />
      <h3 className="etq mayus">Caché</h3>
      <div className="pref-fila">
        <span className="etq">Tope</span>
        <div className="pref-valor">
          <Desplegable className="campo peq pref-sel" aria-label="Tope de la caché" data-prueba="tope-cache" value={x ? String(x.cache_tope_gb) : ''} disabled={!x}
            onChange={(e) => void poner({ cache_tope_gb: Number(e.target.value) })}>
            {(x?.topes ?? [40]).map((t) => <option key={t} value={t}>{t ? `${t} GB` : 'Sin tope'}</option>)}
          </Desplegable>
          <span className="etq">{cache !== null ? `Ahora ocupa ${cache < 1e9 ? megas(cache) : gigas(cache)}. ` : ''}Al pasarlo se borra lo que lleva más tiempo sin usarse, nunca lo de un proyecto abierto. Lo borrado se prepara otra vez solo si hace falta.</span>
        </div>
      </div>
      <h3 className="etq mayus">Copias de seguridad</h3>
      <div className="pref-fila">
        <span className="etq">Copias</span>
        <div className="pref-valor">
          <Desplegable className="campo peq pref-sel" aria-label="Copias de seguridad" data-prueba="copias" value={copiasValor} disabled={!x}
            onChange={(e) => void poner(e.target.value === 'no' ? { copias: false } : { copias: true, copias_n: Number(e.target.value) })}>
            <option value="7">Las últimas 7</option>
            <option value="14">Las últimas 14</option>
            <option value="30">Las últimas 30</option>
            <option value="no">Sin copias</option>
          </Desplegable>
          <span className="etq">{ultima ? `La última es del ${new Date(`${ultima.dia}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}, con ${ultima.proyectos === 1 ? 'un proyecto' : `${ultima.proyectos ?? 0} proyectos`}.` : 'Aún no hay ninguna.'} Se hace una cada día. Lo exportado no se copia. Se recupera desde el historial del editor.</span>
          <span className="pref-botones">
            <button className="btn bajo contorno" disabled={haciendo || c?.haciendo} data-prueba="copia-ahora" onClick={() => void ahora()}>{Ic.reloj(14)} {haciendo ? 'Copiando…' : 'Hacer una ahora'}</button>
            <button className="btn bajo contorno" disabled={!b || !c} onClick={() => c && b?.mostrar_en_carpeta(c.carpeta)} data-tip={b ? c?.carpeta : 'Solo en la ventana de Lua'}>{Ic.carpeta(14)} Mostrar</button>
          </span>
        </div>
      </div>
    </div>
  );
}
