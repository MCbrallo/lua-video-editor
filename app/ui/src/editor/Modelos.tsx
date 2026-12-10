// Lua · funciones con modelos en el editor. La pestaña Arreglos del inspector de un clip de vídeo
// (limpiar y estabilizar, quitar el fondo, seguir una zona e igualar el color), la opción de cámara lenta suave en
// Velocidad y la cola de trabajos que los prepara en el servidor (servidor/modelos_srv.py). Lo preparado se apunta en
// el clip (Clip.modelos) con su paso de deshacer y lo pinta pintar() como todo lo demás (motor/modelos.ts).
import { igualarTodosA } from './colorAuto';
import { hay } from '../funciones';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Seccion from '../ui/Seccion';
import Fila, { numTexto } from '../ui/Fila';
import Desplegable from '../ui/Desplegable';
import { api } from '../api';
import { textoError } from '../ui/explicar';
import { Ic } from './iconos';
import { clip as buscar } from '../proyecto/ops';
import type { Clip, Proyecto, RecursoP, SecuenciaP } from '../proyecto/modelo';
import {
  aplicarSeguimiento, arreglosCambiados, destinosSeguir, idPreparado, igualarColor, limpios, listos, mascaraActiva, ponerBasico,
  tramoFuente, tramoPreparar, varianteActiva, type Arreglos, type EstadColor, type ModelosClip, type Preparado,
} from '../motor/modelos';
import { ElegirZona } from './ModelosVisor';
import { FaltaComponente, useComponentes } from './componentes';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;
type Tipo = 'variante' | 'fondo' | 'seguir';
export interface TrabajoM {
  id: string; clave: string; tipo: Tipo; rid: string; estado: 'cola' | 'trabajando' | 'hecho' | 'error'; avance: number; fase: string;
  a: number; b: number; error?: string; vista?: number; motor?: string; resultado?: Preparado & { puntos?: number[][]; rastreador?: string; motor?: string };
}

// ---- La cola, compartida por todo el editor ---------------------------------------------------------------------
// Vive fuera de los componentes: si el usuario elige otro clip mientras se prepara, el trabajo sigue y al acabar se apunta
// en su clip con el `hacer` del editor (useModelos lo deja aquí)

const trabajos = new Map<string, TrabajoM>();
const alAcabar = new Map<string, (t: TrabajoM, hacer: Hacer) => void>();
const oyentes = new Set<() => void>();
let version = 0;
let hacerActual: Hacer | null = null;
let reloj: number | null = null;
const avisar = () => { version++; oyentes.forEach((f) => f()); };
const suscribir = (f: () => void) => { oyentes.add(f); return () => { oyentes.delete(f); }; };
const vivo = (t?: TrabajoM) => !!t && (t.estado === 'cola' || t.estado === 'trabajando');

function vigilar() {
  if (reloj !== null) return;
  reloj = window.setInterval(async () => {
    const ids = [...trabajos.values()].filter(vivo).map((t) => t.id);
    if (!ids.length) { clearInterval(reloj!); reloj = null; return; }
    try {
      const r = await api<{ trabajos: TrabajoM[] }>(`/api/modelos/trabajos?ids=${ids.join(',')}`);
      for (const t of r.trabajos) acabar(t);
      avisar();
    } catch { /* el servidor se reinicia: se vuelve a preguntar */ }
  }, 700);
}

function acabar(t: TrabajoM) {
  const antes = trabajos.get(t.id);
  trabajos.set(t.id, t);
  if (t.estado === 'hecho' && antes?.estado !== 'hecho' || t.estado === 'hecho' && !antes) {
    if (t.tipo !== 'seguir') listos.add(`${t.rid}~${t.clave}`);
    const f = alAcabar.get(t.id); alAcabar.delete(t.id);
    if (f && hacerActual) f(t, hacerActual);
  }
  if (t.estado === 'error') alAcabar.delete(t.id);
}

/** Pide un trabajo al servidor. `fin` lo apunta en el proyecto cuando acaba (también si ya estaba hecho) */
export async function pedir(cuerpo: { tipo: Tipo; rid: string; a: number; b: number; params: Record<string, unknown>; base?: string | null },
  fin?: (t: TrabajoM, hacer: Hacer) => void): Promise<TrabajoM> {
  const t = await api<TrabajoM>('/api/modelos/trabajo', cuerpo);
  if (fin) alAcabar.set(t.id, fin);
  trabajos.delete(t.id);
  acabar(t); avisar(); vigilar();
  return t;
}
export const cancelar = (id: string) => api('/api/modelos/cancelar', { id }).then(() => { const t = trabajos.get(id); if (t) { trabajos.set(id, { ...t, estado: 'error', error: 'Cancelado' }); alAcabar.delete(id); avisar(); } });
function useCola() { useSyncExternalStore(suscribir, () => version); return trabajos; }

