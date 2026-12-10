// Lua · notas desde el móvil. La revisión exportada se copia a Drive con un <vídeo>_notas.txt al lado
// (servidor/movil_notas.py). El usuario escribe ahí, o en cualquier .txt que deje en esa carpeta, una nota por línea con
// el minuto delante. Mientras el proyecto está abierto se pregunta cada 30 s, y lo nuevo entra como marcadores malva
// en la secuencia de esa revisión, en un solo paso de deshacer y con aviso. Si las notas no llegan a Drive (WhatsApp,
// correo), se pegan en el diálogo de la cabecera y entran igual.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, puente } from '../api';
import type { Marcador, Proyecto, SecuenciaP } from '../proyecto/modelo';
import Dialogo from '../ui/Dialogo';
import { textoError } from '../ui/explicar';
import Desplegable from '../ui/Desplegable';
import { Ic } from './iconos';
import type { Trabajo } from './ColaExportar';
import '../estilos/movil.css';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string, autor?: 'usuario' | 'ia') => void;
export interface NotaMovil { id: string; sid: string; f: number; dur: number; t: number | null; texto: string; sin_minuto: boolean; origen: string; revision: string | null }
interface RevisionM { archivo: string; secuencia: string; sid: string; dur: number; cuando: number; en_drive: boolean; ruta_drive: string | null; local: boolean }
interface EstadoM { drive: string | null; carpeta: string | null; revisiones: RevisionM[]; pendientes: NotaMovil[]; avisos: string[] }

/** Al acabar una exportación de revisión: se apunta y se copia a Drive. Nunca falla la exportación por esto */
export async function copiarRevision(t: Trabajo, ruta: string): Promise<{ ruta_drive: string | null; error: string | null }> {
  try {
    return await api(`/api/movil/${t.pid}/revision`, { ruta, sid: t.sid ?? '', secuencia: t.secuencia, desde: t.desde, hasta: t.hasta, fps: t.sec.fps });
  } catch (e: any) { return { ruta_drive: null, error: String(e?.message ?? e) }; }
}

export const COLOR_MOVIL = 'malva';
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const fecha = (t: number) => new Date(t * 1000).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Pone las notas como marcadores. Cada una en su secuencia (si ya no existe, en la abierta), en un fotograma libre y
 *  con el id de la nota, así una nota no entra dos veces. Devuelve cuántas puso y en qué secuencias */
export function ponerNotas(s: SecuenciaP, P: Proyecto, notas: NotaMovil[]): { n: number; secuencias: string[] } {
  let n = 0; const donde = new Set<string>();
  for (const x of notas) {
    const sq = P.secuencias.find((q) => q.id === x.sid) ?? s;
    const id = `mmov${x.id}`;
    if (sq.marcadores.some((m) => m.id === id)) continue;
    let f = x.f;
    while (sq.marcadores.some((m) => m.f === f)) f++;
    const m: Marcador = { id, f, texto: `${x.sin_minuto ? 'Móvil, sin minuto' : 'Móvil'}. ${x.texto}`.trim(), color: COLOR_MOVIL, autor: 'usuario' };
    if (x.dur > 0) m.dur = x.dur;
    sq.marcadores.push(m); sq.marcadores.sort((a, b) => a.f - b.f);
    n++; donde.add(sq.nombre);
  }
  return { n, secuencias: [...donde] };
}

const textoAviso = (n: number, secs: string[], activa: string) =>
  `${n === 1 ? 'Una nota del móvil puesta' : `${n} notas del móvil puestas`} como marcador${n === 1 ? '' : 'es'}${secs.length && (secs.length > 1 || secs[0] !== activa) ? ` en ${secs.join(' y ')}` : ''}`;

