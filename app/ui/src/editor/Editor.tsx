// Lua · el editor. Barra superior, biblioteca, visor, inspector y línea de tiempo. El
// proyecto vive en `useProyecto`. Lo que se ve sale de compilar el proyecto y pasarlo al mismo motor que exporta.
import { ponerPropuesta, propuesta, usePropuesta } from './propuestaIA';
import { ponerImportar } from './importarGlobal';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, puente, urlMedia, type RecursoServidor } from '../api';
import { Reproductor } from '../motor/reproductor';
import { medicion } from '../motor/audio';
import type { EstiloRotulo, TipoTransicion } from '../motor/tipos';
import { useProyecto } from '../proyecto/almacen';
import { Transcripcion } from './Transcripcion';
import { MarcaIA, cambio as cambioIA, conPresencia } from './presenciaIA';
import { compilar } from '../proyecto/compilar';
import { fpsDe, type Clip, type Proyecto, type RecursoP, type SecuenciaP } from '../proyecto/modelo';
import * as op from '../proyecto/ops';
import { crearApi } from './api_ia';
import { plantillaPorId, ponerPlantilla as ponerPlantilla_ } from '../proyecto/textoPlantillas';
import { finEntrada } from '../motor/textoAnim';
import { EFECTO, RECETA } from '../motor/efectos';
import { Biblioteca } from './Biblioteca';
import { Inspector, pedirPestana } from './Inspector';
import { GruposJuntos } from './EfectosParams';
import { useModelos } from './Modelos';
import { textoError } from '../ui/explicar';
import { pref } from '../ui/prefEdicion';
import { oirEn } from '../ui/oirArrastre';
import { AyudaEditor } from '../ui/AyudaEditor';
import { avisarFinExportar } from '../ui/avisoFinal';
import { LineaTiempo, ACCIONES_LINEA } from './LineaTiempo';
import { useMarcha } from './LineaMarcha';
import { BotonesPaneles, usePaneles } from './LineaPaneles';
import { Exportar } from './Exportar';
import { IndicadorCola, cola } from './ColaExportar';
import { NotasMovil } from './movil_notas';
import { SelectorSecuencia, PreguntaEncaje, FormatoMedida } from './Secuencias';
import { activarSecuencia, cadenciaTexto, encajarVideos, fijarPorPrimerVideo, formatoDe as formatoEntrega, otraForma } from '../proyecto/entrega';
import { confirmar } from '../ui/Confirmar';
import { Ic } from './iconos';
import { Visor, tc } from './Visor';
import { abrirZona } from './ManejadoresZona';
import { Grabador } from './Grabador';
import { EstudioVoz } from './EstudioVoz';
import { hay } from '../funciones';
import { LuzLua } from './LuzLua';
import { FaseLuna } from '../ui/FaseLuna';
import { RielBiblio, RielInsp } from './RielLua';
import { AsasColor, ColumnaMonitores, GraficaSonoridad, Planos, clipsPrincipal, estiloColor, leerTamColor, type Espacio, type TamColor } from './EspaciosLua';
import { TirasMezcla, PistasMezcla } from './Mezclador';
import { useLua } from '../ui/apariencia';
import marcaLua from '../img/lua_marca.png';
// servidor: cerrojo, importar detrás, medios perdidos, barrera de errores y versiones
import { useServidorEditor } from './SrvEditor';
import { Barrera } from '../ui/Barrera';
import { VersionesDialogo, volverA } from './VersionesDialogo';
import { Mezclador } from './Mezclador';
// medios: visor de fuente, tramos, grupos sincronizados y multicámara
import { FuenteVisor, tecladoEnFuente, type Fuente } from './FuenteVisor';
import { MulticamaraVista } from './MulticamaraVista';
import * as Med from '../proyecto/medios';
import { ponerGrupo as ponerGrupoOp, cambiarAngulo, tiempoGrupo, angulos } from '../proyecto/sincronizar';
import Menu from '../ui/Menu';
import { atajo, accion, type Herramienta } from './atajos';
// tiempo: curvas, velocidad en curva, invertir, escenas, seguir a la persona y clips compuestos
import { DialogosTiempo, MigasCompuesto } from './CurvasTiempo';

// código de tiempo completo, horas:minutos:segundos:fotogramas, como Premiere y DaVinci (vive en Visor.tsx)
export { tc };

/** Un medio que se importa. Con `rid`, ya está en el proyecto y su proxy y su audio se hacen detrás (srv_cola.py) */
export interface Importando { ruta: string; nombre: string; error?: string; rid?: string; avance?: number; fase?: string }

