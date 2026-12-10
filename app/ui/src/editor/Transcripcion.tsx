// Lua · pestaña Transcripción. Lo que se dice en la pista de voz, palabra a
// palabra, ligado a la línea de tiempo. Pulsar una palabra lleva el cabezal a ella. Elegir palabras y quitarlas las
// quita del vídeo (edición por texto, como Descript), y lo quitado se queda tachado en su sitio para devolverlo.
// Doble clic corrige cómo se escribe en los subtítulos. Desde aquí se crean los subtítulos y se quitan las muletillas.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { hay as hayFuncion } from '../funciones';
import type { EstiloRotulo } from '../motor/tipos';
import { fpsDe, type Proyecto, type SecuenciaP, type Transcripcion as Tr } from '../proyecto/modelo';
import * as W from '../proyecto/palabras';
import { Ic } from './iconos';
import { confirmar } from '../ui/Confirmar';
import { nombreEstilo } from '../proyecto/estilos';
import Desplegable from '../ui/Desplegable';
import { textoError } from '../ui/explicar';
import { FaltaComponente, useComponentes } from './componentes';
import { aplicarSrt, elegirSrt } from './srtUI';
import { cambiosEntre, cortesNuevos, ponerPropuesta } from './propuestaIA';

/** El error del servidor puede traer la pila de Python entera (ruta interna y código). Eso no se le enseña a nadie.
 *  Una pila se cambia por una frase. */