/** El botón de la cabecera, la vigilancia de la carpeta de Drive y el diálogo para pegar notas */
export function NotasMovil({ P, hacer, avisar }: { P: Proyecto; hacer: Hacer; avisar: (t: string, conDeshacer?: boolean) => void }) {
  const [e, setE] = useState<EstadoM | null>(null);
  const [abierto, setAbierto] = useState(false);
  const pRef = useRef(P); pRef.current = P;
  const hacerRef = useRef(hacer); hacerRef.current = hacer;
  const avisarRef = useRef(avisar); avisarRef.current = avisar;

  /** Mete lo pendiente y lo apunta en el servidor. `notas` vacías no hacen nada */
  const meter = useCallback(async (notas: NotaMovil[]) => {
    if (!notas.length) return 0;
    let r = { n: 0, secuencias: [] as string[] };
    hacerRef.current(`Notas del móvil (${notas.length})`, (s, Q) => { r = ponerNotas(s, Q, notas); });
    await api(`/api/movil/${pRef.current.id}/hechas`, { ids: notas.map((x) => x.id) }).catch(() => {});
    if (r.n) avisarRef.current(textoAviso(r.n, r.secuencias, pRef.current.secuencias[0].nombre), true);
    return r.n;
  }, []);

  // la vigilancia: depende solo del proyecto, no de cada repintado
  useEffect(() => {
    let vivo = true, ocupado = false;
    const mirar = async () => {
      if (ocupado) return; ocupado = true;
      try {
        const x = await api<EstadoM>(`/api/movil/${P.id}`);
        if (!vivo) return;
        setE(x);
        if (x.pendientes.length) await meter(x.pendientes);
      } catch { /* sin servidor un momento: se mira en la siguiente vuelta */ } finally { ocupado = false; }
    };
    const t0 = window.setTimeout(mirar, 1500), i = window.setInterval(mirar, 30000);
    return () => { vivo = false; window.clearTimeout(t0); window.clearInterval(i); };
  }, [P.id, meter]);

  const releer = useCallback(async () => { try { setE(await api<EstadoM>(`/api/movil/${P.id}`)); } catch { /* nada */ } }, [P.id]);
  // el botón sale cuando hay algo que ver: una revisión hecha (o las notas pendientes de una)
  const hay = !!e && (e.revisiones.length > 0 || e.pendientes.length > 0);
  return (
    <>
      {hay && <button className="btn peq" aria-label="Notas del móvil" data-prueba="notas-movil" onClick={() => { void releer(); setAbierto(true); }}
        data-tip={`Notas del móvil. ${e!.revisiones.filter((r) => r.en_drive).length ? 'Las revisiones están en su carpeta' : 'Pega aquí las notas de la revisión'}`}>{Ic.movil(16)}</button>}
      {abierto && <DialogoNotas P={P} e={e} releer={releer} meter={meter} cerrar={() => setAbierto(false)} />}
    </>
  );
}