export function Editor({ inicial, colocar, fuente: fuenteInicial, salir, estilos }: { inicial: Proyecto; colocar?: string[]; fuente?: Fuente; salir: () => void; estilos: Map<string, EstiloRotulo> }) {
  const pr = useProyecto(inicial);
  const { P, hacer } = pr;
  const s = P.secuencias[0];
  const fps = fpsDe(s);
  const lienzo = useRef<HTMLCanvasElement>(null);
  const rep = useRef<Reproductor | null>(null);
  const [f, setF] = useState(0);
  const [sonando, setSonando] = useState(false);
  const [sel, setSel] = useState<string[]>([]);
  const [importando, setImportando] = useState<Importando[]>([]);
  // para la API de la IA (más abajo): lo que se está importando e importar, sin que la API cambie en cada render
  const importandoRef = useRef(importando); importandoRef.current = importando;
  const importarRef = useRef<(r: string[]) => Promise<void>>(async () => {});
  // el diálogo de exportar, con el trabajo de la cola que enseña si se abrió desde la cabecera (entrega)
  const [exportando, setExportandoV] = useState<{ ver?: string } | null>(null);
  const setExportando = (x: boolean) => setExportandoV(x ? {} : null);
  // vídeos de otra forma que la secuencia puestos sin elección guardada: se pregunta encajar o llenar (0.21)
  const [preguntaEncaje, setPreguntaEncaje] = useState<{ ids: string[]; horizontal: boolean } | null>(null);
  /** Tras poner el vídeo id: con la elección del proyecto se aplica, y sin ella dice si hay que preguntar */
  const encajeTras = (sq: Proyecto['secuencias'][number], PP: Proyecto, id: string) => {
    const c = op.clip(sq, id), r = c?.recurso ? PP.recursos[c.recurso] : undefined;
    if (!r || !otraForma(sq, r)) return false;
    if (PP.encajeVideo === 'encajar') encajarVideos(sq, [id], PP.recursos, 'encajar');
    return !PP.encajeVideo;
  };
  const preguntarEncaje = (ids: string[], P2: Proyecto) => {
    if (!ids.length) return;
    const r = P2.recursos[P2.secuencias[0].clips.find((c) => c.id === ids[0])?.recurso ?? ''];
    setPreguntaEncaje((x) => ({ ids: [...(x?.ids ?? []), ...ids], horizontal: r ? r.medidas.ancho > r.medidas.alto : true }));
  };
  const [completa, setCompleta] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  // lo preparado por las funciones con modelos que ya está en la caché: si cambia, se compila otra vez (editor/Modelos.tsx)
  const vModelos = useModelos(P, hacer);
  const secSin = useMemo(() => compilar(P, estilos), [P, estilos, vModelos]);
  // ganancia del máster a −14 LUFS, medida un poco después de cada cambio. Solo se vuelven a mezclar los tramos de 10 s
  // que han cambiado (audio.ts, medicion) y, si llega otro cambio a medias, esta medida se deja
  const [master, setMaster] = useState(0);
  const vuelta = useRef(0);
  useEffect(() => {
    const yo = ++vuelta.current;
    const t = window.setTimeout(async () => {
      const R = rep.current; if (!R) return;
      await R.cargarAudios(secSin);      // solo carga, no cambia lo que suena
      const m = await medicion.medir(secSin, R.buffers, () => vuelta.current === yo);
      if (m && vuelta.current === yo) setMaster(m.ganancia);
    }, 300);
    return () => clearTimeout(t);
  }, [secSin]);
  const sec = useMemo(() => ({ ...secSin, master_db: master }), [secSin, master]);
  // alto de la línea de tiempo, que se arrastra por su borde de arriba y se recuerda en este equipo
  const [tamColor, setTamColor] = useState<TamColor>(leerTamColor);   // el tamaño de las zonas de Color
  const [altoLt, setAltoLt] = useState<number | null>(() => { try { const v = Number(localStorage.getItem('montaxe.altoLt')); return v > 0 ? v : null; } catch { return null; } });
  const ponerAlto = useCallback((px: number) => {
    const v = Math.round(Math.max(170, Math.min(window.innerHeight - 260, px)));
    setAltoLt(v); try { localStorage.setItem('montaxe.altoLt', String(v)); } catch { /* sin almacenamiento */ }
  }, []);
  const secRef = useRef(sec); secRef.current = sec;
  const [focoTexto, setFocoTexto] = useState<{ k?: string; n: number } | null>(null);
  const fRef = useRef(f); fRef.current = f;
  const irTras = useRef<number | null>(null);

  // un aviso largo (un error explicado) se queda más tiempo; con deshacer, lleva el botón (HOJA 0.10)
  // con true deshace lo último del usuario; con el id de un paso, justo ese (el aviso de la IA deshace lo suyo)
  const [avisoDeshacer, setAvisoDeshacer] = useState<boolean | string>(false);
  const avisar = useCallback((t: string, conDeshacer: boolean | string = false) => {
    setAviso(t); setAvisoDeshacer(conDeshacer);
    window.setTimeout(() => setAviso((x) => (x === t ? null : x)), Math.min(9000, 3500 + Math.max(0, t.length - 60) * 45));
  }, []);
  const [ayuda, setAyuda] = useState(false);

  // el reproductor se crea una vez por formato (el lienzo de la vista previa tiene las proporciones de la secuencia,
  // con el lado corto de 540) y se le pasa cada versión del proyecto. Al cambiar de formato, el visor monta un lienzo
  // nuevo y el audio ya cargado pasa al reproductor nuevo
  const { ancho: anchoF, alto: altoF } = s.formato;
  useEffect(() => {
    const k = 540 / Math.min(anchoF, altoF), par = (x: number) => Math.round((x * k) / 2) * 2;
    const R = new Reproductor(lienzo.current!, secRef.current, par(anchoF), par(altoF), (rid) => urlMedia(rid, 'proxy'),
      (rid) => (pr.ref.current.recursos[rid]?.medidas.tiene_audio ? urlMedia(rid, 'audio') : null));
    const antes = rep.current;
    if (antes) antes.buffers.forEach((b, rid) => R.buffers.set(rid, b));
    R.onFotograma = (k) => setF(k);
    R.f = fRef.current;
    rep.current = R;
    setSonando(false);
    void R.actualizar(secRef.current);
    return () => { R.cerrar(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchoF, altoF]);
  useEffect(() => {
    const R = rep.current; if (!R) return;
    void R.actualizar(sec).then(() => setSonando(R.reproduciendo));
    // un salto pedido para cuando la secuencia nueva ya esté en el reproductor (el rótulo recién puesto)
    if (irTras.current !== null) { const k = irTras.current; irTras.current = null; irA(k); }
  }, [sec]);
  // el reproductor necesita saber qué recursos tienen audio, que cambia al importar
  useEffect(() => { if (rep.current) rep.current.urlAudio = (rid: string) => (P.recursos[rid]?.medidas.tiene_audio ? urlMedia(rid, 'audio') : null); }, [P.recursos]);

  // eje de vista previa: el cabezal de verdad se guarda y vuelve al salir de la línea de tiempo
  const ojeoBase = useRef<number | null>(null);
  /** El cabezal de verdad. Al ojear, la vista previa enseña otro fotograma, pero cortar, Q y W, pegar o poner algo van
   *  al cabezal, como en CapCut y Premiere */
  // donde está el cabezal de verdad: la base si se está ojeando, y si no adonde se mandó aunque el fotograma aún no se haya
  // pintado (en el PC un salto tarda en descodificarse y lo que se haga entretanto va al sitio que se pidió)
  const cabezal = () => ojeoBase.current ?? rep.current?.destino ?? fRef.current;
  const irA = useCallback((k: number) => {
    ojeoBase.current = null;
    const x = Math.max(0, Math.min(secRef.current.duracion_f - 1, Math.round(k)));
    if (!rep.current?.reproduciendo) oirEn(x, secRef.current, rep.current?.buffers);   // Preferencias, oír al arrastrar
    void rep.current?.irA(x);
  }, []);
  const ojear = useCallback((k: number | null) => {
    const R = rep.current; if (!R || R.reproduciendo) return;
    if (k === null) { if (ojeoBase.current !== null) { void R.irA(ojeoBase.current); ojeoBase.current = null; } return; }
    if (ojeoBase.current === null) ojeoBase.current = R.destino ?? fRef.current;
    oirEn(Math.round(k), secRef.current, R.buffers);
    void R.irA(Math.max(0, Math.min(secRef.current.duracion_f - 1, Math.round(k))));
  }, []);
  // J, K y L con velocidades (LineaMarcha) y biblioteca e inspector plegables (LineaPaneles)
  const marcha = useMarcha({ rep, cabezal, irA, fps, setSonando });
  const paneles = usePaneles();
  /** Pista de destino de insertar y sobrescribir (se elige pulsando la cabecera de la pista). null, la de siempre */
  const [pistaDestino, setPistaDestino] = useState<string | null>(null);
  const [grabando, setGrabando] = useState(false);
  const colocarGrabacion = useCallback(async (ruta: string, en: number) => {
    const r = await api<RecursoServidor>('/api/importar', { ruta });
    const rec: RecursoP = { tipo: 'audio', nombre: r.nombre, ruta: r.ruta, huella: r.id,
      medidas: { ancho: 0, alto: 0, fps: 0, duracion: r.medidas.duracion, tiene_audio: true } };
    let id = '';
    hacer('Grabar voz', (sq, PP) => { PP.recursos[r.id] = rec; id = op.ponerGrabacion(sq, r.id, rec, en, fps); });
    setSel([id]);
  }, [hacer, fps]);
  const alternar = useCallback(async () => {
    const R = rep.current; if (!R) return;
    if (R.reproduciendo) { R.parar(); setSonando(false); return; }
    // ojeando, se reproduce desde el cabezal de verdad, no desde donde está el ratón
    if (ojeoBase.current !== null) { const b = ojeoBase.current; ojeoBase.current = null; await R.irA(b); }
    if (R.f >= R.sec.duracion_f - 2) await R.irA(0);
    try { await R.reproducir(); setSonando(true); } catch (e: any) { avisar(textoError(e, 'reproducir')); }
    const mira = () => { if (!R.reproduciendo) setSonando(false); else requestAnimationFrame(mira); };
    requestAnimationFrame(mira);
  }, [avisar]);

  // ------------------------------------------------------------ importar
  const importar = useCallback(async (rutas: string[], colocarEn?: 'orden' | 'cabezal' | number, sonido?: { sync: number; volumen: number }) => {
    const nuevos = rutas.map((r) => ({ ruta: r, nombre: r.split(/[\\/]/).pop()! }));
    setImportando((x) => [...x, ...nuevos]);
    for (const n of nuevos) {
      try {
        // detrás: vuelve enseguida con medidas y miniatura; el proxy y el audio se hacen en la cola (0.14)
        const r = await api<RecursoServidor & { pendiente?: boolean }>('/api/importar', { ruta: n.ruta, detras: true });
        const tipo = r.medidas.tipo ?? 'video';
        const rec: RecursoP = { tipo, nombre: r.nombre, ruta: r.ruta, huella: r.id,
          medidas: { ancho: r.medidas.ancho, alto: r.medidas.alto, fps: r.medidas.fps, duracion: r.medidas.duracion, tiene_audio: r.medidas.tiene_audio, hdr: r.medidas.hdr, rotacion: r.medidas.rotacion, ...(r.medidas.gamma ? { gamma: r.medidas.gamma, primarias: r.medidas.primarias } : {}) },
          ...(r.musica ? { musica: { tempo: r.musica.tempo, metro: r.musica.metro, downbeats: r.musica.downbeats, final: r.musica.final, final_claro: r.musica.final_claro, tonalidad: r.musica.tonalidad } } : {}) };
        let nueva = '', fijado = false;
        const preguntar: string[] = [];
        // El id del medio es la huella del contenido. Una copia con otro nombre cae en el mismo medio y antes le cambiaba
        // el nombre al que ya estaba (en Medios y en la línea de tiempo). Ahora se queda con su nombre y se avisa
        const yaEstaba = pr.ref.current.recursos[r.id];
        const copia = !!yaEstaba && yaEstaba.nombre !== r.nombre;
        if (copia) rec.nombre = yaEstaba.nombre;
        hacer(`Importar ${r.nombre}`, (sq, PP) => {
          PP.recursos[r.id] = rec;
          // el primer vídeo de un proyecto vacío fija el formato y la cadencia (0.2)
          fijado = fijarPorPrimerVideo(sq, PP, r.id);
          if (colocarEn === undefined) return;
          const fps = fpsDe(sq);
          const k = colocarEn === 'orden' ? (tipo === 'video' ? Infinity : tipo === 'imagen' ? cabezal() : 0) : colocarEn === 'cabezal' ? cabezal() : colocarEn;
          if (sonido) op.ponerSonido(sq, r.id, rec, k, sonido.sync, sonido.volumen, fps);
          else if (tipo === 'imagen') nueva = op.ponerImagen(sq, r.id, k, fps, rec, undefined, pref().durImagen);
          else if (tipo === 'video') { const v = op.ponerVideo(sq, r.id, rec, k, fps); if (encajeTras(sq, PP, v)) preguntar.push(v); } else op.ponerAudio(sq, r.id, rec, k, fps);
        });
        if (fijado) { const s2 = pr.ref.current.secuencias[0]; avisar(`Secuencia en ${formatoEntrega(s2.formato).id} a ${cadenciaTexto(s2.formato.fps)} f/s, como ${r.nombre}`); }
        else if (copia) avisar(`${r.nombre} es el mismo archivo que ${yaEstaba!.nombre}, que ya estaba en el proyecto. Se queda con ese nombre`);
        preguntarEncaje(preguntar, pr.ref.current);
        if (nueva) setSel([nueva]);    // una imagen puesta queda elegida, para encajarla en el inspector
        // ya está en el proyecto y se edita con él; si su proxy o su audio siguen en la cola, se ve su avance
        setImportando((x) => (r.pendiente ? x.map((y) => (y === n ? { ...y, rid: r.id, avance: 0 } : y)) : x.filter((y) => y !== n)));
      } catch (e: any) {
        setImportando((x) => x.map((y) => (y === n ? { ...y, error: textoError(e, `importar ${n.nombre}`) } : y)));
      }
    }
  }, [hacer, fps]);
  importarRef.current = (r) => importar(r);
  ponerImportar(importarRef.current);
  const importarConDialogo = useCallback(async (tipo = 'medios') => {
    const b = puente(); if (!b) { avisar('El diálogo de archivos solo está en la ventana de Lua'); return; }
    const rutas: string[] = await b.elegir_archivos(tipo);
    // con la secuencia vacía, lo importado va en orden a la línea de tiempo, como al soltarlo en el inicio (HOJA 0.6).
    // Si ya hay clips, se queda en Medios y el visor no promete otra cosa
    if (rutas.length) await importar(rutas, secRef.current.duracion_f <= 1 && !pr.ref.current.secuencias[0].clips.length ? 'orden' : undefined);
  }, [importar, avisar]);
  useEffect(() => {
    // ventana.py pasa colocar=true al soltar archivos de verdad; las pruebas que llaman sin él solo importan a Medios
    (window as any).luaSoltar = (rutas: string[], colocar = false) =>
      void importar(rutas, colocar && !pr.ref.current.secuencias[0].clips.length ? 'orden' : undefined);
    if (colocar?.length) void importar(colocar, 'orden');
    return () => { delete (window as any).luaSoltar; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------------------ operaciones del editor
  const poner = useCallback((rid: string, en?: number, pid?: string) => {
    const r = P.recursos[rid]; if (!r) return;
    const k = en ?? cabezal();
    let id = '';
    let preguntar = false;
    hacer(r.tipo === 'video' ? 'Añadir vídeo' : r.tipo === 'imagen' ? 'Añadir imagen' : 'Añadir audio', (sq, PP) => {
      // pid: la pista sobre la que se soltó (0.13), si le vale
      id = r.tipo === 'video' ? op.ponerVideo(sq, rid, r, k, fps, pid) : r.tipo === 'imagen' ? op.ponerImagen(sq, rid, k, fps, r, pid, pref().durImagen) : op.ponerAudio(sq, rid, r, k, fps, 'musica', pid);
      if (r.tipo === 'video') preguntar = encajeTras(sq, PP, id);
    });
    if (preguntar) preguntarEncaje([id], pr.ref.current);
    setSel([id]);
    // Con el + (sin sitio dado) el cabezal pasa al final del vídeo puesto, y el siguiente + lo pone detrás. Antes se
    // quedaba donde estaba y tres + dejaban los clips en orden inverso. Soltar en un sitio no lo mueve.
    if (en === undefined && r.tipo === 'video') { const c = op.clip(pr.ref.current.secuencias[0], id); if (c) irTras.current = Math.max(0, Math.round(c.en + c.dur) - 1); }
  }, [P.recursos, hacer, fps, pr.ref]);
  const ponerTexto = useCallback((estilo: string, en?: number, pid?: string) => {
    let id = '';
    hacer('Añadir rótulo', (sq) => { id = op.ponerTexto(sq, estilo, 'Escribe aquí', en ?? cabezal(), fps, pid); });
    setSel([id]);
    // 0.10: la animación de entrada del rótulo empieza en cero y en su primer fotograma no se ve nada. El cabezal va
    // a donde ya ha entrado del todo, así se ve nada más ponerlo (no se pinta distinto: lo que se ve es lo que sale)
    const c = op.clip(pr.ref.current.secuencias[0], id), E = estilos.get(estilo);
    if (c) irTras.current = c.en + Math.min(c.dur - 1, Math.ceil(((E?.entrada?.tipo ? E.entrada.ms ?? 160 : 0) / 1000) * fps) + 1);
  }, [hacer, fps, estilos, pr.ref]);
  // texto: una plantilla o una forma de la pestaña Texto, en el cabezal o donde se suelta. El cabezal va a
  // donde ya ha entrado, como con un rótulo (0.10)
  const ponerPlantilla = useCallback((idP: string, en?: number, pid?: string) => {
    const fm = pr.ref.current.secuencias[0].formato, pl = plantillaPorId(idP, fm.alto > fm.ancho, estilos);
    if (!pl) return;
    let id = '';
    hacer(pl.forma ? `Añadir ${pl.nombre.toLowerCase()}` : 'Añadir rótulo', (sq) => { id = ponerPlantilla_(sq, pl, en ?? cabezal(), fps, pid); });
    setSel([id]);
    const c = op.clip(pr.ref.current.secuencias[0], id);
    if (c) irTras.current = c.en + Math.min(c.dur - 1, finEntrada(c.animTexto) + 1);
  }, [hacer, fps, estilos, pr.ref]);
  const cortar = useCallback(() => {
    const k = cabezal();
    let ids = sel.filter((id) => { const c = op.clip(s, id); return c && k > c.en && k < c.en + c.dur; });
    if (!ids.length) ids = op.bajoCabezal(s, k, true);
    if (!ids.length) { avisar('No hay nada que cortar en el cabezal'); return; }
    let der: string[] = [];
    hacer('Cortar', (sq) => { der = op.cortar(sq, ids, k); });
    setSel(der.slice(0, 1));
  }, [sel, s, hacer, avisar]);
  const borrar = useCallback(() => {
    if (!sel.length) return;
    hacer(sel.length > 1 ? `Borrar ${sel.length} clips` : 'Borrar clip', (sq) => op.borrar(sq, sel));
    setSel([]);
  }, [sel, hacer]);
  /** Q y W de CapCut. Quita lo que queda a la izquierda o a la derecha del cabezal en el clip seleccionado o el de la principal. */
  const recortarCabezal = useCallback((lado: 'ini' | 'fin') => {
    const k = cabezal();
    const ids = sel.length ? sel : op.bajoCabezal(s, k, true);
    const c = ids.map((id) => op.clip(s, id)).find((x): x is Clip => !!x && k > x.en && k < x.en + x.dur);
    if (!c) return;
    hacer(lado === 'ini' ? 'Borrar a la izquierda' : 'Borrar a la derecha', (sq) =>
      op.recortar(sq, c.id, lado, lado === 'ini' ? k - c.en : -(c.en + c.dur - k), P.recursos, fps));
    if (lado === 'ini') irA(c.en);
  }, [sel, s, hacer, P.recursos, fps, irA]);

  const portapapeles = useRef<Clip[]>([]);
  const copiar = useCallback(() => {
    const ids = new Set(sel);
    for (const id of sel) { const c = op.clip(s, id); if (c?.enlace) ids.add(c.enlace); }
    portapapeles.current = s.clips.filter((c) => ids.has(c.id)).map((c) => structuredClone(c));
    if (sel.length) avisar(sel.length > 1 ? `${sel.length} clips copiados` : 'Clip copiado');
  }, [sel, s, avisar]);
  const pegar = useCallback(() => {
    if (!portapapeles.current.length) return;
    let n: string[] = [];
    hacer('Pegar', (sq) => { n = op.pegar(sq, portapapeles.current, cabezal()); });
    setSel(n);
  }, [hacer]);
  const duplicar = useCallback(() => {
    if (!sel.length) return;
    let n: string[] = [];
    hacer('Duplicar', (sq) => { n = op.duplicar(sq, sel); });
    setSel(n);
  }, [sel, hacer]);
  const separarAudio = useCallback(() => {
    const c = sel.map((id) => op.clip(s, id)).find((x) => x?.enlace);
    if (!c) { avisar('Este clip no tiene audio enlazado'); return; }
    hacer('Separar el audio', (sq) => op.separarAudio(sq, c.id));
    avisar('Audio separado. Ya se mueve por su cuenta');
  }, [sel, s, hacer, avisar]);

  // ------------------------------------------------------------ congelar, atributos y transiciones
  const congelarAqui = useCallback(() => {
    const k = cabezal(), ids = sel.length ? sel : op.bajoCabezal(s, k);
    const c = ids.map((id) => op.clip(s, id)).find((x) => x && s.pistas.find((p) => p.id === x.pista)?.tipo === 'video' && k >= x.en && k < x.en + x.dur);
    if (!c) { avisar('Pon el cabezal sobre un clip de vídeo'); return; }
    let id: string | null = null;
    hacer('Congelar fotograma', (sq) => { id = op.congelar(sq, c.id, k, Math.round(2 * fps)); });
    if (id) { setSel([id]); avisar('Fotograma congelado 2 s. Alárgalo o acórtalo por su borde'); }
  }, [sel, s, hacer, fps, avisar]);
  const atributos = useRef<op.Atributos | null>(null);
  const copiarAtributos = useCallback(() => {
    const c = sel.map((id) => op.clip(s, id)).find(Boolean);
    if (!c) { avisar('Elige el clip del que copiar'); return; }
    const e = c.enlace ? op.clip(s, c.enlace) : undefined;
    atributos.current = { ...op.atributosDe(c), ...(e ? { eq: e.eq, volumen: e.volumen } : {}) };
    avisar('Copiado cómo se ve y cómo suena. Elige otros clips y pega con ' + atajo('pegarAtributos'));
  }, [sel, s, avisar]);
  const pegarAtributos = useCallback(() => {
    const a = atributos.current;
    if (!a) { avisar('Copia antes los atributos de un clip'); return; }
    if (!sel.length) { avisar('Elige los clips donde pegarlos'); return; }
    let n = 0;
    hacer('Pegar atributos', (sq) => { n = op.pegarAtributos(sq, sel, a); });
    avisar(n === 1 ? 'Pegado en un clip' : `Pegado en ${n} clips`);
  }, [sel, hacer, avisar]);
  const ultimaTransicion = useRef<{ tipo: TipoTransicion; dur: number }>({ tipo: 'fundido', dur: Math.round(0.5 * fps) });
  const transicionAqui = useCallback((tipo?: TipoTransicion, dur?: number, todos = false) => {
    const t = { tipo: tipo ?? ultimaTransicion.current.tipo, dur: dur ?? ultimaTransicion.current.dur };
    ultimaTransicion.current = t;
    if (todos) {
      const cs = op.cortesPrincipal(s);
      if (!cs.length) { avisar('La principal no tiene cortes'); return; }
      hacer('Transición en todos los cortes', (sq) => { for (const c of op.cortesPrincipal(sq)) op.ponerTransicion(sq, c.id, t.tipo, t.dur); });
      avisar(`Transición en ${cs.length} ${cs.length === 1 ? 'corte' : 'cortes'}`);
      return;
    }
    const id = op.corteDeTransicion(s, cabezal());
    if (!id) { avisar('La principal no tiene cortes'); return; }
    let aviso: string | null = null;
    hacer('Transición', (sq) => { aviso = op.ponerTransicion(sq, id, t.tipo, t.dur); });
    if (aviso) { avisar(aviso); return; }
    // se ve al momento: el cabezal un segundo antes del corte y el inspector en la transición de entrada (HOJA 0.10)
    const c = op.clip(s, id);
    if (c) irA(Math.max(0, c.en - fps));
    pedirPestana('imagen', 'transicion'); setSel([id]);
    avisar(`Transición puesta en el corte de ${c?.recurso ? P.recursos[c.recurso]?.nombre ?? 'este clip' : 'este clip'}`, true);
  }, [s, hacer, avisar, irA, fps, P.recursos]);

  /** Los clips a los que irá un efecto: los elegidos que sean de vídeo o imagen, o el de la principal bajo el cabezal */
  const destinoEfecto = useMemo(() => {
    const ok = sel.filter((id) => { const c = op.clip(s, id); const t = c && s.pistas.find((p) => p.id === c.pista)?.tipo; return t === 'video' || t === 'imagen'; });
    return ok;
  }, [sel, s]);
  // vista previa en el visor: el efecto o el look bajo el ratón en la biblioteca, puesto de mentira en el clip
  // elegido o en el del cabezal. No entra en el proyecto ni en el historial; al salir el ratón vuelve lo de verdad
  // También un cambio cualquiera (fn), como el estilo de los subtítulos bajo el ratón
  const [previa, setPrevia] = useState<{ nombre: string; lista: [string, number][]; look: boolean; fn?: (sq: SecuenciaP, P: Proyecto) => void } | null>(null);
  // la secuencia de la vista previa también va al visor: con la calidad Original, el fotograma parado se pinta de ella
  const [secPrevia, setSecPrevia] = useState<typeof sec | null>(null);
  useEffect(() => {
    const R = rep.current; if (!R) return;
    if (!previa || sonando) { setSecPrevia(null); if (R.sec !== sec) void R.actualizar(sec); return; }
    const Q = structuredClone(pr.ref.current), sq = Q.secuencias[0];
    if (previa.fn) { previa.fn(sq, Q); const s3 = { ...compilar(Q, estilos), master_db: master }; setSecPrevia(s3); void R.actualizar(s3); return; }
    let ids = destinoEfecto;
    if (!ids.length) { const k = cabezal(), pp = op.pistaPrincipal(sq); const c = sq.clips.find((x) => x.pista === pp.id && k >= x.en && k < x.en + x.dur); ids = c ? [c.id] : []; }
    if (!ids.length) return;
    if (previa.look) op.ponerReceta(sq, ids, previa.lista); else for (const [t, i] of previa.lista) op.ponerEfecto(sq, ids, t, i);
    const s2 = { ...compilar(Q, estilos), master_db: master };
    setSecPrevia(s2); void R.actualizar(s2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previa]);
  // Una animación de texto bajo el ratón en el inspector. Se pone solo en la vista previa y su tramo suena
  // en bucle (la entrada desde el principio del clip, la salida hasta su final). Al cerrar la lista, todo como estaba
  const turnoAnim = useRef(0), vueltaAnim = useRef<number | null>(null);
  const previaAnim = useCallback((id: string, k: 'entra' | 'sale' | 'durante', tipo: string | null, campo: 'animacion' | 'animTexto' = 'animacion') => {
    const R = rep.current; if (!R) return;
    const yo = ++turnoAnim.current;
    R.parar(); setSonando(false);
    if (tipo === null) {
      setPrevia((v) => (v?.nombre.startsWith('Animación') ? null : v));
      if (vueltaAnim.current !== null) { void R.irA(vueltaAnim.current); vueltaAnim.current = null; }
      return;
    }
    const c = op.clip(pr.ref.current.secuencias[0], id); if (!c) return;
    if (vueltaAnim.current === null) vueltaAnim.current = cabezal();
    const ya = k === 'durante' ? undefined : campo === 'animTexto' ? c.animTexto?.[k] : c.animacion?.[k];
    const durA = k === 'durante' ? Math.min(c.dur, Math.round(2 * fps)) : Math.min(Math.max(1, Math.floor(c.dur / 2)), ya?.dur ?? Math.round((campo === 'animTexto' ? 0.6 : 0.5) * fps));
    setPrevia({ nombre: `Animación de ${k === 'entra' ? 'entrada' : k === 'sale' ? 'salida' : 'durante'}`, lista: [], look: false, fn: (sq) => {
      const y = op.clip(sq, id); if (!y) return;
      if (campo === 'animTexto' && k !== 'durante') { y.animTexto = { ...(y.animTexto ?? {}), [k]: { ...(y.animTexto?.[k] ?? {}), tipo, dur: durA } }; return; }
      const x = { ...(y.animacion ?? {}) };
      if (k === 'durante') x.durante = tipo; else x[k] = { tipo, dur: durA };
      y.animacion = x;
    } });
    const a = k === 'sale' ? Math.max(c.en, c.en + c.dur - durA - Math.round(0.4 * fps)) : c.en;
    const b = k === 'sale' ? c.en + c.dur - 1 : Math.min(c.en + c.dur - 1, c.en + durA + Math.round(0.6 * fps));
    void (async () => {
      await new Promise((r) => setTimeout(r, 150));      // que la vista previa llegue al reproductor
      while (turnoAnim.current === yo) {
        await R.irA(a);
        if (turnoAnim.current !== yo) return;
        try { await R.reproducir(); } catch { return; }
        await new Promise<void>((ok) => { const t = () => (turnoAnim.current !== yo || !R.reproduciendo || R.f >= b ? ok() : window.setTimeout(t, 30)); t(); });
        R.parar();
        await new Promise((r) => setTimeout(r, 400));
      }
    })();
  }, [fps]);   // eslint-disable-line react-hooks/exhaustive-deps
  // propuestas de la IA: se ven en el visor (la vista previa de siempre) y entran solo al aceptarlas
  const propTodas = usePropuesta();
  const propIA = propTodas && propTodas.pid === P.id ? propTodas : null;
  // al cerrar el proyecto, su propuesta se va con él
  useEffect(() => () => { if (propuesta()?.pid === pr.ref.current.id) ponerPropuesta(null); }, [pr.ref]);
  const [verProp, setVerProp] = useState(true);
  const quitarFuera = (Q: Proyecto) => (sq: SecuenciaP, PP: Proyecto) => {
    PP.recursos = { ...PP.recursos, ...structuredClone(Q.recursos) };
    if (Q.transcripciones) PP.transcripciones = { ...(PP.transcripciones ?? {}), ...structuredClone(Q.transcripciones) };
    const n = structuredClone(Q.secuencias[0]) as unknown as Record<string, unknown>, x = sq as unknown as Record<string, unknown>;
    for (const k of Object.keys(x)) if (!(k in n)) delete x[k];
    Object.assign(x, n);
  };
  useEffect(() => {
    if (propIA && verProp) setPrevia({ nombre: `Propuesta de la IA · ${propIA.nombre}`, lista: [], look: false, fn: quitarFuera(propIA.Q) });
    else setPrevia((v) => (v?.nombre.startsWith('Propuesta de la IA') ? null : v));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propIA, verProp]);
  // los clips de la propuesta que no están igual en el proyecto: nuevos o cambiados
  const fantasmas = useMemo(() => {
    if (!propIA) return undefined;
    const ya = new Map(P.secuencias[0].clips.map((c) => [c.id, JSON.stringify(c)]));
    return new Set(propIA.Q.secuencias[0].clips.filter((c) => ya.get(c.id) !== JSON.stringify(c)).map((c) => c.id));
  }, [propIA, P]);
  const enLinea = !!propIA && verProp;
  const hacerEnPropuesta: typeof hacer = () => { avisar('Eso es la propuesta. Acéptala o descártala antes de cambiar nada, o pulsa Ver antes'); return undefined as never; };
  const descartarProp = () => { pararEscucha(); const previa = propIA?.de === 'previa'; ponerPropuesta(null); setVerProp(true); avisar(previa ? 'Se deja como estaba' : 'Propuesta descartada'); };
  const aceptarProp = async () => {
    const p = propIA; if (!p) return;
    let Q = p.Q;
    // si el usuario tocó algo después, la propuesta se rehace sobre lo de ahora para no perderlo
    if (JSON.stringify(pr.ref.current.secuencias[0]) !== p.base) { try { Q = await p.rehacer(pr.ref.current); } catch (e) { avisar(textoError(e, 'rehacer la propuesta')); return; } }
    pararEscucha(); ponerPropuesta(null); setVerProp(true);
    hacer(p.etiqueta ?? `IA: ${p.nombre}`, quitarFuera(Q));
    avisar(p.aviso ?? `Aceptada: ${p.nombre}. Se deshace con Ctrl+Z`);
  };
  // Escuchar solo lo que cambia. Suena de 1,5 s antes a 1,5 s después de cada corte
  // nuevo, uno detrás de otro, empezando por el primero que queda delante del cabezal
  const turnoEscucha = useRef(0);
  const [escucha, setEscucha] = useState<{ i: number; n: number } | null>(null);
  const pararEscucha = () => { if (turnoEscucha.current && escucha) { rep.current?.parar(); setSonando(false); } turnoEscucha.current++; setEscucha(null); };
  useEffect(() => () => { turnoEscucha.current++; }, [propIA]);
  const escucharCortes = async () => {
    const R = rep.current, m = propIA?.marcas; if (!R || !m?.length) return;
    if (escucha) { pararEscucha(); return; }
    if (!verProp) setVerProp(true);
    const yo = ++turnoEscucha.current, pre = Math.round(1.5 * fps);
    let i = m.findIndex((x) => x - pre >= cabezal() - 1); if (i < 0 || i === m.length - 1 && cabezal() > m[i]) i = 0;
    for (; i < m.length; i++) {
      if (turnoEscucha.current !== yo) return;
      setEscucha({ i, n: m.length });
      R.parar(); await R.irA(Math.max(0, m[i] - pre));
      let fin = m[i] + pre;
      while (i + 1 < m.length && m[i + 1] - pre <= fin) { i++; fin = m[i] + pre; }
      fin = Math.min(R.sec.duracion_f - 1, fin);
      try { await R.reproducir(); setSonando(true); } catch (e) { avisar(textoError(e, 'reproducir')); break; }
      await new Promise<void>((ok) => { const t = () => (turnoEscucha.current !== yo || !R.reproduciendo || R.f >= fin ? ok() : window.setTimeout(t, 40)); t(); });
      if (turnoEscucha.current !== yo || !R.reproduciendo) break;   // el usuario lo paró
    }
    if (turnoEscucha.current === yo) { R.parar(); setSonando(false); setEscucha(null); turnoEscucha.current++; }
  };
  const efectoAqui = useCallback((id: string, receta: boolean, en?: string[]) => {
    let ids = en ?? destinoEfecto;
    if (!ids.length) {
      const f = cabezal(), pp = op.pistaPrincipal(s);
      const c = s.clips.find((x) => x.pista === pp.id && f >= x.en && f < x.en + x.dur);
      if (!c) { avisar('Elige un clip o pon el cabezal sobre uno de la principal'); return; }
      ids = [c.id];
    }
    const r = receta ? RECETA.get(id) : undefined, e = receta ? undefined : EFECTO.get(id);
    let n = 0;
    hacer(r ? `Look ${r.nombre}` : e?.nombre ?? 'Efecto', (sq) => { n = r ? op.ponerReceta(sq, ids, r.efectos) : e ? op.ponerEfecto(sq, ids, e.id, e.defecto) : 0; });
    if (!n) { avisar('Ese clip no admite efectos'); return; }
    // el cabezal va al clip si no estaba dentro, para ver el efecto, y el inspector abre Efectos (HOJA 0.10)
    const c0 = op.clip(s, ids[0]), k0 = cabezal();
    if (c0 && (k0 < c0.en || k0 >= c0.en + c0.dur)) irA(c0.en + Math.min(Math.round(fps), Math.floor(c0.dur / 3)));
    pedirPestana('efectos', 'efectos');
    if (!sel.length || en) setSel(ids);
    // zoom a una zona, foco y lupa se colocan en el visor nada más ponerlos
    if (e) abrirZona(ids[0], e.id);
    const nombre = c0?.recurso ? P.recursos[c0.recurso]?.nombre : undefined;
    avisar(`${r ? `Look ${r.nombre}` : e?.nombre} en ${n === 1 ? nombre ?? 'el clip' : `${n} clips`}`, true);
  }, [destinoEfecto, s, hacer, avisar, sel, irA, fps, P.recursos]);

  // ------------------------------------------------------------ teclado (perfiles de editor/atajos.ts)
  const [herramienta, setHerramienta] = useState<Herramienta>('seleccion');
  const ripple = useCallback(() => {
    if (!sel.length) return;
    hacer(sel.length > 1 ? `Borrar ${sel.length} clips y cerrar el hueco` : 'Borrar y cerrar el hueco', (sq) => op.borrarConRizo(sq, sel));
    setSel([]);
  }, [sel, hacer]);
  /** El clip elegido que se puede cambiar por el medio rid (uno solo, del mismo tipo), con su nombre */
  const reemplazable = useCallback((rid: string) => {
    const r = P.recursos[rid]; if (!r || sel.length < 1) return null;
    const cs = sel.map((id) => op.clip(s, id)).filter((c): c is Clip => !!c);
    // un vídeo elegido con su audio enlazado cuenta como uno
    const c = cs.find((x) => s.pistas.find((p) => p.id === x.pista)?.tipo === (r.tipo === 'video' ? 'video' : 'audio')) ?? null;
    if (!c || cs.some((x) => x !== c && x.id !== c.enlace) || c.texto !== undefined) return null;
    return c.recurso ? P.recursos[c.recurso]?.nombre ?? 'el clip' : null;
  }, [P.recursos, sel, s]);
  const reemplazar = useCallback((rid: string) => {
    const r = P.recursos[rid]; if (!r || !reemplazable(rid)) return;
    const c = sel.map((id) => op.clip(s, id)).find((x) => x && s.pistas.find((p) => p.id === x.pista)?.tipo === (r.tipo === 'video' ? 'video' : 'audio'));
    if (c) hacer(`Reemplazar por ${r.nombre}`, (sq) => op.reemplazar(sq, c.id, rid, r, fps));
  }, [P.recursos, sel, s, hacer, fps, reemplazable]);
  // ------------------------------------------------------------ medios: visor de fuente, tramos, grupos y multicámara
  const [fuente, setFuente] = useState<Fuente | null>(null);
  const fuenteRef = useRef(fuente); fuenteRef.current = fuente;
  // modo guion: la columna izquierda pasa de la biblioteca al texto de lo que se dice, con el visor al lado
  const [guion, setGuion] = useState(false);
  // con Lua las vistas del visor suben a la isla del centro de la cabecera; con el tema de siempre siguen en el visor
  const lua = useLua();
  const [modoVisor, setModoVisor] = useState<'secuencia' | 'fuente' | 'angulos'>('secuencia');
  // Lua: la vista de trabajo (montar, color o sonido). Color y Sonido miran la secuencia
  const [espacio, setEspacio] = useState<Espacio>('montar');
  const irAEspacio = (e: Espacio) => {
    if (e !== 'montar') { rep.current?.parar(); setSonando(false); setModoVisor('secuencia'); tecladoEnFuente(false); }
    if (e === 'color') {
      // el color es de un plano: si no hay uno elegido de la principal, el que está bajo el cabezal (o el primero)
      const pl = clipsPrincipal(P);
      if (!pl.some((c) => sel.includes(c.id))) { const c = pl.find((x) => f >= x.en && f < x.en + x.dur) ?? pl[0]; if (c) setSel([c.id]); }
      pedirPestana('color-basico');
    }
    setEspacio(e);
  };
  const abrirFuente = useCallback((x: Fuente) => {
    rep.current?.parar(); setSonando(false);
    // abrir otro medio olvida las marcas del anterior; el mismo medio conserva las que tenía si no trae otras
    setFuente((a) => (a && a.rid === x.rid && x.en === undefined && x.sal === undefined ? { ...a, t: x.t, n: x.n } : x));
    setModoVisor('fuente'); tecladoEnFuente(true);
  }, []);
  // abierto desde Inicio en una frase: el medio en el visor de fuente con la frase marcada
  useEffect(() => { if (fuenteInicial && P.recursos[fuenteInicial.rid]) abrirFuente({ ...fuenteInicial, n: Date.now() }); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const llevarTramo = useCallback((modo: Med.Modo, rid: string, en: number, sal: number) => {
    const r = P.recursos[rid]; if (!r) return;
    const k = cabezal(); let id = '';
    // con una pista de destino elegida en su cabecera, insertar y sobrescribir van a esa pista (ops.ts, línea)
    const dest = modo !== 'poner' && pistaDestino && s.pistas.some((x) => x.id === pistaDestino && !x.principal) ? pistaDestino : null;
    hacer(modo === 'insertar' ? 'Insertar tramo' : modo === 'sobrescribir' ? 'Sobrescribir con el tramo' : 'Añadir tramo', (sq) => {
      if (dest) { const t = Med.tramoEnFotogramas(r, en, sal, fps); id = (modo === 'insertar' ? op.insertarMedio : op.sobrescribirMedio)(sq, rid, r, k, fps, dest, t) ?? ''; }
      else {
        // insertar un vídeo en la principal empuja también las demás pistas no bloqueadas (ops.ts, línea)
        if (modo === 'insertar' && r.tipo === 'video') op.empujarResto(sq, k, Med.tramoEnFotogramas(r, en, sal, fps).dur, op.pistaPrincipal(sq).id);
        id = Med.ponerTramo(sq, rid, r, en, sal, k, fps, modo);
      }
    });
    if (!id) return;
    setSel([id]);
    // como en Premiere, el cabezal salta al final de lo que entra para seguir montando frase a frase
    window.setTimeout(() => { const c = op.clip(pr.ref.current.secuencias[0], id); if (c && modo !== 'poner') irA(c.en + c.dur); }, 0);
    avisar(modo === 'insertar' ? 'Tramo insertado en el cabezal' : modo === 'sobrescribir' ? 'Tramo puesto encima desde el cabezal' : 'Tramo añadido');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [P.recursos, hacer, fps, irA, avisar]);
  const guardarTramo = useCallback((rid: string, en: number, sal: number) => {
    hacer('Guardar tramo', (_, PP) => { Med.guardarTramo(PP, rid, en, sal, Med.nombreTramo(PP, rid), PP.recursos[rid]?.carpeta); });
    avisar('Tramo guardado en Medios. Renómbralo con doble clic en su nombre');
  }, [hacer, avisar]);
  // un tramo guardado arrastrado desde Medios a la línea de tiempo: donde se suelta y en la pista que señala el ratón
  const ponerTramoEn = useCallback((id: string, k: number, pid?: string) => {
    const t = P.subclips?.[id], r = t ? P.recursos[t.recurso] : undefined; if (!t || !r) return;
    let nuevo = '';
    hacer('Añadir tramo', (sq) => {
      nuevo = (pid ? op.ponerTramoEnPista(sq, t.recurso, r, k, fps, pid, Med.tramoEnFotogramas(r, t.en, t.sal, fps)) : null)
        ?? Med.ponerTramo(sq, t.recurso, r, t.en, t.sal, k, fps, 'poner');
    });
    if (nuevo) setSel([nuevo]);
  }, [P.subclips, P.recursos, hacer, fps]);
  const ponerTramoGuardado = useCallback((id: string) => {
    const t = P.subclips?.[id]; if (t) llevarTramo('poner', t.recurso, t.en, t.sal);
  }, [P.subclips, llevarTramo]);
  const ponerGrupo = useCallback((gid: string) => {
    const k = cabezal(); let id: string | null = null;
    hacer('Poner el grupo sincronizado', (sq, PP) => { id = ponerGrupoOp(sq, PP, gid, k, fps); });
    if (!id) { avisar('La cámara y el sonido de este grupo no coinciden en el tiempo'); return; }
    setSel([id]);
    const g = P.grupos?.[gid];
    if (g && angulos(P, g).length > 1) { setModoVisor('angulos'); avisar('Clip multicámara puesto. Cambia de ángulo con 1 a 4, parado o reproduciendo'); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hacer, fps, avisar, P]);
  const multi = useMemo(() => {
    const pp = op.pistaPrincipal(s);
    const c = s.clips.find((x) => x.pista === pp.id && x.multicam && f >= x.en && f < x.en + x.dur);
    if (c?.multicam) return { grupo: c.multicam.grupo, angulo: c.multicam.angulo, t: tiempoGrupo(P, c, f, fps) };
    const g = Object.keys(P.grupos ?? {}).find((k) => angulos(P, P.grupos![k]).length > 1);
    return g ? { grupo: g, angulo: null, t: null } : null;
  }, [s, f, fps, P]);
  const cambiarAnguloAqui = useCallback((n: number) => {
    const k = cabezal(), pp = op.pistaPrincipal(s);
    const c = s.clips.find((x) => x.pista === pp.id && x.multicam && k >= x.en && k < x.en + x.dur);
    if (c?.multicam?.angulo === n) return;
    const prueba = cambiarAngulo(structuredClone(s), P, k, n, fps);
    if ('error' in prueba) { avisar(prueba.error); return; }
    hacer(`Ángulo ${n + 1}`, (sq, PP) => { cambiarAngulo(sq, PP, k, n, fps); });
  }, [s, P, fps, hacer, avisar]);
  const anguloRef = useRef(cambiarAnguloAqui); anguloRef.current = cambiarAnguloAqui;
  // , y . llevan el tramo de la fuente abierta aunque las teclas estén en la línea de tiempo (como en Premiere)
  const desdeFuente = useRef<(m: Med.Modo) => void>(() => {});
  desdeFuente.current = (m) => {
    if (!fuente || !P.recursos[fuente.rid]) { avisar('Abre antes un medio en el visor de fuente con doble clic'); return; }
    const d = P.recursos[fuente.rid].medidas.duracion, en = fuente.en ?? 0, sal = fuente.sal ?? d;
    llevarTramo(m, fuente.rid, sal > en ? en : 0, sal > en ? sal : d);
  };
  const conmutador = (
    <div className="vb-modo" role="tablist" aria-label="Qué enseña el visor">
      <button role="tab" aria-selected={modoVisor === 'fuente'} className={modoVisor === 'fuente' && espacio === 'montar' ? 'sel' : ''} disabled={!fuente} data-prueba="modo-fuente"
        data-tip={fuente ? 'El medio abierto, sin tocar la secuencia' : 'Doble clic en un medio para verlo aquí'}
        onClick={() => { rep.current?.parar(); setSonando(false); setEspacio('montar'); setModoVisor('fuente'); tecladoEnFuente(true); }}>Fuente</button>
      <button role="tab" aria-selected={modoVisor === 'secuencia'} className={modoVisor === 'secuencia' && espacio === 'montar' ? 'sel' : ''} data-prueba="modo-secuencia"
        data-tip="Lo que se exporta" onClick={() => { setEspacio('montar'); setModoVisor('secuencia'); tecladoEnFuente(false); }}>Secuencia</button>
      {multi && <button role="tab" aria-selected={modoVisor === 'angulos'} className={modoVisor === 'angulos' && espacio === 'montar' ? 'sel' : ''} data-prueba="modo-angulos"
        data-tip="Las cámaras del clip multicámara, para cortar entre ellas" onClick={() => { setEspacio('montar'); setModoVisor('angulos'); tecladoEnFuente(false); }}>Ángulos</button>}
      {lua && <>
        <button role="tab" aria-selected={espacio === 'color'} className={espacio === 'color' ? 'sel' : ''} data-prueba="espacio-color"
          data-tip="Color: monitores, el color del plano y todos los planos a la vista" onClick={() => irAEspacio('color')}>Color</button>
        <button role="tab" aria-selected={espacio === 'sonido'} className={espacio === 'sonido' ? 'sel' : ''} data-prueba="espacio-sonido"
          data-tip="Sonido: la mezcla, la sonoridad del máster y las pistas de audio" onClick={() => irAEspacio('sonido')}>Sonido</button>
      </>}
    </div>
  );
  // si se quita el medio abierto, el visor vuelve a la secuencia
  useEffect(() => { if (fuente && !P.recursos[fuente.rid]) { setFuente(null); setModoVisor('secuencia'); } }, [P.recursos, fuente]);
  useEffect(() => { if (modoVisor === 'angulos' && !multi) setModoVisor('secuencia'); }, [multi, modoVisor]);

  const guardarVersion = useCallback(async () => {
    try {
      await pr.cerrar();
      const r = await api<{ nombre: string }>(`/api/proyecto/${P.id}/version`, { proyecto: pr.ref.current });
      avisar(`Versión guardada. ${r.nombre}`);
    } catch (e: any) { avisar(textoError(e, 'guardar la versión')); }
  }, [pr, P.id, avisar]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      // El objetivo puede ser document o window (sin closest). Solo un elemento tiene teclas propias que respetar
      if (!(e.target instanceof Element)) return;
      const t = e.target as HTMLElement;
      // lo que ya atendió otro (la línea de tiempo, el visor, un diálogo) no se hace dos veces
      if (e.defaultPrevented || t.closest('input, textarea, [contenteditable], [role=dialog], .menu')) return;
      // Un desplegable se queda con el foco después de elegir. Sus teclas (flechas, letras, Intro, espacio) son suyas,
      // pero un atajo con Ctrl o Alt no lo usa y tiene que llegar: elegir una receta y pulsar Ctrl+Alt+C copia el clip
      if (t.closest('select') && !(e.ctrlKey || e.altKey || e.metaKey)) return;
      const a = accion(e);
      if (!a || (ACCIONES_LINEA as readonly string[]).includes(a)) return;
      const R = rep.current, k0 = cabezal(), sq = secRef.current;
      let hecho = true;
      switch (a) {
        case 'reproducir': if (marcha.marcha) marcha.parar(); else void alternar(); break;
        // J, K y L de verdad: atrás y adelante a 1×, 2× y 4×, K para y con K pulsada van lentas (LineaMarcha)
        case 'parar': marcha.k(e.repeat); if (R?.reproduciendo) { R.parar(); setSonando(false); } break;
        case 'adelante': marcha.tecla(1, e.repeat); break;
        case 'atras': marcha.tecla(-1, e.repeat); break;
        case 'plegarBiblio': paneles.alternar('biblio'); break;
        case 'guion': setGuion((g) => !g); break;
        case 'plegarInspector': paneles.alternar('insp'); break;
        case 'desdeEntrada': { const en = s.rango?.en; if (en !== undefined) { if (R?.reproduciendo) R.parar(); void R?.irA(en).then(() => alternar()); } else hecho = false; break; }
        case 'fotogramaAnt': irA(k0 - 1); break;
        case 'fotogramaSig': irA(k0 + 1); break;
        case 'saltoAnt': irA(k0 - pref().pasoAvance); break;
        case 'saltoSig': irA(k0 + pref().pasoAvance); break;
        case 'principio': irA(0); break;
        case 'final': irA(sq.duracion_f - 1); break;
        case 'dividir': cortar(); break;
        case 'dividirTodas': { const ids = op.bajoCabezal(s, k0); if (ids.length) hacer('Dividir todas las pistas', (x) => { op.cortar(x, ids, k0); }); break; }
        case 'borrarIzq': recortarCabezal('ini'); break;
        case 'borrarDer': recortarCabezal('fin'); break;
        case 'borrar': borrar(); break;
        case 'borrarRizo': ripple(); break;
        case 'copiar': copiar(); break;
        case 'cortarClip': if (sel.length) { copiar(); borrar(); } break;
        case 'pegar': pegar(); break;
        case 'duplicar': duplicar(); break;
        case 'separarAudio': separarAudio(); break;
        case 'congelar': congelarAqui(); break;
        case 'copiarAtributos': copiarAtributos(); break;
        case 'pegarAtributos': pegarAtributos(); break;
        case 'transicion': transicionAqui(); break;
        case 'deshacer': { const r = pr.deshacer('usuario'); if (!r.ok && r.motivo) avisar(r.motivo); break; }
        case 'rehacer': { const r = pr.rehacer('usuario'); if (!r.ok && r.motivo) avisar(r.motivo); break; }
        case 'imanPrincipal': hacer(op.conIman(s) ? 'Apagar el imán de la principal' : 'Encender el imán de la principal', (x) => op.alternarIman(x)); break;
        case 'seleccion': case 'cuchilla': case 'rizo': case 'rodillo': case 'desplazar': case 'deslizar': setHerramienta(a); break;
        case 'selIzq': setSel(op.deUnLado(s, k0, 'izq')); break;
        case 'selDer': setSel(op.deUnLado(s, k0, 'der')); break;
        case 'todo': setSel(s.clips.map((c) => c.id)); break;
        case 'ninguno': setSel([]); setHerramienta('seleccion'); break;
        case 'angulo1': case 'angulo2': case 'angulo3': case 'angulo4': anguloRef.current(Number(a.slice(-1)) - 1); break;
        case 'insertarFuente': desdeFuente.current('insertar'); break;
        case 'sobrescribirFuente': desdeFuente.current('sobrescribir'); break;
        case 'importar': void importarConDialogo(); break;
        case 'exportar': if (s.clips.length) { R?.parar(); setSonando(false); setExportando(true); } break;
        case 'version': void guardarVersion(); break;
        default: hecho = false;
      }
      if (hecho) e.preventDefault();
    };
    window.addEventListener('keydown', k);
    // Al elegir en un desplegable del inspector o de la biblioteca, el foco vuelve al editor. Si no, el espacio abre la
    // lista en vez de reproducir y los atajos van al desplegable
    const soltar = (e: Event) => { const t = e.target as HTMLElement; if (t instanceof HTMLSelectElement && t.closest('.inspector, .biblio, .tz-ajustes')) t.blur(); };
    document.addEventListener('change', soltar);
    return () => { window.removeEventListener('keydown', k); document.removeEventListener('change', soltar); };
  }, [alternar, pr, cortar, borrar, irA, recortarCabezal, importarConDialogo, copiar, pegar, duplicar, separarAudio, ripple, guardarVersion, s, sel, hacer, fps, congelarAqui, copiarAtributos, pegarAtributos, transicionAqui, marcha, paneles]);

  // al acabar una exportación, un sonido y una notificación si la ventana no está delante (Preferencias, Edición)
  useEffect(() => cola.alTerminar((t) => avisarFinExportar(t.nombre, t.estado)), []);
  // F1 abre la ayuda del editor desde cualquier sitio, también con el foco en un campo
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'F1' && !document.querySelector('.velo')) { e.preventDefault(); setAyuda(true); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);

  // smash: la API para una IA (editor/api_ia.ts).
  // dos puertas con lo mismo: la del panel, para la revisión siempre encendida, y la de la IA, que firma sus pasos como de la IA
  // en el historial y avisa en la interfaz de lo que hace (así se trabaja a la vez, cada uno ve lo del otro)
  const estilosRef = useRef(estilos); estilosRef.current = estilos;
  const prRef = useRef(pr); prRef.current = pr;
  const compilarYa = useCallback(() => ({ ...compilar(pr.ref.current, estilosRef.current), master_db: 0 }), [pr.ref]);
  const compilarDe = useCallback((Q: Proyecto) => ({ ...compilar(Q, estilosRef.current), master_db: 0 }), []);
  const apiPanel = useMemo(() => crearApi({ P: () => pr.ref.current, hacer: (et, fn, unir) => pr.hacer(et, fn, unir, 'usuario'), irA, cabezal, compilar: compilarYa, compilarDe, rep: () => rep.current,
    deshacer: (q) => pr.deshacer(q ?? 'usuario') }), [pr.hacer, compilarYa, compilarDe, pr.deshacer]);
  // la de la IA: sus pasos firmados como suyos, su deshacer solo deshace lo suyo y cada aviso deshace justo su paso
  const apiIA = useMemo(() => conPresencia(crearApi({ P: () => pr.ref.current, irA,
    hacer: (et, fn, unir) => { const antes = pr.ref.current; const id = pr.hacer(et, fn, unir, 'ia'); if (id) cambioIA(antes, pr.ref.current, et); return id; }, cabezal, compilar: compilarYa, compilarDe, rep: () => rep.current,
    deshacer: (q) => pr.deshacer(q ?? 'ia'), aviso: (t, id) => avisar(`La IA: ${t}`, id ?? false), importar: (r) => importarRef.current(r), pendientes: () => importandoRef.current.filter((x) => !x.error).length,
    pasos: () => prRef.current.historial().hechos.length, autor: 'ia' })), [pr.hacer, compilarYa, compilarDe, pr.deshacer, avisar]);
  // la revisión siempre encendida: lo mismo que revisar() de la API, un segundo después de parar de cambiar
  const [problemas, setProblemas] = useState<{ a: number; b: number; gravedad: 'error' | 'aviso'; texto: string }[]>([]);
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        const sq = pr.ref.current.secuencias[0], k = fpsDe(sq);
        const r = apiPanel.revisar().problemas.filter((q) => q.codigo !== 'VACIO');
        setProblemas(r.map((q) => {
          const c = q.clip ? sq.clips.find((x) => x.id === q.clip) : undefined;
          const a = q.en !== undefined ? Math.round(q.en * k) : c?.en ?? 0;
          const b = q.codigo === 'HUECO_EN_PRINCIPAL' ? (sq.clips.filter((x) => x.en > a).sort((x, y) => x.en - y.en)[0]?.en ?? a + k) : c ? Math.max(a + 1, c.en + c.dur) : a + k;
          return { a, b, gravedad: q.gravedad, texto: `${q.mensaje}${q.arreglo ? `. ${q.arreglo}` : ''}` };
        }));
      } catch { /* sin estilos cargados todavía */ }
    }, 900);
    return () => clearTimeout(t);
  }, [P, estilos, apiPanel, pr.ref]);

  // Memoria: al cerrar el editor se suelta lo que retenía. window.lua guardaba el reproductor con todo el audio
  // de los brutos (2,2 GB con 1 h de material) hasta abrir otro proyecto, y además decía a la IA que había un
  // proyecto abierto cuando ya se estaba en Inicio
  useEffect(() => () => {
    rep.current?.buffers.clear();
    const w = window as any;
    if (w.lua?.proyecto?.() === pr.ref.current) delete w.lua;
    delete w.luaPestana;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ganchos para las pruebas con clics (pruebas/clics_etapa1.py): leen el estado, no lo cambian
  useEffect(() => {
    (window as any).montaxe = { proyecto: () => pr.ref.current, f: () => cabezal(), irA, secuencia: () => secRef.current, seleccion: () => sel, importando: () => importando, sonando: () => rep.current?.reproduciendo ?? false, buffers: () => rep.current?.buffers,
      // El reproductor, para leer sus estadísticas de pintado en la prueba de 15 min
      rep: () => rep.current,
      // smash: la puerta para una IA o un guion. Los mismos cambios que la interfaz, con deshacer
      hacer: (et: string, fn: (s: any, P: any) => void) => hacer(et, fn), op, setSel,
      // deshacer por autor, para las pruebas: lo del usuario, lo de la IA o un paso concreto
      deshacer: (q?: 'usuario' | 'ia' | { id: string }) => pr.deshacer(q), rehacer: (q?: 'usuario' | 'ia') => pr.rehacer(q), historial: () => pr.historial(),
      api: apiIA };
  }, [pr.ref, sel, importando, hacer, apiIA]);

  const srv = useServidorEditor({ P, hacer, ajustar: pr.ajustar, importando, setImportando, avisar, f, guardar: pr.cerrar,
    refrescar: () => { const R = rep.current; if (R) void R.actualizar(R.sec).catch(() => {}); } });
  const vacio = s.clips.length === 0;
  const exportar = () => { rep.current?.parar(); setSonando(false); setExportando(true); };
  // al cambiar de secuencia, lo elegido era de la otra (entrega, 0.16)
  useEffect(() => { setSel([]); }, [s.id]);
  /** Ir a un fotograma de una secuencia (y elegir un clip), desde los avisos de antes de exportar */
  const irEn = useCallback((sid: string, k: number, clipId?: string) => {
    if (pr.ref.current.secuencias[0].id !== sid) hacer('Abrir la secuencia', (_, PP) => activarSecuencia(PP, sid));
    // el reproductor recibe la secuencia nueva en el siguiente repintado
    window.setTimeout(() => { irA(k); if (clipId) setSel([clipId]); }, 60);
  }, [hacer, irA, pr.ref]);
  // salir con exportaciones en marcha las para: se pregunta antes
  const volver = async () => {
    if (cola.ocupada() && !(await confirmar({ titulo: '¿Salir y parar la exportación?', texto: 'Se está exportando. Si vuelves al inicio, se para y no se guarda lo que iba.', aceptar: 'Parar y salir', peligro: true }))) return;
    cola.pararTodo();
    await pr.cerrar(); salir();
  };
  return (
    // disposición vertical: con una secuencia más alta que ancha, el visor pasa a una columna de la cabecera al
    // suelo y la imagen sale casi al doble de grande. Es automática, sin opción: depende solo del formato
    <div className={`editor ${anchoF < altoF * 0.95 && espacio === 'montar' ? 'vertical' : ''} ${anchoF < altoF * 0.95 && espacio === 'sonido' ? 'son-vertical' : ''} espacio-${espacio}`}
      style={{ ...(altoLt ? { ['--alto-lt' as any]: `${altoLt}px` } : {}), ...(espacio === 'color' ? estiloColor(tamColor) : {}), ['--prop' as any]: anchoF / altoF }}>
      <LuzLua visor={lienzo} />
      <Cabecera vistas={lua ? conmutador : null} P={P} pr={pr} hacer={hacer} vacio={vacio} exportar={exportar} ayuda={() => setAyuda(true)} volver={volver} guardarVersion={guardarVersion} avisar={avisar}
        paneles={<BotonesPaneles {...paneles} guion={guion} alternarGuion={() => { setGuion((g) => !g); if (paneles.plegado.biblio) paneles.alternar('biblio'); }} />}
        verExportacion={(id) => setExportandoV({ ver: id })} exportandoVer={exportando?.ver ?? null} />
      <div className={`medio ${paneles.clase}`}>
        {espacio === 'color' && <ColumnaMonitores leer={() => lienzo.current} activo={sonando} />}
        <Barrera donde="la biblioteca" clase="biblio">
        {guion ? (
          <aside className="biblio guion" aria-label="Guion" data-prueba="guion">
            <div className="panel-cab"><h3>Guion</h3>
              <button className="btn peq claro guion-volver" data-tip="Volver a la biblioteca" data-atajo={atajo('guion')} data-prueba="guion-volver" onClick={() => setGuion(false)}>{Ic.medios(14)} Biblioteca</button></div>
            <Transcripcion P={P} hacer={hacer} f={f} irA={irA} estilos={estilos} avisar={avisar} foco={focoTexto} />
          </aside>
        ) : <Biblioteca P={P} estilos={estilos} importando={importando} importar={importar} importarConDialogo={importarConDialogo}
          poner={poner} ponerTexto={ponerTexto} ponerPlantilla={ponerPlantilla} quitarImportando={(i) => setImportando((x) => x.filter((y) => y !== i))}
          reemplazable={reemplazable} reemplazar={reemplazar} hacer={hacer} verTranscripcion={() => setFocoTexto({ n: Date.now() })}  transicion={(t, d, todos) => transicionAqui(t, d, todos)}
          efecto={efectoAqui} previaEfecto={setPrevia} previa={setPrevia} destinoEfecto={destinoEfecto.length > 1 ? `los ${destinoEfecto.length} clips` : destinoEfecto.length ? 'el clip elegido' : 'el clip del cabezal'}
          abrirFuente={abrirFuente} ponerTramo={ponerTramoGuardado} ponerGrupo={ponerGrupo} avisar={avisar} />}
        </Barrera>
        {lua && paneles.plegado.biblio && <RielBiblio abrir={() => paneles.alternar('biblio')} />}
        <div className={`visor-pila ${modoVisor !== 'secuencia' ? 'otro' : ''}`}>
        {previa && modoVisor === 'secuencia' && !propIA && <div className="previa-etq" role="status">Vista previa · {previa.nombre}</div>}
        {/* La propuesta ya no tapa la barra del visor. Aquí solo su etiqueta y, en la línea de tiempo, la banda */}
        {propIA && modoVisor === 'secuencia' && <div className="previa-etq prop-etq" role="status" data-prueba="propuesta-ia">{verProp ? (propIA.de === 'previa' ? 'Así quedaría' : 'Propuesta de la IA') : 'Lo de ahora, sin la propuesta'} · {propIA.nombre}</div>}
        <Visor conmutador={lua ? null : conmutador} lienzo={lienzo} rep={rep.current} f={f} fps={fps} duracion={sec.duracion_f} sonando={sonando} vacio={vacio}
          ancho={s.formato.ancho} alto={s.formato.alto} master={master} hayAudio={sec.audio.length > 0} alternar={() => void alternar()} irA={irA}
          completa={completa} setCompleta={setCompleta} importar={() => void importarConDialogo()}
          grabar={() => { rep.current?.parar(); setSonando(false); setGrabando(true); }}
          capa={grabando && rep.current ? <Grabador rep={rep.current} pid={P.id} fps={fps} cerrar={() => setGrabando(false)} colocar={colocarGrabacion} avisar={avisar} /> : null}
          aviso={grabando ? null : srv.capa}
          sec={secPrevia ?? sec} P={P} sel={sel} setSel={setSel} hacer={hacer} cabezal={cabezal} avisar={avisar} />
        {fuente && P.recursos[fuente.rid] && <FuenteVisor P={P} fuente={fuente} fps={fps} conmutador={conmutador} visible={modoVisor === 'fuente'}
          marcar={(en, sal) => setFuente((x) => (x ? { ...x, en, sal } : x))} llevar={llevarTramo} guardarTramo={guardarTramo}
          cerrar={() => { setFuente(null); setModoVisor('secuencia'); tecladoEnFuente(false); }} />}
        {multi && modoVisor === 'angulos' && <MulticamaraVista P={P} grupo={multi.grupo} t={multi.t} angulo={multi.angulo} fps={fps} visible conmutador={conmutador}
          s={s} hacer={hacer} cabezal={cabezal} avisar={avisar}
          elegir={(n) => cambiarAnguloAqui(n)} />}
        </div>
        <Barrera donde="el inspector" clase="inspector">
        <GruposJuntos activo={espacio === 'color'}>
        <Inspector P={P} sel={sel} hacer={hacer} estilos={estilos} fps={fps} master={master} hayAudio={sec.audio.length > 0} f={f} cabezal={cabezal} irA={irA} avisar={avisar} focoTexto={focoTexto} sec={sec} buffers={() => rep.current?.buffers} previaAnim={previaAnim} />
        </GruposJuntos>
        </Barrera>
        {lua && paneles.plegado.insp && <RielInsp abrir={() => paneles.alternar('insp')} />}
        {espacio === 'sonido' && <section className="lua-mezcla" aria-label="Mezcla" data-prueba="espacio-mezcla"><TirasMezcla P={P} hacer={hacer} rep={rep.current} sonando={sonando} /></section>}
      </div>
      <Barrera donde="la línea de tiempo" clase="lt">
      <LineaTiempo efecto={(id, receta, clip) => efectoAqui(id, receta, [clip])} P={enLinea ? propIA!.Q : P} f={f} cabezal={cabezal} irA={irA} sel={sel} setSel={setSel} hacer={enLinea ? hacerEnPropuesta : hacer} herramienta={herramienta} setHerramienta={setHerramienta}
        fantasmas={enLinea ? fantasmas : undefined} banda={propIA ? (
          <>
            <span className="prop-t" data-tip={propIA.nombre}><i />{verProp ? (propIA.de === 'previa' ? 'Así quedaría' : 'Propuesta de la IA') : 'Lo de ahora, sin la propuesta'}. <b>{propIA.nombre}</b></span>
            <span className="prop-c" data-tip={propIA.cambios.join('\n')}>{propIA.cambios.join('. ')}</span>
            {(propIA.marcas?.length ?? 0) > 0 && <button className="btn peq claro prop-oir" data-prueba="prop-escuchar" aria-pressed={!!escucha} aria-label="Escuchar los cortes" onClick={() => void escucharCortes()}
              data-tip="Escuchar solo los cortes: suena de 1,5 s antes a 1,5 s después de cada uno, del primero al último. Otra vez para parar">{Ic.auriculares(14)} {escucha ? `${escucha.i + 1} de ${escucha.n}` : propIA.marcas!.length === 1 ? '1 corte' : `${propIA.marcas!.length} cortes`}</button>}
            <button className="btn peq claro" data-prueba="prop-ver" data-tip={verProp ? 'Ver y oír lo de ahora, sin la propuesta' : 'Ver y oír cómo quedaría'} onClick={() => { pararEscucha(); setVerProp((v) => !v); }}>{verProp ? 'Ver antes' : 'Ver después'}</button>
            <button className="btn peq claro" data-prueba="prop-descartar" onClick={descartarProp}>Descartar</button>
            <button className="btn peq principal" data-prueba="prop-aceptar" onClick={() => void aceptarProp()}>Aceptar</button>
          </>
        ) : undefined}
        cortar={cortar} borrar={borrar} poner={poner} ponerTexto={ponerTexto} ponerPlantilla={ponerPlantilla} buffers={rep.current?.buffers} importar={importar}
        acciones={{ copiar, pegar, duplicar, separarAudio, puedePegar: portapapeles.current.length > 0, congelar: congelarAqui, copiarAtributos, pegarAtributos, hayAtributos: !!atributos.current }} alto={ponerAlto} ojear={ojear}
        subtitulos={sec.subtitulos} verTexto={(k) => setFocoTexto({ k, n: Date.now() })}
        pistaDestino={pistaDestino} setPistaDestino={setPistaDestino} marcha={marcha.texto} avisar={avisar} ponerTramo={ponerTramoEn} problemas={problemas} />
      </Barrera>
      {espacio === 'color' && <Planos P={P} sel={sel} setSel={setSel} irA={irA} hacer={hacer} avisar={avisar} />}
      {espacio === 'color' && <AsasColor tam={tamColor} poner={setTamColor} />}
      {espacio === 'sonido' && (
        <div className="lua-son-abajo">
          <GraficaSonoridad P={P} f={f} duracion={sec.duracion_f} irA={irA} rep={rep.current} sonando={sonando} />
          <section className="lua-son-pistas" aria-label="Pistas de audio"><div className="son-cab"><b>Pistas de audio</b></div><PistasMezcla P={P} hacer={hacer} /></section>
          {hay('mejorar_voz') && <EstudioVoz P={P} sel={sel} f={f} hacer={hacer} avisar={avisar} />}
        </div>
      )}
      {exportando && <Exportar P={P} estilos={estilos} rep={() => rep.current} cerrar={() => setExportando(false)} ver={exportando.ver} ir={irEn} cabezal={cabezal} hacer={hacer} />}
      {preguntaEncaje && <PreguntaEncaje s={s} horizontal={preguntaEncaje.horizontal} cerrar={() => setPreguntaEncaje(null)}
        elegir={(m) => { const ids = preguntaEncaje.ids; hacer(m === 'encajar' ? 'Vídeo entero, con bandas' : 'Vídeo llenando el cuadro', (sq, PP) => { PP.encajeVideo = m; encajarVideos(sq, ids, PP.recursos, m); }); setPreguntaEncaje(null); }} />}
      <Mezclador P={P} hacer={hacer} rep={rep.current} sonando={sonando} alternar={() => void alternar()} />
      {aviso && <div className="toast" role="status">{aviso}{avisoDeshacer && <button className="btn" onClick={() => {
        const r = pr.deshacer(typeof avisoDeshacer === 'string' ? { id: avisoDeshacer } : 'usuario');
        if (r.ok) setAviso(null); else if (r.motivo) avisar(r.motivo);
      }}>Deshacer</button>}</div>}
      {ayuda && <AyudaEditor cerrar={() => setAyuda(false)} />}
      <DialogosTiempo P={P} hacer={hacer} fps={fps} avisar={avisar} sel={sel} setSel={setSel} f={f} irA={irA} />
      {srv.ui}
    </div>
  );
}

// ------------------------------------------------------------ cabecera de 40
/** El formato de la secuencia en la lista de formatos, o su proporción si es otro */
// con margen (los tamaños redondean a pares) y con los formatos a medida (entrega.ts)
export const formatoDe = formatoEntrega;
// ToLocaleTimeString arma un formateador nuevo en cada llamada y la cabecera lo llamaba en cada
// fotograma al reproducir. Uno solo, hecho una vez
const FORMATO_HORA = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const hora = (t: number) => FORMATO_HORA.format(t);

function Cabecera({ P, pr, hacer, vacio, exportar, volver, guardarVersion, avisar, ayuda, verExportacion, exportandoVer, paneles, vistas }: {
  vistas?: React.ReactNode; paneles?: React.ReactNode; ayuda: () => void; P: Proyecto; pr: ReturnType<typeof useProyecto>; hacer: ReturnType<typeof useProyecto>['hacer']; vacio: boolean; exportar: () => void; volver: () => void;
  guardarVersion: () => Promise<void>; avisar: (t: string) => void; verExportacion: (id: string) => void; exportandoVer: string | null;
}) {
  const s = P.secuencias[0];
  const [menu, setMenu] = useState(false);
  const [medida, setMedida] = useState(false);
  const en4K = Math.min(s.formato.ancho, s.formato.alto) >= 2000;
  const chip = useRef<HTMLButtonElement>(null);
  // la revisión que había en el disco la última vez que se guardó. Si la de la pantalla es otra, se está guardando
  const [revDisco, setRevDisco] = useState(P.rev);
  useEffect(() => { if (!pr.guardado.error) setRevDisco(pr.ref.current.rev); }, [pr.guardado, pr.ref]);
  const estado = pr.guardado.error ? 'error' : P.rev !== revDisco ? 'guardando' : 'guardado';
  const errGuardar = useMemo(() => (pr.guardado.error ? textoError(pr.guardado.error, 'guardar los cambios') : ''), [pr.guardado.error]);
  // Si no se puede guardar (sin sitio en el disco), se dice en un aviso una vez, no solo en la ayuda de «Sin guardar»
  const errAvisado = useRef('');
  useEffect(() => { if (errGuardar && errGuardar !== errAvisado.current) { errAvisado.current = errGuardar; avisar(errGuardar); } if (!errGuardar) errAvisado.current = ''; }, [errGuardar, avisar]);
  const fm = formatoDe(s.formato);
  return (
    <header className="cabecera">
      <div className="cab-grupo cab-izq">
      <button className="btn peq cab-volver" aria-label="Volver al inicio" data-tip="Volver al inicio" data-prueba="volver" onClick={volver}>
        <span className="cab-casa">{Ic.inicio(16)}</span><span className="lua-marca"><img src={marcaLua} alt="" /><b>LUA</b></span></button>
      <span className="cab-sep" />
      <input className="nombre" aria-label="Nombre del proyecto" value={P.nombre} data-prueba="nombre" spellCheck={false} data-auditor="libre"
        data-tip={`${P.nombre}. Pulsa para cambiarlo`} size={Math.max(8, Math.min(32, P.nombre.length + 1))}
        onChange={(e) => hacer('Renombrar proyecto', (_, PP) => { PP.nombre = e.target.value; }, 'nombre')}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur(); }} />
      <SelectorSecuencia P={P} hacer={hacer} avisar={avisar} />
      <MigasCompuesto P={P} hacer={hacer} />
      <button ref={chip} className={`chip-formato ${menu ? 'abierto' : ''}`} aria-haspopup="menu" aria-expanded={menu} data-tip={`Formato ${fm.nombre.toLowerCase()}, ${s.formato.ancho}×${s.formato.alto}. Pulsa para cambiarlo`}
        onClick={() => setMenu(!menu)}><span className="mf-forma" style={{ width: 11 * Math.min(1, fm.ancho / fm.alto), height: 11 * Math.min(1, fm.alto / fm.ancho) }} /><span>{fm.id}</span>{Ic.chevronAbajo(12)}</button>
      {medida && <FormatoMedida s={s} hacer={hacer} cerrar={() => setMedida(false)} />}
      {menu && (
        <Menu ancla={chip.current} onCerrar={() => setMenu(false)} className="menu-formato" minAncho={220}>
          <div className="titulo-m">Formato de la secuencia</div>
          {op.FORMATOS.map((x) => {
            // una secuencia en 4K pasa a 4K si el formato nuevo lo tiene (la resolución se elige en el inspector)
            const [w, h] = en4K && x.uhd ? x.uhd : [x.ancho, x.alto];
            return (
              <button key={x.id} className={x.id === fm.id ? 'marcado' : ''} role="menuitemradio" aria-checked={x.id === fm.id} data-prueba={`formato-${x.id}`}
                onClick={() => { if (x.id !== fm.id) hacer(`Formato ${x.id}`, (sq) => op.cambiarFormato(sq, w, h)); }}>
                <span className="mf-caja"><span className="mf-forma" style={{ width: 14 * Math.min(1, x.ancho / x.alto), height: 14 * Math.min(1, x.alto / x.ancho) }} /></span>
                <span className="mf-n">{x.id}<span>{x.nombre.replace(/ [\d,]+:\d+$/, '')}</span></span>
                <kbd className="num">{w}×{h}</kbd>
                <span className="mf-ok">{x.id === fm.id ? Ic.ok(13) : null}</span>
              </button>
            );
          })}
          <button className={fm.nombre === 'A medida' ? 'marcado' : ''} data-prueba="formato-medida" onClick={() => setMedida(true)}>
            <span className="mf-caja">{Ic.ajustar(14)}</span>
            <span className="mf-n">{fm.nombre === 'A medida' ? fm.id : 'A medida'}<span>{fm.nombre === 'A medida' ? 'a medida' : 'ancho y alto'}</span></span>
            <kbd className="num">{fm.nombre === 'A medida' ? `${s.formato.ancho}×${s.formato.alto}` : '…'}</kbd>
            <span className="mf-ok">{fm.nombre === 'A medida' ? Ic.ok(13) : null}</span>
          </button>
          <div className="titulo-m">Fondo, donde no llega el vídeo</div>
          {FONDOS.map((x) => (
            <button key={x.color} className={(s.fondo ?? '#000000') === x.color ? 'marcado' : ''} role="menuitemradio" aria-checked={(s.fondo ?? '#000000') === x.color} data-prueba={`fondo-${x.color.slice(1)}`}
              onClick={() => hacer(`Fondo ${x.nombre.toLowerCase()}`, (sq) => { if (x.color === '#000000') delete sq.fondo; else sq.fondo = x.color; })}>
              <span className="mf-caja"><span className="mf-color" style={{ background: x.color }} /></span>
              <span className="mf-n">{x.nombre}</span>
              <span className="mf-ok">{(s.fondo ?? '#000000') === x.color ? Ic.ok(13) : null}</span>
            </button>
          ))}
          <div className="titulo-m">Final, fundido a negro de imagen y sonido</div>
          {[0, 0.5, 1, 1.5, 2].map((sg) => {
            const N = Math.round(sg * fpsDe(s)), es = (s.cierre?.negro ?? 0) === N;
            return (
              <button key={sg} className={es ? 'marcado' : ''} role="menuitemradio" aria-checked={es} data-prueba={`cierre-${sg}`}
                onClick={() => hacer(sg ? `Fundido a negro de ${String(sg).replace('.', ',')} s al final` : 'Sin fundido al final', (sq) => { if (N) sq.cierre = { negro: N }; else delete sq.cierre; })}>
                <span className="mf-caja"><span className="mf-color" style={{ background: sg ? 'linear-gradient(90deg, #6b7480, #000)' : '#6b7480' }} /></span>
                <span className="mf-n">{sg ? `${String(sg).replace('.', ',')} s` : 'Corte seco'}</span>
                <span className="mf-ok">{es ? Ic.ok(13) : null}</span>
              </button>
            );
          })}
        </Menu>
      )}
      <span className="cab-estado">
      <span className={`guardado ${estado}`} data-prueba="guardado" role="status"
        data-tip={estado === 'error' ? errGuardar : estado === 'guardando' ? 'Guardando los cambios' : `Guardado a las ${hora(pr.guardado.t)}. Se guarda solo con cada cambio`}
        >
        <i />{estado === 'error' ? 'Sin guardar' : estado === 'guardando' ? 'Guardando' : 'Guardado'}
      </span>
      <MarcaIA />
      </span>
      </div>
      <div className="cab-grupo cab-centro">
      <span className="cab-sep cab-sep-clasico" />
      {vistas}
      {vistas && <span className="cab-sep" />}
      {(() => {
        // cada uno deshace lo suyo: estos botones y Ctrl+Z son del usuario; lo de la IA, desde su aviso o el historial
        const u = pr.ultimoDe('usuario'), sg = pr.siguienteDe('usuario');
        const minus = (t: string) => `${t[0].toLowerCase()}${t.slice(1)}`;
        return <>
          <button className="btn peq" aria-label="Deshacer" data-tip={u ? `Deshacer ${minus(u.etiqueta)}` : 'Deshacer'} data-atajo={atajo('deshacer')}
            data-prueba="deshacer" disabled={!u} onClick={() => { const r = pr.deshacer('usuario'); if (!r.ok && r.motivo) avisar(r.motivo); }}>{Ic.deshacer(16)}</button>
          <button className="btn peq" aria-label="Rehacer" data-tip={sg ? `Rehacer ${minus(sg.etiqueta)}` : 'Rehacer'} data-atajo={atajo('rehacer')} data-prueba="rehacer"
            disabled={!sg} onClick={() => { const r = pr.rehacer('usuario'); if (!r.ok && r.motivo) avisar(r.motivo); }}>{Ic.rehacer(16)}</button>
        </>;
      })()}
      <Historial pr={pr} guardarVersion={guardarVersion} avisar={avisar} pid={P.id} />
      </div>
      <div className="cab-der">
        {paneles}
        <NotasMovil P={P} hacer={hacer} avisar={avisar} />
        <IndicadorCola ver={verExportacion} aviso={avisar} viendo={exportandoVer} pid={P.id} />
        <button className="btn peq" aria-label="Ayuda" data-tip="Ayuda" data-atajo="F1" data-prueba="ayuda-editor" onClick={ayuda}>{Ic.ayuda(16)}</button>
        <button className="btn bajo principal" data-prueba="exportar" disabled={vacio} onClick={exportar}
          data-tip={vacio ? 'Pon algo en la línea de tiempo para exportar' : 'Exportar el vídeo'} data-atajo={atajo('exportar')}>{Ic.exportar(14)} Exportar</button>
      </div>
    </header>
  );
}

const FONDOS = [{ color: '#000000', nombre: 'Negro' }, { color: '#ffffff', nombre: 'Blanco' }, { color: '#1e2329', nombre: 'Pizarra' },
  { color: '#efe7da', nombre: 'Arena' }, { color: '#2e6e9e', nombre: 'Atlántico' }];

// ------------------------------------------------------------ historial y versiones
const cuando = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000);
  // la hora de verdad (15:26) en vez de «ahora» repetido en todos los pasos (pulido C1)
  const d = new Date(t);
  return s < 20 ? 'ahora' : d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
};
interface Version { archivo: string; nombre: string; t: number; clips: number }

