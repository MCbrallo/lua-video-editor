// Lua · pestaña Medios de la biblioteca. Los medios del proyecto en miniaturas, con carpetas,
// etiquetas, tramos guardados y grupos sincronizados. Un desplegable elige qué se ve. Doble clic abre el medio en el
// visor de fuente. El menú del medio quita, renombra, muestra en la carpeta y cambia por otro archivo. Elegir dos o más (Ctrl o Mayús) deja sincronizarlos por el sonido. Buscar mira el nombre y, con tres letras o
// más, también lo que se dice en todos los medios transcritos.
import { textoError } from '../ui/explicar';
import { memo, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, puente, urlMedia, type RecursoServidor } from '../api';
import type { Proyecto, RecursoP, SecuenciaP } from '../proyecto/modelo';
import * as M from '../proyecto/medios';
import { sincronizar, angulos, duracionGrupo, type Senal } from '../proyecto/sincronizar';
import type { Importando } from './Editor';
import type { Fuente } from './FuenteVisor';
import { tecladoEnFuente } from './FuenteVisor';
import { Ic } from './iconos';
import { partible } from '../ui/formatoTiempo';
import { YoutubeMedios } from './YoutubeMedios';
import { hay } from '../funciones';
import { atajo } from './atajos';
import Menu from '../ui/Menu';
import { BotonEscenasMedio } from './CurvasTiempo';
import Desplegable from '../ui/Desplegable';
import { confirmar } from '../ui/Confirmar';
import { duracion } from '../ui/formatoTiempo';

// un solo formato de duración en toda la app (HOJA 0.8)
const mmss = duracion;
const TOKEN = typeof location === 'undefined' ? '' : new URLSearchParams(location.hash.slice(1)).get('t') ?? '';
type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void) => void;

/** El medio del servidor como lo guarda el proyecto (lo mismo que hace importar en Editor.tsx) */
export function recursoDe(r: RecursoServidor): RecursoP {
  return { tipo: r.medidas.tipo ?? 'video', nombre: r.nombre, ruta: r.ruta, huella: r.id,
    medidas: { ancho: r.medidas.ancho, alto: r.medidas.alto, fps: r.medidas.fps, duracion: r.medidas.duracion, tiene_audio: r.medidas.tiene_audio, hdr: r.medidas.hdr, rotacion: r.medidas.rotacion },
    ...(r.musica ? { musica: { tempo: r.musica.tempo, metro: r.musica.metro, downbeats: r.musica.downbeats, final: r.musica.final, final_claro: r.musica.final_claro, tonalidad: r.musica.tonalidad } } : {}) };
}

/** La señal de sonido de un medio a 2 kHz y su hora de grabación, para sincronizar */
export async function senalDe(rid: string): Promise<Senal> {
  const [d, f] = await Promise.all([
    fetch(`/api/medio/${rid}/senal?tasa=2000&t=${encodeURIComponent(TOKEN)}`).then(async (r) => (r.ok ? new Float32Array(await r.arrayBuffer()) : null)).catch(() => null),
    api<{ t: number | null }>(`/api/medio/${rid}/fecha`).then((x) => x.t).catch(() => null),
  ]);
  return { rid, datos: d, tasa: 2000, fecha: f };
}

type Item = { tipo: 'recurso'; id: string; r: RecursoP } | { tipo: 'tramo'; id: string } | { tipo: 'grupo'; id: string } | { tipo: 'carpeta'; id: string };

type PropsMedios = {
  P: Proyecto; s: SecuenciaP; cabeza: ReactNode; q: string; importando: Importando[];
  importarConDialogo: () => void; quitarImportando: (i: Importando) => void;
  /** YouTube en Medios: lo bajado de YouTube entra en el proyecto por aquí */
  importar?: (rutas: string[]) => Promise<void>;
  poner: (rid: string) => void; ponerTramo: (id: string) => void; ponerGrupo: (gid: string) => void;
  abrir: (f: Fuente) => void; hacer: Hacer; avisar: (t: string) => void;
  reemplazable?: (rid: string) => string | null; reemplazar?: (rid: string) => void;
  arrastrar: (dato: object) => (e: React.DragEvent) => void;
};

