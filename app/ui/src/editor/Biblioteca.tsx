// Lua · biblioteca (panel izquierdo). Riel de 52 con las categorías y un panel con título, buscar e
// importar en una fila. Medios del proyecto en miniaturas pequeñas, la música de Biblioteca\Música en filas y los
// estilos de texto en tres columnas. Todo se añade con + (en el cabezal), con doble clic o arrastrándolo.
import { empezarArrastre, type Arrastrado } from './arrastre';
import { colorTema } from '../ui/tema';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, urlMedia } from '../api';
import type { EstiloRotulo } from '../motor/tipos';
import { Textos } from '../motor/texto';
import { fpsDe, type Proyecto, type SecuenciaP } from '../proyecto/modelo';
import * as W from '../proyecto/palabras';
import type { Importando } from './Editor';
import { Ic } from './iconos';
import { atajo } from './atajos';
import Menu from '../ui/Menu';
import { Musica } from './Musica';
import { Sonidos } from './Sonidos';
import { Imagenes } from './Imagenes';
import { Transiciones, TRANSICIONES } from './Transiciones';
import { EFECTOS_VISIBLES, RECETAS_VISIBLES } from '../motor/efectos';
import { Efectos } from './Efectos';
import { nombreEstilo } from '../proyecto/estilos';
import { aplicarSrt, elegirSrt } from './srtUI';
import type { TipoTransicion } from '../motor/tipos';
import { MediosPanel } from './MediosPanel';
import type { Fuente } from './FuenteVisor';
import { duracion } from '../ui/formatoTiempo';
import { PanelTexto } from './PlantillasTexto';

type Pest = 'medios' | 'musica' | 'sonidos' | 'imagenes' | 'subtitulos' | 'texto' | 'transiciones' | 'efectos';
// un solo formato de duración en toda la app (HOJA 0.8): el medio y su clip dicen lo mismo
const mmss = duracion;
const mb = (b: number) => (b >= 1e6 ? `${(b / 1e6).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1e3))} kB`);
export const ARRASTRE = 'application/x-lua';

function Muestra({ E }: { E: EstiloRotulo }) {
  const c = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const W = 360, H = 640, d = new Textos().dibujado({ id: 'm', en: 0, dur: 1, texto: E.mayusculas ? 'Texto' : 'Texto de ejemplo', estilo: E }, W, H);
    const x = c.current!.getContext('2d')!;
    x.fillStyle = colorTema('--oscuro5'); x.fillRect(0, 0, 180, 150);
    x.drawImage(d.lienzo, 0, d.cy - 150, W, 300, 0, 0, 180, 150);
  }, [E]);
  return <canvas ref={c} width={180} height={150} />;
}

export const TABS: [string, string, (t?: number) => JSX.Element, string | null][] = [
  ['medios', 'Medios', Ic.medios, null], ['musica', 'Música', Ic.musica, null], ['sonidos', 'Sonidos', Ic.sonidos, null],
  ['imagenes', 'Imágenes', Ic.imagenes, null], ['texto', 'Texto', Ic.texto, null], ['subtitulos', 'Subtítulos', Ic.subtitulos, null],
  ['transiciones', 'Transiciones', Ic.transiciones, null], ['efectos', 'Efectos', Ic.efectos, null],
];
const LARGO: Record<string, string> = { transiciones: 'Transiciones' };