/** El último trabajo de un tipo para el tramo [a, b] de un medio (vivo, hecho o con error). Así se ve aunque se elija
 *  otro clip y se vuelva */
function trabajoDe(T: Map<string, TrabajoM>, rid: string, tipo: Tipo, a: number, b: number) {
  return [...T.values()].reverse().find((t) => t.rid === rid && t.tipo === tipo && Math.abs(t.a - a) < 2e-3 && Math.abs(t.b - b) < 2e-3);
}
/** El error de un trabajo para enseñarlo, salvo si lo paró el usuario */
// con la voz de ui/explicar.tsx, pero sin pasar por explicar(): se llama al pintar y apuntaría en el registro cada vez
const errorDe = (t?: TrabajoM) => (t?.estado === 'error' && t.error !== 'Cancelado' ? `No se ha podido prepararlo. ${t.error}` : '');

/** Editor: lo que hay en la caché de lo preparado en el proyecto. Devuelve un número que cambia cuando cambia, para
 *  volver a compilar. Lo que falta (caché podada) se prepara otra vez con los mismos ajustes */
export function useModelos(P: Proyecto, hacer: Hacer): number {
  hacerActual = hacer;
  const v = useSyncExternalStore(suscribir, () => version);
  const mirados = useRef(new Set<string>());
  useEffect(() => {
    const pedidos: { id: string; c: Clip; cual: 'variante' | 'fondo'; p: Preparado }[] = [];
    for (const s of P.secuencias) for (const c of s.clips) {
      if (!c.recurso || !c.modelos) continue;
      if (c.modelos.variante) pedidos.push({ id: idPreparado(c.recurso, c.modelos.variante), c, cual: 'variante', p: c.modelos.variante });
      if (c.modelos.fondo?.hecho) pedidos.push({ id: idPreparado(c.recurso, c.modelos.fondo.hecho), c, cual: 'fondo', p: c.modelos.fondo.hecho });
    }
    const nuevos = pedidos.filter((x) => !mirados.current.has(x.id) && !listos.has(x.id));
    if (!nuevos.length) return;
    nuevos.forEach((x) => mirados.current.add(x.id));
    void api<{ listos: string[] }>(`/api/modelos/listos?claves=${nuevos.map((x) => x.id).join(',')}`).then(async (r) => {
      r.listos.forEach((x) => listos.add(x));
      avisar();
      // lo que se podó de la caché, otra vez: primero las variantes, luego las máscaras que van sobre ellas
      for (const x of nuevos.filter((y) => !listos.has(y.id)).sort((a, b) => (a.cual === 'variante' ? 0 : 1) - (b.cual === 'variante' ? 0 : 1))) {
        const params = x.p.params ?? (x.cual === 'variante' ? limpios((x.p as ModelosClip['variante'])?.arreglos) as Record<string, unknown> : {});
        try { await pedir({ tipo: x.cual, rid: x.c.recurso!, a: x.p.a, b: x.p.b, params, base: x.p.base ?? null }); }
        catch { mirados.current.delete(x.id); }      // una máscara cuya variante aún se prepara: en la próxima vuelta
      }
    }).catch(() => nuevos.forEach((x) => mirados.current.delete(x.id)));
  }, [P, v]);
  return v;
}

// ---- Piezas de la pestaña ----------------------------------------------------------------------------------------

/** Qué hay en el Python de los modelos (para avisar del tamaño de lo que se baja la primera vez) */
type Sonda = { pesos?: Record<string, boolean>; mb?: Record<string, number>; ort?: string[]; cuda?: boolean; torch?: string | null; vidstab?: boolean; error?: string };
let sondaP: Promise<Sonda> | null = null;
function useSonda() {
  const [s, setS] = useState<Sonda | null>(null);
  useEffect(() => { sondaP ??= api<Sonda>('/api/modelos/estado').catch((e) => ({ error: String(e?.message ?? e) })); void sondaP.then(setS); }, []);
  return s;
}
function bajar(s: Sonda | null, nombre: string): string {
  if (!s?.mb || s.pesos?.[nombre]) return '';
  return ` La primera vez baja unos ${s.mb[nombre]} MB.`;
}

const TOKEN = typeof location === 'undefined' ? '' : new URLSearchParams(location.hash.slice(1)).get('t') ?? '';