// El panel de Medios se repintaba entero en cada fotograma al reproducir (el editor cambia de
// fotograma y todo lo de dentro se vuelve a pintar), con sus 75 tarjetas e iconos, y quitaba y ponía nodos sin parar.
// Ahora solo se repinta si cambia algo suyo (el proyecto, el filtro, lo que se importa). Las funciones que recibe pasan
// por una referencia, así siempre llaman a la de ahora aunque el panel no se haya vuelto a pintar
const MediosPanelGuardado = memo(MediosPanelVivo, (a, b) => {
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = (a as Record<string, unknown>)[k], y = (b as Record<string, unknown>)[k];
    if (k === 'cabeza' || (typeof x === 'function' && typeof y === 'function')) continue;
    if (!Object.is(x, y)) return false;
  }
  return true;
});
export function MediosPanel(p: PropsMedios) {
  const vivo = useRef(p); vivo.current = p;
  const fijas = useRef(new Map<string, (...a: unknown[]) => unknown>());
  const q: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p)) {
    if (typeof v !== 'function') { q[k] = v; continue; }
    if (!fijas.current.has(k)) fijas.current.set(k, (...a: unknown[]) => (vivo.current as unknown as Record<string, ((...b: unknown[]) => unknown) | undefined>)[k]?.(...a));
    q[k] = fijas.current.get(k);
  }
  return <MediosPanelGuardado {...(q as PropsMedios)} />;
}

