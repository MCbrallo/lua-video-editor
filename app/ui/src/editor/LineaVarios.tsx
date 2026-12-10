// Lua · inspector de varios clips. Con dos o más elegidos, lo que tienen en común se cambia de una
// vez en todos: volumen y fundidos del sonido, opacidad y escala de la imagen, efectos y transición. Cuando los
// valores no coinciden, la fila lo dice y el primer cambio los iguala. Va por pestañas, como el de un clip, para que
// quepa sin desplazarse.
import { ColorAutoVarios } from './colorAuto';
import { hay } from '../funciones';
import Fila, { numTexto } from '../ui/Fila';
import Desplegable from '../ui/Desplegable';
import type { Clave, TipoTransicion } from '../motor/tipos';
import type { Clip, Proyecto, SecuenciaP } from '../proyecto/modelo';
import { clip as buscar, conPegadoAntes, ponerReceta, ponerTransicion } from '../proyecto/ops';
import { RECETAS as RECETAS_EF } from '../motor/efectos';
import { GRUPOS_TR, TRANSICIONES } from './Transiciones';
import { PestanasClip, SonoridadClip } from './Inspector';
import type { Secuencia } from '../motor/tipos';
import { tc } from './Visor';
import { ColorVarios } from './ColorPanel';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;
const r1 = (x: number) => Math.round(x * 10) / 10;

/** El valor común de una lista, o null si no coinciden */
const comun = <T,>(xs: T[]) => (xs.length && xs.every((x) => x === xs[0]) ? xs[0] : null);
/** Un valor fijo de unas claves (la primera); con varias claves cuenta como distinto */
const fijo = (k: Clave[] | undefined, def: number) => (!k || !k.length ? def : k.length === 1 ? k[0][1] : NaN);