function DialogoNotas({ P, e, releer, meter, cerrar }: { P: Proyecto; e: EstadoM | null; releer: () => Promise<void>; meter: (n: NotaMovil[]) => Promise<number>; cerrar: () => void }) {
  const revs = e?.revisiones ?? [];
  const s = P.secuencias[0];
  const [rev, setRev] = useState<string>(revs[0]?.archivo ?? '');
  const [texto, setTexto] = useState('');
  const [vista, setVista] = useState<{ n: number; sin: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiando, setCopiando] = useState<string | null>(null);
  const fps = s.formato.fps[0] / s.formato.fps[1];
  const pedir = useCallback(() => api<{ notas: NotaMovil[] }>(`/api/movil/${P.id}/pegar`, { texto, revision: rev || null, sid: s.id, fps }), [P.id, texto, rev, s.id, fps]);
  // cuántas notas salen del texto, mientras se escribe (pausa de 300 ms)
  useEffect(() => {
    if (!texto.trim()) { setVista(null); return; }
    const k = window.setTimeout(() => { pedir().then((r) => setVista({ n: r.notas.length, sin: r.notas.filter((x) => x.sin_minuto).length })).catch(() => setVista(null)); }, 300);
    return () => window.clearTimeout(k);
  }, [texto, pedir]);

  async function poner() {
    setError(null);
    try {
      const r = await pedir();
      if (!r.notas.length) { setError('No veo ninguna nota. Escribe una por línea, con el minuto delante: 1:23 quita esta pausa.'); return; }
      const n = await meter(r.notas);
      if (!n) { setError('Esas notas ya estaban puestas como marcadores.'); return; }
      cerrar();
    } catch (x: any) { setError(textoError(x, 'poner las notas')); }
  }
  async function copiar(archivo: string) {
    setCopiando(archivo); setError(null);
    try { await api(`/api/movil/${P.id}/copiar`, { archivo }); await releer(); } catch (x: any) { setError(textoError(x, 'copiar la revisión')); }
    setCopiando(null);
  }
  const vistas = revs.slice(0, 3);
  const elegida = revs.find((r) => r.archivo === rev);
  return (
    <Dialogo titulo="Notas del móvil" onCerrar={cerrar} prueba="dialogo-movil" foco="[data-prueba=movil-texto]"
      pie={<>
        {e?.carpeta && <button className="btn alto contorno izq" disabled={!puente() || !revs.some((r) => r.en_drive)} data-tip={puente() ? 'Abre la carpeta con las revisiones' : 'Solo en la ventana de Lua'}
          onClick={() => { const r = revs.find((x) => x.en_drive); if (r?.ruta_drive) puente()?.mostrar_en_carpeta(r.ruta_drive); }}>{Ic.carpeta(16)} Enseñar la carpeta</button>}
        <button className="btn alto" onClick={cerrar}>Cerrar</button>
        <button className="btn alto principal" data-prueba="movil-poner" disabled={!vista?.n} onClick={() => void poner()}>Poner marcadores</button>
      </>}>
      <p className="movil-intro">
        {e?.carpeta ? <>Las revisiones se copian a <span className="movil-ruta">{e.carpeta}</span>. Ábrelas en el móvil y escribe las notas en el
        archivo <b>_notas.txt</b> de al lado, una por línea con el minuto delante. Entran solas como marcadores.</>
          : <>Pega aquí las notas que te manden, una por línea con el minuto delante. Para que entren solas desde el móvil, elige en Preferencias, Carpetas, una carpeta que se vea en él, como la de Drive o la de OneDrive.</>}
      </p>
      {vistas.length > 0 && (
        <div className="movil-revs" data-prueba="movil-revisiones">
          {vistas.map((r) => (
            <div key={r.archivo} className="movil-rev">
              <span className={`movil-estado${r.en_drive ? ' ok' : ''}`}>{r.en_drive ? Ic.ok(14) : Ic.advertencia(14)}</span>
              <span className="movil-nombre cortar" data-tip={r.archivo}>{r.archivo}</span>
              <span className="etq num">{r.secuencia} · {mmss(r.dur)} · {fecha(r.cuando)}</span>
              {r.en_drive ? <span className="etq">Copiada</span>
                : e?.carpeta && <button className="btn peq contorno movil-copiar" disabled={!r.local || copiando === r.archivo} onClick={() => void copiar(r.archivo)}
                    data-tip={r.local ? 'Copiarla otra vez' : 'Ya no está en la carpeta exportado'}>{copiando === r.archivo ? 'Copiando' : 'Copiar'}</button>}
            </div>
          ))}
          {revs.length > vistas.length && <span className="etq">y {revs.length - vistas.length} más</span>}
        </div>
      )}
      <div className="movil-pegar">
        <div className="movil-fila">
          <span className="etq">Pegar notas para</span>
          <Desplegable aria-label="Para qué revisión" data-prueba="movil-revision" value={rev} onChange={(x) => setRev(x.target.value)}>
            {revs.map((r) => <option key={r.archivo} value={r.archivo}>{r.archivo} · {r.secuencia}</option>)}
            <option value="">{s.nombre}, desde el principio</option>
          </Desplegable>
        </div>
        <textarea className="campo movil-texto" data-prueba="movil-texto" rows={5} value={texto} spellCheck
          placeholder={'1:23 quita esta pausa\n0:40-0:52 más corto'} aria-label="Notas" onChange={(x) => setTexto(x.target.value)} />
        <span className="etq movil-cuenta" aria-live="polite">
          {vista ? (vista.n ? `${vista.n === 1 ? 'Una nota' : `${vista.n} notas`}${vista.sin ? `, ${vista.sin} sin minuto (van al principio)` : ''}${elegida ? ` en ${elegida.secuencia}` : ''}` : 'Ninguna nota con minuto todavía')
            : 'Una nota por línea. El minuto es el que sale abajo en la revisión, con «Borrador».'}
        </span>
      </div>
      {(error || e?.avisos.length) ? <div className="aviso-mal">{error ?? e!.avisos[0]}</div> : null}
    </Dialogo>
  );
}