function MediosPanelVivo(p: PropsMedios) {
  const { P } = p;
  const [ver, setVer] = useState('raiz');
  const [sel, setSel] = useState<string[]>([]);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [renombrando, setRenombrando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const q = p.q.trim().toLowerCase();
  const carpetas = P.carpetas ?? [];
  // si se borró la carpeta que se estaba viendo, a la raíz
  const verOk = ver.startsWith('c:') && !carpetas.some((c) => `c:${c.id}` === ver) ? 'raiz' : ver;

  const usos = useMemo(() => { const t = M.usosTodos(P), m = new Map<string, number>(); for (const rid of Object.keys(P.recursos)) m.set(rid, t.get(rid) ?? 0); return m; }, [P]);
  const dichos = useMemo(() => (q.length >= 3 ? M.buscarDicho(P, q) : []), [P, q]);
  // buscar en todos los brutos: los vídeos con sonido (y los audios que no son música de la biblioteca) que
  // aún no tienen transcripción no entran en la búsqueda. Se pueden transcribir todos de una vez desde aquí
  const sinTexto = useMemo(() => Object.entries(P.recursos).filter(([rid, r]) => !P.transcripciones?.[rid] && r.medidas.tiene_audio && r.medidas.duracion > 1
    && (r.tipo === 'video' || (r.tipo === 'audio' && !r.musica))).map(([rid]) => rid), [P]);
  const [transcribiendo, setTranscribiendo] = useState<{ hechos: number; total: number } | null>(null);
  const transcribirTodos = async (rids: string[]) => {
    let idioma = 'es'; try { idioma = (localStorage.getItem('montaxe.idiomaVoz') || 'es').slice(0, 2); } catch { /* sin almacenamiento */ }
    setTranscribiendo({ hechos: 0, total: rids.length });
    try {
      for (const rid of rids) await api(`/api/recurso/${rid}/transcribir`, { idioma });
      const faltan = new Set(rids);
      for (let k = 0; k < 3600 && faltan.size; k++) {
        await new Promise((ok) => setTimeout(ok, 2000));
        for (const rid of [...faltan]) {
          const e = await api<{ hecho?: boolean; error?: string; transcripcion?: unknown }>(`/api/recurso/${rid}/transcripcion`).catch(() => null);
          if (!e) continue;
          if (e.hecho && e.transcripcion) { const T = e.transcripcion; p.hacer('Transcripción', (_, PP) => { PP.transcripciones = { ...(PP.transcripciones ?? {}), [rid]: T as never }; }); faltan.delete(rid); }
          else if (e.error) faltan.delete(rid);
        }
        setTranscribiendo({ hechos: rids.length - faltan.size, total: rids.length });
      }
      p.avisar(faltan.size ? `Transcritos ${rids.length - faltan.size} de ${rids.length}` : `Transcritos los ${rids.length}. Ya se puede buscar lo que se dice en ellos`);
    } catch (e) { p.avisar(textoError(e, 'transcribir')); }
    finally { setTranscribiendo(null); }
  };

  // ------------------------------------------------------------ qué se ve
  const items: Item[] = useMemo(() => {
    // las copias al revés que hace Invertir no salen (tiempo)
    const recs = Object.entries(P.recursos).filter(([, r]) => !r.invertido).map(([id, r]) => ({ tipo: 'recurso' as const, id, r }));
    const tramos = Object.entries(P.subclips ?? {}).map(([id]) => ({ tipo: 'tramo' as const, id }));
    const grupos = Object.keys(P.grupos ?? {}).map((id) => ({ tipo: 'grupo' as const, id }));
    const carpeta = (it: Item) => (it.tipo === 'recurso' ? it.r.carpeta : it.tipo === 'tramo' ? P.subclips![it.id].carpeta : undefined);
    const etiqueta = (it: Item) => (it.tipo === 'recurso' ? it.r.etiqueta : it.tipo === 'tramo' ? P.subclips![it.id].etiqueta : undefined);
    const nombre = (it: Item) => (it.tipo === 'recurso' ? it.r.nombre : it.tipo === 'tramo' ? P.subclips![it.id].nombre : it.tipo === 'grupo' ? P.grupos![it.id].nombre : '');
    if (q) return [...grupos, ...recs, ...tramos].filter((it) => nombre(it).toLowerCase().includes(q));
    if (verOk === 'todo') return [...grupos, ...recs, ...tramos];
    if (verOk === 'sinusar') return recs.filter((it) => !usos.get(it.id));
    if (verOk === 'tramos') return tramos;
    if (verOk === 'grupos') return grupos;
    if (verOk.startsWith('e:')) return [...recs, ...tramos].filter((it) => etiqueta(it) === verOk.slice(2));
    if (verOk.startsWith('c:')) return [...recs, ...tramos].filter((it) => carpeta(it) === verOk.slice(2));
    return [...carpetas.map((c) => ({ tipo: 'carpeta' as const, id: c.id })), ...grupos, ...recs.filter((it) => !carpeta(it)), ...tramos.filter((it) => !carpeta(it))];
  }, [P, q, verOk, usos, carpetas]);

  // ------------------------------------------------------------ acciones
  const elegir = (id: string, e: React.MouseEvent) => {
    tecladoEnFuente(true);
    if (e.ctrlKey || e.metaKey) setSel((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
    else if (e.shiftKey && sel.length) {
      const ids = items.map((x) => x.id), a = ids.indexOf(sel[sel.length - 1]), b = ids.indexOf(id);
      setSel(a < 0 || b < 0 ? [id] : ids.slice(Math.min(a, b), Math.max(a, b) + 1).filter((x) => items.find((y) => y.id === x)?.tipo !== 'carpeta'));
    } else setSel([id]);
  };
  const abrirItem = (it: Item) => {
    if (it.tipo === 'carpeta') { setVer(`c:${it.id}`); setSel([]); return; }
    if (it.tipo === 'grupo') { p.ponerGrupo(it.id); return; }
    if (it.tipo === 'tramo') { const t = P.subclips![it.id]; p.abrir({ rid: t.recurso, en: t.en, sal: t.sal, t: t.en, n: Date.now() }); return; }
    if (it.r.tipo === 'imagen') { p.poner(it.id); return; }
    p.abrir({ rid: it.id, t: 0, n: Date.now() });
  };
  const quitar = async (ids: string[]) => {
    const recs = ids.filter((id) => P.recursos[id]), tramos = ids.filter((id) => P.subclips?.[id]), grupos = ids.filter((id) => P.grupos?.[id]);
    const n = recs.reduce((a, id) => a + (usos.get(id) ?? 0), 0);
    if (recs.length) {
      const nombre = recs.length === 1 ? `«${P.recursos[recs[0]].nombre}»` : `${recs.length} medios`;
      const si = await confirmar({
        titulo: `¿Quitar ${nombre} del proyecto?`, aceptar: 'Quitar', peligro: n > 0, prueba: 'confirmar-quitar',
        texto: n > 0 ? `Se usa en ${n === 1 ? 'un clip' : `${n} clips`} de la línea de tiempo, que también se van. El archivo sigue en el disco. Se puede deshacer.`
          : 'No se usa en la línea de tiempo. El archivo sigue en el disco.',
      });
      if (!si) return;
    }
    p.hacer(recs.length + tramos.length + grupos.length > 1 ? 'Quitar medios' : recs.length ? 'Quitar medio' : 'Quitar', (_, PP) => {
      for (const id of recs) M.quitarMedio(PP, id);
      for (const id of tramos) M.quitarTramo(PP, id);
      for (const id of grupos) delete PP.grupos![id];
    });
    setSel([]);
    if (n) p.avisar(n === 1 ? 'Quitado, con su clip' : `Quitado, con ${n} clips`);
  };
  const mostrar = async (rid: string) => {
    try {
      const r = await api<{ abierto: boolean; ruta: string }>(`/api/medio/${rid}/mostrar`, {});
      if (!r.abierto) p.avisar(`Está en ${r.ruta}`);
    } catch (e: any) { p.avisar(textoError(e, 'mostrar el archivo en su carpeta')); }
  };
  const cambiarArchivo = async (rid: string) => {
    const b = puente(); if (!b) { p.avisar('Elegir otro archivo solo se puede en la ventana de Lua'); return; }
    const rutas: string[] = await b.elegir_archivos(P.recursos[rid]?.tipo === 'audio' ? 'audio' : 'medios');
    if (!rutas.length) return;
    setOcupado(`Preparando ${rutas[0].split(/[\\/]/).pop()}`);
    try {
      const r = await api<RecursoServidor>('/api/importar', { ruta: rutas[0] });
      const nuevo = recursoDe(r), viejo = P.recursos[rid];
      if (viejo && nuevo.tipo !== viejo.tipo) { p.avisar(`Ese archivo es ${nuevo.tipo === 'audio' ? 'un audio' : nuevo.tipo === 'imagen' ? 'una imagen' : 'un vídeo'} y este medio no`); return; }
      p.hacer(`Cambiar ${viejo?.nombre ?? 'el medio'} por ${r.nombre}`, (_, PP) => M.cambiarMedio(PP, rid, r.id, nuevo));
      setSel([r.id]);
      p.avisar(nuevo.medidas.duracion + 0.05 < (viejo?.medidas.duracion ?? 0) ? 'Cambiado. El archivo nuevo es más corto y algún clip se ha recortado' : 'Cambiado. Los clips siguen en su sitio');
    } catch (e: any) { p.avisar(textoError(e, 'usar ese archivo')); }
    finally { setOcupado(null); }
  };
  const sincronizarSel = async (ids: string[]) => {
    const rids = ids.filter((id) => P.recursos[id] && P.recursos[id].tipo !== 'imagen');
    if (rids.length < 2) { p.avisar('Elige dos o más vídeos o audios con Ctrl'); return; }
    setOcupado(`Sincronizando ${rids.length} medios por el sonido`);
    try {
      const senales = await Promise.all(rids.map(senalDe));
      const n = Object.keys(P.grupos ?? {}).length + 1;
      const res = sincronizar(P, senales, `Grupo ${n}`);
      if (!res) { p.avisar('No hay un sonido en común ni hora de grabación. No se pudieron alinear'); return; }
      const gid = `g${Date.now().toString(36)}`;
      p.hacer('Sincronizar por el sonido', (_, PP) => { PP.grupos = { ...(PP.grupos ?? {}), [gid]: res.grupo }; });
      setSel([gid]);
      const cams = angulos(P, res.grupo).length;
      p.avisar(res.avisos[0] ?? (res.grupo.metodo === 'audio'
        ? `Sincronizados por el sonido. ${cams > 1 ? 'Doble clic en el grupo para ponerlo como multicámara' : 'Doble clic en el grupo para ponerlo con el sonido bueno'}`
        : 'Alineados por la hora de grabación'));
    } catch (e: any) { p.avisar(textoError(e, 'sincronizar')); }
    finally { setOcupado(null); }
  };
  const nuevaCarpeta = () => {
    let id = '';
    p.hacer('Nueva carpeta', (_, PP) => { id = M.crearCarpeta(PP, 'Carpeta nueva'); if (sel.length) M.moverACarpeta(PP, sel, id); });
    setRenombrando(id);
  };
  const soltarEn = (cid: string | null) => (e: React.DragEvent) => {
    e.preventDefault(); setSobre(null);
    const d = e.dataTransfer.getData('application/x-lua'); if (!d) return;
    const x = JSON.parse(d), id = x.tipo === 'recurso' ? x.rid : x.tipo === 'subclip' ? x.id : null;
    if (!id) return;
    const ids = sel.includes(id) ? sel : [id];
    p.hacer(cid ? 'Mover a la carpeta' : 'Sacar de la carpeta', (_, PP) => M.moverACarpeta(PP, ids, cid));
  };
  const teclas = (e: React.KeyboardEvent, it: Item) => {
    if (renombrando) return;
    if (e.key === 'Enter') { e.preventDefault(); abrirItem(it); }
    else if (e.key === 'F2') { e.preventDefault(); setRenombrando(it.id); }
    else if (e.key === 'Delete' && it.tipo !== 'carpeta') { e.preventDefault(); e.stopPropagation(); void quitar(sel.includes(it.id) ? sel : [it.id]); }
  };

  // ------------------------------------------------------------ piezas
  const Nombre = ({ id, texto, ic }: { id: string; texto: string; ic?: ReactNode }) => renombrando === id ? (
    <input className="medio-ren" autoFocus defaultValue={texto} aria-label="Nombre" onFocus={(e) => e.target.select()} onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenombrando(null); }}
      onBlur={(e) => { const v = e.target.value.trim(); setRenombrando(null); if (v && v !== texto) p.hacer('Renombrar', (_, PP) => { if (PP.carpetas?.some((c) => c.id === id)) M.renombrarCarpeta(PP, id, v); else M.renombrarMedio(PP, id, v); }); }} />
  ) : <span className="medio-n" onDoubleClick={(e) => { e.stopPropagation(); setRenombrando(id); }}>{ic}{typeof texto === 'string' ? partible(texto) : texto}</span>;
  const Etq = ({ e }: { e?: string }) => { const x = M.ETIQUETAS.find((y) => y.id === e); return x ? <span className="etq-punto" style={{ background: x.color }} aria-label={`Etiqueta ${x.nombre}`} /> : null; };

  const tarjeta = (it: Item) => {
    const comun = {
      key: it.id, tabIndex: 0, 'data-prueba': `medio-${it.id}`,
      className: `medio-t ${sel.includes(it.id) ? 'elegido' : ''} ${sobre === it.id ? 'sobre' : ''}`,
      onClick: (e: React.MouseEvent) => elegir(it.id, e), onDoubleClick: () => abrirItem(it), onKeyDown: (e: React.KeyboardEvent) => teclas(e, it),
      onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); if (!sel.includes(it.id)) setSel([it.id]); setMenu({ id: it.id, x: e.clientX, y: e.clientY }); },
    };
    if (it.tipo === 'carpeta') {
      const c = carpetas.find((x) => x.id === it.id)!;
      const n = Object.values(P.recursos).filter((r) => r.carpeta === it.id).length + Object.values(P.subclips ?? {}).filter((r) => r.carpeta === it.id).length;
      return (
        <div {...comun} className={`${comun.className} carpeta-t`} data-tip={`${c.nombre}. Doble clic para abrirla. Suelta medios encima para guardarlos`}
          onDragOver={(e) => { e.preventDefault(); setSobre(it.id); }} onDragLeave={() => setSobre(null)} onDrop={soltarEn(it.id)}>
          <div className="mini"><span className="mini-ic">{Ic.carpeta(22)}</span><span className="dur num">{n}</span></div>
          <Nombre id={it.id} texto={c.nombre} />
        </div>
      );
    }
    if (it.tipo === 'grupo') {
      const g = P.grupos![it.id], cams = angulos(P, g).length;
      return (
        <div {...comun} className={`${comun.className} grupo-t`} draggable={false}
          data-tip={`${g.nombre}. ${g.miembros.length} medios ${g.metodo === 'audio' ? 'sincronizados por el sonido' : 'alineados por la hora'}. Doble clic para ponerlo ${cams > 1 ? 'como multicámara' : 'con el sonido bueno'}`}>
          <div className="mini"><span className="mini-ic">{cams > 1 ? Ic.camaras(22) : Ic.sincronizar(22)}</span><span className="dur num">{mmss(duracionGrupo(P, g))}</span></div>
          <Nombre id={it.id} texto={g.nombre} />
        </div>
      );
    }
    if (it.tipo === 'tramo') {
      const t = P.subclips![it.id], r = P.recursos[t.recurso];
      return (
        <div {...comun} className={`${comun.className} tramo-t ${r?.tipo === 'audio' ? 'audio' : ''}`} draggable onDragStart={p.arrastrar({ tipo: 'subclip', id: it.id })}
          data-tip={`${t.nombre}. Tramo de ${r?.nombre}, de ${mmss(t.en)} a ${mmss(t.sal)}. Doble clic para verlo en la fuente`}>
          <div className="mini">
            {r?.tipo === 'video' ? <div className="fondo" style={{ backgroundImage: `url(${urlMedia(t.recurso, 'miniatura')})` }} /> : <span className="mini-audio">{Ic.pistaAudio(20)}</span>}
            <span className="tramo-ic" aria-label="Tramo guardado">{Ic.bandera(10)}</span>
            <span className="dur num">{mmss(t.sal - t.en)}</span>
            <Etq e={t.etiqueta} />
            <button className="anadir" aria-label={`Añadir ${t.nombre} en el cabezal`} data-tip="Añadir en el cabezal" onClick={(e) => { e.stopPropagation(); p.ponerTramo(it.id); }}>{Ic.mas(13)}</button>
          </div>
          <Nombre id={it.id} texto={t.nombre} />
        </div>
      );
    }
    const { r } = it, n = usos.get(it.id) ?? 0;
    return (
      <div {...comun} className={`${comun.className} ${r.tipo === 'audio' ? 'audio' : ''}`} draggable onDragStart={p.arrastrar({ tipo: 'recurso', rid: it.id })}
        data-tip={`${r.nombre}. ${r.tipo === 'video' ? `${r.medidas.ancho}×${r.medidas.alto}, ${Math.round(r.medidas.fps)} f/s` : r.tipo === 'imagen' ? `Imagen, ${r.medidas.ancho}×${r.medidas.alto}` : 'Audio'}${n ? `. En uso ${n === 1 ? 'una vez' : `${n} veces`}` : ''}${r.tipo !== 'imagen' ? '. Doble clic para verlo en la fuente' : ''}`}>
        <div className="mini">
          {r.tipo !== 'audio' ? <div className="fondo" style={{ backgroundImage: `url(${urlMedia(it.id, 'miniatura')})` }} /> : <span className="mini-audio">{Ic.pistaAudio(20)}</span>}
          {r.tipo !== 'imagen' && <span className="dur num">{mmss(r.medidas.duracion)}</span>}
          {n > 0 && <span className="uso" aria-label="En uso en la línea de tiempo">{Ic.ok(9)}</span>}
          <Etq e={r.etiqueta} />
          <button className="anadir" aria-label={`Añadir ${r.nombre} en el cabezal`} data-tip="Añadir en el cabezal" data-prueba={`poner-${it.id}`}
            onClick={(e) => { e.stopPropagation(); p.poner(it.id); }}>{Ic.mas(13)}</button>
        </div>
        <Nombre id={it.id} texto={r.nombre} ic={r.tipo === 'audio' ? <span className="medio-n-ic">{Ic.musica(11)}</span> : undefined} />
      </div>
    );
  };

  // ------------------------------------------------------------ menú
  const menuDe = (id: string) => {
    const ids = sel.includes(id) ? sel : [id];
    const r = P.recursos[id], t = P.subclips?.[id], g = P.grupos?.[id], c = carpetas.find((x) => x.id === id);
    const sinc = ids.filter((x) => P.recursos[x] && P.recursos[x].tipo !== 'imagen').length;
    const etqActual = r?.etiqueta ?? t?.etiqueta;
    const carpActual = r?.carpeta ?? t?.carpeta;
    if (c) return (<>
      <button onClick={() => { setVer(`c:${id}`); setSel([]); }}>{Ic.abrir(14)}<span>Abrir</span></button>
      <button onClick={() => setRenombrando(id)}>{Ic.renombrar(14)}<span>Renombrar</span></button>
      <hr />
      <button className="peligro" data-prueba="quitar-carpeta" onClick={() => p.hacer('Quitar carpeta', (_, PP) => M.quitarCarpeta(PP, id))}>{Ic.papelera(14)}<span>Quitar la carpeta (sus medios se quedan)</span></button>
    </>);
    if (g) {
      const cams = angulos(P, g).length;
      return (<>
        <button data-prueba="poner-grupo" onClick={() => p.ponerGrupo(id)}>{cams > 1 ? Ic.camaras(14) : Ic.mas(14)}<span>{cams > 1 ? 'Poner como multicámara en el cabezal' : 'Poner con el sonido bueno en el cabezal'}</span></button>
        <button onClick={() => setRenombrando(id)}>{Ic.renombrar(14)}<span>Renombrar</span></button>
        <hr />
        <button className="peligro" onClick={() => void quitar([id])}>{Ic.papelera(14)}<span>Deshacer el grupo</span></button>
      </>);
    }
    const cual = r ? p.reemplazable?.(id) ?? null : null;
    return (<>
      {(r?.tipo !== 'imagen') && <button data-prueba="ver-fuente" onClick={() => abrirItem(r ? { tipo: 'recurso', id, r } : { tipo: 'tramo', id })}>{Ic.monitor(14)}<span>Ver en el visor de fuente</span></button>}
      {r?.tipo === 'video' && <BotonEscenasMedio rid={id} />}
      <button onClick={() => (r ? p.poner(id) : p.ponerTramo(id))}>{Ic.mas(14)}<span>Añadir en el cabezal</span></button>
      {r && <button disabled={!cual} data-prueba="reemplazar" onClick={() => p.reemplazar?.(id)}
        data-tip={cual ? undefined : `Elige en la línea de tiempo un clip de ${r.tipo === 'audio' ? 'audio' : 'vídeo'} para cambiarlo por este`}>
        {Ic.restaurar(14)}<span>{cual ? `Reemplazar «${cual}»` : 'Reemplazar el clip elegido'}</span></button>}
      {sinc >= 2 && <><hr /><button data-prueba="sincronizar" onClick={() => void sincronizarSel(ids)}>{Ic.sincronizar(14)}<span>Sincronizar {sinc} medios por el sonido</span></button></>}
      <hr />
      <button data-prueba="renombrar-medio" onClick={() => setRenombrando(id)}>{Ic.renombrar(14)}<span>Renombrar</span><kbd>F2</kbd></button>
      {r && <button data-prueba="mostrar-carpeta" onClick={() => void mostrar(id)}>{Ic.carpeta(14)}<span>Mostrar en su carpeta</span></button>}
      {r && <button data-prueba="cambiar-archivo" onClick={() => void cambiarArchivo(id)}>{Ic.importar(14)}<span>Cambiar por otro archivo</span></button>}
      <hr />
      <div className="titulo-m">Carpeta</div>
      {carpetas.length > 0 && <button className={!carpActual ? 'marcado' : ''} onClick={() => p.hacer('Sacar de la carpeta', (_, PP) => M.moverACarpeta(PP, ids, null))}><span>Sin carpeta</span></button>}
      {carpetas.map((x) => <button key={x.id} className={carpActual === x.id ? 'marcado' : ''} onClick={() => p.hacer('Mover a la carpeta', (_, PP) => M.moverACarpeta(PP, ids, x.id))}>{Ic.carpeta(14)}<span>{x.nombre}</span></button>)}
      <button onClick={nuevaCarpeta}>{Ic.mas(14)}<span>Carpeta nueva con {ids.length === 1 ? 'este' : `estos ${ids.length}`}</span></button>
      <hr />
      <div className="titulo-m">Etiqueta</div>
      {M.ETIQUETAS.map((x) => (
        <button key={x.id} className={etqActual === x.id ? 'marcado' : ''} data-prueba={`etiqueta-${x.id}`}
          onClick={() => p.hacer(`Etiqueta ${x.nombre}`, (_, PP) => M.ponerEtiqueta(PP, ids, etqActual === x.id ? null : x.id))}>
          <span className="etq-punto en-menu" style={{ background: x.color }} /><span>{x.nombre}</span></button>
      ))}
      <hr />
      <button className="peligro" data-prueba="quitar-medio" onClick={() => void quitar(ids)}>{Ic.papelera(14)}<span>{t ? 'Quitar el tramo' : ids.length > 1 ? `Quitar ${ids.length} del proyecto` : 'Quitar del proyecto'}</span><kbd>Supr</kbd></button>
    </>);
  };

  const nRec = Object.keys(P.recursos).length;
  const nomCarpeta = verOk.startsWith('c:') ? carpetas.find((c) => `c:${c.id}` === verOk)?.nombre : null;
  return (
    <div className="panel">
      {p.cabeza}
      {p.importar && hay('youtube') && <YoutubeMedios importar={p.importar} avisar={p.avisar} yaEsta={(ruta) => Object.values(p.P.recursos).some((r) => r.ruta === ruta)} />}
      {nRec > 0 && (
        <div className="medios-barra">
          <Desplegable className="campo peq medios-ver" aria-label="Qué medios ver" data-prueba="medios-ver" value={q ? 'buscar' : verOk}
            disabled={!!q} onChange={(e) => { setVer(e.target.value); setSel([]); }}>
            <option value="buscar" hidden>Resultados de buscar</option>
            <optgroup label="Carpetas">
              <option value="raiz">Medios</option>
              {carpetas.map((c) => <option key={c.id} value={`c:${c.id}`}>{c.nombre}</option>)}
            </optgroup>
            <optgroup label="Ver">
              <option value="todo">Todo junto</option>
              <option value="sinusar">Sin usar</option>
              <option value="tramos">Tramos guardados</option>
              <option value="grupos">Grupos sincronizados</option>
            </optgroup>
            <optgroup label="Etiqueta">
              {M.ETIQUETAS.map((x) => <option key={x.id} value={`e:${x.id}`}>{x.nombre}</option>)}
            </optgroup>
          </Desplegable>
          <button className="btn peq" aria-label="Carpeta nueva" data-tip={sel.length ? 'Carpeta nueva con lo elegido' : 'Carpeta nueva'} data-prueba="nueva-carpeta" onClick={nuevaCarpeta}>{Ic.carpeta(15)}</button>
          <button className="btn peq" aria-label="Sincronizar por el sonido" data-prueba="sincronizar-barra"
            disabled={sel.filter((x) => P.recursos[x] && P.recursos[x].tipo !== 'imagen').length < 2}
            data-tip="Sincronizar por el sonido. Elige antes dos o más con Ctrl (las cámaras y el micro)" onClick={() => void sincronizarSel(sel)}>{Ic.sincronizar(15)}</button>
        </div>
      )}
      <div className="panel-cuerpo" onClick={(e) => { if (e.target === e.currentTarget) setSel([]); }}
        onDragOver={(e) => { if (nomCarpeta) e.preventDefault(); }}>
        {ocupado && <div className="preparando"><span className="giro" /><span className="prep-n">{ocupado}</span></div>}
        {p.importando.map((i) => (
          <div key={i.ruta} className={`preparando ${i.error ? 'mal' : ''}`}>
            {i.error ? <span className="prep-ic">{Ic.advertencia(13)}</span> : <span className="giro" />}
            <span className="prep-n" data-tip={i.error || undefined}>{i.error ? `No se ha podido importar ${i.nombre}` : `Preparando ${i.nombre}${i.avance !== undefined ? ` · ${Math.round(i.avance * 100)} %` : ''}`}</span>
            {i.error && <button className="btn mini" aria-label="Quitar aviso" data-tip="Quitar aviso" onClick={() => p.quitarImportando(i)}>{Ic.cerrar(12)}</button>}
          </div>
        ))}
        {nRec === 0 && p.importando.length === 0 && (
          <div className="vacio-p">
            <span className="vacio-p-ic">{Ic.descargar(18)}</span>
            <b>Sin medios todavía</b>
            <span>Suelta vídeos o audios en la ventana o impórtalos.</span>
            <button className="btn bajo claro" onClick={p.importarConDialogo} data-atajo={atajo('importar')} data-tip="Elegir archivos">{Ic.mas(13)} Importar</button>
          </div>
        )}
        {nomCarpeta && !q && (
          <button className="medios-subir" onClick={() => setVer('raiz')} onDragOver={(e) => e.preventDefault()} onDrop={soltarEn(null)}
            data-tip="Volver a Medios. Suelta aquí para sacar de la carpeta">{Ic.chevronIzquierda(13)} Medios</button>
        )}
        {nRec > 0 && items.length === 0 && <span className="nota">{q ? (dichos.length ? 'Ningún medio se llama así, pero se dice en los de abajo.' : 'Ningún medio se llama así.') : nomCarpeta ? 'Carpeta vacía. Arrastra medios a ella.' : 'Nada que ver aquí.'}</span>}
        <div className="medios" onClick={(e) => { if (e.target === e.currentTarget) setSel([]); }}>{items.map(tarjeta)}</div>
        {dichos.length > 0 && (
          <div className="dichos" data-prueba="dichos">
            <div className="dichos-t">Dicho en los medios <span className="cuenta">{dichos.length}</span></div>
            {dichos.map((d, i) => (
              <button key={`${d.rid}-${i}`} className="dicho" data-prueba={`dicho-${i}`} onClick={() => { tecladoEnFuente(true); p.abrir({ rid: d.rid, en: d.t, sal: d.fin, t: Math.max(0, d.t - 0.3), n: Date.now() }); }}
                data-tip="Abrir en el visor de fuente con la frase marcada, lista para llevarla a la línea de tiempo">
                <span className="dicho-txt">{d.antes && <>…{d.antes} </>}<b>{d.dicho}</b>{d.despues && <> {d.despues}…</>}</span>
                <span className="dicho-meta num">{P.recursos[d.rid]?.nombre} · {mmss(d.t)}</span>
              </button>
            ))}
          </div>
        )}
        {q.length >= 3 && dichos.length === 0 && Object.keys(P.transcripciones ?? {}).length > 0 && <span className="nota">Nadie dice eso en los medios transcritos.</span>}
        {q.length >= 3 && hay('transcribir') && (sinTexto.length > 0 || transcribiendo) && (
          <div className="dichos-faltan" data-prueba="dichos-faltan">
            <span className="nota">{transcribiendo ? `Transcribiendo ${transcribiendo.hechos} de ${transcribiendo.total}. Se puede seguir trabajando`
              : `${sinTexto.length === 1 ? 'Un medio sin transcribir no entra' : `${sinTexto.length} medios sin transcribir no entran`} en la búsqueda de lo que se dice.`}</span>
            {!transcribiendo && <button className="btn peq claro" data-prueba="transcribir-todos" onClick={() => void transcribirTodos(sinTexto)}>
              {Ic.texto(13)} Transcribir {sinTexto.length === 1 ? 'ese' : `los ${sinTexto.length}`}</button>}
          </div>
        )}
        {nRec > 0 && !q && <span className="pista-soltar">{Ic.descargar(12)} Suelta archivos para importar</span>}
        {menu && (P.recursos[menu.id] || P.subclips?.[menu.id] || P.grupos?.[menu.id] || carpetas.some((c) => c.id === menu.id)) && (
          <Menu ancla={{ x: menu.x, y: menu.y }} onCerrar={() => setMenu(null)} prueba="menu-medio" minAncho={230}>{menuDe(menu.id)}</Menu>
        )}
      </div>
    </div>
  );
}