function Buscar({ valor, cambiar, etiqueta }: { valor: string; cambiar: (v: string) => void; etiqueta: string }) {
  return (
    <label className="buscar">
      {Ic.buscar(13)}
      <input aria-label={etiqueta} placeholder="Buscar" value={valor} onChange={(e) => cambiar(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') { cambiar(''); (e.target as HTMLInputElement).blur(); } }} />
      {valor && <button className="buscar-x" aria-label="Borrar la búsqueda" onClick={() => cambiar('')}>{Ic.cerrar(11)}</button>}
    </label>
  );
}

export function Biblioteca(p: {
  P: Proyecto; estilos: Map<string, EstiloRotulo>; importando: Importando[];
  importar: (rutas: string[], colocar?: 'orden' | 'cabezal' | number, sonido?: { sync: number; volumen: number }) => Promise<void>; importarConDialogo: (tipo?: string) => Promise<void>;
  poner: (rid: string) => void; ponerTexto: (estilo: string) => void; quitarImportando: (i: Importando) => void;
  /** texto: pone una plantilla o una forma por su id en el cabezal (proyecto/textoPlantillas.ts) */
  ponerPlantilla?: (id: string) => void;
  /** El clip elegido que se puede cambiar por este medio, si lo hay, y cambiarlo */
  reemplazable?: (rid: string) => string | null; reemplazar?: (rid: string) => void;
  hacer?: (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void) => void; verTranscripcion?: () => void;
  transicion?: (tipo: TipoTransicion, dur?: number, todos?: boolean) => void;
  efecto?: (id: string, receta: boolean) => void;
  previaEfecto?: (x: { nombre: string; lista: [string, number][]; look: boolean } | null) => void;
  /** Vista previa de un cambio cualquiera en el visor (el estilo de subtítulos bajo el ratón) */
  previa?: (x: { nombre: string; lista: [string, number][]; look: boolean; fn?: (sq: SecuenciaP) => void } | null) => void;
  destinoEfecto?: string;
  /** pestaña Medios: visor de fuente, tramos guardados y grupos sincronizados */
  abrirFuente?: (f: Fuente) => void; ponerTramo?: (id: string) => void; ponerGrupo?: (gid: string) => void; avisar?: (t: string) => void;
}) {
  const [pest, setPest] = useState<Pest>('medios');
  // el riel de Lua (columna plegada) abre la biblioteca en la sección que se pulse
  useEffect(() => { const f = (e: Event) => setPest((e as CustomEvent<Pest>).detail); window.addEventListener('lua-biblio', f); return () => window.removeEventListener('lua-biblio', f); }, []);
  const [filtro, setFiltro] = useState<Record<Pest, string>>({ medios: '', musica: '', sonidos: '', imagenes: '', subtitulos: '', texto: '', transiciones: '', efectos: '' });
  const q = filtro[pest].trim().toLowerCase();
  const setQ = (v: string) => setFiltro((f) => ({ ...f, [pest]: v }));
  const recursos = Object.entries(p.P.recursos).filter(([, r]) => !r.invertido);   // sin las copias al revés (tiempo)
  const arrastrar = (dato: object) => (e: React.DragEvent) => { e.dataTransfer.setData(ARRASTRE, JSON.stringify(dato)); e.dataTransfer.effectAllowed = 'copy'; empezarArrastre(dato as Arrastrado); };
  const estilos = [...p.estilos.values()].filter((E) => nombreEstilo(E.id).toLowerCase().includes(q) || (E.descripcion ?? '').toLowerCase().includes(q));
  // los estilos de subtítulos son los que agrupan palabras en bloques
  const deSubtitulos = estilos.filter((E) => E.agrupar);
  const tPrevia = useRef(0);
  useEffect(() => () => { window.clearTimeout(tPrevia.current); p.previa?.(null); }, [pest]);   // al cambiar de pestaña, fuera la vista previa
  const subs = p.P.secuencias[0].subtitulos ?? [];
  const hayTranscripcion = Object.keys(p.P.transcripciones ?? {}).length > 0;
  const voz = p.P.secuencias[0].pistas.find((x) => x.papel === 'voz');

  // conBuscar false: el panel trae su propio buscador (Música e Imágenes), así hay uno solo por panel (HOJA 0.20)
  const cabeza = (titulo: string, n: number | null, importar?: { etiqueta: string; fn: () => void; prueba: string; atajo?: string }, conBuscar: boolean | React.ReactNode = true) => (
    <div className="panel-cab">
      <h3>{titulo}{n !== null && n > 0 && <span className="cuenta">{n}</span>}</h3>
      {conBuscar === true ? <Buscar valor={filtro[pest]} cambiar={setQ} etiqueta={`Buscar en ${titulo.toLowerCase()}`} /> : <span className="panel-cab-hueco">{conBuscar || null}</span>}
      {importar && <button className="btn peq claro" aria-label={importar.etiqueta} data-tip={importar.etiqueta} data-atajo={importar.atajo} data-prueba={importar.prueba} onClick={importar.fn}>{Ic.mas(15)}</button>}
    </div>
  );

  return (
    <aside className="biblio" aria-label="Biblioteca">
      <nav aria-label="Categorías">
        {TABS.map(([id, n, ic, etapa]) => (
          <button key={id} className={pest === id ? 'sel' : ''} disabled={!!etapa} aria-label={LARGO[id] ?? n}
            data-tip={etapa ? `${LARGO[id] ?? n}. Pronto` : LARGO[id] ?? n} data-prueba={`pest-${id}`} onClick={() => setPest(id as Pest)}>
            {ic(18)}<span>{n}</span>
          </button>
        ))}
      </nav>

      {pest === 'medios' && (
        <MediosPanel P={p.P} s={p.P.secuencias[0]} q={filtro.medios} importando={p.importando} importarConDialogo={() => void p.importarConDialogo()}
          quitarImportando={p.quitarImportando} poner={p.poner} ponerTramo={(id) => p.ponerTramo?.(id)} ponerGrupo={(g) => p.ponerGrupo?.(g)}
          abrir={(f) => p.abrirFuente?.(f)} hacer={p.hacer ?? (() => {})} avisar={p.avisar ?? (() => {})}
          reemplazable={p.reemplazable} reemplazar={p.reemplazar} arrastrar={arrastrar} importar={(r) => p.importar(r)}
          cabeza={cabeza('Medios', recursos.length, { etiqueta: 'Importar vídeos o audios', fn: () => void p.importarConDialogo(), prueba: 'importar', atajo: atajo('importar') })} />
      )}

      {pest === 'musica' && (
        <Musica q={filtro.musica} importar={p.importar} arrastrar={arrastrar} limpiar={() => setFiltro((f) => ({ ...f, musica: '' }))}
          cabeza={(donde: React.ReactNode) => cabeza('Música', null, { etiqueta: 'Importar música de otra carpeta', fn: () => void p.importarConDialogo('audio'), prueba: 'importar-musica' }, donde)} />
      )}

      {pest === 'sonidos' && (
        <Sonidos q={filtro.sonidos} importar={p.importar} arrastrar={arrastrar} cabeza={cabeza('Sonidos', null)} />
      )}

      {pest === 'imagenes' && (
        <Imagenes q={filtro.imagenes} importar={p.importar} arrastrar={arrastrar}
          cabeza={(donde: React.ReactNode) => cabeza('Imágenes', null, { etiqueta: 'Importar imágenes de otra carpeta', fn: () => void p.importarConDialogo('imagenes'), prueba: 'importar-imagenes' }, donde)} />
      )}

      {pest === 'transiciones' && p.transicion && (
        <Transiciones fps={fpsDe(p.P.secuencias[0])} poner={(t, d, todos) => p.transicion!(t, d, todos)} arrastrar={arrastrar}
          cabeza={cabeza('Transiciones', TRANSICIONES.length, undefined, <span className="panel-cab-nota">Arrástrala a un corte</span>)} />
      )}


      {pest === 'efectos' && p.efecto && (
        <Efectos poner={(id, r) => p.efecto!(id, r)} destino={p.destinoEfecto ?? 'el clip del cabezal'} previa={p.previaEfecto}
          cabeza={cabeza('Efectos', EFECTOS_VISIBLES.length + RECETAS_VISIBLES.length, undefined, <span className="panel-cab-nota">Arrástralo a un clip</span>)} />
      )}

      {pest === 'subtitulos' && (
        <div className="panel panel-subs">
          {cabeza('Subtítulos', null)}
          <div className="panel-cuerpo">
            <span className="nota">{subs.length
              ? 'Pulsa un estilo para cambiar el de tus subtítulos. Se editan palabra a palabra en Transcripción.'
              : hayTranscripcion ? 'Pulsa un estilo para crear los subtítulos de la voz con él.' : 'Los subtítulos salen de lo que dices. Primero transcribe la voz.'}</span>
            {!hayTranscripcion && (
              <button className="btn bajo contorno ancho" data-prueba="ir-transcripcion" onClick={() => p.verTranscripcion?.()}>{Ic.transcripcion(14)} Transcribir la voz</button>
            )}
            {/* Los subtítulos de un SRT. Con la voz transcrita se casan con las palabras; sin ella, frases */}
            <button className="btn bajo contorno ancho" data-prueba="importar-srt-panel" disabled={!p.hacer}
              onClick={() => void elegirSrt().then((a) => a && p.hacer && aplicarSrt(a.texto, a.nombre, p.hacer, hayTranscripcion ? voz?.id : undefined, p.estilos, p.avisar ?? (() => {})))}>{Ic.importar(14)} Importar un SRT</button>
            <div className="estilos">
              {deSubtitulos.map((E) => {
                const usado = subs.some((x) => x.estilo === E.id);
                return (
                  <button key={E.id} className={`estilo-t${usado ? ' usado' : ''}`} data-tip={E.descripcion ?? nombreEstilo(E.id)} data-prueba={`sub-${E.id}`}
                    disabled={!hayTranscripcion || !voz}
                    onMouseEnter={() => { if (!subs.length || !p.previa) return; window.clearTimeout(tPrevia.current); tPrevia.current = window.setTimeout(() => p.previa!({ nombre: nombreEstilo(E.id), lista: [], look: false, fn: (sq) => { for (const x of sq.subtitulos ?? []) W.cambiarEstiloSubtitulos(sq, x.pista, E.id); } }), 220); }}
                    onMouseLeave={() => { window.clearTimeout(tPrevia.current); p.previa?.(null); }}
                    onClick={() => p.hacer?.(subs.length ? 'Estilo de los subtítulos' : 'Crear subtítulos', (sq) => {
                      if (sq.subtitulos?.length) for (const x of sq.subtitulos) W.cambiarEstiloSubtitulos(sq, x.pista, E.id);
                      else if (voz) W.crearSubtitulos(sq, voz.id, E.id);
                    })}>
                    <Muestra E={E} />
                    <span>{usado && Ic.ok(11)} {nombreEstilo(E.id)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* texto: plantillas, formas y los estilos de siempre, con un desplegable (editor/PlantillasTexto.tsx) */}
      {pest === 'texto' && (
        <PanelTexto cabeza={cabeza('Texto', null)} q={filtro.texto} estilos={p.estilos} formato={p.P.secuencias[0].formato} arrastrar={arrastrar}
          ponerPlantilla={(id) => p.ponerPlantilla?.(id)} avisar={p.avisar} nEstilos={estilos.filter((E) => !E.agrupar).length}
          estilosVista={<>
            <span className="nota">Pulsa un estilo para ponerlo en el cabezal o arrástralo abajo.</span>
            {estilos.length === 0 && <span className="nota">Nada se llama así.</span>}
            <div className="estilos">
              {estilos.filter((E) => !E.agrupar).map((E) => (
                <button key={E.id} className="estilo-t" draggable onDragStart={arrastrar({ tipo: 'estilo', id: E.id })} data-tip={E.descripcion ?? nombreEstilo(E.id)}
                  data-prueba={`estilo-${E.id}`} onClick={() => p.ponerTexto(E.id)}>
                  <Muestra E={E} />
                  <span>{nombreEstilo(E.id)}</span>
                </button>
              ))}
            </div>
          </>} />
      )}
    </aside>
  );
}