function errorLegible(e: string): string {
  if (/Traceback|File "|line \d+, in /.test(e)) return 'No he podido transcribir esta voz. Puede que algún clip de la pista no tenga voz.';
  return e.slice(-200);
}

// la energía de cada medio, cargada una vez por sesión. No va en el proyecto: pesa y se puede volver a pedir
const ENERGIAS = new Map<string, W.Energia | 'cargando' | 'falta'>();
const energiaDe: W.Energias = (r) => { const e = ENERGIAS.get(r); return e && typeof e === 'object' ? e : undefined; };

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;
interface Estado { hecho: boolean; en_marcha?: boolean; paso?: number | null; texto?: string; error?: string; avance?: number | null; queda?: number | null; donde?: string; transcripcion?: Tr }
type Calidad = 'mejor' | 'ligera';
/** Lo que el servidor va a usar con ese idioma y esa calidad, lo que falta por bajar y lo que tarda en este equipo (transcripcion.py) */
interface Plan { idioma: Idioma; calidad: Calidad; calidades: Calidad[]; componentes: string[]; faltan: string[]; donde: string; medido: boolean; tarda: number | null }

const IDIOMAS = ['es', 'gl', 'en'] as const;
type Idioma = typeof IDIOMAS[number];
const cuanto = (s: number) => (s < 50 ? 'menos de un minuto' : s < 90 ? 'un minuto' : s < 3600 ? `${Math.round(s / 60)} minutos` : `${(s / 3600).toFixed(1).replace('.', ',').replace(',0', '')} horas`);

export function Transcripcion({ P, hacer, f, irA, estilos, avisar, foco }: {
  P: Proyecto; hacer: Hacer; f: number; irA: (f: number) => void; estilos: Map<string, EstiloRotulo>; avisar: (t: string) => void;
  foco?: { k?: string; n: number } | null;
}) {
  const s = P.secuencias[0], fps = fpsDe(s);
  // la pista de voz: la primera de audio con papel de voz que tenga clips con medio
  const voces = s.pistas.filter((p) => p.tipo === 'audio' && p.papel !== 'musica' && p.papel !== 'efectos' && s.clips.some((c) => c.pista === p.id && c.recurso));
  const [pid, setPid] = useState<string | null>(null);
  const pista = voces.find((p) => p.id === pid) ?? voces.find((p) => p.papel === 'voz') ?? voces[0];
  const rids = useMemo(() => [...new Set(s.clips.filter((c) => c.pista === pista?.id && c.recurso && P.recursos[c.recurso]?.medidas.tiene_audio).map((c) => c.recurso!))], [s.clips, pista?.id, P.recursos]);
  const faltan = rids.filter((r) => !P.transcripciones?.[r]);
  // Con una parte ya transcrita se ve y se edita lo que hay. Lo que falta se avisa en una franja, sin tapar el texto
  const hay = rids.length > faltan.length;
  const [estados, setEstados] = useState<Record<string, Estado>>({});
  // se recuerda en este equipo
  const [idioma, setIdiomaV] = useState<Idioma>(() => { try { const v = localStorage.getItem('montaxe.idiomaVoz'); return (IDIOMAS as readonly string[]).includes(v ?? '') ? v as Idioma : 'es'; } catch { return 'es'; } });
  const setIdioma = (v: Idioma) => { setIdiomaV(v); try { localStorage.setItem('montaxe.idiomaVoz', v); } catch { /* sin almacenamiento */ } };
  const [sel, setSel] = useState<string[]>([]);
  const [editando, setEditando] = useState<string | null>(null);
  const [buscar, setBuscar] = useState(''); const [poner, setPoner] = useState('');
  const caja = useRef<HTMLDivElement>(null);
  // un bloque de subtítulos pulsado en la línea de tiempo elige su primera palabra aquí
  useEffect(() => { if (foco?.k) setSel([foco.k]); }, [foco]);

  // seguir las transcripciones en marcha y meterlas en el proyecto al acabar
  const enMarcha = faltan.some((r) => estados[r]?.en_marcha);
  useEffect(() => {
    if (!faltan.length) return;
    let vivo = true;
    const mira = async () => {
      for (const r of faltan) {
        try {
          const e = await api<Estado>(`/api/recurso/${r}/transcripcion`);
          if (!vivo) return;
          setEstados((x) => ({ ...x, [r]: e }));
          if (e.hecho && e.transcripcion) {
            const T = e.transcripcion;
            hacer('Transcripción', (_, PP) => { PP.transcripciones = { ...(PP.transcripciones ?? {}), [r]: T }; });
            const av = (T as { avisos?: string[] }).avisos;
            if (av?.length) avisar(av.join('. '));      // en gallego: si se alineó con el de español, se dice
          }
        } catch { /* el servidor responde en la siguiente vuelta */ }
      }
    };
    void mira();
    const t = window.setInterval(() => void mira(), enMarcha ? 1500 : 6000);
    return () => { vivo = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [faltan.join(','), enMarcha]);

  // un clip sin voz (silencio, ruido, música sin letra) se marca con una transcripción vacía y deja de bloquear la pestaña
  const sinVoz = (lista: string[]) => {
    if (!lista.length) return;
    hacer(lista.length > 1 ? 'Marcar clips sin voz' : 'Marcar un clip sin voz', (_, PP) => {
      const T = { ...(PP.transcripciones ?? {}) };
      for (const r of lista) T[r] = { esquema: 'montaxe.transcripcion@1', idioma, duracion: PP.recursos[r]?.medidas.duracion ?? 0, palabras: [] };
      PP.transcripciones = T;
    });
  };
  const empezar = async () => {
    for (const r of faltan) {
      try { const e = await api<Estado>(`/api/recurso/${r}/transcribir`, { idioma }); setEstados((x) => ({ ...x, [r]: e })); }
      catch (e: any) { avisar(textoError(e, 'transcribir')); }
    }
  };

  const parar = () => void Promise.all(faltan.filter((r) => estados[r]?.en_marcha).map((r) => api<Estado>(`/api/recurso/${r}/transcribir/parar`, {}).then((e) => setEstados((x) => ({ ...x, [r]: e })))))
    .catch((e) => avisar(textoError(e, 'pararlo')));
  // qué modelo toca, si está bajado y cuánto va a tardar, antes de empezar
  const [plan, setPlan] = useState<Plan | null>(null);
  const comps = useComponentes();
  const segundos = Math.round(faltan.reduce((n, r) => n + (P.recursos[r]?.medidas.duracion ?? 0), 0));
  const pedirPlan = () => api<Plan>(`/api/voz/plan?idioma=${idioma}&segundos=${segundos}`).then(setPlan).catch(() => setPlan(null));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (faltan.length && !enMarcha && hayFuncion('transcribir')) void pedirPlan(); }, [idioma, segundos, enMarcha, comps?.tarjeta]);
  const sinBajar = plan && comps ? plan.componentes.filter((c) => comps.componentes.find((x) => x.id === c)?.estado !== 'puesto') : [];
  const calidad = (v: string) => void api('/api/preferencias', { voz_calidad: v }, 'PUT').then(pedirPlan).catch((e) => avisar(textoError(e, 'cambiar la calidad')));
  const avance = (e: Estado) => <>
    <div className="barra-p" aria-label="Avance"><div style={{ width: `${Math.max(3, (e.avance ?? 0) * 100)}%` }} /></div>
    <p className="nota" data-prueba="voz-queda">{e.queda ? `${e.queda < 90 ? 'Queda' : 'Quedan'} ${cuanto(e.queda)}. ` : ''}{e.donde ? `Va en ${e.donde}. ` : ''}Puedes seguir editando.</p>
  </>;
  const elegir = <>
    <div className="tr-fila">
      <Desplegable className="campo peq" value={idioma} onChange={(x) => setIdioma(x.target.value as Idioma)} aria-label="Idioma" data-prueba="idioma-voz">
        <option value="es">Español</option><option value="gl">Galego</option><option value="en">Inglés</option>
      </Desplegable>
      <Desplegable className="campo peq" value={plan?.calidad ?? 'mejor'} onChange={(x) => calidad(x.target.value)} aria-label="Calidad" data-prueba="calidad-voz">
        {(plan?.calidades ?? ['mejor', 'ligera']).map((c) => <option key={c} value={c}>{c === 'mejor' ? 'La mejor' : 'Ligera'}</option>)}
      </Desplegable>
    </div>
    {sinBajar.length > 0 ? <FaltaComponente ids={sinBajar} />
      : plan?.tarda ? <p className="nota" data-prueba="voz-tarda">Va a tardar {plan.medido || plan.tarda < 50 ? '' : 'más o menos '}{cuanto(plan.tarda)} en {plan.donde}.{plan.calidad === 'ligera' ? ' La mejor se equivoca la mitad y tarda más.' : plan.tarda > 600 && plan.calidades.length > 1 ? ' La ligera tarda menos y se equivoca el doble.' : ''}</p> : null}
  </>;

  // la energía de los medios ya transcritos
  const [, setHayEnergia] = useState(0);
  const conT = rids.filter((r) => P.transcripciones?.[r]).join(',');
  useEffect(() => {
    for (const r of conT ? conT.split(',') : []) {
      if (ENERGIAS.has(r)) continue;
      ENERGIAS.set(r, 'cargando');
      api<{ paso: number; suelo: number; db120: string }>(`/api/recurso/${r}/energia`)
        .then((j) => { ENERGIAS.set(r, W.leerEnergia(j)); setHayEnergia((n) => n + 1); })
        .catch(() => { ENERGIAS.set(r, 'falta'); setHayEnergia((n) => n + 1); });
    }
  }, [conT]);
  const energiaLista = rids.every((r) => !P.transcripciones?.[r] || energiaDe(r));

  const L = useMemo(() => (pista ? W.palabrasEn(s, P, pista.id) : []), [s, P, pista]);
  const cfg = s.subtitulos?.find((x) => x.de === pista?.id);
  const quitadas = useMemo(() => (pista ? W.quitadasEntre(s, P, pista.id) : []), [s, P, pista]);
  const nQ = quitadas.reduce((a, q) => a + q.palabras.length, 0);
  const t = f / fps;
  const actual = L.find((x) => t >= x.ini && t < x.fin)?.clave;
  // la palabra que suena, a la vista
  useEffect(() => {
    if (!actual || editando) return;
    caja.current?.querySelector(`[data-k="${CSS.escape(actual)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [actual, editando]);

  // el glosario de correcciones, para marcar el botón Al glosario de la palabra elegida
  const [glosario, setGlosario] = useState<{ de: string; a: string }[]>([]);
  useEffect(() => { api<{ entradas: { de: string; a: string }[] }>('/api/glosario').then((r) => setGlosario(r.entradas)).catch(() => {}); }, []);
  if (!pista) return <div className="tr-vacio"><span className="tr-ic">{Ic.transcripcion(22)}</span><p>Pon un vídeo o un audio con voz en la línea de tiempo para ver aquí lo que se dice.</p></div>;

  const ponerSrt = () => void elegirSrt().then((a) => a && aplicarSrt(a.texto, a.nombre, hacer, undefined, estilos, avisar));
  if (faltan.length && !hay && !hayFuncion('transcribir')) return (
    <div className="tr-vacio" data-prueba="sin-transcribir">
      <span className="tr-ic">{Ic.transcripcion(22)}</span>
      <p>Esta versión de Lua todavía no transcribe la voz. Puedes poner los subtítulos de un archivo SRT o VTT.</p>
      <button className="btn contorno" data-prueba="srt-sin-transcribir" onClick={ponerSrt}>{Ic.subtitulos(14)} Poner un SRT</button>
    </div>
  );
  if (faltan.length && !hay) {
    const e = faltan.map((r) => estados[r]).find((x) => x?.en_marcha) ?? faltan.map((r) => estados[r]).find((x) => x?.error);
    return (
      <div className="tr-vacio">
        <span className="tr-ic">{Ic.transcripcion(22)}</span>
        {e?.en_marcha ? (
          <>
            <p><b>{e.texto ?? 'Transcribiendo'}</b></p>
            {avance(e)}
            <button className="btn contorno" data-prueba="parar-voz" onClick={parar}>{Ic.pausa(14)} Parar</button>
          </>
        ) : (
          <>
            {e?.error ? <div className="aviso-mal">{e.texto}. {errorLegible(String(e.error))}</div>
              : <p>Transcribe la voz de <b>{pista.nombre}</b> para editar por texto, quitar muletillas y crear subtítulos que siguen a los cortes.</p>}
            {elegir}
            {!sinBajar.length && <button className="btn principal" data-prueba="transcribir" onClick={() => void empezar()}>{Ic.transcripcion(14)} Transcribir</button>}
            <div className="tr-enlaces">
            <button className="tr-link" data-prueba="sin-voz" onClick={() => sinVoz(faltan)}
              data-tip="Si el clip es silencio, ruido o música sin letra, se deja marcado y deja de pedir transcripción">Esta pista no tiene voz</button>
            <button className="tr-link" data-prueba="srt-sin-transcribir" onClick={ponerSrt}
              data-tip="Cada frase del SRT como un rótulo en sus tiempos. Si transcribes antes, se casan con las palabras y siguen a los cortes">Poner un SRT</button>
            </div>
          </>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------- transcripción hecha
  const subOp = (etiqueta: string, fn: (sq: SecuenciaP) => void) => cfg && hacer(etiqueta, fn);
  const quitarSel = () => {
    if (!sel.length) return;
    const n = sel.length;
    let r = { anadidas: [] as string[], pegados: 0 };
    hacer(n > 1 ? `Quitar ${n} palabras` : 'Quitar una palabra', (sq, PP) => { r = W.quitarPalabras(sq, PP, pista.id, sel, energiaDe); });
    setSel([]);
    avisoCorte(r);
  };
  // lo que el corte tuvo que hacer para no partir una palabra, a la vista
  const avisoCorte = (r: { anadidas: string[]; pegados: number }) => {
    if (r.anadidas.length) avisar(`También se quitó «${r.anadidas.join(' ')}» para cortar en una pausa`);
    else if (r.pegados) avisar(r.pegados === 1 ? 'Un corte cae en habla seguida, sin pausa. Escúchalo' : `${r.pegados} cortes caen en habla seguida, sin pausa. Escúchalos`);
  };
  const muletillas = L.filter((x) => W.MULETILLAS.has(W.limpiar(x.w.t)));
  // las dudosas (pues, bueno, o sea…) no se quitan solas: se marcan, y el botón las va enseñando una a una
  const dudosas = W.dudosas(L);
  const verDudosa = () => {
    const lista = L.filter((x) => dudosas.has(x.clave)); if (!lista.length) return;
    const yo = sel.length === 1 ? lista.findIndex((x) => x.clave === sel[0]) : -1;
    const x = lista[(yo + 1) % lista.length]; setSel([x.clave]); irA(Math.round(x.start * fps));
  };
  // Quitar muletillas y acortar pausas no se aplican a ciegas. Se ven y se oyen antes
  // en el visor (la propuesta de siempre, con «Escuchar los cortes») y entran al aceptar, como un paso que se deshace
  const proponer = (nombre: string, fn: (sq: SecuenciaP, PP: Proyecto) => void, extra: string[], aviso: string | (() => string)) => {
    const correr = (A: Proyecto) => { const Q = structuredClone(A); fn(Q.secuencias[0], Q); return Q; };
    const Q = correr(P), marcas = cortesNuevos(P, Q, fps);
    const cambios = [...extra, ...cambiosEntre(P, Q).filter((x) => x !== 'Nada cambia')];
    ponerPropuesta({ id: `v${Date.now()}`, pid: P.id, de: 'previa', nombre, pasos: [], Q, base: JSON.stringify(P.secuencias[0]), cambios, marcas,
      etiqueta: nombre, aviso: typeof aviso === 'string' ? aviso : aviso(), rehacer: async (A) => correr(A) });
  };
  const quitarMuletillas = () => {
    if (!muletillas.length) return;
    const lista = [...new Set(muletillas.map((x) => W.limpiar(x.w.t)))].join(', ');
    let r = { anadidas: [] as string[], pegados: 0 };
    proponer(`Quitar ${muletillas.length} ${muletillas.length === 1 ? 'muletilla' : 'muletillas'}`, (sq, PP) => { r = W.quitarPalabras(sq, PP, pista.id, muletillas.map((x) => x.clave), energiaDe, true); },
      [`Se cortan ${lista}`],
      () => r.anadidas.length ? `Quitadas. También «${r.anadidas.join(' ')}», para cortar en una pausa` : r.pegados ? `Quitadas. ${r.pegados === 1 ? 'Un corte cae' : `${r.pegados} cortes caen`} en habla seguida` : 'Muletillas quitadas. Quedan tachadas y se pueden devolver');
  };
  const pausas = energiaLista ? W.pausasLargas(s, P, pista.id, energiaDe) : [];
  const ahorro = pausas.reduce((a, g) => a + (g.b - g.a), 0);
  const acortar = () => {
    if (!pausas.length) return;
    proponer(`Acortar ${pausas.length} ${pausas.length === 1 ? 'pausa' : 'pausas'}`, (sq, PP) => W.acortarPausas(sq, PP, pista.id, energiaDe),
      [`${ahorro.toFixed(1).replace('.', ',')} s menos`, 'Cada silencio queda en 0,12 s, y en 0,18 s tras un punto'], 'Pausas acortadas. Se deshace con Ctrl+Z');
  };
  const pulsar = (e: React.MouseEvent, k: string, i: number) => {
    if (e.shiftKey && sel.length) {
      const a = L.findIndex((x) => x.clave === sel[0]); const [lo, hi] = a < i ? [a, i] : [i, a];
      setSel(L.slice(lo, hi + 1).map((x) => x.clave));
    } else if (e.ctrlKey) setSel(sel.includes(k) ? sel.filter((x) => x !== k) : [...sel, k]);
    else { setSel([k]); irA(Math.round(L[i].start * fps)); }
  };
  const teclas = (e: React.KeyboardEvent) => {
    if (editando) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) { e.preventDefault(); e.stopPropagation(); quitarSel(); }
    if (e.key === 'Escape') { setSel([]); e.stopPropagation(); }
  };
  const k1 = sel.length === 1 ? sel[0] : null;
  // el glosario: lo que se corrige aquí se apunta y sale bien en las transcripciones que se abran después
  // Solo se apunta solo lo que parece un nombre o un término (mayúscula, apóstrofo o número, sin ser la mayúscula de
  // principio de frase): arreglar una vez «casa» por «caza» no debe cambiar todas las «casa» de mañana. Lo demás, con
  // el botón Al glosario. Y todo se ve y se borra en Preferencias, Palabras
  const nucleo = (t: string) => t.trim().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  const enGlosario = (w: { t: string; g?: string }, v: string) => glosario.some((e) => e.de === W.limpiar(w.g ?? w.t) && e.a === nucleo(v));
  const aprender = (w: { t: string; g?: string }, v: string, decir = true) => {
    const de = w.g ?? w.t, a = v.trim(), apunta = !!a && nucleo(a) !== nucleo(de);
    void api<{ entradas: { de: string; a: string }[] }>(apunta ? '/api/glosario' : '/api/glosario/quitar', { de, a })
      .then((r) => {
        setGlosario(r.entradas);
        // las otras veces que sale en esta transcripción, corregidas ya (las ya corregidas a mano no se tocan)
        const otras = apunta && cfg && decir ? L.filter((y) => y.w !== w && W.limpiar(y.w.g ?? y.w.t) === W.limpiar(de) && !cfg.cambios?.[y.clave]) : [];
        if (otras.length && cfg) hacer(`Glosario: ${nucleo(a)}`, (sq) => { for (const y of otras) W.corregirPalabra(sq, cfg.pista, y.clave, y.w.t.replace(nucleo(y.w.t), nucleo(a)), y.w.t); });
        if (decir) avisar(apunta ? `Apuntado en el glosario. «${nucleo(de)}» saldrá «${nucleo(a)}»${otras.length ? ` aquí ${otras.length === 1 ? 'otra vez' : `${otras.length} veces más`} y` : ''} en las próximas transcripciones` : `«${nucleo(de)}» ya no se corrige solo`);
      })
      .catch((e) => avisar(textoError(e, 'apuntarlo en el glosario')));
  };
  const pareceTermino = (v: string, original: string, i: number) => {
    const a = nucleo(v), o = nucleo(original);
    if (!a || a === o || a.includes(' ') || !/[\p{Lu}\d']/u.test(a)) return false;
    const inicio = i === 0 || /[.!?…]$/.test(L[i - 1]?.w.t ?? '');
    return !(inicio && a.toLocaleLowerCase('es') === o.toLocaleLowerCase('es') && a.slice(1) === o.slice(1));
  };

  // párrafos: se parte en las pausas de más de un segundo, como respira quien habla
  const parrafos: { L: typeof L; i0: number }[] = [];
  L.forEach((x, i) => { if (!i || x.ini - L[i - 1].fin > 1.0 || x.clip !== L[i - 1].clip && x.ini - L[i - 1].fin > 0.6) parrafos.push({ L: [], i0: i }); parrafos[parrafos.length - 1].L.push(x); });
  const Tachadas = ({ q }: { q: W.Quitadas }) => (
    <span className="tr-quitadas" data-tip="Pulsa para devolverlo" data-tip-lado="arriba" data-prueba="devolver"
      onClick={() => hacer('Devolver lo quitado', (sq, PP) => W.devolverEntre(sq, PP, q))}>{q.palabras.map((w) => w.t).join(' ')}</span>
  );

  return (
    <div className="tr" onKeyDown={teclas}>
      {faltan.length > 0 && (() => {
        const e = faltan.map((r) => estados[r]).find((x) => x?.en_marcha), mal = faltan.map((r) => estados[r]).find((x) => x?.error);
        return (
          <div className="tr-falta" data-prueba="tr-falta">
            <span className="tr-falta-t">{e ? <><b>{e.texto ?? 'Transcribiendo'}</b> · {faltan.length === 1 ? 'queda 1 clip' : `quedan ${faltan.length} clips`}</>
              : <>Faltan <b>{faltan.length}</b> de {rids.length} clips por transcribir{mal?.error ? '. Alguno no se ha podido transcribir. Si no tiene voz, márcalo con «No tienen voz»' : ''}</>}</span>
            {e ? <button className="btn peq" data-prueba="parar-voz" onClick={parar}>{Ic.pausa(14)} Parar</button> : elegir}
            {!e && <div className="tr-botones">
              <button className="btn peq" data-prueba="transcribir" disabled={sinBajar.length > 0} onClick={() => void empezar()}>{Ic.transcripcion(14)} Transcribir lo que falta</button>
              <button className="btn peq" data-prueba="sin-voz" onClick={() => sinVoz(faltan)} data-tip="Si son silencio, ruido o música sin letra, se marcan y dejan de pedir transcripción">No tienen voz</button>
            </div>}
          </div>
        );
      })()}
      {/* la barra de las palabras elegidas ocupa el sitio de la de arriba: elegir no mueve el texto bajo el ratón */}
      {sel.length > 0 ? (
        <div className="tr-sel" role="toolbar" aria-label="Palabras elegidas">
          <div className="tr-fila">
          <span className="etq">{sel.length === 1 ? '1 palabra' : `${sel.length} palabras`}</span>
          <button className="btn mini" aria-label="Quitar del vídeo" data-tip="Quitar del vídeo" data-atajo="Supr" data-prueba="quitar-palabras" onClick={quitarSel}>{Ic.papelera(14)}</button>
          {cfg && k1 && <>
            <button className="btn mini" aria-label="Corregir" data-tip="Corregir cómo se escribe" onClick={() => setEditando(k1)}>{Ic.renombrar(14)}</button>
            {(() => {
              const x = L.find((y) => y.clave === k1); if (!x) return null;
              const v = cfg.cambios?.[k1] ?? x.w.t, ya = enGlosario(x.w, v), cambiada = nucleo(v) !== nucleo(x.w.g ?? x.w.t);
              return <button className={`btn mini ${ya ? 'activo' : ''}`} aria-label="Al glosario" aria-pressed={ya} data-prueba="al-glosario" disabled={!ya && !cambiada}
                data-tip={ya ? `En el glosario: «${nucleo(x.w.g ?? x.w.t)}» sale siempre «${nucleo(v)}». Pulsa para quitarlo` : cambiada ? 'Al glosario. Que salga así en las próximas transcripciones' : 'Al glosario. Corrige antes la palabra'}
                onClick={() => (ya ? void api<{ entradas: { de: string; a: string }[] }>('/api/glosario/quitar', { de: x.w.g ?? x.w.t }).then((r) => { setGlosario(r.entradas); avisar(`«${nucleo(x.w.g ?? x.w.t)}» ya no se corrige solo`); }) : aprender(x.w, v))}>{Ic.chincheta(14)}</button>;
            })()}
            <button className={`btn mini ${cfg.enfasis?.includes(k1) ? 'activo' : ''}`} aria-label="Énfasis" data-tip="Énfasis en el subtítulo"
              onClick={() => subOp('Énfasis', (sq) => W.alternarEnfasis(sq, cfg.pista, k1))}>{Ic.efectos(14)}</button>
            <button className={`btn mini ${cfg.partir?.includes(k1) ? 'activo' : ''}`} aria-label="Partir bloque" data-tip="El subtítulo empieza aquí"
              onClick={() => subOp('Partir subtítulo', (sq) => W.partirEn(sq, cfg.pista, k1))}>{Ic.dividir(14)}</button>
            <button className={`btn mini ${cfg.unir?.includes(k1) ? 'activo' : ''}`} aria-label="Unir con el anterior" data-tip="Unir con el subtítulo anterior"
              onClick={() => subOp('Unir subtítulos', (sq) => W.unirEn(sq, cfg.pista, k1))}>{Ic.enlace(14)}</button>
            <button className={`btn mini ${cfg.quitar?.includes(k1) ? 'activo' : ''}`} aria-label="No escribir" data-tip="Que suene pero no salga escrita"
              onClick={() => subOp('No escribir la palabra', (sq) => W.ocultarEnSubtitulos(sq, cfg.pista, k1))}>{Ic.ojoNo(14)}</button>
          </>}
          <button className="btn mini" aria-label="Soltar" data-tip="Soltar las palabras" data-atajo="Esc" onClick={() => setSel([])}>{Ic.cerrar(14)}</button>
          </div>
          <div className="tr-sel-texto" data-prueba="sel-texto">«{L.filter((x) => sel.includes(x.clave)).map((x) => cfg?.cambios?.[x.clave] ?? x.w.t).join(' ')}»</div>
        </div>
      ) : (
        // Dos filas. Arriba los subtítulos (crear o su estilo, y el SRT), abajo lo que limpia la voz
        <div className="tr-barra">
        <div className="tr-fila">
        {voces.length > 1 && (
          <Desplegable className="campo peq" value={pista.id} onChange={(e) => setPid(e.target.value)} aria-label="Pista de voz">
            {voces.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </Desplegable>
        )}
        {cfg ? (
          <Desplegable className="campo peq" value={cfg.estilo} aria-label="Estilo de los subtítulos" data-prueba="estilo-subtitulos"
            onChange={(e) => subOp('Estilo de los subtítulos', (sq) => W.cambiarEstiloSubtitulos(sq, cfg.pista, e.target.value))}>
            {[...estilos.values()].filter((E) => E.agrupar).map((E) => <option key={E.id} value={E.id}>{nombreEstilo(E.id)}</option>)}
          </Desplegable>
        ) : (
          <button className="btn bajo claro" data-prueba="crear-subtitulos" data-tip="Una pista de subtítulos que sigue a la voz y a cada corte"
            onClick={() => hacer('Crear subtítulos', (sq) => { W.crearSubtitulos(sq, pista.id, estilos.has('mayusculas') ? 'mayusculas' : [...estilos.values()].find((E) => E.agrupar)?.id ?? 'mayusculas'); })}>
            {Ic.subtitulos(14)} Crear subtítulos</button>
        )}
        <button className="btn bajo" aria-label="Importar un SRT" data-prueba="importar-srt" onClick={() => void elegirSrt().then((a) => a && aplicarSrt(a.texto, a.nombre, hacer, pista.id, estilos, avisar))}
          data-tip="Subtítulos de un SRT o un VTT: se casan con lo que se dice y lo distinto queda como corrección">{Ic.importar(14)} SRT</button>
        </div>
        <div className="tr-fila">
        <button className="btn bajo" aria-label="Quitar muletillas" disabled={!muletillas.length} data-prueba="quitar-muletillas" onClick={() => void quitarMuletillas()}
          data-tip={muletillas.length ? `Quitar ${muletillas.length} muletillas (eh, em, mm)` : 'Muletillas. No hay ninguna clara'}>Muletillas{muletillas.length > 0 && <span className="num">{muletillas.length}</span>}</button>
        <button className="btn bajo" aria-label="Muletillas dudosas" disabled={!dudosas.size} data-prueba="ver-dudosas" onClick={verDudosa}
          data-tip={dudosas.size ? `${dudosas.size} dudosas (pues, bueno, o sea). No se quitan solas: pulsa para ir de una en una y Supr para quitarla` : 'Dudosas. No hay ninguna'}>Dudosas{dudosas.size > 0 && <span className="num">{dudosas.size}</span>}</button>
        <button className="btn bajo" aria-label="Acortar pausas" disabled={!pausas.length} data-prueba="acortar-pausas" onClick={() => void acortar()}
          data-tip={pausas.length ? `Acortar ${pausas.length} pausas largas (${ahorro.toFixed(1).replace('.', ',')} s menos)` : energiaLista ? 'Pausas. No hay ninguna larga' : 'Pausas. Midiendo la voz'}>Pausas{pausas.length > 0 && <span className="num">{pausas.length}</span>}</button>
        </div>
      </div>
      )}

      <div className="tr-texto" ref={caja} tabIndex={0} aria-label="Transcripción" data-prueba="transcripcion">
        {parrafos.map((pr, n) => (
          <p key={n}>
            <span className="tr-t num" onClick={() => irA(Math.round(pr.L[0].start * fps))}>{Math.floor(pr.L[0].start / 60)}:{String(Math.floor(pr.L[0].start % 60)).padStart(2, '0')}</span>
            {pr.L.map((x, j) => {
              const i = pr.i0 + j, k = x.clave;
              const delante = L[i - 1]?.clip !== x.clip ? quitadas.filter((q) => !q.antes && q.despues === x.clip) : [];
              const texto = cfg?.cambios?.[k] ?? x.w.t;
              const sigClip = L[i + 1]?.clip !== x.clip;
              const cls = ['tr-p', k === actual ? 'suena' : '', sel.includes(k) ? 'elegida' : '', x.w.oculta ? 'oculta' : '',
                W.MULETILLAS.has(W.limpiar(x.w.t)) ? 'muletilla' : dudosas.has(k) ? 'dudosa' : '', cfg?.enfasis?.includes(k) ? 'enfasis' : '', cfg?.quitar?.includes(k) ? 'sin-sub' : '',
                cfg?.cambios?.[k] ? 'corregida' : x.w.g ? 'glosario' : '', cfg?.partir?.includes(k) ? 'parte' : ''].filter(Boolean).join(' ');
              return (
                <span key={k}>
                  {delante.map((q) => <span key={'d' + q.despues}><Tachadas q={q} />{' '}</span>)}
                  {editando === k ? (
                    <input className="tr-edit" autoFocus defaultValue={texto} size={Math.max(3, texto.length + 1)} aria-label="Corregir palabra"
                      onBlur={(e) => { const v = e.target.value; setEditando(null); if (cfg && v !== texto) { hacer('Corregir palabra', (sq) => W.corregirPalabra(sq, cfg.pista, k, v, x.w.t)); if (pareceTermino(v, x.w.g ?? x.w.t, i)) aprender(x.w, v); } }}
                      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditando(null); }} />
                  ) : (
                    <span className={cls} data-k={k} onClick={(e) => pulsar(e, k, i)} onDoubleClick={() => cfg && setEditando(k)}
                      data-tip={x.w.oculta ? 'Se oye, pero no salió en el texto' : dudosas.has(k) ? 'Muletilla dudosa. Puede ser contenido, decide tú: Supr la quita' : x.w.g && !cfg?.cambios?.[k] ? `Corregida por el glosario. Se había escrito «${x.w.g}»` : undefined}>{texto}</span>
                  )}
                  {sigClip && quitadas.filter((q) => q.antes === x.clip).map((q) => <Tachadas key={q.antes} q={q} />)}
                  {' '}
                </span>
              );
            })}
          </p>
        ))}
      </div>

      <div className="tr-pie">
        {cfg && (
          <div className="tr-fila">
            <input className="campo peq" placeholder="Buscar" value={buscar} onChange={(e) => setBuscar(e.target.value)} aria-label="Buscar en los subtítulos" />
            <input className="campo peq" placeholder="Cambiar por" value={poner} onChange={(e) => setPoner(e.target.value)} aria-label="Reemplazar por" />
            <button className="btn bajo" disabled={!buscar.trim() || !poner.trim()} onClick={() => {
              let n = 0; hacer(`Reemplazar «${buscar}»`, (sq, PP) => { n = W.reemplazarTexto(sq, PP, cfg.pista, buscar, poner); });
              const glosa = n > 0 && !buscar.trim().includes(' ');
              avisar(n ? `${n} ${n === 1 ? 'palabra cambiada' : 'palabras cambiadas'}${glosa ? '. Apuntado en el glosario para las próximas transcripciones' : ''}` : `No hay ninguna «${buscar}»`);
              if (glosa) aprender({ t: buscar.trim() }, poner, false);
            }}>Cambiar</button>
          </div>
        )}
        <span className="etq">{L.length} palabras{nQ > 0 && ` · ${nQ} ${nQ === 1 ? 'quitada' : 'quitadas'}`} · <button className="tr-link" onClick={() => void (async () => {
          // borra las correcciones hechas a mano: se pregunta antes (pulido T3)
          if (!(await confirmar({ titulo: '¿Transcribir otra vez?', texto: 'Vuelves a elegir el idioma y la calidad. Se pierden las correcciones hechas a mano. Lo quitado del vídeo sigue quitado.', aceptar: 'Transcribir otra vez' }))) return;
          try { for (const r of rids) await api(`/api/recurso/${r}/transcripcion`, undefined, 'DELETE'); } catch (e) { avisar(textoError(e, 'empezar otra vez')); return; }
          setEstados({}); hacer('Transcribir otra vez', (_, PP) => { for (const r of rids) delete PP.transcripciones?.[r]; }); })()} data-prueba="transcribir-otra">Transcribir otra vez</button></span>
      </div>
    </div>
  );
}
