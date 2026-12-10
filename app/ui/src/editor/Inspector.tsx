// Lua · inspector (panel derecho). Pestañas de texto, la cabecera del clip en una fila y secciones
// plegables con una propiedad por fila de 26 (nombre, deslizador y valor), como DaVinci. Cada cambio es una
// transacción; los deslizadores y el texto se unen en un solo paso de deshacer mientras se tocan. Sin clip elegido,
// el resumen del proyecto.
import { importarRutas } from './importarGlobal';
import { ColorAuto } from './colorAuto';
import { hay } from '../funciones';
import { OpcionesLetras, nombreLetra } from './letras';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Seccion from '../ui/Seccion';
import Fila, { numTexto } from '../ui/Fila';
import { lufsDeTramo } from '../motor/sonoridad_aparte';
import type { AjustesRotulo, EstiloRotulo } from '../motor/tipos';
import { nombreFuente } from '../motor/texto';
import { ZONAS, abrirZona } from './ManejadoresZona';
import { ENTRADAS, entradaDe, type EntradaColor } from '../motor/color';
import { colorPista, segundosDesde, type Clip, type MusicaA, type Proyecto, type RecursoP, type SecuenciaP } from '../proyecto/modelo';
import { api } from '../api';
import { ajustarBajoLaVoz, huellaVoz } from './ajustarVoz';
import { RIDER_CHARLA } from '../proyecto/rider';
import type { Clave, Ecualizador, Secuencia, TipoTransicion, ValoresParam } from '../motor/tipos';
import { acabarConFinal, alargarMusica, alternarClave, anteriorPegado, cambiarVelocidad, claveEn, duracionPrincipal, encajeImagen, fundidoCruzado, moverEfecto, ponerEfecto, ponerReceta, ponerTransicion, ponerValor, quitarEfecto, siguientePegado, clip as buscar } from '../proyecto/ops';
import { valor } from '../motor/curvas';
import { GRUPOS_TR, TODAS_TR } from './Transiciones';
import { FilasParams, Rombo, SelectorGrupo, gruposDe, intensidadVista, type Contexto as CtxParams } from './EfectosParams';
import { paramsTransicion } from '../motor/efectosTransiciones';
import { useCorteSuave } from './efectosCorteSuave';
import { ponerParam, type Param as ParamEf } from '../motor/efectosParams';
import { EFECTO, EFECTOS_VISIBLES as EFECTOS, GRUPOS_EF, RECETAS as RECETAS_EF } from '../motor/efectos';
import { ANIM_DURANTE, ANIM_ENTRADA, ANIM_SALIDA } from '../motor/animaciones';
import { aLaVista, useOcultos } from '../ui/galeria';
import { tc } from './Visor';
import { duracionF, fpsTexto } from '../ui/formatoTiempo';
import { formatoDe } from './Editor';
import { AjustesSecuencia } from './Secuencias';
import { Ic } from './iconos';
import { Transcripcion } from './Transcripcion';
import { ConectarIA } from './ConectarIA';   // La pestaña IA enseña a conectar una IA de fuera
import { nombreEstilo } from '../proyecto/estilos';
import Desplegable from '../ui/Desplegable';
import { MOVIMIENTOS_3D, type Movimiento3D } from '../motor/foto3d';
import { InspectorVarios } from './LineaVarios';
import { LentaSuave, ModelosPestana } from './Modelos';
import { ColorPestana, paginasColor, type Seccion as SeccionColor, tocado as tocadoColor } from './ColorPanel';
import { pestanasCapa } from './InspectorCapa';
import Menu from '../ui/Menu';
import { textoError } from '../ui/explicar';
import { AnimTextoSec, FormaSec, GuardarPlantilla, LetraSec, LineasSec, SeguirSec } from './TextoInspector';
import ColorDesplegable from '../ui/ColorDesplegable';
import { nombreForma } from '../motor/formas';
import { EncajarMusicaSec, VocesSec } from './voces_inspector';
import { FUENTES_EXTRA } from '../proyecto/estilos';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;
const r1 = (x: number) => Math.round(x * 10) / 10;
const dbTexto = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(1).replace('.', ',')} dB`;

// lo que está plegado se recuerda mientras la app está abierta (no entre sesiones, para que la prueba con clics
// encuentre siempre los campos)
const plegadas = new Set<string>(['datos', 'recorte', 'transicion', 'datos-p']);
/** La última sección que abrió el usuario. Si al abrirla no cabe todo, se pliegan otras, nunca esta (ver Inspector) */
let ultimaAbierta = { id: '', t: 0 };
/** Mientras el inspector pliega solo para caber, lo plegado no se recuerda: en el siguiente clip vuelve como estaba */
let plegandoSolo = false;

function Sec({ id, titulo, children, restablecer, resumen }: { id: string; titulo: string; children: React.ReactNode; restablecer?: () => void; resumen?: React.ReactNode }) {
  const [abierta, setAbierta] = useState(!plegadas.has(id));
  return (
    <Seccion titulo={titulo} abierta={abierta} prueba={`sec-${id}`} resumen={abierta ? undefined : resumen}
      onCambiar={(a) => { setAbierta(a); if (a) { plegadas.delete(id); ultimaAbierta = { id, t: performance.now() }; } else if (!plegandoSolo) plegadas.add(id); }}
      extra={restablecer && <button className="btn mini" aria-label={`Restablecer ${titulo.toLowerCase()}`} data-tip={`Restablecer ${titulo.toLowerCase()}`} onClick={restablecer}>{Ic.restaurar(13)}</button>}>
      {children}
    </Seccion>
  );
}

function Dato({ n, v, tip }: { n: string; v: React.ReactNode; tip?: string }) {
  return <div className="dato"><span>{n}</span><span className="num" data-tip={tip}>{v}</span></div>;
}

function Audio({ c, fps, hacer, titulo = 'Audio' }: { c: Clip; fps: number; hacer: Hacer; titulo?: string }) {
  // con claves (Ajustar bajo la voz), el volumen es el de la base y moverlo sube o baja toda la curva
  const conClaves = (c.volumen?.length ?? 0) > 1;
  const vol = conClaves ? (c.rider?.base ?? Math.max(...c.volumen!.map((k) => k[1]))) : c.volumen?.[0]?.[1] ?? 0, [fi, fo] = c.fundidos ?? [0, 0];
  const max = r1(Math.min(5, c.dur / fps));
  const cambiado = vol !== 0 || fi > 0 || fo > 0 || !!c.canales || !!c.tono;
  return (
    <Sec id={titulo === 'Audio' ? 'audio' : 'su-audio'} titulo={titulo} restablecer={cambiado ? () => hacer('Restablecer el audio', (s) => { const x = buscar(s, c.id); if (x) { delete x.volumen; delete x.fundidos; delete x.canales; delete x.tono; } }) : undefined}>
      <Fila nombre="Volumen" valor={vol} min={-40} max={12} paso={0.5} texto={numTexto(vol, 0.1)} unidad="dB" prueba="volumen" porDefecto={0}
        cambiar={(v) => hacer('Volumen', (s) => {
          const x = buscar(s, c.id); if (!x) return;
          if (x.volumen && x.volumen.length > 1) {
            const d = v - vol; x.volumen = x.volumen.map(([f, y, k]) => (k ? [f, r1(y + d), k] : [f, r1(y + d)]) as Clave);
            if (x.rider) x.rider = { ...x.rider, base: v };
          } else x.volumen = [[x.volumen?.[0]?.[0] ?? 0, v]];     // una clave puesta a mano se queda donde está
        }, `vol-${c.id}`)} />
      <Fila nombre="Fundido entrada" tip="Fundido de entrada: el sonido sube desde silencio" valor={r1(fi / fps)} min={0} max={max} paso={0.1} texto={numTexto(r1(fi / fps), 0.1)} unidad="s" prueba="fundido-entrada" porDefecto={0}
        cambiar={(v) => hacer('Fundido de entrada', (s) => { const x = buscar(s, c.id); if (x) x.fundidos = [Math.round(v * fps), x.fundidos?.[1] ?? 0]; }, `fi-${c.id}`)} />
      <Fila nombre="Fundido salida" tip="Fundido de salida: el sonido baja hasta silencio" valor={r1(fo / fps)} min={0} max={max} paso={0.1} texto={numTexto(r1(fo / fps), 0.1)} unidad="s" prueba="fundido-salida" porDefecto={0}
        cambiar={(v) => hacer('Fundido de salida', (s) => { const x = buscar(s, c.id); if (x) x.fundidos = [x.fundidos?.[0] ?? 0, Math.round(v * fps)]; }, `fo-${c.id}`)} />
      {/* Qué canal suena y el tono de sala */}
      <Fila nombre="Canales" tip={CANALES.find((x) => x[0] === (c.canales ?? 'ambos'))![2]}>
        <Desplegable className="campo peq" aria-label="Qué canal suena" data-prueba="canales" value={c.canales ?? 'ambos'}
          onChange={(e) => { const v = e.target.value as NonNullable<Clip['canales']>; hacer('Canales del audio', (s) => { const x = buscar(s, c.id); if (!x) return; if (v === 'ambos') delete x.canales; else x.canales = v; }); }}>
          {CANALES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
        </Desplegable>
      </Fila>
      <Fila nombre="Tono de sala" tip=" rellena los huecos y los cortes de este audio con su propio ruido de fondo, en vez de silencio. Así no se nota cada corte">
        <input type="checkbox" className="interruptor" aria-label="Tono de sala" checked={!!c.tono} data-prueba="tono-sala"
          onChange={(e) => { const v = e.target.checked; hacer(v ? 'Poner tono de sala' : 'Quitar tono de sala', (s) => { const x = buscar(s, c.id); if (!x) return; if (v) x.tono = true; else delete x.tono; }); }} />
      </Fila>
    </Sec>
  );
}

/** Qué canal suena. Un micrófono inalámbrico doble graba una persona en cada lado */
const CANALES: [NonNullable<Clip['canales']>, string, string][] = [
  ['ambos', 'Los dos', 'Los dos canales tal como se grabaron'],
  ['izq', 'Solo izquierdo', 'Solo suena el canal izquierdo, en su lado'],
  ['der', 'Solo derecho', 'Solo suena el canal derecho, en su lado'],
  ['izq2', 'Izquierdo a los dos', 'El canal izquierdo se oye por los dos lados. Para quien grabó en el izquierdo con un inalámbrico doble'],
  ['der2', 'Derecho a los dos', 'El canal derecho se oye por los dos lados. Para quien grabó en el derecho con un inalámbrico doble'],
];

/** Recetas del ecualizador. La voz del móvil suele traer retumbe y le falta presencia. La música deja sitio a la voz
 *  si baja un poco donde está la inteligibilidad (2 a 3 kHz) */
const RECETAS: { id: string; n: string; tip: string; eq: Ecualizador | null; para: 'voz' | 'musica' | 'todo' }[] = [
  { id: 'plano', n: 'Plano', tip: 'Sin ecualizar', eq: null, para: 'todo' },
  { id: 'voz', n: 'Voz clara', tip: 'Quita el retumbe y da presencia a la voz', eq: { paso_alto: 90, graves: -2, medios: 2, agudos: 3 }, para: 'voz' },
  { id: 'calida', n: 'Voz cálida', tip: 'Más cuerpo, sin chicharra', eq: { paso_alto: 70, graves: 2, medios: 0, agudos: -2 }, para: 'voz' },
  { id: 'hueco', n: 'Hueco para la voz', tip: 'La música baja donde se entiende la voz', eq: { graves: 0, medios: -5, agudos: -1 }, para: 'musica' },
  { id: 'lejos', n: 'De fondo', tip: 'Suena más lejos, menos graves y agudos', eq: { paso_alto: 120, graves: -4, medios: -2, agudos: -5 }, para: 'musica' },
];
const igualEq = (a?: Ecualizador | null, b?: Ecualizador | null) => (!a && !b) || (!!a && !!b && a.graves === b.graves && a.medios === b.medios && a.agudos === b.agudos && (a.paso_alto ?? 0) === (b.paso_alto ?? 0));

function Ecualiza({ c, papel, hacer }: { c: Clip; papel?: string; hacer: Hacer }) {
  const e = c.eq ?? { graves: 0, medios: 0, agudos: 0 };
  const recetas = RECETAS.filter((r) => r.para === 'todo' || (papel === 'voz' ? r.para === 'voz' : r.para === 'musica'));
  const poner = (x: Ecualizador | null, etiqueta: string, junta?: string) => hacer(etiqueta, (s) => {
    const y = buscar(s, c.id); if (!y) return;
    if (!x || (!x.graves && !x.medios && !x.agudos && !x.paso_alto)) delete y.eq; else y.eq = x;
  }, junta);
  const banda = (k: 'graves' | 'medios' | 'agudos', n: string, hz: string) => (
    <Fila nombre={n} tip={hz} valor={e[k]} min={-12} max={12} paso={0.5} texto={numTexto(e[k], 0.1)} unidad="dB" prueba={`eq-${k}`} porDefecto={0}
      cambiar={(v) => poner({ ...e, [k]: v }, `Ecualizador, ${n.toLowerCase()}`, `eq-${k}-${c.id}`)} />
  );
  return (
    <Sec id="eq" titulo="Ecualizador" restablecer={c.eq ? () => poner(null, 'Ecualizador plano') : undefined}>
      <Fila nombre="Preajuste" tip={recetas.find((r) => igualEq(c.eq, r.eq))?.tip ?? 'Ajustado a mano'}>
        <Desplegable className="campo peq" aria-label="Preajuste del ecualizador" data-prueba="eq-receta" value={recetas.find((r) => igualEq(c.eq, r.eq))?.id ?? 'mano'}
          onChange={(ev) => { const r = recetas.find((x) => x.id === ev.target.value); if (r) poner(r.eq, `Ecualizador, ${r.n.toLowerCase()}`); }}>
          {recetas.map((r) => <option key={r.id} value={r.id}>{r.n}</option>)}
          {!recetas.some((r) => igualEq(c.eq, r.eq)) && <option value="mano">A mano</option>}
        </Desplegable>
      </Fila>
      {banda('graves', 'Graves', 'Por debajo de 150 Hz')}
      {banda('medios', 'Medios', 'Alrededor de 2,5 kHz, donde se entiende la voz')}
      {banda('agudos', 'Agudos', 'Por encima de 7 kHz')}
      <Fila nombre="Quitar graves" tip="Corta lo que hay por debajo de 90 Hz (golpes en la mesa, viento, aire acondicionado)">
        <input type="checkbox" className="interruptor" aria-label="Quitar el retumbe" checked={!!e.paso_alto} data-prueba="eq-paso-alto"
          onChange={(ev) => poner({ ...e, paso_alto: ev.target.checked ? 90 : undefined }, ev.target.checked ? 'Quitar retumbe' : 'Dejar el retumbe')} />
      </Fila>
    </Sec>
  );
}

/** Iguala la sonoridad de todos los clips de voz, para cuando se juntan tomas grabadas a distinto nivel. Mide cada
 *  clip (lo que suena de él, con su velocidad y su mejora de voz) y le pone el volumen que lo deja a la sonoridad mediana
 *  de todos. El máster lleva después el conjunto a −14 */
function IgualarVoz({ P, sec, buffers: dameBuffers, fps, hacer, avisar }: { P: Proyecto; sec?: Secuencia; buffers?: () => Map<string, AudioBuffer> | undefined; fps: number; hacer: Hacer; avisar: (t: string) => void }) {
  if (!sec || !dameBuffers) return null;
  const s = P.secuencias[0];
  const deVoz = s.clips.filter((c) => s.pistas.find((p) => p.id === c.pista)?.papel === 'voz' && (c.volumen?.length ?? 0) <= 1);
  if (deVoz.length < 2) return null;
  const igualar = async () => {
    const buffers = dameBuffers(); if (!buffers) { avisar('Todavía se está cargando el audio'); return; }
    const vols = new Map<string, number>(); let sin = 0;
    for (const c of deVoz) {
      const a = sec.audio.find((x) => x.id === c.id), b = a && buffers.get(a.recurso);
      if (!a || !b) { sin++; continue; }
      const l = await lufsDeTramo(b, a.desde, a.dur / fps * (a.vel ?? 1));
      // la sonoridad que tiene ahora, con su volumen
      if (l !== null && isFinite(l)) vols.set(c.id, l + (c.volumen?.[0]?.[1] ?? 0));
    }
    if (!vols.size) { avisar('Todavía se está cargando el audio'); return; }
    // todos a la mediana: correcciones pequeñas alrededor de 0. El nivel final lo pone el máster
    const ls = [...vols.values()].sort((a, b) => a - b), med = ls[Math.floor(ls.length / 2)];
    for (const [id, l] of vols) { const c = deVoz.find((x) => x.id === id)!; vols.set(id, Math.max(-20, Math.min(12, Math.round((med - l + (c.volumen?.[0]?.[1] ?? 0)) * 2) / 2))); }
    hacer('Igualar la voz', (sq) => { for (const [id, v] of vols) { const x = buscar(sq, id); if (x) x.volumen = [[0, v]]; } });
    const vs = [...vols.values()];
    avisar(`${vols.size} clips de voz igualados (de ${numTexto(Math.min(...vs), 0.5)} a ${numTexto(Math.max(...vs), 0.5)} dB)${sin ? `. ${sin} sin cargar todavía` : ''}`);
  };
  return (
    <button className="btn bajo claro ancho insp-igualar" data-prueba="igualar-voz" onClick={igualar}
      data-tip="Para tomas grabadas a distinto nivel. Deja todos los clips de voz igual de fuertes">{Ic.sonidos(13)} Igualar la voz de todos los clips</button>
  );
}

/** La sonoridad de lo que suena de un clip (su tramo, con su velocidad y su mejora de voz), sin su volumen. null sin audio
 *  cargado o si dura menos de medio segundo */
export async function sonoridadClip(c: Clip, sec: Secuencia, buffers: Map<string, AudioBuffer>, fps: number): Promise<number | null> {
  const a = sec.audio.find((x) => x.id === c.id), b = a && buffers.get(a.recurso);
  if (!a || !b) return null;
  const l = await lufsDeTramo(b, a.desde, a.dur / fps * (a.vel ?? 1));
  return l !== null && isFinite(l) ? l : null;
}

const coma = (x: number, d = 1) => x.toFixed(d).replace('.', ',').replace('-', '−');
const OBJETIVOS = [-12, -14, -16, -18, -20, -23, -26, -30];
/** Lleva uno o varios clips a una sonoridad elegida. La voz suele ir a −16 y la música
 *  debajo, a −26. El máster mueve después todo junto a −14, así que lo que se elige aquí es el reparto entre clips. Si
 *  el volumen tiene claves, se corren todas lo mismo */
export function SonoridadClip({ cs, sec, buffers: dameBuffers, fps, hacer, avisar, papel }: { cs: Clip[]; sec?: Secuencia; buffers?: () => Map<string, AudioBuffer> | undefined; fps: number; hacer: Hacer; avisar: (t: string) => void; papel?: string }) {
  const [obj, setObj] = useState(papel === 'musica' ? -26 : papel === 'efectos' ? -22 : -16);
  const [ahora, setAhora] = useState<number | null>(null);
  const uno = cs.length === 1 ? cs[0] : null;
  const firma = uno ? `${uno.id}|${uno.desde?.[0]}|${uno.dur}|${JSON.stringify(uno.volumen ?? null)}` : '';
  useEffect(() => {
    setAhora(null);
    if (!uno || !sec || !dameBuffers) return;
    let vivo = true;
    const t = window.setTimeout(async () => { const B = dameBuffers(); const l = B ? await sonoridadClip(uno, sec, B, fps) : null; if (vivo) setAhora(l === null ? null : l + (uno.volumen?.[0]?.[1] ?? 0)); }, 250);
    return () => { vivo = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firma, sec, fps]);
  if (!sec || !dameBuffers || !cs.length) return null;
  const llevar = async () => {
    const B = dameBuffers(); if (!B) { avisar('Todavía se está cargando el audio'); return; }
    const vols = new Map<string, number>(); let sin = 0;
    for (const c of cs) {
      const l = await sonoridadClip(c, sec, B, fps);
      if (l === null) { sin++; continue; }
      vols.set(c.id, Math.max(-40, Math.min(12, Math.round((obj - l) * 10) / 10)));
    }
    if (!vols.size) { avisar(sin ? 'Todavía se está cargando el audio, o los clips son de menos de medio segundo' : 'No hay nada que medir'); return; }
    hacer(`Sonoridad a ${coma(obj, 0)} LUFS`, (sq) => {
      for (const [id, v] of vols) {
        const x = buscar(sq, id); if (!x) continue;
        const d = v - (x.volumen?.[0]?.[1] ?? 0);
        x.volumen = x.volumen?.length ? x.volumen.map(([k, y]) => [k, Math.max(-60, Math.min(12, y + d))] as [number, number]) : [[0, v]];
      }
    });
    const vs = [...vols.values()];
    avisar(`${vols.size === 1 ? 'El clip suena' : `${vols.size} clips suenan`} a ${coma(obj, 0)} LUFS (${vols.size === 1 ? `volumen ${numTexto(vs[0], 0.5)} dB` : `volumen de ${numTexto(Math.min(...vs), 0.5)} a ${numTexto(Math.max(...vs), 0.5)} dB`})${sin ? `. ${sin} sin medir` : ''}`);
  };
  return (
    <div className="insp-sonoridad" data-prueba="sonoridad-clip">
      <Fila nombre="Sonoridad">
        <span className="insp-son-medida" data-prueba="sonoridad-medida" data-tip="Lo fuerte que suena con su volumen, en LUFS, la medida de las redes">{uno ? (ahora === null ? 'Midiendo' : `${coma(ahora, 1)} LUFS`) : `${cs.length} clips`}</span>
      </Fila>
      <Fila nombre="Llevar a">
        <div className="insp-son-fila">
          <Desplegable className="campo peq" aria-label="Sonoridad objetivo" data-tip="−16 LUFS para voz, −14 para redes, −26 para música de fondo" data-prueba="sonoridad-objetivo" value={String(obj)} onChange={(e) => setObj(Number(e.target.value))}>
            {OBJETIVOS.map((o) => <option key={o} value={o}>{coma(o, 0)} LUFS</option>)}
          </Desplegable>
          <button className="btn bajo claro" data-prueba="sonoridad-llevar" onClick={llevar} data-tip={cs.length > 1 ? 'Cada clip a esa sonoridad, uno a uno' : 'Le pone el volumen que lo deja a esa sonoridad'}>Igualar</button>
        </div>
      </Fila>
    </div>
  );
}

interface ModoVL { id: string; nombre: string; resumen?: string; cuando?: string; aviso?: string; ia?: string }
interface TrabajoVL { id: string; rid: string; modo: string; estado: 'cola' | 'mejorando' | 'hecho' | 'error'; pct: number; texto: string; error: string | null }
let modosVL: Promise<{ disponible: boolean; modos: ModoVL[] }> | null = null;

/** La voz pasa por el motor de mejora (servidor/mejora_voz.py). Cada modo se calcula una vez para el medio entero y después
 *  cambiar entre ellos (o volver al original) es instantáneo, para comparar de oído */
function MejoraVozSec({ rid, P, hacer, avisar }: { rid: string; P: Proyecto; hacer: Hacer; avisar: (t: string) => void }) {
  const [modos, setModos] = useState<ModoVL[] | null>(null);
  const [hechos, setHechos] = useState<string[]>([]);
  const [trabajo, setTrabajo] = useState<TrabajoVL | null>(null);
  const actual = P.recursos[rid]?.mejoraVoz ?? null;
  useEffect(() => {
    let vivo = true;
    modosVL ??= api('/api/mejora_voz');
    modosVL.then((r) => { if (vivo) setModos(r.disponible ? r.modos : []); }).catch(() => { if (vivo) setModos([]); });
    api<{ hechos: string[] }>(`/api/mejora_voz?rid=${rid}`).then((r) => { if (vivo) setHechos(r.hechos ?? []); }).catch(() => {});
    return () => { vivo = false; };
  }, [rid]);
  const alAcabar = useRef<(x: TrabajoVL) => void>(() => {});
  alAcabar.current = (x) => {
    if (x.estado === 'hecho') { setHechos((h) => [...new Set([...h, x.modo])]); usar(x.modo); }
    if (x.estado === 'error') avisar(textoError(new Error(x.error ?? ''), 'mejorar la voz'));
  };
  const vivoId = trabajo && (trabajo.estado === 'cola' || trabajo.estado === 'mejorando') ? trabajo.id : null;
  useEffect(() => {
    if (!vivoId) return;
    const id = window.setInterval(async () => {
      const L = await api<{ trabajos: TrabajoVL[] }>('/api/mejora_voz/trabajos');
      const x = L.trabajos.find((t) => t.id === vivoId); if (!x) return;
      setTrabajo(x);
      if (x.estado === 'hecho' || x.estado === 'error') alAcabar.current(x);
    }, 800);
    return () => clearInterval(id);
  }, [vivoId]);
  const usar = (m: string | null) => hacer(m ? `Voz mejorada, ${m}` : 'Voz original', (_, PP) => { const r = PP.recursos[rid]; if (!r) return; if (m) r.mejoraVoz = m; else delete r.mejoraVoz; });
  const elegir = async (m: string) => {
    if (hechos.includes(m)) { usar(m); return; }
    try { const T = await api<TrabajoVL>('/api/mejora_voz/mejorar', { rid, modo: m }); setTrabajo(T); if (T.estado === 'hecho') alAcabar.current(T); }
    catch (e: any) { avisar(textoError(e, 'mejorar la voz')); }
  };
  if (!modos) return null;
  if (!modos.length) return <p className="nota insp-nota">Para mejorar la voz hace falta el motor de mejora instalado en este ordenador.</p>;
  const ocupado = trabajo && (trabajo.estado === 'cola' || trabajo.estado === 'mejorando');
  return (
    <Sec id="mejora-voz" titulo="Mejorar la voz">
      <Fila nombre="Modo" tip="Cada modo se calcula una vez. Después se cambia al momento para comparar de oído">
        <Desplegable className="campo peq" aria-label="Modo de mejora de voz" data-prueba="vl-modo" value={actual ?? ''} disabled={!!ocupado}
          onChange={(ev) => { const m = ev.target.value; if (!m) usar(null); else void elegir(m); }}>
          <option value="">Original</option>
          {modos.map((m) => <option key={m.id} value={m.id}>{m.nombre}{hechos.includes(m.id) ? '' : ' (calcular)'}</option>)}
        </Desplegable>
      </Fila>
      {ocupado && (
        <div className="vl-prog" data-prueba="vl-progreso">
          <div className="vl-barra"><span style={{ width: `${trabajo!.pct}%` }} /></div>
          <span className="nota">{trabajo!.texto}</span>
        </div>
      )}
      {!ocupado && <p className="nota insp-desc">{actual ? [modos.find((m) => m.id === actual)?.resumen, modos.find((m) => m.id === actual)?.aviso].filter(Boolean).join(' ')
        : 'Quita ruido y eco de la voz. El original no se toca y se vuelve a él cuando quieras.'}</p>}
    </Sec>
  );
}

/** Foto en 3D: la cámara se mueve dentro de la foto. La primera vez se mide su geometría en este ordenador (unos
 *  segundos; la primera de todas baja el modelo, 1,3 GB) y queda guardada para todos los clips de esa foto */
interface TrabajoF3 { id: string; huella: string; estado: 'cola' | 'midiendo' | 'hecho' | 'error'; pct: number; texto: string; info: { sujeto: number } | null; error: string | null }
function Foto3DSec({ c, rid, r, hacer, avisar }: { c: Clip; rid: string; r: RecursoP; hacer: Hacer; avisar: (t: string) => void }) {
  const [disp, setDisp] = useState<boolean | null>(null);
  const [T, setT] = useState<TrabajoF3 | null>(null);
  useEffect(() => { api<{ disponible: boolean }>('/api/foto3d').then((x) => setDisp(x.disponible)).catch(() => setDisp(false)); }, []);
  const vivo = T && (T.estado === 'cola' || T.estado === 'midiendo');
  const activar = (huella: string, sujeto: number) => hacer('Foto en 3D', (sq, PP) => {
    const R = PP.recursos[rid]; if (R) R.foto3d = { huella, sujeto, v: Date.now() };
    const x = buscar(sq, c.id); if (x && !x.foto3d) x.foto3d = { mov: 'acercar', cantidad: 0.5, foco: 'sujeto', desenfoque: 0, suave: 0.6 };
  });
  useEffect(() => {
    if (!vivo || !T) return;
    const k = window.setInterval(async () => {
      try {
        const L = await api<{ trabajos: TrabajoF3[] }>('/api/foto3d/trabajos');
        const x = L.trabajos.find((y) => y.id === T.id); if (!x) return;
        setT(x);
        if (x.estado === 'hecho' && x.info) activar(x.huella, x.info.sujeto);
        if (x.estado === 'error') avisar(textoError(new Error(x.error ?? ''), 'medir la foto'));
      } catch { /* el siguiente */ }
    }, 800);
    return () => clearInterval(k);
  }, [vivo, T?.id]);
  const empezar = async () => {
    if (r.foto3d) { activar(r.foto3d.huella, r.foto3d.sujeto); return; }
    try { const x = await api<TrabajoF3>('/api/foto3d/preparar', { ruta: r.ruta }); setT(x); if (x.estado === 'hecho' && x.info) activar(x.huella, x.info.sujeto); }
    catch (e: any) { avisar(textoError(e, 'medir la foto')); }
  };
  const f3 = c.foto3d;
  const poner = (etq: string, fn: (x: NonNullable<Clip['foto3d']>) => void, junta?: string) =>
    hacer(etq, (sq) => { const x = buscar(sq, c.id); if (x?.foto3d) fn(x.foto3d); }, junta);
  if (disp === null) return null;
  if (!disp && !(f3 && r.foto3d)) return <Sec id="foto3d" titulo="Foto en 3D"><p className="nota insp-nota">Esta versión de Lua no mide fotos nuevas en 3D.</p></Sec>;
  if (!f3 || !r.foto3d) return (
    <Sec id="foto3d" titulo="Foto en 3D">
      <p className="nota insp-desc">La cámara se mueve dentro de la foto: lo cercano pasa más deprisa que el fondo y lo que había detrás se rellena. Se mide la foto una vez, en este ordenador.</p>
      {vivo ? (
        <div className="vl-prog" data-prueba="f3-progreso"><div className="vl-barra"><span style={{ width: `${T!.pct}%` }} /></div><span className="nota">{T!.texto}</span></div>
      ) : (
        <div className="insp-acciones"><button className="btn bajo claro" data-prueba="f3-activar" onClick={() => void empezar()}>{Ic.escala(14)} Ver en 3D</button></div>
      )}
    </Sec>
  );
  return (
    <Sec id="foto3d" titulo="Foto en 3D" restablecer={() => hacer('Foto plana', (sq) => { const x = buscar(sq, c.id); if (x) delete x.foto3d; })}>
      <Fila nombre="Movimiento" tip={MOVIMIENTOS_3D.find((m) => m[0] === f3.mov)?.[2]}>
        <Desplegable className="campo peq" aria-label="Movimiento de la cámara" data-prueba="f3-mov" value={f3.mov}
          onChange={(e) => poner('Movimiento de la cámara', (x) => { x.mov = e.target.value as Movimiento3D; })}>
          {MOVIMIENTOS_3D.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
        </Desplegable>
      </Fila>
      <Fila nombre="Cantidad" tip="Cuánto se mueve la cámara. Mucho deja ver más de lo que la foto no tenía" valor={Math.round(f3.cantidad * 100)} min={0} max={100} paso={1} unidad="%" prueba="f3-cantidad" porDefecto={50}
        cambiar={(v) => poner('Cantidad de movimiento', (x) => { x.cantidad = v / 100; }, `f3c-${c.id}`)} />
      <Fila nombre="Suavidad" tip="0, el movimiento es constante. 100, arranca y para suave" valor={Math.round((f3.suave ?? 0.6) * 100)} min={0} max={100} paso={1} unidad="%" prueba="f3-suave" porDefecto={60}
        cambiar={(v) => poner('Suavidad del movimiento', (x) => { x.suave = v / 100; }, `f3s-${c.id}`)} />
      <Fila nombre="Foco" tip="Dónde está la parte nítida. Cambio de foco pasa de lo cercano a lo lejano">
        <Desplegable className="campo peq" aria-label="Foco" data-prueba="f3-foco" value={f3.foco}
          onChange={(e) => poner('Foco', (x) => { x.foco = e.target.value as NonNullable<Clip['foto3d']>['foco']; })}>
          <option value="sujeto">En el sujeto</option><option value="cerca">Cerca</option><option value="lejos">Lejos</option><option value="cambio">Cambio de foco</option>
        </Desplegable>
      </Fila>
      <Fila nombre="Desenfoque" tip="Cuánto se desenfoca lo que no está a foco, como con un objetivo abierto" valor={Math.round(f3.desenfoque * 100)} min={0} max={100} paso={1} unidad="%" prueba="f3-desenfoque" porDefecto={0}
        cambiar={(v) => poner('Desenfoque', (x) => { x.desenfoque = v / 100; }, `f3d-${c.id}`)} />
    </Sec>
  );
}

/** Pestañas del inspector de un clip. Recuerda la última de cada tipo de clip, así al ir de un clip a otro parecido
 *  se queda donde estaba */
const ultimaPest = new Map<string, string>();
/** Pestaña (y sección) que pide el editor al poner algo desde la biblioteca: un efecto abre Efectos, una transición abre
 *  la de entrada (HOJA 0.10). Se usa en el siguiente pintado del inspector */
let pedida: string | null = null;
export function pedirPestana(id: string, seccion?: string) {
  pedida = id;
  if (seccion) { plegadas.delete(seccion); ultimaAbierta = { id: seccion, t: performance.now() }; }
}
/** Una pestaña del inspector: id, nombre, contenido y, en los clips de vídeo e imagen, su grupo */
export type Pest = [string, string, React.ReactNode, Grupo?];
type Grupo = 'imagen' | 'color' | 'audio' | 'tiempo';
const GRUPOS: [Grupo, string][] = [['imagen', 'Imagen'], ['color', 'Color'], ['audio', 'Audio'], ['tiempo', 'Tiempo']];
const ultimaDeGrupo = new Map<string, string>();

/** Pestañas del inspector sin Más. Con grupos, arriba cuatro fijas (Imagen, Color, Audio y Tiempo) y debajo
 *  las de ese grupo, todas a la vista: un vídeo ya no esconde siete pestañas en un menú. Velocidad, Animación y la
 *  transición van en Tiempo. Sin grupos (texto, forma, ajuste, audio), una fila. Si una fila no cabe a lo ancho, se
 *  aprieta la letra y el hueco en vez de esconder nada */
export function PestanasClip({ clave, pestanas }: { clave: string; pestanas: Pest[] }) {
  const [, refrescar] = useState(0);
  if (pedida && pestanas.some((x) => x[0] === pedida)) { ultimaPest.set(clave, pedida); pedida = null; }
  const quiere = ultimaPest.get(clave);
  const actual = pestanas.find((x) => x[0] === quiere) ?? pestanas[0];
  const elegir = (id: string) => { ultimaPest.set(clave, id); const g = pestanas.find((x) => x[0] === id)?.[3]; if (g) ultimaDeGrupo.set(`${clave}|${g}`, id); refrescar((k) => k + 1); };
  const grupos = GRUPOS.filter(([g]) => pestanas.some((x) => x[3] === g));
  const conGrupos = grupos.length > 1;
  const elegirGrupo = (g: Grupo) => {
    const de = pestanas.filter((x) => x[3] === g), ultima = ultimaDeGrupo.get(`${clave}|${g}`);
    elegir((de.find((x) => x[0] === ultima) ?? de[0])[0]);
  };
  // las pruebas con clics llegan a cualquier pestaña o grupo por su id
  useEffect(() => { (window as any).luaPestana = (id: string) => {
    if (pestanas.some((x) => x[0] === id)) { elegir(id); return true; }
    const g = grupos.find(([k]) => k === id); if (g) { elegirGrupo(g[0]); return true; }
    return false;
  }; });
  if (pestanas.length === 1) return <>{actual[2]}</>;
  const fila = conGrupos ? pestanas.filter((x) => x[3] === actual[3]) : pestanas;
  return (
    <>
      {conGrupos && (
        <FilaPest etiqueta="Grupos de ajustes" clase="insp-grupos">
          {grupos.map(([g, n]) => (
            <button key={g} role="tab" aria-selected={actual[3] === g} className={actual[3] === g ? 'sel' : ''} data-prueba={`insp-g-${g}`} onClick={() => elegirGrupo(g)}>{n}</button>
          ))}
        </FilaPest>
      )}
      {fila.length > 1 && (
        <FilaPest etiqueta="Ajustes del clip" clase={conGrupos ? 'insp-sub' : ''}>
          {fila.map(([id, n]) => (
            <button key={id} role="tab" aria-selected={actual[0] === id} className={actual[0] === id ? 'sel' : ''} data-prueba={`insp-${id}`} onClick={() => elegir(id)}>{n}</button>
          ))}
        </FilaPest>
      )}
      <div className="insp-pest-cuerpo" key={actual[0]}>{actual[2]}</div>
    </>
  );
}

/** Una fila de pestañas que, si no cabe, se aprieta (menos hueco y letra más pequeña) en vez de esconder nada */
function FilaPest({ etiqueta, clase, children }: { etiqueta: string; clase: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [justa, setJusta] = useState(0);
  // Se mide al montar y cuando cambian su ancho o sus pestañas, no en cada pintado. Sin la lista de
  // dependencias medía (tres lecturas de diseño forzadas) y creaba otro ResizeObserver cada vez que el editor se
  // repintaba, 30 veces por segundo al reproducir: 760 ms de cada 6 s con un proyecto de 1 h
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    // 0 como está, 1 menos hueco, 2 además letra pequeña, 3 en dos líneas. Nunca se esconde una pestaña
    const medir = () => {
      let k = 0;
      for (; k < 3; k++) { el.dataset.justa = String(k); if (el.scrollWidth <= el.clientWidth + 1) break; }
      el.dataset.justa = String(k); setJusta(k);
    };
    medir();
    const ro = new ResizeObserver(medir); ro.observe(el);
    const mo = new MutationObserver(medir); mo.observe(el, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'] });
    return () => { ro.disconnect(); mo.disconnect(); };
  }, []);
  return <div className={`insp-pest ${clase}`} role="tablist" aria-label={etiqueta} ref={ref} data-justa={justa}>{children}</div>;
}

/** Velocidad del clip (y de su audio enlazado). Lee el mismo tramo, así que la duración cambia */
function Velocidad({ c, P, fps, hacer, conAudio }: { c: Clip; P: Proyecto; fps: number; hacer: Hacer; conAudio: boolean }) {
  const v = c.velocidad ?? 1;
  const poner = (x: number, junta?: string) => hacer(x === 1 ? 'Velocidad normal' : `Velocidad ${String(x).replace('.', ',')}×`, (sq, PP) => cambiarVelocidad(sq, c.id, x, PP.recursos, fps), junta);
  void P;
  return (
    <Sec id="velocidad" titulo="Velocidad" restablecer={v !== 1 ? () => poner(1) : undefined}>
      <Fila nombre="Velocidad" tip="Las velocidades de siempre. Debajo, la exacta">
        <Desplegable className="campo peq" aria-label="Velocidad" data-prueba="vel-preajuste" value={[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].includes(v) ? String(v) : 'otra'}
          onChange={(ev) => { if (ev.target.value !== 'otra') poner(Number(ev.target.value)); }}>
          {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((x) => <option key={x} value={String(x)}>{x === 1 ? 'Normal' : `${String(x).replace('.', ',')}×, ${x < 0.5 ? 'muy lenta' : x < 1 ? 'lenta' : x <= 2 ? 'rápida' : 'muy rápida'}`}</option>)}
          {![0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].includes(v) && <option value="otra">{String(v).replace('.', ',')}×</option>}
        </Desplegable>
      </Fila>
      <Fila nombre="Exacta" valor={v} min={0.25} max={4} paso={0.05} texto={numTexto(v, 0.01)} unidad="×" prueba="velocidad" porDefecto={1}
        cambiar={(x) => poner(x, `vel-${c.id}`)} />
      {conAudio && (
        <Fila nombre="Tono" tip="Conservarlo es lo normal. Cambiarlo suena como una cinta acelerada o lenta">
          <Desplegable className="campo peq" aria-label="Tono del audio" data-prueba="tono" value={c.cambiarTono ? 'cambia' : 'igual'}
            onChange={(ev) => { const cambia = ev.target.value === 'cambia'; hacer(cambia ? 'Cambiar el tono' : 'Conservar el tono', (sq, PP) => cambiarVelocidad(sq, c.id, v, PP.recursos, fps, cambia)); }}>
            <option value="igual">Conservar</option>
            <option value="cambia">Cambiar, como una cinta</option>
          </Desplegable>
        </Fila>
      )}
      {v < 1 && !c.congelado && c.recurso && P.recursos[c.recurso]?.tipo === 'video' && hay('camara_lenta') && <LentaSuave c={c} P={P} fps={fps} hacer={hacer} />}
    </Sec>
  );
}

type Prop = 'escala' | 'x' | 'y' | 'rot' | 'opacidad' | 'ancho';
/** Transformación con fotogramas clave. Cada fila lleva un rombo: pulsado, pone una clave en el cabezal con el valor
 *  que hay ahí (o la quita si ya la había). Con claves, mover el valor cambia o añade la clave del cabezal. Las flechas
 *  van a la clave anterior y a la siguiente */
function Transformacion({ c, hacer, f, irA, cabezal, antes }: { c: Clip; hacer: Hacer; f: number; irA?: (f: number) => void; cabezal?: () => number; antes?: React.ReactNode }) {
  const rel = f - c.en, dentro = rel >= 0 && rel < c.dur;
  // al actuar se mira el cabezal en ese momento, que puede ir por delante del fotograma pintado
  const relYa = () => { const r = (cabezal?.() ?? f) - c.en; return r >= 0 && r < c.dur ? r : null; };
  const ahora = (k: Prop, d: number) => valor(c.transform?.[k], rel, d);
  const poner = (k: Prop, etiqueta: string) => (x: number) =>
    { const r = relYa(); hacer(etiqueta, (sq) => { const y = buscar(sq, c.id); if (y) y.transform = { ...(y.transform ?? {}), [k]: ponerValor(y.transform?.[k], r ?? 0, x) }; }, `${k}-${c.id}-${r}`); };
  const rombo = (k: Prop, d: number, n: string) => {
    const cl = c.transform?.[k], hay = claveEn(cl, rel) >= 0, animada = (cl?.length ?? 0) > 1;
    const marcas = animada ? cl!.map((x) => x[0]) : [];
    const ant = [...marcas].reverse().find((x) => x < rel), sig = marcas.find((x) => x > rel);
    return (
      <span className="claves">
        {animada && <button className="clave-ir" aria-label={`Clave anterior de ${n}`} disabled={ant === undefined} onClick={() => irA?.(c.en + ant!)}>{Ic.chevronIzquierda(11)}</button>}
        <button className={`clave ${hay ? 'puesta' : animada ? 'animada' : ''}`} aria-pressed={hay} disabled={!dentro} data-prueba={`clave-${k}`}
          data-tip={!dentro ? 'Pon el cabezal dentro del clip' : hay ? `Quitar la clave de ${n.toLowerCase()} del cabezal` : `Clave de ${n.toLowerCase()} en el cabezal`}
          onClick={() => { const r = relYa(); if (r === null) return; hacer(claveEn(cl, r) >= 0 ? 'Quitar clave' : 'Poner clave', (sq) => {
            const y = buscar(sq, c.id); if (!y) return;
            const nueva = alternarClave(y.transform?.[k], r, valor(y.transform?.[k], r, d));
            const t = { ...(y.transform ?? {}) }; if (nueva) t[k] = nueva; else delete t[k];
            y.transform = t;
          }); }}><i /></button>
        {animada && <button className="clave-ir" aria-label={`Clave siguiente de ${n}`} disabled={sig === undefined} onClick={() => irA?.(c.en + sig!)}>{Ic.chevronDerecha(11)}</button>}
      </span>
    );
  };
  const esc = Math.round(ahora('escala', 1) * 100), hx = Math.round((ahora('x', 0.5) - 0.5) * 100), vy = Math.round((ahora('y', 0.5) - 0.5) * 100);
  const rot = Math.round(ahora('rot', 0)), op = Math.round(ahora('opacidad', 1) * 100);
  return (
    <Sec id="transformacion" titulo="Transformación"
      restablecer={c.transform ? () => hacer('Encuadre original', (sq) => { const y = buscar(sq, c.id); if (y) delete y.transform; }) : undefined}>
      {antes}
      <div className="fila-clave"><Fila nombre="Escala" valor={esc} min={10} max={300} paso={1} unidad="%" prueba="escala" porDefecto={100} cambiar={(x) => poner('escala', 'Escala')(x / 100)} />{rombo('escala', 1, 'Escala')}</div>
      {c.transform?.ancho && <div className="fila-clave"><Fila nombre="Ancho" tip="Estirado a lo ancho. Se hace escalando con Mayús en el visor" valor={Math.round(ahora('ancho', 1) * 100)} min={10} max={400} paso={1} unidad="%" prueba="ancho" porDefecto={100}
        cambiar={(x) => poner('ancho', 'Ancho')(x / 100)} />{rombo('ancho', 1, 'Ancho')}</div>}
      <div className="fila-clave"><Fila nombre="Horizontal" valor={hx} min={-50} max={50} paso={1} unidad="%" prueba="horizontal" porDefecto={0} cambiar={(x) => poner('x', 'Mover en horizontal')(0.5 + x / 100)} />{rombo('x', 0.5, 'Horizontal')}</div>
      <div className="fila-clave"><Fila nombre="Vertical" valor={vy} min={-50} max={50} paso={1} unidad="%" prueba="vertical" porDefecto={0} cambiar={(x) => poner('y', 'Mover en vertical')(0.5 + x / 100)} />{rombo('y', 0.5, 'Vertical')}</div>
      <div className="fila-clave"><Fila nombre="Rotación" valor={rot} min={-180} max={180} paso={1} unidad="°" prueba="rotacion" porDefecto={0} cambiar={(x) => poner('rot', 'Rotación')(x)} />{rombo('rot', 0, 'Rotación')}</div>
      <div className="fila-clave"><Fila nombre="Opacidad" valor={op} min={0} max={100} paso={1} unidad="%" prueba="opacidad" porDefecto={100} cambiar={(x) => poner('opacidad', 'Opacidad')(x / 100)} />{rombo('opacidad', 1, 'Opacidad')}</div>
    </Sec>
  );
}

/** Colores para los rótulos: pocos, sobrios y con nombre. «Del estilo» deja el */
const COLORES_ROT: [string, string][] = [['#FFFFFF', 'Blanco'], ['#111111', 'Negro'], ['#F5EBDC', 'Crema'], ['#FFD84D', 'Amarillo'],
  ['#E8735A', 'Coral'], ['#2E6E9E', 'Atlántico'], ['#3E8E5E', 'Verde'], ['#9AA5AD', 'Gris']];
const CAJAS_ROT: [string, string][] = [['#000000', 'Negra'], ['#FFFFFF', 'Blanca'], ['#F5EBDC', 'Crema'], ['#2E6E9E', 'Atlántico']];
const muestra = (color: string) => <span className="rot-muestra" style={{ background: color }} />;
/** El nombre de una letra para la lista: el del archivo sin guiones («Montserrat Black») */

/** Cómo se ve un rótulo: letra, tamaño, color, alineación y caja de fondo, guardados encima de su estilo. Lo
 *  que no se toca sigue al estilo, así cambiar de estilo no pierde lo cambiado ni lo cambiado rompe el estilo */
function RotuloSec({ c, E, estilos, hacer }: { c: Clip; E?: EstiloRotulo; estilos: Map<string, EstiloRotulo>; hacer: Hacer }) {
  const A = c.rotulo ?? {};
  // las letras ya cargadas por los estilos (cargarEstilos), sin repetir
  const letras = [...new Set([...[...estilos.values()].flatMap((x) => [x.fuente, x.fuente_inactiva, x.fuente_activa]), ...FUENTES_EXTRA].filter((x): x is string => !!x))]
    .sort((a, b) => nombreLetra(a).localeCompare(nombreLetra(b)));
  const cambiar = (et: string, fn: (x: AjustesRotulo) => void, junta?: string) => hacer(et, (sq) => {
    const y = buscar(sq, c.id); if (!y) return;
    const x: AjustesRotulo = { ...(y.rotulo ?? {}) }; fn(x);
    for (const k of Object.keys(x) as (keyof AjustesRotulo)[]) if (x[k] === undefined) delete x[k];
    if (Object.keys(x).length) y.rotulo = x; else delete y.rotulo;
  }, junta);
  const letraEstilo = E ? E.fuente_inactiva ?? E.fuente : '';
  const tam = Math.round((A.tam ?? 1) * 100);
  return (
    <Sec id="rotulo" titulo="Aspecto" restablecer={c.rotulo ? () => hacer('Rótulo como su estilo', (sq) => { const y = buscar(sq, c.id); if (y) delete y.rotulo; }) : undefined}>
      <Fila nombre="Letra" tip={`Las letras que traen los estilos de rótulo${letraEstilo ? `. La del estilo es ${nombreLetra(letraEstilo)}` : ''}`}>
        <Desplegable className="campo peq" aria-label="Letra del rótulo" data-prueba="rot-letra" value={A.fuente ?? ''}
          onChange={(e) => { const v = e.target.value; cambiar('Letra del rótulo', (x) => { x.fuente = v || undefined; }); }}>
          <option value="">Del estilo</option>
          <OpcionesLetras letras={letras} />
        </Desplegable>
      </Fila>
      <Fila nombre="Tamaño" tip="Sobre el tamaño del estilo" valor={tam} min={25} max={300} paso={1} unidad="%" prueba="rot-tam" porDefecto={100}
        cambiar={(v) => cambiar('Tamaño del rótulo', (x) => { x.tam = v === 100 ? undefined : v / 100; }, `rtam-${c.id}`)} />
      <Fila nombre="Color">
        <ColorDesplegable valor={A.color} vacio="Del estilo" etiqueta="Color del rótulo" prueba="rot-color" paleta={COLORES_ROT}
          cambiar={(v) => cambiar('Color del rótulo', (x) => { x.color = v; })} />
      </Fila>
      <Fila nombre="Alinear" tip="Cómo se alinean las líneas entre sí">
        <Desplegable className="campo peq" aria-label="Alineación del rótulo" data-prueba="rot-alinear" value={A.alinear ?? 'centro'}
          onChange={(e) => { const v = e.target.value as NonNullable<AjustesRotulo['alinear']>; cambiar('Alineación del rótulo', (x) => { x.alinear = v === 'centro' ? undefined : v; }); }}>
          <option value="centro">Al centro</option>
          <option value="izquierda">A la izquierda</option>
          <option value="derecha">A la derecha</option>
        </Desplegable>
      </Fila>
      <Fila nombre="Caja" tip="Un fondo detrás del texto, para leerlo sobre cualquier imagen">
        <Desplegable className="campo peq" aria-label="Caja de fondo" data-prueba="rot-caja" value={A.caja?.color ?? ''}
          onChange={(e) => { const v = e.target.value; cambiar(v ? 'Caja de fondo' : 'Sin caja de fondo', (x) => { x.caja = v ? { color: v, opacidad: x.caja?.opacidad ?? 0.75 } : undefined; }); }}>
          <option value="">Sin caja</option>
          {CAJAS_ROT.map(([v, n]) => <option key={v} value={v}>{muestra(v)}{n}</option>)}
        </Desplegable>
      </Fila>
      {A.caja && <Fila nombre="Opacidad" tip="De la caja de fondo" valor={Math.round(A.caja.opacidad * 100)} min={10} max={100} paso={1} unidad="%" prueba="rot-caja-op" porDefecto={75}
        cambiar={(v) => cambiar('Opacidad de la caja', (x) => { if (x.caja) x.caja = { ...x.caja, opacidad: v / 100 }; }, `rcaja-${c.id}`)} />}
    </Sec>
  );
}

/** Entrada de color del medio (S-Log3 de la Sony A6700). Se guarda en el medio, así vale para todos sus clips. Sin
 *  elegir, manda lo que digan sus metadatos */
function EntradaColorSec({ rid, r, hacer }: { rid: string; r: RecursoP; hacer: Hacer }) {
  const detectada = entradaDe({ medidas: r.medidas });
  const actual = entradaDe(r);
  const valorSel = r.color?.entrada ?? 'auto';
  const i = Math.round((r.color?.intensidad ?? 1) * 100);
  const cambiar = (et: string, fn: (x: NonNullable<RecursoP['color']>) => void, junta?: string) => hacer(et, (_, PP) => {
    const y = PP.recursos[rid]; if (!y) return;
    const x = { ...(y.color ?? {}) }; fn(x);
    if (x.entrada === undefined) delete x.entrada; if (x.intensidad === undefined || x.intensidad === 1) delete x.intensidad;
    if (Object.keys(x).length) y.color = x; else delete y.color;
  }, junta);
  const nombre = (e: string | null) => ENTRADAS.find((x) => x[0] === (e ?? 'normal'))?.[1] ?? 'Normal';
  return (
    <Sec id="entrada-color" titulo="Color de la cámara">
      <Fila nombre="Grabado en" tip={ENTRADAS.find((x) => x[0] === (actual ?? 'normal'))?.[2]}>
        <Desplegable className="campo peq" aria-label="Color de la cámara" data-prueba="entrada-color" value={valorSel}
          onChange={(e) => { const v = e.target.value; cambiar(v === 'auto' ? 'Color de la cámara automático' : `Grabado en ${nombre(v).toLowerCase()}`, (x) => { x.entrada = v === 'auto' ? undefined : v as EntradaColor | 'normal'; }); }}>
          <option value="auto">{nombre(detectada)} (auto)</option>
          {ENTRADAS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
        </Desplegable>
      </Fila>
      {actual && <Fila nombre="Intensidad" tip="Cuánto se pasa a Rec. 709. Menos deja la imagen más plana" valor={i} min={0} max={100} paso={1} unidad="%" prueba="entrada-intensidad" porDefecto={100}
        cambiar={(v) => cambiar('Intensidad del color de la cámara', (x) => { x.intensidad = v / 100; }, `ecol-${rid}`)} />}
    </Sec>
  );
}

/** Recorte de los cuatro lados y volteo */
function Recorte({ c, hacer }: { c: Clip; hacer: Hacer }) {
  const [l, t, r, b] = c.recorte ?? [0, 0, 0, 0];
  const lado = (i: number, n: string, v: number) => (
    <Fila nombre={n} valor={Math.round(v * 100)} min={0} max={45} paso={1} unidad="%" prueba={`recorte-${i}`} porDefecto={0}
      cambiar={(x) => hacer(`Recortar ${n.toLowerCase()}`, (sq) => {
        const y = buscar(sq, c.id); if (!y) return;
        const rc = [...(y.recorte ?? [0, 0, 0, 0])] as [number, number, number, number]; rc[i] = x / 100;
        if (rc.every((q) => q === 0)) delete y.recorte; else y.recorte = rc;
      }, `rec-${i}-${c.id}`)} />
  );
  const volteo = c.voltear?.h && c.voltear?.v ? 'ambos' : c.voltear?.h ? 'h' : c.voltear?.v ? 'v' : 'no';
  return (
    <Sec id="recorte" titulo="Recortar y voltear"
      restablecer={c.recorte || c.voltear ? () => hacer('Sin recorte', (sq) => { const y = buscar(sq, c.id); if (y) { delete y.recorte; delete y.voltear; } }) : undefined}>
      {lado(0, 'Izquierda', l)}{lado(2, 'Derecha', r)}{lado(1, 'Arriba', t)}{lado(3, 'Abajo', b)}
      <Fila nombre="Voltear">
        <Desplegable className="campo peq" aria-label="Voltear" data-prueba="voltear" value={volteo}
          onChange={(e) => { const v = e.target.value; hacer('Voltear', (sq) => { const y = buscar(sq, c.id); if (!y) return; if (v === 'no') delete y.voltear; else y.voltear = { h: v === 'h' || v === 'ambos', v: v === 'v' || v === 'ambos' }; }); }}>
          <option value="no">Sin voltear</option>
          <option value="h">Como en un espejo</option>
          <option value="v">Boca abajo</option>
          <option value="ambos">Las dos cosas</option>
        </Desplegable>
      </Fila>
    </Sec>
  );
}

/** Animación de entrada, salida y durante (motor/animaciones.ts). Desplegables y la duración con deslizador */
function AnimacionSec({ c, fps, hacer, previa }: { c: Clip; fps: number; hacer: Hacer; previa?: (id: string, k: 'entra' | 'sale' | 'durante', tipo: string | null, campo?: 'animacion' | 'animTexto') => void }) {
  const a = c.animacion ?? {};
  useOcultos();   // lo quitado de la galería no sale en los desplegables
  const cambiar = (et: string, fn: (x: NonNullable<Clip['animacion']>) => void, junta?: string) => hacer(et, (sq) => {
    const y = buscar(sq, c.id); if (!y) return;
    const x = { ...(y.animacion ?? {}) }; fn(x);
    if (!x.entra && !x.sale && !x.durante) delete y.animacion; else y.animacion = x;
  }, junta);
  const maxDur = r1(Math.max(0.2, Math.min(3, c.dur / fps / 2)));
  const lado = (k: 'entra' | 'sale', nombre: string, lista: [string, string, string][]) => {
    const v = a[k];
    return <>
      <Fila nombre={nombre} tip={v ? lista.find((x) => x[0] === v.tipo)?.[2] : undefined}>
        <Desplegable className="campo peq" aria-label={`Animación de ${nombre.toLowerCase()}`} data-prueba={`anim-${k}`} value={v?.tipo ?? ''} alPasar={previa && ((t) => previa(c.id, k, t || null))}
          onChange={(e) => { const t = e.target.value; cambiar(`Animación de ${nombre.toLowerCase()}`, (x) => { if (t) x[k] = { tipo: t, dur: v?.dur ?? Math.round(0.5 * fps) }; else delete x[k]; }); }}>
          <option value="">Ninguna</option>
          {aLaVista(lista, (x) => `anim:${k}:${x[0]}`, v?.tipo).map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </Desplegable>
      </Fila>
      {v && <Fila nombre="Dura" valor={r1(v.dur / fps)} min={0.1} max={maxDur} paso={0.1} texto={numTexto(r1(v.dur / fps), 0.1)} unidad="s" prueba={`anim-${k}-dur`} porDefecto={0.5}
        cambiar={(s2) => cambiar('Duración de la animación', (x) => { if (x[k]) x[k] = { ...x[k]!, dur: Math.max(1, Math.round(s2 * fps)) }; }, `anim-${k}-${c.id}`)} />}
    </>;
  };
  return (
    <Sec id="animacion" titulo="Animación" restablecer={c.animacion ? () => hacer('Sin animación', (sq) => { const y = buscar(sq, c.id); if (y) delete y.animacion; }) : undefined}>
      {lado('entra', 'Entrada', ANIM_ENTRADA)}
      {lado('sale', 'Salida', ANIM_SALIDA)}
      <Fila nombre="Durante" tip={a.durante ? ANIM_DURANTE.find((x) => x[0] === a.durante)?.[2] : 'Un movimiento suave durante todo el clip'}>
        <Desplegable className="campo peq" aria-label="Animación durante el clip" data-prueba="anim-durante" value={a.durante ?? ''} alPasar={previa && ((t) => previa(c.id, 'durante', t || null))}
          onChange={(e) => { const t = e.target.value; cambiar('Animación durante', (x) => { if (t) x.durante = t; else delete x.durante; }); }}>
          <option value="">Nada</option>
          {aLaVista(ANIM_DURANTE, (x) => `anim:durante:${x[0]}`, a.durante).map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </Desplegable>
      </Fila>
    </Sec>
  );
}

/** Efectos de imagen del clip: una receta de golpe o efectos sueltos (efectos). Cada efecto es un bloque plegable con
 *  su intensidad y sus parámetros con nombre, todos con su rombo de clave como en Transformación. Solo uno abierto a
 *  la vez, para que la pestaña quepa. El orden importa (el último se aplica encima), por eso se puede subir */
const efectoAbierto = new Map<string, string>();
function EfectosSec({ c, hacer, f, irA, cabezal }: { c: Clip; hacer: Hacer; f: number; irA?: (f: number) => void; cabezal?: () => number }) {
  const lista = c.efectos ?? [];
  const [, refrescar] = useState(0);
  const receta = RECETAS_EF.find((r) => r.efectos.length === lista.length && r.efectos.every(([t, i], k) => lista[k]?.tipo === t && Math.abs(lista[k].intensidad - i) < 1e-6 && !lista[k].p));
  const abierto = efectoAbierto.get(c.id) ?? lista[lista.length - 1]?.tipo;
  const rel = f - c.en;
  const ctx: CtxParams = { rel, dentro: rel >= 0 && rel < c.dur, relYa: () => { const r = (cabezal?.() ?? f) - c.en; return r >= 0 && r < c.dur ? r : null; },
    irA: irA ? (r) => irA(c.en + r) : undefined };
  /** cambia los parámetros guardados de un efecto del clip */
  const ponerP = (tipo: string) => (etiqueta: string, nuevos: ValoresParam | undefined, unir?: string) => hacer(etiqueta, (sq) => {
    const e = buscar(sq, c.id)?.efectos?.find((x) => x.tipo === tipo); if (!e) return;
    if (nuevos) e.p = nuevos; else delete e.p;
  }, unir ? `${unir}-${c.id}` : undefined);
  return (
    <Sec id="efectos" titulo="Efectos" restablecer={lista.length ? () => hacer('Sin efectos', (sq) => { const y = buscar(sq, c.id); if (y) delete y.efectos; }) : undefined}>
      {/* receta y añadir en una sola fila, para que la pestaña quepa con un efecto abierto */}
      <div className="efp-arriba">
        <Desplegable className="campo peq" aria-label="Look" data-tip="Un look es una combinación de efectos con nombre. Después se puede tocar cada uno" data-prueba="ef-receta" value={receta?.id ?? (lista.length ? 'mano' : '')}
          onChange={(e) => { const r = RECETAS_EF.find((x) => x.id === e.target.value); hacer(r ? `Look ${r.nombre}` : 'Sin efectos', (sq) => { if (r) ponerReceta(sq, [c.id], r.efectos); else { const y = buscar(sq, c.id); if (y) delete y.efectos; } }); }}>
          <option value="">Sin look</option>
          {lista.length > 0 && !receta && <option value="mano" disabled>A mano</option>}
          {RECETAS_EF.filter((r) => !r.oculto || r.id === receta?.id).map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
        </Desplegable>
        <Desplegable className="campo peq" aria-label="Añadir un efecto" data-prueba="ef-anadir" value=""
          onChange={(e) => { const d = EFECTO.get(e.target.value); if (d) { efectoAbierto.set(c.id, d.id); ultimaAbierta = { id: 'efectos', t: performance.now() }; hacer(d.nombre, (sq) => { ponerEfecto(sq, [c.id], d.id, d.defecto); }); abrirZona(c.id, d.id); } }}>
          <option value="" hidden>Añadir efecto</option>
          {GRUPOS_EF.filter(([g]) => g !== 'recetas').map(([g, n]) => (
            <optgroup key={g} label={n}>{EFECTOS.filter((x) => x.grupo === g).map((x) => <option key={x.id} value={x.id} disabled={lista.some((y) => y.tipo === x.id)}>{x.nombre}</option>)}</optgroup>
          ))}
        </Desplegable>
      </div>
      {lista.map((e, k) => {
        const d = EFECTO.get(e.tipo); if (!d) return null;
        const ab = abierto === e.tipo, i = intensidadVista(e, rel), animada = (e.p?.intensidad?.length ?? 0) > 1;
        const pI: ParamEf = { id: 'intensidad', nombre: 'Intensidad', defecto: e.intensidad, min: 0, max: 1 };
        return (
          <div className={`efp${ab ? ' abierto' : ''}`} key={e.tipo}>
            <div className="fila-clave efp-cab">
              <button className="efp-abrir" aria-expanded={ab} data-prueba={`ef-abrir-${e.tipo}`} data-tip={d.explica}
                onClick={() => { efectoAbierto.set(c.id, ab ? '' : e.tipo); if (!ab) ultimaAbierta = { id: 'efectos', t: performance.now() }; refrescar((x) => x + 1); }}>
                <span className="chev">{Ic.chevronAbajo(12)}</span><span className="efp-n">{d.nombre}</span><span className="efp-res num">{Math.round(i * 100)} %</span>
              </button>
              <span className="claves">
                <button className="clave-ir" aria-label={`Subir ${d.nombre}`} data-tip="Aplicarlo antes" disabled={k === 0} onClick={() => hacer('Orden de efectos', (sq) => moverEfecto(sq, c.id, e.tipo, -1))}>{Ic.chevronArriba(12)}</button>
                <button className="clave-ir" aria-label={`Quitar ${d.nombre}`} data-tip={`Quitar ${d.nombre.toLowerCase()}`} data-prueba={`ef-quitar-${e.tipo}`} onClick={() => hacer(`Quitar ${d.nombre.toLowerCase()}`, (sq) => quitarEfecto(sq, c.id, e.tipo))}>{Ic.cerrar(12)}</button>
              </span>
            </div>
            {ab && <div className="efp-cuerpo">
              <SelectorGrupo params={d.params ?? []} prueba={`ef-${e.tipo}`} cambio={() => refrescar((x) => x + 1)} />
              <div className="fila-clave">
                <Fila nombre={d.clase === 'obturador' ? 'Rastro' : 'Intensidad'} tip={d.clase === 'obturador' ? 'El 50 % es el rastro normal (obturador de 180°). A cero no hay rastro' : undefined}
                  valor={Math.round(i * 100)} min={0} max={100} paso={1} unidad="%" prueba={`ef-${e.tipo}`} porDefecto={Math.round(d.defecto * 100)}
                  cambiar={(x) => { const r = ctx.relYa() ?? 0; hacer(d.nombre, (sq) => {
                    if (!animada) { ponerEfecto(sq, [c.id], e.tipo, x / 100); return; }
                    const y = buscar(sq, c.id)?.efectos?.find((z) => z.tipo === e.tipo); if (y) y.p = ponerParam(y.p, pI, r, x / 100);
                  }, `ef-${e.tipo}-${c.id}-${animada ? r : ''}`); }} />
                <Rombo cl={e.p?.intensidad} nombre="Intensidad" ctx={ctx} prueba={`ef-${e.tipo}-clave`} valorEn={(r) => intensidadVista(e, r)}
                  alternar={(nuevas, quitar) => hacer(quitar ? 'Quitar clave' : 'Poner clave', (sq) => {
                    const y = buscar(sq, c.id)?.efectos?.find((z) => z.tipo === e.tipo); if (!y) return;
                    const o = { ...(y.p ?? {}) };
                    // con una sola clave vuelve a ser la intensidad fija
                    if (nuevas && nuevas.length > 1) o.intensidad = nuevas; else { delete o.intensidad; if (nuevas?.[0]) y.intensidad = nuevas[0][1]; }
                    if (Object.keys(o).length) y.p = o; else delete y.p;
                  })} />
              </div>
              {ZONAS.has(e.tipo) && <button className="btn bajo claro ancho efp-zona" data-prueba={`ef-zona-${e.tipo}`} onClick={() => abrirZona(c.id, e.tipo)}
                data-tip={e.tipo === 'zona' ? 'Arrastra en el visor el encuadre de partida y el de llegada' : 'Colócalo arrastrando en el visor'}>{Ic.encajar(13)} Colocar en el visor</button>}
              <FilasParams params={d.params ?? []} v={e.p} ctx={ctx} poner={ponerP(e.tipo)} prueba={`ef-${e.tipo}`} />
            </div>}
          </div>
        );
      })}
    </Sec>
  );
}

/** La transición con el clip de antes, si lo hay pegado, con sus parámetros con nombre (efectos). Las claves de un
 *  parámetro van desde el principio de la transición */
function TransicionSec({ c, P, fps, hacer, f, irA, cabezal }: { c: Clip; P: Proyecto; fps: number; hacer: Hacer; f: number; irA?: (f: number) => void; cabezal?: () => number }) {
  if (!anteriorPegado(P.secuencias[0], c.id)) return null;
  const t = c.transicion;
  const poner = (tipo: TipoTransicion | null, dur: number, junta?: string) => hacer(tipo ? 'Transición' : 'Quitar transición', (sq) => { ponerTransicion(sq, c.id, tipo, dur); }, junta);
  const dur = t?.dur ?? Math.round(0.5 * fps);
  const def = t && TODAS_TR.find((x) => x.id === t.tipo);
  const a = c.en - Math.floor(dur / 2), rel = f - a;
  const ctx: CtxParams = { rel, dentro: rel >= 0 && rel < dur, relYa: () => { const r = (cabezal?.() ?? f) - a; return r >= 0 && r < dur ? r : null; }, irA: irA ? (r) => irA(a + r) : undefined };
  const ponerP = (etiqueta: string, nuevos: ValoresParam | undefined, unir?: string) => hacer(etiqueta, (sq) => {
    const y = buscar(sq, c.id); if (!y?.transicion) return;
    if (nuevos) y.transicion.p = nuevos; else delete y.transicion.p;
  }, unir ? `${unir}-${c.id}` : undefined);
  const encaje = t?.tipo === 'suave' && t.p?.modo?.[0]?.[1] !== 1 ? (t.p?.cara?.[0]?.[1] === 1 ? 'La cara de los dos lados está encajada.' : t.p?.cara ? 'No se encontró una cara a los dos lados. Hace un fundido corto.' : 'Buscando la cara a los dos lados del corte…') : null;
  return (
    <Sec id="transicion" titulo="Transición de entrada" restablecer={t ? () => poner(null, 0) : undefined}
      resumen={t ? `${def?.nombre ?? t.tipo}, ${numTexto(r1(dur / fps), 0.1)} s` : 'Corte seco'}>
      <Fila nombre="Tipo" tip="Con el clip que acaba justo donde empieza este">
        <Desplegable className="campo peq" aria-label="Tipo de transición" data-prueba="tr-tipo" value={t?.tipo ?? ''} onChange={(e) => poner((e.target.value || null) as TipoTransicion | null, dur)}>
          <option value="">Corte seco</option>
          {GRUPOS_TR.map(([g, n]) => <optgroup key={g} label={n}>{TODAS_TR.filter((x) => x.grupo === g && (!x.oculta || x.id === t?.tipo)).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</optgroup>)}
        </Desplegable>
      </Fila>
      {t && <Fila nombre="Duración" valor={r1(dur / fps)} min={0.1} max={3} paso={0.1} texto={numTexto(r1(dur / fps), 0.1)} unidad="s" prueba="tr-duracion" porDefecto={0.5}
        cambiar={(v) => poner(t.tipo, Math.round(v * fps), `trd-${c.id}`)} />}
      {t && <FilasParams params={paramsTransicion(t.tipo)} v={t.p} ctx={ctx} poner={ponerP} prueba={`tr-${t.tipo}`} />}
      {t && <p className="nota insp-desc">{encaje ?? `${def?.explica ?? ''}.`}</p>}
    </Sec>
  );
}

/** Encaje de una imagen. A pantalla completa la cubre entera. De pegatina, a lo sumo el 74 % del
 *  ancho y el 30 % del alto, en el tercio de arriba, para que no tape la cara de quien habla. Va como la primera fila
 *  de Transformación, así la pestaña Imagen cabe entera */
function EncajeImagen({ c, r, P, hacer }: { c: Clip; r: RecursoP; P: Proyecto; hacer: Hacer }) {
  const { ancho: W, alto: H } = P.secuencias[0].formato;
  const { pegatina: peg, ampliar: cubrir } = encajeImagen(r, W, H);
  const esc = c.transform?.escala?.[0]?.[1] ?? 1;
  const modo = Math.abs(esc - 1) < 0.01 ? 'llena' : Math.abs(esc - peg) < 0.01 ? 'pegatina' : null;
  const poner = (m: 'llena' | 'pegatina') => hacer(m === 'llena' ? 'Imagen a pantalla completa' : 'Imagen de pegatina', (sq) => {
    const y = buscar(sq, c.id); if (!y) return;
    y.transform = m === 'llena' ? { ...(y.transform ?? {}), escala: [[0, 1]], x: [[0, 0.5]], y: [[0, 0.5]] }
      : { ...(y.transform ?? {}), escala: [[0, peg]], x: [[0, 0.5]], y: [[0, 0.2]] };
  });
  return (
    <>
      <Fila nombre="Encaje" tip="De pegatina va en el tercio de arriba, sin tapar la cara de quien habla">
        <Desplegable className="campo peq" aria-label="Encaje de la imagen" data-prueba="imagen-encaje" value={modo ?? 'otro'}
          onChange={(ev) => { if (ev.target.value === 'llena' || ev.target.value === 'pegatina') poner(ev.target.value); }}>
          <option value="llena">Pantalla completa</option>
          <option value="pegatina">Pegatina</option>
          {!modo && <option value="otro">A mano</option>}
        </Desplegable>
      </Fila>
      {cubrir > 1.3 && modo !== 'pegatina' && <p className="nota insp-desc">A pantalla completa se amplía {Math.round(cubrir * 100)} %. Puede verse blanda.</p>}
      {cubrir > 1.15 && hay('ampliar') && <AmpliarFoto c={c} r={r} P={P} hacer={hacer} />}
    </>
  );
}

/** Ampliar una foto pequeña con Real-ESRGAN en el ordenador (servidor/ampliar.py). La ampliada va a la
 *  biblioteca, se importa y el clip pasa a usarla con el mismo encuadre (la escala del clip es sobre cubrir el lienzo,
 *  así que una foto de la misma forma y más grande sale igual de colocada y más nítida) */
function AmpliarFoto({ c, r, P, hacer }: { c: Clip; r: RecursoP; P: Proyecto; hacer: Hacer }) {
  const [estado, setEstado] = useState<string | null>(null);
  // el proyecto de ahora: el importar vuelve antes de que el medio nuevo esté en él
  const ahora = useRef(P); ahora.current = P;
  const igual = (a: string, b: string) => a.replace(/\//g, '\\').toLowerCase() === b.replace(/\//g, '\\').toLowerCase();
  const ampliar = async () => {
    setEstado('Ampliando. Unos segundos por foto');
    try {
      const x = await api<{ ruta?: string; error?: string }>('/api/imagenes/ampliar', { ruta: r.ruta });
      if (!x.ruta) { setEstado(x.error ?? 'No se pudo ampliar'); return; }
      setEstado('Importando la ampliada');
      await importarRutas([x.ruta]);
      let rid: string | undefined;
      for (let k = 0; k < 40 && !rid; k++) { rid = Object.entries(ahora.current.recursos).find(([, q]) => igual(q.ruta, x.ruta!))?.[0]; if (!rid) await new Promise((ok) => setTimeout(ok, 250)); }
      let hecho = false;
      hacer('Ampliar la foto', (sq) => {
        const y = buscar(sq, c.id); if (!rid || !y) return;
        y.recurso = rid; hecho = true;
      });
      setEstado(hecho ? 'Hecho. El clip usa la ampliada, que también está en Medios.' : 'La ampliada está en Medios. Ponla en el clip a mano.');
    } catch (e) { setEstado(textoError(e, 'ampliar la foto')); }
  };
  return (
    <>
      <button className="btn bajo claro ancho insp-igualar" data-prueba="imagen-ampliar" disabled={!!estado && estado.startsWith('Ampli')} onClick={() => void ampliar()}
        data-tip="Real-ESRGAN, en tu ordenador. La foto original no se toca">{Ic.varita(13)} Ampliar la foto ({r.medidas.ancho}×{r.medidas.alto})</button>
      {estado && <p className="nota insp-desc" data-prueba="imagen-ampliar-estado">{estado}</p>}
    </>
  );
}

/** La pieza de música del clip: tempo, compás y final real, y acabar con su final (MUS.FIN). Si la pieza se importó
 *  antes de estar analizada, el análisis se trae al abrir esta sección. */
function MusicaSec({ c, rid, P, fps, hacer, avisar }: { c: Clip; rid: string; P: Proyecto; fps: number; hacer: Hacer; avisar: (t: string) => void }) {
  const r = P.recursos[rid], M = r?.musica;
  const [buscado, setBuscado] = useState(false);
  const [alargando, setAlargando] = useState(false);
  useEffect(() => {
    if (M || buscado || !r) return;
    setBuscado(true);
    api<MusicaA>(`/api/musica/analisis?ruta=${encodeURIComponent(r.ruta)}`).then((A) => {
      hacer('Análisis de la música', (_, PP) => { const x = PP.recursos[rid]; if (x) x.musica = { tempo: A.tempo, metro: A.metro, downbeats: A.downbeats ?? [], final: A.final, final_claro: A.final_claro, tonalidad: A.tonalidad }; });
    }).catch(() => { /* no es de la biblioteca o aún sin analizar */ });
  }, [M, buscado, r, rid, hacer]);
  if (!M && !r) return null;
  const finClip = segundosDesde(c) + c.dur / fps;
  const acaba = M?.final !== undefined && Math.abs(finClip - M.final) < 1.5 / fps;
  const acabar = () => {
    let res: ReturnType<typeof acabarConFinal> | null = null;
    hacer('Acabar con su final', (sq, PP) => { res = acabarConFinal(sq, c.id, PP.recursos, fps); });
    const x = res as ReturnType<typeof acabarConFinal> | null;
    if (!x) return;
    if (!x.ok) avisar(x.motivo);
    else avisar(x.corta ? `La pieza es más corta que el vídeo. Entra a los ${(x.entrada).toFixed(1).replace('.', ',')} s y acaba con su final` : 'Acaba con su final, 0,35 s antes que el vídeo');
  };
  // más corta que el vídeo: se puede alargar repitiendo un tramo
  const finVideo = duracionPrincipal(P.secuencias[0]) - Math.round(0.35 * fps);
  const corta = M?.final !== undefined && M.final < (finVideo - (finVideo - c.en < 2 * fps ? 0 : c.en)) / fps - 0.05;
  const alargar = async () => {
    setAlargando(true);
    try {
      const { salto } = await api<{ salto: { a: number; b: number } | null }>(`/api/musica/salto?ruta=${encodeURIComponent(r!.ruta)}`);
      if (!salto) { avisar('Esta pieza no tiene un tramo que se pueda repetir sin que se note'); return; }
      let res: ReturnType<typeof alargarMusica> | null = null;
      hacer('Alargar la música', (sq, PP) => { res = alargarMusica(sq, c.id, PP.recursos, fps, salto); });
      const x = res as ReturnType<typeof alargarMusica> | null;
      if (x && !x.ok) avisar(x.motivo);
      else if (x) avisar(`Repite ${x.vueltas === 1 ? 'una vez' : `${x.vueltas} veces`} un tramo de ${(salto.b - salto.a).toFixed(1).replace('.', ',')} s y acaba con su final. Ajusta otra vez bajo la voz si lo tenías`);
    } catch (e: any) { avisar(textoError(e, 'alargar la música')); } finally { setAlargando(false); }
  };
  return (
    <Sec id="musica" titulo="Música">
      {M ? <>
        {M.tempo && <Dato n="Tempo" v={`${Math.round(M.tempo)} bpm${M.metro ? ` · ${M.metro}/4` : ''}`} />}
        {M.tonalidad && <Dato n="Tonalidad" v={M.tonalidad} />}
        {M.final !== undefined && <Dato n="Final" v={`${M.final_claro ? 'Claro' : 'En fundido'} a los ${tc(Math.round(M.final * fps), fps).slice(3)}`}
          tip={M.final_claro ? 'Donde la pieza ya ha caído, no su último golpe' : 'La pieza se apaga poco a poco. Suena peor como final de un vídeo'} />}
        <button className={`btn bajo ${acaba ? '' : 'claro'} ancho`} data-prueba="acabar-final" disabled={M.final === undefined} onClick={acabar}
          data-tip="La pieza acaba con su final real 0,35 s antes que el vídeo y empieza en un primer tiempo de compás">
          {acaba ? Ic.ok(13) : Ic.musica(13)} {acaba ? 'Acaba con su final' : 'Acabar con su final'}</button>
        {corta && (
          <button className="btn bajo claro ancho" data-prueba="alargar-musica" disabled={alargando} onClick={() => void alargar()}
            data-tip="Es más corta que el vídeo. Repite un tramo entre dos compases que suenan parecido, sin que se note, y acaba con su final">
            {alargando ? <span className="giro" /> : Ic.musica(13)} Alargar hasta el final del vídeo</button>
        )}
      </> : null}
    </Sec>
  );
}

/** Ajustar bajo la voz: la música baja sola donde se habla (rider) y queda como claves de volumen. Dice
 *  cuánto queda la voz por encima (MEZ.03) y avisa si la voz o la música se han movido desde el ajuste. */
function BajoLaVoz({ c, P, sec, buffers, hacer, avisar }: { c: Clip; P: Proyecto; sec: Secuencia; buffers?: () => Map<string, AudioBuffer> | undefined; hacer: Hacer; avisar: (t: string) => void }) {
  const [trabajando, setTrabajando] = useState(false);
  const R = c.rider, s = P.secuencias[0];
  const vieja = R && R.huella !== huellaVoz(s, c.id);
  const hayVoz = s.pistas.some((p) => p.papel === 'voz' && s.clips.some((x) => x.pista === p.id && x.en < c.en + c.dur && x.en + x.dur > c.en));
  const ajustar = async () => {
    const B = buffers?.(); if (!B) { avisar('El audio todavía se está cargando'); return; }
    setTrabajando(true);
    try {
      const r = await ajustarBajoLaVoz(P, sec, c.id, B);
      hacer('Ajustar bajo la voz', (sq) => {
        const x = buscar(sq, c.id); if (!x) return;
        x.volumen = r.claves;
        x.rider = { ...RIDER_CHARLA, huella: r.huella, mediana: r.despues.mediana, peor10: r.despues.peor10, base: r.base };
      });
      avisar(`La voz queda ${num(r.despues.mediana)} dB sobre la música (el 10 % peor, ${num(r.despues.peor10)}). Antes, ${num(r.antes.mediana)} y ${num(r.antes.peor10)}`);
    } catch (e: any) { avisar(textoError(e, 'ajustar la música bajo la voz')); }
    finally { setTrabajando(false); }
  };
  const quitar = () => hacer('Quitar el ajuste bajo la voz', (sq) => { const x = buscar(sq, c.id); if (!x) return; x.volumen = [[0, x.rider?.base ?? -14]]; delete x.rider; });
  return (
    <Sec id="bajo-voz" titulo="Bajo la voz">
      {R ? <>
        <Dato n="Voz sobre la música" v={`${num(R.mediana)} dB`} tip="Lo normal mientras hablas. Con 12 o más la voz se entiende bien" />
        <Dato n="El 10 % peor" v={`${num(R.peor10)} dB`} tip="Los momentos más justos. Mejor que no baje de 10" />
        {vieja && <p className="aviso-mal nota-c">La voz o la música se han movido desde el ajuste. Ajusta otra vez.</p>}
        <div className="fila-b">
          <button className={`btn bajo ${vieja ? '' : 'claro'}`} disabled={trabajando} data-prueba="ajustar-voz" onClick={() => void ajustar()}>{trabajando ? <span className="giro" /> : Ic.restaurar(13)} Ajustar otra vez</button>
          <button className="btn bajo claro" disabled={trabajando} data-prueba="quitar-ajuste" onClick={quitar}>Quitar</button>
        </div>
      </> : <>
        <p className="nota">La música baja sola donde hablas y vuelve en los huecos. Queda como puntos de volumen que puedes tocar.</p>
        <button className="btn bajo claro ancho" disabled={!hayVoz || trabajando} data-prueba="ajustar-voz" onClick={() => void ajustar()}
          data-tip={hayVoz ? 'La voz queda unos 14 dB por encima mientras hablas' : 'No hay voz debajo de este clip'}>
          {trabajando ? <span className="giro" /> : Ic.mezcla(13)} Ajustar bajo la voz</button>
      </>}
    </Sec>
  );
}
const num = (x: number) => String(Math.round(x * 10) / 10).replace('.', ',');

/** El inspector no se desborda nunca. Si lo que hay a la vista no cabe (alguien abre una
 *  sección, cambia de pestaña o una sección crece), se pliegan secciones de abajo arriba hasta que quepa. Nunca la
 *  primera de la pestaña ni la que se acaba de abrir. Plegadas siguen a un clic, con su resumen en la cabecera */
function useSinDesbordar(caja: React.RefObject<HTMLElement>) {
  useEffect(() => {
    const el = caja.current; if (!el) return;
    const ajustar = () => {
      let sobra = el.scrollHeight - el.clientHeight;
      if (sobra <= 1) return;
      const insp = el.querySelector('.insp'); if (!insp) return;
      const zona = insp.querySelector('.insp-pest-cuerpo') ?? insp;
      const abiertas = [...zona.querySelectorAll<HTMLElement>('.seccion:not(.cerrada)')];
      // la recién abierta se respeta; si no hay ninguna, la de arriba, para que siempre quede algo a la vista
      const reciente = performance.now() - ultimaAbierta.t < 2000 ? abiertas.find((x) => x.dataset.prueba === `sec-${ultimaAbierta.id}`) : undefined;
      const candidatas = abiertas.filter((x) => x !== (reciente ?? abiertas[0]));
      for (const x of candidatas.reverse()) {
        if (sobra <= 1) break;
        sobra -= x.querySelector<HTMLElement>('.seccion-cuerpo')?.offsetHeight ?? 0;
        plegandoSolo = true;
        try { x.querySelector<HTMLButtonElement>('.seccion-cab')?.click(); } finally { plegandoSolo = false; }
      }
    };
    // los observadores avisan antes de pintar, así no se llega a ver la barra de desplazamiento
    let dentro = false;
    const mirar = () => { if (dentro) return; dentro = true; try { ajustar(); } finally { dentro = false; } };
    const ro = new ResizeObserver(mirar); ro.observe(el);
    const mo = new MutationObserver(mirar); mo.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    mirar();
    return () => { ro.disconnect(); mo.disconnect(); };
  }, [caja]);
}

export function Inspector({ P, sel, hacer, estilos, fps, master, hayAudio, f, cabezal, irA, avisar, focoTexto, sec, buffers, previaAnim }: {
  P: Proyecto; sel: string[]; hacer: Hacer; estilos: Map<string, EstiloRotulo>; fps: number; master: number; hayAudio: boolean;
  f: number; cabezal?: () => number; irA: (f: number) => void; avisar: (t: string) => void; focoTexto?: { k?: string; n: number } | null;
  sec?: Secuencia; buffers?: () => Map<string, AudioBuffer> | undefined;
  /** Ver una animación de texto en el visor al pasar por ella (null, nada) */
  previaAnim?: (id: string, k: 'entra' | 'sale' | 'durante', tipo: string | null, campo?: 'animacion' | 'animTexto') => void;
}) {
  const [pest, setPest] = useState<'insp' | 'trans' | 'ia'>('insp');
  // el riel de Lua (inspector plegado) lo abre en la pestaña que se pulse
  useEffect(() => { const f = (e: Event) => setPest((e as CustomEvent<'insp' | 'trans' | 'ia'>).detail); window.addEventListener('lua-insp', f); return () => window.removeEventListener('lua-insp', f); }, []);
  // el encaje de la cara de los cortes suaves, aunque no esté elegido ese clip (efectos)
  useCorteSuave(P, hacer);
  const caja = useRef<HTMLElement>(null);
  useSinDesbordar(caja);
  useEffect(() => { if (focoTexto) setPest('trans'); }, [focoTexto]);
  const s = P.secuencias[0];
  const c = sel.length === 1 ? buscar(s, sel[0]) : undefined;
  const pista = c ? s.pistas.find((p) => p.id === c.pista) : undefined;
  const r = c?.recurso ? P.recursos[c.recurso] : undefined;
  const enlazado = c?.enlace ? buscar(s, c.enlace) : undefined;
  const dur = Math.max(0, ...s.clips.map((x) => x.en + x.dur));
  let cuerpo: JSX.Element;
  if (sel.length > 1) {
    const cs = sel.map((id) => buscar(s, id)).filter((x): x is Clip => !!x);
    const ini = Math.min(...cs.map((x) => x.en)), fin = Math.max(...cs.map((x) => x.en + x.dur));
    cuerpo = (
      <div className="insp">
        <div className="insp-cab"><span className="color" style={{ background: 'var(--azul-b)' }} /><b>{sel.length} clips</b><span className="insp-pista">Varios</span></div>
        {/* lo común de todos, editable de una vez (línea, editor/LineaVarios.tsx) */}
        <InspectorVarios P={P} cs={cs} hacer={hacer} fps={fps} avisar={avisar} sec={sec} buffers={buffers} />
      </div>
    );
  } else if (c && pista) {
    const [bg, bd] = colorPista(pista);
    const titulo = c.texto !== undefined ? c.texto.split('\n')[0] || 'Rótulo' : c.forma ? nombreForma(c.forma) : r?.nombre ?? (c.ajuste ? 'Capa de ajuste' : 'Clip');
    const desde = segundosDesde(c);
    const E = estilos.get(c.estilo ?? '');
    // cabos: un rótulo de plantilla enseña la descripción de la plantilla, no la del estilo que lleva debajo
    const descTexto = c.plantilla ? `Plantilla ${c.plantilla.nombre}. ${c.plantilla.explica ?? 'Guardada por ti, vale para todos los proyectos'}.` : E?.descripcion;
    // un rótulo va en tres pestañas que caben sin desplazarse: qué dice, cómo se ve y dónde va
    const textoSec = c.texto === undefined ? null : (
          <Sec id="texto" titulo="Texto">
            <textarea className="insp-texto" rows={2} aria-label="Texto del rótulo" data-prueba="texto-rotulo" value={c.texto} spellCheck={false}
              onChange={(e) => { const v = e.target.value; hacer('Escribir rótulo', (sq) => { const x = buscar(sq, c.id); if (x) x.texto = v; }, `txt-${c.id}`); }} />
            <Fila nombre="Estilo">
              <Desplegable className="campo peq" aria-label="Estilo" data-prueba="estilo-rotulo" value={c.estilo} data-tip={descTexto}
                onChange={(e) => { const v = e.target.value; hacer('Estilo del rótulo', (sq) => { const x = buscar(sq, c.id); if (x) { x.estilo = v; delete x.plantilla; } }); }}>
                {[...estilos.keys()].map((k) => <option key={k} value={k}>{nombreEstilo(k)}</option>)}
              </Desplegable>
            </Fila>
            <Fila nombre="Duración" valor={r1(c.dur / fps)} min={0.2} max={30} paso={0.1} texto={numTexto(r1(c.dur / fps), 0.1)} unidad="s" prueba="duracion" porDefecto={3}
              cambiar={(v) => hacer('Duración del rótulo', (sq) => { const x = buscar(sq, c.id); if (x) x.dur = Math.max(1, Math.round(v * fps)); }, `dur-${c.id}`)} />
            {descTexto && <p className="nota insp-desc" data-prueba="desc-rotulo">{descTexto}</p>}
          </Sec>
    );
    cuerpo = (
      <div className="insp" data-prueba="inspector-clip">
        <div className="insp-cab">
          <span className="color" style={{ background: bg, boxShadow: `inset 0 0 0 1.5px ${bd}` }} />
          <b data-tip={titulo}>{titulo}</b>
          <span className="insp-pista">{pista.nombre}</span>
        </div>
        {(() => {
          const datos = (
            <Sec id="datos" titulo="Datos">
              <Dato n="En la secuencia" v={`${tc(c.en, fps)}`} />
              <Dato n="Duración" v={tc(c.dur, fps)} />
              {r && r.tipo !== 'imagen' && <Dato n="Tramo del original" v={`${tc(Math.round(desde * fps), fps).slice(3)} a ${tc(Math.round(desde * fps + c.dur * (c.velocidad ?? 1)), fps).slice(3)}`} />}
              {r && <Dato n="Archivo" v={r.nombre} tip={r.ruta} />}
              {r?.tipo === 'imagen' && <Dato n="Original" v={`${r.medidas.ancho}×${r.medidas.alto}`} />}
              {r?.tipo === 'video' && <Dato n="Original" v={`${r.medidas.ancho}×${r.medidas.alto} · ${fpsTexto(r.medidas.fps)} f/s${r.medidas.hdr ? ' · HDR' : ''}`} />}
            </Sec>
          );
          const cruzado = pista.tipo === 'audio' && siguientePegado(P.secuencias[0], c.id) && (
            <Sec id="cruzado" titulo="Fundido cruzado">
              <p className="nota insp-desc">Con el clip que va pegado detrás. Uno baja mientras el otro sube.</p>
              <Fila nombre="Duración">
                <Desplegable className="campo peq" aria-label="Duración del fundido cruzado" data-prueba="cruzado-dur" defaultValue="1" id={`cruz-${c.id}`}>
                  {[0.5, 1, 2, 4].map((x) => <option key={x} value={String(x)}>{String(x).replace('.', ',')} s</option>)}
                </Desplegable>
              </Fila>
              <button className="btn bajo claro ancho insp-igualar" data-prueba="cruzado-hacer" onClick={() => {
                const x = Number((document.getElementById(`cruz-${c.id}`) as HTMLSelectElement | null)?.value ?? 1);
                let aviso: string | null = null;
                hacer('Fundido cruzado', (sq, PP) => { aviso = fundidoCruzado(sq, c.id, x, PP.recursos, fps); });
                if (aviso) avisar(aviso);
              }}>{Ic.transiciones(13)} Hacer el fundido cruzado</button>
            </Sec>
          );
          // cabos: también un compuesto (su velocidad corre lo de dentro, proyecto/compuesto.ts)
          const vel = ((r && r.tipo !== 'imagen') || !!c.compuesto) && c.texto === undefined && (pista.tipo === 'video' || !c.enlace)
            ? <Velocidad c={c} P={P} fps={fps} hacer={hacer} conAudio={pista.tipo === 'audio' || !!enlazado} /> : null;
          // Pestañas sin desplazamiento ni Más. En vídeo e imagen, cuatro grupos fijos (Imagen, Color, Audio y
          // Tiempo) con sus pestañas a la vista debajo; en lo demás, una fila. Cada pestaña cabe a 1280x650 (HOJA 0.3).
          // Quien añada una sección: en la pestaña y el grupo que le toquen. Si aun así no cabe, el inspector pliega solo
          // lo de abajo, con su título a la vista
          let pestanas: Pest[] = [];
          // texto: animación del texto, líneas y guardar como plantilla (editor/TextoInspector.tsx)
          if (c.texto !== undefined) {
            return <PestanasClip clave="texto" pestanas={[['texto', 'Texto', <>{textoSec}<GuardarPlantilla c={c} fps={fps} avisar={avisar} /></>], ['aspecto', 'Aspecto', <><RotuloSec c={c} E={E} estilos={estilos} hacer={hacer} /><LetraSec c={c} hacer={hacer} /><LineasSec c={c} estilos={estilos} hacer={hacer} /></>],
              ['animacion', 'Animación', <AnimTextoSec c={c} fps={fps} hacer={hacer} previa={previaAnim} />], ['posicion', 'Posición', <><Transformacion c={c} hacer={hacer} f={f} irA={irA} cabezal={cabezal} /><SeguirSec c={c} P={P} fps={fps} hacer={hacer} avisar={avisar} />{datos}</>]]} />;
          }
          // texto: una forma para explicar
          if (c.forma) return <PestanasClip clave="forma" pestanas={[['forma', 'Forma', <><FormaSec c={c} fps={fps} hacer={hacer} /><GuardarPlantilla c={c} fps={fps} avisar={avisar} /></>],
            ['animacion', 'Animación', <AnimTextoSec c={c} fps={fps} hacer={hacer} forma previa={previaAnim} />], ['posicion', 'Posición', <><Transformacion c={c} hacer={hacer} f={f} irA={irA} cabezal={cabezal} /><SeguirSec c={c} P={P} fps={fps} hacer={hacer} avisar={avisar} />{datos}</>]]} />;
          // la capa de ajuste solo tiene su color y sus efectos (color)
          // el color en cinco pestañas (Básico, HSL, Curvas, Ruedas y Look y zona, que junta LUT, zona y cámara), con un punto si
          // está tocada: así no hay un desplegable que esconda las demás
          const colorP = (o: { camara?: React.ReactNode; ajuste?: boolean }): Pest[] => paginasColor({ ajuste: o.ajuste }).map(([k, n]): Pest => {
            const comun = { c, hacer, f, irA, cabezal, avisar, ajuste: o.ajuste };
            const marca = (k === 'look' ? tocadoColor(c.correccion, 'lut') || tocadoColor(c.correccion, 'zona') : tocadoColor(c.correccion, k as SeccionColor)) ? ' •' : '';
            // Look y zona: el LUT, la zona y la cámara una debajo de otra, cada una con su título
            if (k === 'look') return [`color-${k}`, `${n}${marca}`, <>
              <ColorPestana {...comun} seccion="lut" />
              <ColorPestana {...comun} seccion="zona" />
              {o.camara && <ColorPestana {...comun} camara={o.camara} seccion="camara" />}</>, 'color'];
            return [`color-${k}`, `${n}${marca}`,
              <ColorPestana {...comun} camara={o.camara} seccion={k as SeccionColor}
                auto={k === 'basico' && !o.ajuste && hay('igualar_color') ? <ColorAuto c={c} P={P} fps={fps} hacer={hacer} avisar={avisar} /> : undefined} />, 'color'];
          });
          if (c.ajuste) return <PestanasClip clave="ajuste" pestanas={[...colorP({ ajuste: true }), ['efectos', 'Efectos', <EfectosSec c={c} hacer={hacer} f={f} irA={irA} cabezal={cabezal} />, 'imagen'], ['datos', 'Datos', datos, 'imagen']]} />;
          const capa = (r?.tipo === 'imagen' || (pista.tipo === 'video' && r)) ? pestanasCapa({ c, hacer, f, irA, cabezal }).map(([id, n, x]): Pest => [id, n, x, 'imagen']) : [];
          const velP: Pest | null = vel ? ['velocidad', c.velocidad ? `Velocidad ${String(c.velocidad).replace('.', ',')}×` : 'Velocidad', vel, 'tiempo'] : null;
          const animP: Pest = ['animacion', 'Animación', <AnimacionSec c={c} fps={fps} hacer={hacer} previa={previaAnim} />, 'tiempo'];
          // la transición de entrada, solo si hay un clip pegado delante con el que fundirse
          const trP: Pest[] = anteriorPegado(P.secuencias[0], c.id) ? [['transicion', 'Transición', <TransicionSec c={c} P={P} fps={fps} hacer={hacer} f={f} irA={irA} cabezal={cabezal} />, 'tiempo']] : [];
          if (r?.tipo === 'imagen') {
            // la imagen con los mismos grupos que el vídeo
            pestanas = [['encuadre', 'Encuadre', <><Transformacion c={c} hacer={hacer} f={f} irA={irA} cabezal={cabezal} antes={<EncajeImagen c={c} r={r} P={P} hacer={hacer} />} />{datos}</>, 'imagen'],
              ['efectos', 'Efectos', <EfectosSec c={c} hacer={hacer} f={f} irA={irA} cabezal={cabezal} />, 'imagen'],
              ...(hay('foto3d') || c.foto3d ? [['foto3d', 'En 3D', <Foto3DSec c={c} rid={c.recurso!} r={r} hacer={hacer} avisar={avisar} />, 'imagen'] as Pest] : []), ...capa,
              ...colorP({}),
              animP, ...trP];
          } else if (pista.tipo === 'video') {
            pestanas = [['encuadre', 'Encuadre', <><Transformacion c={c} hacer={hacer} f={f} irA={irA} cabezal={cabezal} /><Recorte c={c} hacer={hacer} />{datos}</>, 'imagen'],
              ['efectos', 'Efectos', <EfectosSec c={c} hacer={hacer} f={f} irA={irA} cabezal={cabezal} />, 'imagen'], ...capa];
            if (c.recurso && r?.tipo === 'video') pestanas.push(['arreglos', 'Arreglos', <ModelosPestana c={c} P={P} fps={fps} hacer={hacer} avisar={avisar} cabezal={cabezal} />, 'imagen']);
            // el color de la cámara va primero dentro de Color, como en la cadena (color)
            pestanas.push(...colorP({ camara: r && c.recurso ? <EntradaColorSec rid={c.recurso} r={r} hacer={hacer} /> : undefined }));
            if (enlazado) {
              pestanas.push(['audio', 'Volumen', <><Audio c={enlazado} fps={fps} hacer={hacer} titulo="Su audio" /><SonoridadClip cs={[enlazado]} sec={sec} buffers={buffers} fps={fps} hacer={hacer} avisar={avisar} papel="voz" /><IgualarVoz P={P} sec={sec} buffers={buffers} fps={fps} hacer={hacer} avisar={avisar} /></>, 'audio'],
                ['ecualizar', 'Ecualizar', <Ecualiza c={enlazado} papel="voz" hacer={hacer} />, 'audio']);
              if (enlazado.recurso) pestanas.push(['voz', 'Voz', <>{hay('mejorar_voz') && <MejoraVozSec rid={enlazado.recurso} P={P} hacer={hacer} avisar={avisar} />}<VocesSec c={enlazado} P={P} hacer={hacer} avisar={avisar} /></>, 'audio']);
            }
            if (velP) pestanas.push(velP);
            pestanas.push(animP, ...trP);
          } else if (pista.papel === 'voz') {
            pestanas = [['audio', 'Volumen', <><Audio c={c} fps={fps} hacer={hacer} /><SonoridadClip cs={[c]} sec={sec} buffers={buffers} fps={fps} hacer={hacer} avisar={avisar} papel="voz" /><IgualarVoz P={P} sec={sec} buffers={buffers} fps={fps} hacer={hacer} avisar={avisar} />{cruzado}{datos}</>, 'audio'],
              ['ecualizar', 'Ecualizar', <Ecualiza c={c} papel={pista.papel} hacer={hacer} />, 'audio']];
            if (c.recurso) pestanas.push(['voz', 'Voz', <>{hay('mejorar_voz') && <MejoraVozSec rid={c.recurso} P={P} hacer={hacer} avisar={avisar} />}<VocesSec c={c} P={P} hacer={hacer} avisar={avisar} /></>, 'audio']);
            if (velP) pestanas.push(velP);
          } else {
            if (r) pestanas.push(['musica', pista.papel === 'musica' ? 'Música' : 'Bajo la voz', <>{r.musica && <MusicaSec c={c} rid={c.recurso!} P={P} fps={fps} hacer={hacer} avisar={avisar} />}{r.musica && <EncajarMusicaSec c={c} P={P} fps={fps} hacer={hacer} avisar={avisar} />}
              {sec && <BajoLaVoz c={c} P={P} sec={sec} buffers={buffers} hacer={hacer} avisar={avisar} />}</>, 'audio']);
            pestanas.push(['audio', 'Volumen', <><Audio c={c} fps={fps} hacer={hacer} /><SonoridadClip cs={[c]} sec={sec} buffers={buffers} fps={fps} hacer={hacer} avisar={avisar} papel={pista.papel} />{cruzado}{datos}</>, 'audio']);
            pestanas.push(['ecualizar', 'Ecualizar', <Ecualiza c={c} papel={pista.papel} hacer={hacer} />, 'audio']);
            if (c.recurso) pestanas.push(['voz', 'Voz', <VocesSec c={c} P={P} hacer={hacer} avisar={avisar} />, 'audio']);   // voces: aislar o quitar la voz
            if (velP) pestanas.push(velP);
          }
          return <PestanasClip clave={`${pista.tipo}-${pista.papel ?? ''}-${r?.tipo ?? ''}`} pestanas={pestanas} />;
        })()}
      </div>
    );
  } else {
    const n = (t: string) => s.clips.filter((x) => s.pistas.find((p) => p.id === x.pista)?.tipo === t).length;
    const nv = n('video'), na = s.clips.filter((x) => s.pistas.find((p) => p.id === x.pista)?.tipo === 'audio' && !x.enlace).length, nt = n('texto');
    const partes = [nv && `${nv} de vídeo`, na && `${na} de audio`, nt && `${nt} ${nt === 1 ? 'rótulo' : 'rótulos'}`].filter(Boolean).join(', ');
    cuerpo = (
      <div className="insp">
        <div className="insp-cab"><span className="color" style={{ background: 'var(--sup2)', boxShadow: 'inset 0 0 0 1.5px var(--linea)' }} /><b data-tip={P.nombre}>{P.nombre}</b><span className="insp-pista">Proyecto</span></div>
        <Sec id="proyecto" titulo="Proyecto">
          {/* formato, resolución, cadencia y vídeo de otra forma, que se cambian aquí (entrega, 0.2) */}
          <AjustesSecuencia P={P} hacer={hacer} avisar={avisar} />
          <Dato n="Duración" v={duracionF(dur, fps)} tip={tc(dur, fps)} />
          <Dato n="Clips" v={s.clips.length ? partes || s.clips.length : 'Ninguno'} />
          <Dato n="Volumen final" v={hayAudio ? 'Igualado para redes' : 'Sin sonido todavía'}
            tip={hayAudio ? `Toda la mezcla se lleva a −14 LUFS, lo que piden Instagram y TikTok, con ${dbTexto(master)} y un limitador. Suena igual al exportar` : undefined} />
        </Sec>
        <Sec id="datos-p" titulo="Datos">
          <Dato n="Tamaño" v={`${s.formato.ancho}×${s.formato.alto}`} />
          <Dato n="Fotogramas por segundo" v={fpsTexto(fps)} />
          <Dato n="Ganancia del máster" v={hayAudio ? dbTexto(master) : 'Sin audio'} tip="Lo que sube o baja la mezcla para quedar a −14 LUFS" />
          <Dato n="Techo" v="−1,5" tip="Pico real del archivo, en dBTP. El limitador trabaja 1 dB más abajo para que la compresión AAC no lo pase" />
        </Sec>
        <p className="nota insp-nota">Elige un clip en la línea de tiempo para ver sus ajustes. Los atajos, con el botón Atajos de la línea de tiempo o F1.</p>
      </div>
    );
  }
  return (
    <aside className="inspector" aria-label="Inspector" ref={caja}>
      <div className="pestanas-t" role="tablist">
        <button className={pest === 'insp' ? 'sel' : ''} role="tab" aria-selected={pest === 'insp'} data-prueba="pest-inspector" onClick={() => setPest('insp')}>Inspector</button>
        <button className={pest === 'trans' ? 'sel' : ''} role="tab" aria-selected={pest === 'trans'} data-prueba="pest-transcripcion" onClick={() => setPest('trans')}>Transcripción</button>
        <button className={pest === 'ia' ? 'sel' : ''} role="tab" aria-selected={pest === 'ia'} data-prueba="pest-ia" onClick={() => setPest('ia')}>IA</button>
      </div>
      {pest === 'ia' ? <div className="panel-ia"><ConectarIA estrecho /></div>
        : pest === 'insp' ? cuerpo : <Transcripcion P={P} hacer={hacer} f={f} irA={irA} estilos={estilos} avisar={avisar} foco={focoTexto} />}
    </aside>
  );
}