function Historial({ pr, guardarVersion, avisar, pid }: { pr: ReturnType<typeof useProyecto>; guardarVersion: () => Promise<void>; avisar: (t: string) => void; pid: string }) {
  const [abierto, setAbierto] = useState(false);
  const [versiones, setVersiones] = useState<Version[] | null>(null);
  // el diálogo con todas las versiones y las copias de cada día (VersionesDialogo.tsx)
  const [dialogoV, setDialogoV] = useState<'versiones' | 'copias' | null>(null);
  const boton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!abierto) return;
    setVersiones(null);
    api<{ versiones: Version[] }>(`/api/proyecto/${pid}/versiones`).then((r) => setVersiones(r.versiones)).catch(() => setVersiones([]));
  }, [abierto, pid]);
  const { hechos, deshechos } = pr.historial();
  // los pasos más nuevos arriba: lo que se puede rehacer (en gris), el estado actual y lo que se puede deshacer
  const ver = 7;
  const arriba = deshechos.slice(0, 3).reverse(), abajo = [...hechos].reverse().slice(0, ver);
  const abrirVersion = async (v: Version) => {
    try {
      await pr.cerrar();
      const r = await api<{ id: string }>(`/api/proyecto/${pid}/versiones/${encodeURIComponent(v.archivo)}/abrir`, {});
      location.href = `/?proyecto=${encodeURIComponent(r.id)}${location.hash}`;
    } catch (e: any) { avisar(textoError(e, 'abrir la versión')); }
  };
  return (
    <>
      <button ref={boton} className="btn peq" aria-label="Historial y versiones" aria-haspopup="menu" aria-expanded={abierto} data-prueba="historial"
        data-tip="Historial y versiones" onClick={() => setAbierto(!abierto)}>{Ic.recientes(16)}</button>
      {abierto && (
        <Menu ancla={boton.current} onCerrar={() => setAbierto(false)} minAncho={300} prueba="menu-historial">
          <div className="titulo-m">Pasos</div>
          {!hechos.length && !deshechos.length && <div className="hist-vacio">Aún no has hecho cambios</div>}
          {arriba.map((x, i) => (
            <button key={`d${i}`} className="hist-deshecho" onClick={() => pr.irAPaso(arriba.length - i)}>
              {Ic.rehacer(14)}<span className="cortar">{x.etiqueta}</span><kbd>{cuando(x.t)}</kbd>
            </button>
          ))}
          {abajo.map((x, i) => (
            <button key={`h${i}`} className={i === 0 ? 'marcado' : ''} onClick={() => { if (i) pr.irAPaso(-i); }}
              data-tip={i ? `Volver a como estaba después de ${x.etiqueta.toLowerCase()}` : 'Estás aquí'}>
              {x.autor === 'ia' ? Ic.ia(14) : Ic.punto(14)}<span className="cortar">{x.etiqueta}</span><kbd>{cuando(x.t)}</kbd>
            </button>
          ))}
          {hechos.length > ver && (
            <button onClick={() => pr.irAPaso(-hechos.length)}>{Ic.restaurar(14)}<span>Volver al principio</span><kbd>{hechos.length} pasos</kbd></button>
          )}
          <hr />
          <div className="titulo-m">Versiones</div>
          <button data-prueba="guardar-version" onClick={() => void guardarVersion()}>{Ic.marcador(14)}<span>Guardar una versión ahora</span><kbd>{atajo('version')}</kbd></button>
          <button data-prueba="version-con-nombre" onClick={() => { setAbierto(false); setDialogoV('versiones'); }}>{Ic.renombrar(14)}<span>Guardar una versión con nombre…</span></button>
          {versiones === null && <div className="hist-vacio">Buscando versiones…</div>}
          {versiones?.slice(0, 3).map((v) => (
            <button key={v.archivo} data-tip="Volver a esta versión. Se puede deshacer" onClick={async () => {
              setAbierto(false);
              try { const r = await api<{ proyecto: Proyecto }>(`/api/proyecto/${pid}/versiones/${encodeURIComponent(v.archivo)}`); volverA(pr.hacer, r.proyecto, `Volver a la versión «${v.nombre}»`); avisar(`Has vuelto a «${v.nombre}». Ctrl+Z lo deshace`); }
              catch (e: any) { avisar(textoError(e, 'volver a la versión')); }
            }}>
              {Ic.proyecto(14)}<span className="cortar">{v.nombre}</span><kbd>{cuando(v.t * 1000)}</kbd>
            </button>
          ))}
          {versiones && !versiones.length && <div className="hist-vacio">Aún no hay ninguna</div>}
          <button data-prueba="ver-versiones" onClick={() => { setAbierto(false); setDialogoV('versiones'); }}>{Ic.lista(14)}<span>Ver todas{versiones && versiones.length > 3 ? ` (${versiones.length})` : ''}</span></button>
          <button data-prueba="ver-copias" onClick={() => { setAbierto(false); setDialogoV('copias'); }}>{Ic.reloj(14)}<span>Copias de seguridad de cada día</span></button>
        </Menu>
      )}
      {dialogoV && <VersionesDialogo pid={pid} nombreProyecto={pr.P.nombre} hacer={pr.hacer} guardar={pr.cerrar} avisar={avisar} inicial={dialogoV}
        cerrar={() => setDialogoV(null)} />}
    </>
  );
}