/** Barra de avance con la fase, el botón de parar y, si la hay, la imagen del avance */
function Progreso({ t, vista }: { t: TrabajoM; vista?: boolean }) {
  return (
    <div className="mod-prog" data-prueba={`mod-progreso-${t.tipo}`}>
      {vista && t.vista && <img className="mod-vista" alt="Avance" src={`/api/modelos/vista/${t.id}?t=${encodeURIComponent(TOKEN)}&v=${t.vista}`} />}
      <div className="vl-barra"><span style={{ width: `${Math.round(t.avance * 100)}%` }} /></div>
      <div className="mod-prog-fila">
        <span className="nota">{t.estado === 'cola' ? 'Esperando su turno' : `${t.fase} · ${Math.round(t.avance * 100)} %`}</span>
        <button className="btn mini" data-tip="Parar" aria-label="Parar" onClick={() => void cancelar(t.id)}>{Ic.cerrar(12)}</button>
      </div>
    </div>
  );
}

const mmss = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;
let abiertaM = 'limpiar';

/** Una sección de la pestaña. Solo una abierta a la vez, así la pestaña cabe sin desplazarse */
function SecM({ id, titulo, abierta, abrir, resumen, children }: { id: string; titulo: string; abierta: string; abrir: (id: string) => void; resumen?: string; children: React.ReactNode }) {
  return <Seccion titulo={titulo} abierta={abierta === id} prueba={`sec-mod-${id}`} resumen={abierta === id ? undefined : resumen} onCambiar={(a) => abrir(a ? id : '')}>{children}</Seccion>;
}

// ---- Limpiar y estabilizar ---------------------------------------------------------------------------------------

const ESTAB: [string, string][] = [['0', 'No'], ['8', 'Suave'], ['15', 'Media'], ['30', 'Fuerte']];
const BORDES: [string, string][] = [['ampliar', 'Ampliar lo justo'], ['bordes', 'Rellenar con el borde'], ['negro', 'Dejar en negro']];
const PARPADEO: [string, string][] = [['0', 'No'], ['5', 'Suave'], ['11', 'Fuerte']];
const RUIDO: [string, string][] = [['0', 'No'], ['1', 'Poco'], ['2', 'Medio'], ['3', 'Mucho'], ['2f', 'Medio, más fino y lento']];

/** Prepara la variante con los arreglos del clip (y la cámara lenta, si la lleva) y la apunta al acabar */
export function prepararArreglos(c: Clip, P: Proyecto, fps: number, ar: Arreglos) {
  const r = P.recursos[c.recurso!], [a, b] = tramoPreparar(c, r, fps), params = limpios(ar);
  return pedir({ tipo: 'variante', rid: c.recurso!, a, b, params: params as Record<string, unknown> }, (t, hacer) => hacer('Arreglos preparados', (sq) => {
    const x = buscar(sq, c.id); if (!x || !t.resultado) return;
    x.modelos = { ...(x.modelos ?? {}), variante: { clave: t.clave, a: t.resultado.a, b: t.resultado.b, fps: t.resultado.fps, arreglos: params, params: params as Record<string, unknown> } };
  }));
}