export function InspectorVarios({ P, cs, hacer, fps, avisar = () => {}, sec, buffers }: { P: Proyecto; cs: Clip[]; hacer: Hacer; fps: number; avisar?: (t: string) => void; sec?: Secuencia; buffers?: () => Map<string, AudioBuffer> | undefined }) {
  const s = P.secuencias[0];
  const tipo = (c: Clip) => s.pistas.find((x) => x.id === c.pista)?.tipo;
  const bloq = (c: Clip) => !!s.pistas.find((x) => x.id === c.pista)?.bloqueada;
  const ids = new Set(cs.map((c) => c.id));
  // el sonido: los clips de audio elegidos y el audio enlazado de los vídeos elegidos
  const audios = [...new Map([...cs, ...cs.map((c) => (c.enlace ? buscar(s, c.enlace) : undefined))]
    .filter((c): c is Clip => !!c && tipo(c) === 'audio' && !bloq(c) && !!c.recurso).map((c) => [c.id, c])).values()];
  const visuales = cs.filter((c) => (tipo(c) === 'video' || tipo(c) === 'imagen') && !bloq(c));
  const peg = conPegadoAntes(s);
  const conTransicion = visuales.filter((c) => tipo(c) === 'video' && peg.has(c.id));
  const ini = Math.min(...cs.map((x) => x.en)), fin = Math.max(...cs.map((x) => x.en + x.dur));
  const clave = [...ids].sort().join(',').slice(0, 60);

  // cambia algo en cada clip de una lista, en un solo paso de deshacer (se unen los cambios mientras se arrastra)
  const enTodos = (etiqueta: string, lista: Clip[], fn: (x: Clip) => void, junta?: string) =>
    hacer(etiqueta, (sq) => { for (const c of lista) { const x = buscar(sq, c.id); if (x) fn(x); } }, junta && `${junta}-${clave}`);

  const pestanas: [string, string, React.ReactNode][] = [];
  // «Varios» va sin unidad: «Varios dB» no se lee bien (cierre)
  const sinVarios = (v: number | null, u: string) => (v === null || Number.isNaN(v) ? undefined : u);
  if (audios.length) {
    const vol = comun(audios.map((c) => fijo(c.volumen, 0))), fi = comun(audios.map((c) => c.fundidos?.[0] ?? 0)), fo = comun(audios.map((c) => c.fundidos?.[1] ?? 0));
    const max = r1(Math.min(5, Math.min(...audios.map((c) => c.dur)) / fps));
    const texto = (v: number | null, f: (x: number) => string) => (v === null || Number.isNaN(v) ? 'Varios' : f(v));
    pestanas.push(['audio', 'Audio', <div className="varios-p" key="a">
      <Fila nombre="Volumen" valor={vol !== null && !Number.isNaN(vol) ? vol : 0} min={-40} max={12} paso={0.5} unidad={sinVarios(vol, 'dB')} prueba="varios-volumen" porDefecto={0}
        texto={texto(vol, (v) => numTexto(v, 0.1))} tip={`En los ${audios.length} sonidos`}
        cambiar={(v) => enTodos('Volumen de varios clips', audios, (x) => {
          // con una curva (bajo la voz) se sube o se baja entera; si no, todos al mismo valor
          if (x.volumen && x.volumen.length > 1) { const base = x.rider?.base ?? Math.max(...x.volumen.map((k) => k[1])); const d = v - base; x.volumen = x.volumen.map(([f, y, q]) => (q ? [f, r1(y + d), q] : [f, r1(y + d)]) as Clave); if (x.rider) x.rider = { ...x.rider, base: v }; }
          else x.volumen = [[0, v]];
        }, 'vol')} />
      <Fila nombre="Entrada" tip="Fundido de entrada en todos" valor={fi !== null ? r1(fi / fps) : 0} min={0} max={max} paso={0.1} unidad={sinVarios(fi, 's')} porDefecto={0} prueba="varios-fi"
        texto={texto(fi, (v) => numTexto(r1(v / fps), 0.1))}
        cambiar={(v) => enTodos('Fundido de entrada de varios clips', audios, (x) => { x.fundidos = [Math.min(x.dur, Math.round(v * fps)), x.fundidos?.[1] ?? 0]; }, 'fi')} />
      <Fila nombre="Salida" tip="Fundido de salida en todos" valor={fo !== null ? r1(fo / fps) : 0} min={0} max={max} paso={0.1} unidad={sinVarios(fo, 's')} porDefecto={0} prueba="varios-fo"
        texto={texto(fo, (v) => numTexto(r1(v / fps), 0.1))}
        cambiar={(v) => enTodos('Fundido de salida de varios clips', audios, (x) => { x.fundidos = [x.fundidos?.[0] ?? 0, Math.min(x.dur, Math.round(v * fps))]; }, 'fo')} />
      <SonoridadClip cs={audios} sec={sec} buffers={buffers} fps={fps} hacer={hacer} avisar={avisar} />
      <p className="nota insp-desc">{audios.length === 1 ? 'Un sonido' : `${audios.length} sonidos`}, contando el audio de los vídeos.</p>
    </div>]);
  }
  if (visuales.length) {
    const op = comun(visuales.map((c) => fijo(c.transform?.opacidad, 1))), es = comun(visuales.map((c) => fijo(c.transform?.escala, 1)));
    const efectos = comun(visuales.map((c) => JSON.stringify(c.efectos ?? [])));
    const receta = efectos === null ? 'varios' : RECETAS_EF.find((r) => JSON.stringify(r.efectos.map(([tipo, intensidad]) => ({ tipo, intensidad }))) === efectos)?.id ?? (efectos === '[]' ? '' : 'mano');
    const ponerTr = (k: 'escala' | 'opacidad', v: number, etiqueta: string) => enTodos(etiqueta, visuales, (x) => { x.transform = { ...(x.transform ?? {}), [k]: [[0, v]] }; }, k);
    pestanas.push(['imagen', 'Imagen', <div className="varios-p" key="i">
      <Fila nombre="Opacidad" valor={op !== null && !Number.isNaN(op) ? Math.round(op * 100) : 100} min={0} max={100} paso={1} unidad={sinVarios(op, '%')} porDefecto={100} prueba="varios-opacidad"
        texto={op === null || Number.isNaN(op) ? 'Varios' : String(Math.round(op * 100))} tip={`En las ${visuales.length} imágenes. Quita las claves que tuvieran`}
        cambiar={(v) => ponerTr('opacidad', v / 100, 'Opacidad de varios clips')} />
      <Fila nombre="Escala" valor={es !== null && !Number.isNaN(es) ? Math.round(es * 100) : 100} min={10} max={400} paso={1} unidad={sinVarios(es, '%')} porDefecto={100} prueba="varios-escala" libre
        texto={es === null || Number.isNaN(es) ? 'Varios' : String(Math.round(es * 100))} tip="Quita las claves que tuvieran"
        cambiar={(v) => ponerTr('escala', v / 100, 'Escala de varios clips')} />
      <Fila nombre="Efectos" tip="Un look en todos. Sustituye los efectos que tuvieran">
        <Desplegable className="campo peq" aria-label="Look para todos" data-prueba="varios-receta" value={receta}
          onChange={(e) => { const r = RECETAS_EF.find((x) => x.id === e.target.value); const vs = visuales.map((c) => c.id);
            hacer(r ? `Look ${r.nombre} en varios clips` : 'Sin efectos en varios clips', (sq) => { if (r) ponerReceta(sq, vs, r.efectos); else for (const id of vs) { const y = buscar(sq, id); if (y) delete y.efectos; } }); }}>
          <option value="">Ninguno</option>
          {receta === 'varios' && <option value="varios" disabled>Varios</option>}
          {receta === 'mano' && <option value="mano" disabled>A mano</option>}
          {RECETAS_EF.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
        </Desplegable>
      </Fila>
    </div>]);
  }
  // el color de todos a la vez: preajuste, color copiado, LUT o capa de ajuste encima (color)
  if (visuales.length) pestanas.push(['color', 'Color', <ColorVarios key="c" cs={visuales} hacer={hacer} avisar={avisar} auto={hay('igualar_color') && <ColorAutoVarios cs={visuales} P={P} fps={fps} hacer={hacer} avisar={avisar} />} />]);
  if (conTransicion.length) {
    const t = comun(conTransicion.map((c) => c.transicion?.tipo ?? '')), d = comun(conTransicion.map((c) => c.transicion?.dur ?? Math.round(0.5 * fps)));
    const dur = d ?? Math.round(0.5 * fps);
    const poner = (tipo: TipoTransicion | null, dd: number, junta?: string) =>
      hacer(tipo ? 'Transición en varios cortes' : 'Quitar transiciones', (sq) => { for (const c of conTransicion) ponerTransicion(sq, c.id, tipo, dd); }, junta && `${junta}-${clave}`);
    pestanas.push(['transicion', 'Transición', <div className="varios-p" key="t">
      <Fila nombre="Tipo" tip={`En la entrada de ${conTransicion.length === 1 ? 'un clip' : `${conTransicion.length} clips`}, con el que tienen pegado delante`}>
        <Desplegable className="campo peq" aria-label="Transición para todos" data-prueba="varios-transicion" value={t ?? 'varios'} onChange={(e) => poner((e.target.value || null) as TipoTransicion | null, dur)}>
          <option value="">Corte seco</option>
          {t === null && <option value="varios" disabled>Varias</option>}
          {GRUPOS_TR.map(([g, n]) => <optgroup key={g} label={n}>{TRANSICIONES.filter((x) => x.grupo === g).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</optgroup>)}
        </Desplegable>
      </Fila>
      {t !== '' && <Fila nombre="Duración" valor={r1(dur / fps)} min={0.1} max={3} paso={0.1} unidad="s" porDefecto={0.5} prueba="varios-tr-dur" texto={d === null ? 'Varias' : undefined}
        cambiar={(v) => { const tt = t || conTransicion.find((c) => c.transicion)?.transicion?.tipo; if (tt) poner(tt as TipoTransicion, Math.round(v * fps), 'trd'); }} />}
    </div>]);
  }
  pestanas.push(['seleccion', 'Selección', <div className="varios-p" key="s">
    <div className="dato"><span>Desde</span><span className="num">{tc(ini, fps)}</span></div>
    <div className="dato"><span>Hasta</span><span className="num">{tc(fin, fps)}</span></div>
    <div className="dato"><span>Abarca</span><span className="num">{tc(fin - ini, fps)}</span></div>
    <p className="nota insp-desc">Arrástralos juntos en la línea de tiempo, con Alt para copiarlos. Supr los borra y Ctrl+D los duplica.</p>
  </div>]);
  return <PestanasClip clave="varios" pestanas={pestanas} />;
}