function Limpiar({ c, P, fps, hacer, T, sonda, error }: { c: Clip; P: Proyecto; fps: number; hacer: Hacer; T: Map<string, TrabajoM>; sonda: Sonda | null; error: (e: unknown) => void }) {
  const ar = c.modelos?.arreglos ?? {}, va = varianteActiva(c, fps), cambiado = arreglosCambiados(c);
  const poner = (x: Arreglos, et: string) => hacer(et, (sq) => { const y = buscar(sq, c.id); if (y) y.modelos = { ...(y.modelos ?? {}), arreglos: { ...(y.modelos?.arreglos ?? {}), ...x } }; });
  const [ta, tb] = tramoPreparar(c, P.recursos[c.recurso!], fps);
  const t = trabajoDe(T, c.recurso!, 'variante', ta, tb);
  const nada = !Object.keys(limpios(ar)).length;
  const preparar = async () => {
    try { await prepararArreglos(c, P, fps, ar); }
    catch (e) { error(e); }
  };
  const quitar = () => hacer('Sin arreglos', (sq) => { const y = buscar(sq, c.id); if (y?.modelos) { delete y.modelos.variante; delete y.modelos.arreglos; } });
  const estado = vivo(t) ? null : va && !cambiado ? 'Se ve con los arreglos. El original no se toca.'
    : va && cambiado ? 'Has cambiado algo. Se ve como se preparó hasta que lo prepares otra vez.'
    : c.modelos?.variante && !cambiado ? 'Preparado, pero ya no está en la caché o el tramo cambió. Prepáralo otra vez.'
    : nada ? '' : 'Se prepara una vez el tramo del clip y después se edita como siempre.';
  return (
    <>
      {hay('estabilizar') && <Fila nombre="Estabilizar" tip="Quita el temblor de la cámara. Más fuerte, más quieto, pero amplía más">
        <Desplegable className="campo peq" aria-label="Estabilizar" data-prueba="mod-estab" value={String(ar.estabilizar?.suavidad ?? 0)}
          onChange={(e) => { const v = Number(e.target.value); poner({ estabilizar: v ? { suavidad: v, recorte: ar.estabilizar?.recorte ?? 'ampliar' } : undefined }, v ? 'Estabilizar' : 'Sin estabilizar'); }}>
          {ESTAB.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
        </Desplegable>
      </Fila>}
      {ar.estabilizar && (
        <Fila nombre="Bordes" tip="Al corregir el temblor se mueven los bordes. Ampliar lo justo los esconde">
          <Desplegable className="campo peq" aria-label="Bordes al estabilizar" data-prueba="mod-bordes" value={ar.estabilizar.recorte}
            onChange={(e) => poner({ estabilizar: { ...ar.estabilizar!, recorte: e.target.value as 'ampliar' } }, 'Bordes al estabilizar')}>
            {BORDES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
          </Desplegable>
        </Fila>
      )}
      <Fila nombre="Parpadeo" tip="Iguala el brillo que sube y baja de un fotograma a otro (luces de casa, pantallas, timelapse)">
        <Desplegable className="campo peq" aria-label="Quitar parpadeo" data-prueba="mod-parpadeo" value={String(ar.parpadeo ?? 0)}
          onChange={(e) => poner({ parpadeo: Number(e.target.value) || undefined }, 'Quitar parpadeo')}>
          {PARPADEO.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
        </Desplegable>
      </Fila>
      <Fila nombre="Ruido" tip="Quita el grano de poca luz. Más, más limpio pero menos detalle">
        <Desplegable className="campo peq" aria-label="Quitar ruido" data-prueba="mod-ruido" value={ar.ruido?.nivel ? `${ar.ruido.nivel}${ar.ruido.fino ? 'f' : ''}` : '0'}
          onChange={(e) => { const v = e.target.value; poner({ ruido: v === '0' ? undefined : { nivel: parseInt(v, 10), ...(v.endsWith('f') ? { fino: true } : {}) } }, 'Quitar ruido'); }}>
          {RUIDO.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
        </Desplegable>
      </Fila>
      {vivo(t) ? <Progreso t={t!} /> : (errorDe(t) || estado || (ar.estabilizar && sonda?.vidstab === false)) && <p className="nota insp-desc">{errorDe(t) || estado}{ar.estabilizar && sonda && sonda.vidstab === false ? ' Este ffmpeg no trae vidstab: se estabiliza con flujo óptico.' : ''}</p>}
      {!vivo(t) && (nada && c.modelos?.variante
        ? <button className="btn bajo claro ancho insp-igualar" data-prueba="mod-quitar" onClick={quitar}>{Ic.restaurar(13)} Volver al original</button>
        : <button className="btn bajo claro ancho insp-igualar" data-prueba="mod-preparar" data-tip="Se prepara una vez el tramo del clip y después se edita como siempre" disabled={nada || (!!va && !cambiado)} onClick={() => void preparar()}>{Ic.ok(13)} Preparar</button>)}
    </>
  );
}

// ---- Quitar el fondo ---------------------------------------------------------------------------------------------

/** smash: quitar el fondo de un clip sin la pestaña (recetas y API para IAs). Lo mismo que el botón Calcular
 *  de la pestaña, con la calidad que traiga el clip. Devuelve el trabajo, que acaba solo y lo apunta en el proyecto */
export async function quitarFondoDe(c: Clip, r: RecursoP, fps: number): Promise<TrabajoM> {
  const calidad = c.modelos?.fondo?.calidad ?? 'rapida', [a, b] = tramoPreparar(c, r, fps), params = { calidad, trozo: 10 }, id = c.id;
  return pedir({ tipo: 'fondo', rid: c.recurso!, a, b, params, base: null }, (tt, h) => h('Fondo quitado', (sq) => {
    const y = sq.clips.find((x) => x.id === id); if (!y || !tt.resultado) return;
    y.modelos = { ...(y.modelos ?? {}), fondo: { calidad, ...(y.modelos?.fondo ?? {}), activo: true, hecho: { clave: tt.clave, a: tt.resultado.a, b: tt.resultado.b, fps: tt.resultado.fps, base: null, params } } };
  }));
}
/** smash: los trabajos de los modelos, para esperar a que acaben desde fuera */
export const trabajosModelos = () => [...trabajos.values()];

function Fondo({ c, P, fps, hacer, T, error }: { c: Clip; P: Proyecto; fps: number; hacer: Hacer; T: Map<string, TrabajoM>; error: (e: unknown) => void }) {
  const fo = c.modelos?.fondo, calidad = fo?.calidad ?? 'rapida', activa = mascaraActiva(c, fps), va = varianteActiva(c, fps);
  const [ta, tb] = va ? [va.a, va.b] : tramoPreparar(c, P.recursos[c.recurso!], fps);
  const t = trabajoDe(T, c.recurso!, 'fondo', ta, tb);
  const poner = (x: Partial<NonNullable<ModelosClip['fondo']>>, et: string, unir?: string) => hacer(et, (sq) => {
    const y = buscar(sq, c.id); if (!y) return;
    y.modelos = { ...(y.modelos ?? {}), fondo: { calidad: 'rapida', activo: true, ...(y.modelos?.fondo ?? {}), ...x } };
  }, unir);
  const calcular = async () => {
    const a = ta, b = tb, params = { calidad, trozo: 10 };
    try {
      await pedir({ tipo: 'fondo', rid: c.recurso!, a, b, params, base: va?.clave ?? null }, (tt, h) => h('Fondo quitado', (sq) => {
        const y = buscar(sq, c.id); if (!y || !tt.resultado) return;
        y.modelos = { ...(y.modelos ?? {}), fondo: { calidad, ...(y.modelos?.fondo ?? {}), activo: true, hecho: { clave: tt.clave, a: tt.resultado.a, b: tt.resultado.b, fps: tt.resultado.fps, base: va?.clave ?? null, params } } };
      }));
    } catch (e) { error(e); }
  };
  const e = useComponentes(), comp = calidad === 'fina' ? 'fondo_fino' : 'fondo_rapido';
  const puesto = e?.componentes.find((x) => x.id === comp)?.estado === 'puesto', lento = !!e && (calidad === 'fina' ? !e.usa || !!e.tarjetas.find((x) => x.nombre === e.usa)?.integrada : !e.usa);
  const nota = activa ? `${t?.motor ?? t?.resultado?.motor ? `Hecho con ${t!.motor ?? t!.resultado!.motor}. ` : ''}Lo de debajo en la línea de tiempo se ve detrás.`
    : fo?.hecho ? 'La máscara es de otro tramo o de otros arreglos. Calcúlala otra vez.'
    : `Calcula una máscara de la persona en cada fotograma.${lento ? ` ${e!.usa ? `Con ${e!.usa}` : 'Sin tarjeta gráfica'} esta calidad va despacio.` : ''}`;
  return (
    <>
      <Fila nombre="Calidad" tip="Rápida va bien para una persona hablando. Fina cuida más el pelo y los bordes y tarda más">
        <Desplegable className="campo peq" aria-label="Calidad al quitar el fondo" data-prueba="mod-fondo-calidad" value={calidad} disabled={vivo(t)}
          onChange={(e) => poner({ calidad: e.target.value as 'rapida' }, 'Calidad del fondo')}>
          <option value="rapida">Rápida</option>
          <option value="fina">Fina, más lenta</option>
        </Desplegable>
      </Fila>
      {activa && <>
        <Fila nombre="Fondo">
          <Desplegable className="campo peq" aria-label="Fondo" data-prueba="mod-fondo-activo" value={fo?.activo ? (fo.invertir ? 'inv' : 'si') : 'no'}
            onChange={(e) => { const v = e.target.value; poner({ activo: v !== 'no', invertir: v === 'inv' }, v === 'no' ? 'Fondo visible' : 'Fondo quitado'); }}>
            <option value="si">Quitado</option>
            <option value="inv">Quitar la persona</option>
            <option value="no">Visible</option>
          </Desplegable>
        </Fila>
        <Fila nombre="Borde" valor={fo?.borde ?? 0.3} min={0} max={1} paso={0.01} texto={`${numTexto(Math.round((fo?.borde ?? 0.3) * 100))} %`} porDefecto={0.3} prueba="mod-fondo-borde"
          tip="Suave deja el borde como sale del modelo. Duro lo limpia" cambiar={(v) => poner({ borde: Math.round(v * 100) / 100 }, 'Borde del fondo', `mod-borde-${c.id}`)} />
        <Fila nombre="Bordes del vídeo" valor={fo?.bordes ?? 0.06} min={0} max={0.25} paso={0.01} texto={`${numTexto(Math.round((fo?.bordes ?? 0.06) * 100))} %`} porDefecto={0.06} prueba="mod-fondo-bordes"
          tip="Si el vídeo no llena el cuadro, sus bordes cortan a la persona con una línea recta. Esto los funde. A cero, como antes" cambiar={(v) => poner({ bordes: Math.round(v * 100) / 100 }, 'Fundir los bordes del vídeo', `mod-bordes-${c.id}`)} />
      </>}
      {vivo(t) ? <Progreso t={t!} vista /> : (puesto || activa || errorDe(t)) && <p className="nota insp-desc">{errorDe(t) || nota}</p>}
      {!vivo(t) && !!e && !puesto && <FaltaComponente id={comp} />}
      {!vivo(t) && puesto && <button className="btn bajo claro ancho insp-igualar" data-prueba="mod-fondo" disabled={!!activa && fo?.hecho?.params?.calidad === calidad} onClick={() => void calcular()}>
        {Ic.mascara(13)} {activa ? 'Calcular otra vez' : 'Quitar el fondo'}</button>}
    </>
  );
}

// ---- Seguir una zona ---------------------------------------------------------------------------------------------

function Seguir({ c, P, fps, hacer, T, cabezal, error, avisarTxt }: { c: Clip; P: Proyecto; fps: number; hacer: Hacer; T: Map<string, TrabajoM>; cabezal?: () => number; error: (e: unknown) => void; avisarTxt: (t: string) => void }) {
  const seg = c.modelos?.seguimiento, s = P.secuencias[0];
  const [eligiendo, setEligiendo] = useState(false);
  const [destino, setDestino] = useState('');
  const va0 = varianteActiva(c, fps), [ta, tb] = va0 ? [va0.a, va0.b] : tramoPreparar(c, P.recursos[c.recurso!], fps);
  const t = trabajoDe(T, c.recurso!, 'seguir', ta, tb);
  const destinos = destinosSeguir(s, c);
  const dest = destinos.some((x) => x.id === destino) ? destino : destinos[0]?.id ?? '';
  const empezar = async (caja: [number, number, number, number], f: number) => {
    setEligiendo(false);
    const va = va0, a = ta, b = tb;
    const t0 = tramoFuente(c, fps)[0] + (f - c.en) / fps * (c.velocidad ?? 1);
    try {
      await pedir({ tipo: 'seguir', rid: c.recurso!, a, b, params: { t0: Math.round(t0 * 1000) / 1000, caja: caja.map((v) => Math.round(v * 10000) / 10000) }, base: va?.clave ?? null },
        (tt, h) => h('Zona seguida', (sq) => {
          const y = buscar(sq, c.id); if (!y || !tt.resultado?.puntos) return;
          y.modelos = { ...(y.modelos ?? {}), seguimiento: { a: tt.resultado.a, b: tt.resultado.b, t0, caja, puntos: tt.resultado.puntos, rastreador: tt.resultado.rastreador } };
        }));
    } catch (e) { error(e); }
  };
  const aplicar = () => {
    let n = 0;
    hacer('Seguir la zona', (sq, PP) => { n = aplicarSeguimiento(sq, PP, c.id, dest, fps); });
    avisarTxt(n ? 'Hecho. Las claves se pueden retocar en Transformación o en el efecto.' : 'No coinciden en el tiempo.');
  };
  const perdidos = seg ? seg.puntos.filter((p) => !p[5]).length : 0;
  return (
    <>
      {vivo(t) ? <Progreso t={t!} /> : <p className="nota insp-desc">
        {errorDe(t) || (seg ? `Zona seguida de ${mmss(seg.a)} a ${mmss(seg.b)} del original${seg.rastreador ? ` con ${seg.rastreador}` : ''}.${perdidos > seg.puntos.length * 0.1 ? ' Se perdió en algunos tramos: revisa el resultado.' : ''}`
          : 'Elige en el visor un recuadro alrededor de lo que quieres seguir, en el fotograma del cabezal.')}</p>}
      {seg && destinos.length > 0 && !vivo(t) && <>
        <Fila nombre="Que lo siga" tip="Un rótulo, una imagen u otro vídeo que coincida en el tiempo, o un efecto con centro de este clip">
          <Desplegable className="campo peq" aria-label="Qué sigue a la zona" data-prueba="mod-seguir-destino" value={dest} onChange={(e) => setDestino(e.target.value)}>
            {destinos.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
          </Desplegable>
        </Fila>
        <button className="btn bajo claro ancho insp-igualar" data-prueba="mod-seguir-aplicar" onClick={aplicar}>{Ic.ok(13)} Aplicar</button>
      </>}
      {!vivo(t) && <button className="btn bajo claro ancho insp-igualar" data-prueba="mod-seguir-elegir" onClick={() => setEligiendo(true)}>{Ic.zona(13)} {seg ? 'Elegir otra zona' : 'Elegir la zona'}</button>}
      {(eligiendo || seg) && <ElegirZona c={c} P={P} fps={fps} cabezal={cabezal} eligiendo={eligiendo} listo={empezar} cancelar={() => setEligiendo(false)} />}
    </>
  );
}

// ---- Igualar el color --------------------------------------------------------------------------------------------

function IgualarColor({ c, P, fps, hacer, error, avisarTxt }: { c: Clip; P: Proyecto; fps: number; hacer: Hacer; error: (e: unknown) => void; avisarTxt: (t: string) => void }) {
  const s = P.secuencias[0];
  const otros = s.clips.filter((x) => x.id !== c.id && x.recurso && P.recursos[x.recurso]?.tipo === 'video' && s.pistas.find((p) => p.id === x.pista)?.tipo === 'video');
  const [ref, setRef] = useState('');
  const [midiendo, setMidiendo] = useState(false);
  const elegido = otros.some((x) => x.id === ref) ? ref : otros[0]?.id ?? '';
  const nombre = (x: Clip) => `${s.pistas.find((p) => p.id === x.pista)?.nombre ?? ''}, ${mmss(x.en / fps)} · ${P.recursos[x.recurso!]?.nombre ?? ''}`;
  const igualar = async () => {
    const R = s.clips.find((x) => x.id === elegido); if (!R) return;
    setMidiendo(true);
    try {
      const [ra, rb] = tramoFuente(R, fps), [ca, cb] = tramoFuente(c, fps);
      const r = await api<{ clips: (EstadColor | null)[] }>('/api/modelos/color', { clips: [{ rid: R.recurso, a: ra, b: rb }, { rid: c.recurso, a: ca, b: cb }] });
      const [er, eo] = r.clips;
      if (!er || !eo) { avisarTxt('No encuentro el archivo de uno de los dos clips.'); return; }
      const v = igualarColor(er, eo);
      hacer('Igualar el color', (sq) => { const y = buscar(sq, c.id); if (y) ponerBasico(y, v); });
      avisarTxt('Hecho. Los valores están en Color, en el básico, para retocarlos.');
    } catch (e) { error(e); }
    finally { setMidiendo(false); }
  };
  if (!otros.length) return <p className="nota insp-desc">Pon otro clip de vídeo en la secuencia para igualar este con él.</p>;
  return (
    <>
      <Fila nombre="Como el clip" tip="El de referencia. Este se acerca a su exposición, contraste, balance y saturación">
        <Desplegable className="campo peq" aria-label="Clip de referencia" data-prueba="mod-color-ref" value={elegido} onChange={(e) => setRef(e.target.value)}>
          {otros.map((x) => <option key={x.id} value={x.id}>{nombre(x)}</option>)}
        </Desplegable>
      </Fila>
      <p className="nota insp-desc">Mide los dos clips y pone el básico de la corrección de color de este. Sin inteligencia artificial: solo medias de color.</p>
      <button className="btn bajo claro ancho insp-igualar" data-prueba="mod-color" disabled={midiendo} onClick={() => void igualar()}>{Ic.paleta(13)} {midiendo ? 'Midiendo' : 'Igualar'}</button>
      <p className="nota insp-desc">O al revés: este clip como referencia y todos los demás de la secuencia igualados a él, en un paso.</p>
      <button className="btn bajo claro ancho insp-igualar" data-prueba="mod-color-todos" disabled={midiendo}
        onClick={async () => { setMidiendo(true); try { const n = await igualarTodosA(P, c, fps, hacer); avisarTxt(n ? `${n} clips igualados a este. Cada uno tiene sus valores en el básico.` : 'No hay otros clips que medir.'); } catch (e) { error(e); } finally { setMidiendo(false); } }}>
        {Ic.paleta(13)} Igualar todos a este</button>
    </>
  );
}

// ---- La pestaña --------------------------------------------------------------------------------------------------

/** Pestaña Arreglos del inspector de un clip de vídeo */
export function ModelosPestana({ c, P, fps, hacer, avisar: avisarTxt, cabezal }: { c: Clip; P: Proyecto; fps: number; hacer: Hacer; avisar: (t: string) => void; cabezal?: () => number }) {
  const T = useCola();
  const sonda = useSonda();
  const [abierta, setAbierta] = useState(abiertaM);
  const abrir = (id: string) => { abiertaM = id; setAbierta(id); };
  const error = (e: unknown) => avisarTxt(textoError(e, 'prepararlo'));
  if (!c.recurso) return null;
  if (sonda?.error) return <p className="nota insp-nota">No puedo preparar los arreglos. {sonda.error}</p>;
  const ar = limpios(c.modelos?.arreglos), va = varianteActiva(c, fps);
  const resumenLimpiar = va ? 'preparado' : Object.keys(ar).length ? 'sin preparar' : undefined;
  return (
    <div className="mod-pestana" data-prueba="mod-pestana">
      <SecM id="limpiar" titulo={hay('estabilizar') ? 'Limpiar y estabilizar' : 'Limpiar'} abierta={abierta} abrir={abrir} resumen={resumenLimpiar}>
        <Limpiar c={c} P={P} fps={fps} hacer={hacer} T={T} sonda={sonda} error={error} />
      </SecM>
      {hay('quitar_fondo') && <SecM id="fondo" titulo="Quitar el fondo" abierta={abierta} abrir={abrir} resumen={mascaraActiva(c, fps) && c.modelos?.fondo?.activo ? 'quitado' : undefined}>
        <Fondo c={c} P={P} fps={fps} hacer={hacer} T={T} error={error} />
      </SecM>}
      {hay('seguir') && <SecM id="seguir" titulo="Seguir una zona" abierta={abierta} abrir={abrir} resumen={c.modelos?.seguimiento ? 'seguida' : undefined}>
        <Seguir c={c} P={P} fps={fps} hacer={hacer} T={T} cabezal={cabezal} error={error} avisarTxt={avisarTxt} />
      </SecM>}
      {hay('igualar_color') && <SecM id="color" titulo="Igualar el color" abierta={abierta} abrir={abrir}>
        <IgualarColor c={c} P={P} fps={fps} hacer={hacer} error={error} avisarTxt={avisarTxt} />
      </SecM>}
    </div>
  );
}

/** En Velocidad, con el clip lento: repetir fotogramas o crear los intermedios con RIFE */
export function LentaSuave({ c, P, fps, hacer }: { c: Clip; P: Proyecto; fps: number; hacer: Hacer }) {
  const T = useCola();
  const sonda = useSonda();
  const [fallo, setFallo] = useState('');
  const v = c.velocidad ?? 1, k = Math.min(8, Math.max(2, Math.ceil(1 / v - 1e-6)));
  const [ta, tb] = tramoPreparar(c, P.recursos[c.recurso!], fps);
  const t = trabajoDe(T, c.recurso!, 'variante', ta, tb);
  const suave = !!c.modelos?.arreglos?.lenta;
  const lista = suave && !!varianteActiva(c, fps)?.arreglos.lenta;
  const elegir = async (si: boolean) => {
    const ar: Arreglos = { ...(c.modelos?.arreglos ?? {}), lenta: si ? k : undefined };
    hacer(si ? 'Cámara lenta suave' : 'Cámara lenta normal', (sq) => { const y = buscar(sq, c.id); if (y) y.modelos = { ...(y.modelos ?? {}), arreglos: ar }; });
    setFallo('');
    if (!si && !Object.keys(limpios(ar)).length) { hacer('Sin arreglos', (sq) => { const y = buscar(sq, c.id); if (y?.modelos) delete y.modelos.variante; }); return; }
    try { await prepararArreglos(c, P, fps, ar); } catch (e) { setFallo(textoError(e, 'preparar los arreglos')); }
  };
  return (
    <>
      <Fila nombre="Movimiento" tip="Al ir lento, repetir fotogramas da saltos. Suave crea los fotogramas que faltan con RIFE">
        <Desplegable className="campo peq" aria-label="Cámara lenta" data-prueba="mod-lenta" value={suave ? 'suave' : 'repetir'} disabled={vivo(t)}
          onChange={(e) => void elegir(e.target.value === 'suave')}>
          <option value="repetir">Repetir fotogramas</option>
          <option value="suave">Suave, con fotogramas nuevos</option>
        </Desplegable>
      </Fila>
      {vivo(t) ? <Progreso t={t!} /> : (suave || fallo || errorDe(t)) && <p className="nota insp-desc">{fallo || errorDe(t) || (lista ? `${k} fotogramas por cada uno del original.` : `Sin preparar todavía.${bajar(sonda, 'rife')}`)}</p>}
    </>
  );
}
