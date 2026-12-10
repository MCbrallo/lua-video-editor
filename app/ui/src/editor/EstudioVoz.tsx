// Lua · estudio de voz en el espacio Sonido. La mejora de voz ya valía para la voz de un medio
// desde el inspector. Aquí se trabaja por tomas: se elige una toma de la línea de tiempo, se escucha su tramo en bucle
// y se cambia entre antes y después al momento (dos audios a la vez, uno callado, así el cambio no salta) y, si convence,
// el mismo modo pasa a todas las tomas de esa pista. Cada modo se calcula una vez por medio; el original no se toca
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, urlMedia } from '../api';
import { Ic } from './iconos';
import Desplegable from '../ui/Desplegable';
import { textoError } from '../ui/explicar';
import { duracionF as reloj } from '../ui/formatoTiempo';
import { fpsDe, segundosDesde, velocidad, type Proyecto, type SecuenciaP } from '../proyecto/modelo';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => unknown;
interface ModoVL { id: string; nombre: string; resumen?: string; aviso?: string }
interface TrabajoVL { id: string; rid: string; modo: string; estado: 'cola' | 'mejorando' | 'hecho' | 'error'; pct: number; texto: string; error: string | null }
let modosVL: Promise<{ disponible: boolean; modos: ModoVL[] }> | null = null;

// El texto de cada modo cabe entero en el panel. El largo de la mejora de voz,
// con su aviso, sale al pasar el ratón
const DESC_CORTA: Record<string, string> = {
  natural: 'Limpia poco y deja el ambiente.',
  estudio: 'Voz limpia y clara para locución.',
  podcast: 'Como de estudio. Cambia algo el timbre.',
  rescate: 'Audio muy dañado. Revisa el timbre.',
  acabado: 'Sin IA. Iguala, comprime y nivela.',
};
const descCorta = (id: string, resumen?: string) => DESC_CORTA[id] ?? (resumen ?? '').split(/(?<=\.)\s/)[0];

export function EstudioVoz({ P, sel, f, hacer, avisar }: { P: Proyecto; sel: string[]; f: number; hacer: Hacer; avisar: (t: string) => void }) {
  const s = P.secuencias[0], fps = fpsDe(s);
  const [modos, setModos] = useState<ModoVL[] | null>(null);
  useEffect(() => {
    let vivo = true;
    modosVL ??= api('/api/mejora_voz');
    // si la primera petición falla (el servidor aún arrancaba), la siguiente vez se pide otra vez en vez de quedarse rota
    modosVL.then((r) => { if (!r.disponible) modosVL = null; if (vivo) setModos(r.disponible ? r.modos : []); }).catch(() => { modosVL = null; if (vivo) setModos([]); });
    return () => { vivo = false; };
  }, []);

  // las tomas: los clips que llevan voz, por pista y en orden. Una pista de voz entera cuenta. Sin pista de voz, las de audio
  // sin papel (ni música, ni ambiente, ni efectos). Un clip de efectos o de otra pista solo cuenta si se ha transcrito y
  // tiene palabras: un sonido suelto no es una voz y mejorarlo lo estropea (el proyecto del tráiler solo tenía efectos)
  const tomas = useMemo(() => {
    const audio = s.pistas.filter((p) => p.tipo === 'audio'), hayVoz = audio.some((p) => p.papel === 'voz');
    const habla = (r: string) => (P.transcripciones?.[r]?.palabras.length ?? 0) >= 3;
    const vale = (p: (typeof audio)[number], r: string) => p.papel === 'voz' || (p.papel !== 'musica' && p.papel !== 'ambiente' && ((!hayVoz && p.papel !== 'efectos') || habla(r)));
    return audio.flatMap((p) => s.clips.filter((c) => c.pista === p.id && c.recurso && P.recursos[c.recurso]?.medidas.tiene_audio && vale(p, c.recurso))
      .sort((a, b) => a.en - b.en).map((c, i) => ({ c, p, n: i + 1 })));
  }, [s.clips, s.pistas, P.recursos, P.transcripciones]);
  // la toma de partida: la elegida en la línea de tiempo, o la que suena bajo el cabezal, o la primera
  const [elegida, setElegida] = useState<string | null>(null);
  const deSel = tomas.find((t) => sel.includes(t.c.id))?.c.id;
  const bajo = tomas.find((t) => f >= t.c.en && f < t.c.en + t.c.dur)?.c.id;
  const id = (elegida && tomas.some((t) => t.c.id === elegida) ? elegida : null) ?? deSel ?? bajo ?? tomas[0]?.c.id ?? null;
  const toma = tomas.find((t) => t.c.id === id) ?? null;
  const rid = toma?.c.recurso ?? null;
  const actual = rid ? P.recursos[rid]?.mejoraVoz ?? null : null;
  const [probar, setProbar] = useState<string | null>(null);   // el modo que se compara; por defecto el que tiene
  // '' es el original: está en la misma lista, así volver a él es elegirlo y usarlo como cualquier modo
  const modo = probar !== null ? probar : actual ?? modos?.[0]?.id ?? null;
  const original = modo === '';

  // lo calculado de este medio y los trabajos en marcha
  const [hechos, setHechos] = useState<Record<string, string[]>>({});
  useEffect(() => {
    if (!rid || hechos[rid]) return;
    api<{ hechos: string[] }>(`/api/mejora_voz?rid=${rid}`).then((r) => setHechos((h) => ({ ...h, [rid]: r.hechos ?? [] }))).catch(() => {});
  }, [rid, hechos]);
  const listo = !!(rid && modo && hechos[rid]?.includes(modo));   // el modo ya calculado para esta toma
  const [trabajos, setTrabajos] = useState<TrabajoVL[]>([]);
  const [lote, setLote] = useState<{ ids: string[]; modo: string; rids: string[]; pista: string } | null>(null);
  const vivos = trabajos.filter((t) => t.estado === 'cola' || t.estado === 'mejorando');
  const finLote = useRef<() => void>(() => {});
  useEffect(() => {
    if (!vivos.length) return;
    const k = window.setInterval(async () => {
      try {
        const L = await api<{ trabajos: TrabajoVL[] }>('/api/mejora_voz/trabajos');
        const mios = trabajos.map((t) => L.trabajos.find((x) => x.id === t.id) ?? t);
        setTrabajos(mios);
        for (const x of mios) if (x.estado === 'hecho') setHechos((h) => (h[x.rid]?.includes(x.modo) ? h : { ...h, [x.rid]: [...(h[x.rid] ?? []), x.modo] }));
        if (mios.every((x) => x.estado === 'hecho' || x.estado === 'error')) finLote.current();
      } catch { /* el siguiente */ }
    }, 800);
    return () => window.clearInterval(k);
  }, [vivos.length, trabajos]);

  const calcular = async (rids: string[], m: string) => {
    const T: TrabajoVL[] = [];
    for (const r of rids) {
      try { T.push(await api<TrabajoVL>('/api/mejora_voz/mejorar', { rid: r, modo: m })); }
      catch (e: any) { avisar(textoError(e, 'mejorar la voz')); }
    }
    for (const x of T) if (x.estado === 'hecho') setHechos((h) => ({ ...h, [x.rid]: [...new Set([...(h[x.rid] ?? []), x.modo])] }));
    setTrabajos(T);
    return T;
  };
  const poner = (rids: string[], m: string | null, etq: string) => hacer(etq, (_, PP) => {
    for (const r of rids) { const R = PP.recursos[r]; if (!R) continue; if (m) R.mejoraVoz = m; else delete R.mejoraVoz; }
  });

  // escuchar: el tramo de la toma en bucle, con los dos audios a la vez y uno callado
  const antes = useRef<HTMLAudioElement | null>(null), despues = useRef<HTMLAudioElement | null>(null);
  const [sonando, setSonando] = useState(false);
  const [oir, setOir] = useState<'antes' | 'despues'>('despues');
  const tramo = toma ? { desde: segundosDesde(toma.c), dur: toma.c.dur / fps / velocidad(toma.c) } : null;
  const parar = () => { antes.current?.pause(); despues.current?.pause(); setSonando(false); };
  useEffect(() => parar, [id, modo]);   // otra toma u otro modo: se para
  useEffect(() => {
    if (antes.current) antes.current.muted = listo && oir !== 'antes';
    if (despues.current) despues.current.muted = !listo || oir !== 'despues';
  }, [oir, listo, sonando]);
  const tocar = async () => {
    if (sonando) { parar(); return; }
    // antes de calcular solo existe el audio original (el de después aún no está montado): se oye ese
    const a = antes.current, d = despues.current; if (!a || !tramo) return;
    a.currentTime = tramo.desde; if (d) d.currentTime = tramo.desde;
    a.muted = listo && oir !== 'antes'; if (d) d.muted = !listo || oir !== 'despues';
    try { await Promise.all([a.play(), listo && d ? d.play() : Promise.resolve()]); setSonando(true); }
    catch (e) { avisar(textoError(e, 'escuchar la toma')); }
  };
  // el bucle: al pasar del final del tramo, los dos vuelven al principio juntos
  const alAvanzar = () => {
    const a = antes.current, d = despues.current; if (!a || !tramo) return;
    if (a.currentTime >= tramo.desde + tramo.dur) { a.currentTime = tramo.desde; if (d) d.currentTime = tramo.desde; }
    else if (d && listo && Math.abs(d.currentTime - a.currentTime) > 0.06) d.currentTime = a.currentTime;
  };

  // mientras llegan los modos se reserva el sitio del panel, para que el espacio Sonido no dé un salto al aparecer
  if (!modos) return <section className="lua-voz" aria-label="Mejora de voz"><div className="son-cab"><b>Mejora de voz</b></div><p className="nota">Leyendo los modos…</p></section>;
  const cab = (ahora?: string) => <div className="son-cab"><b>Mejora de voz</b>{ahora && <span className="lv-ahora" data-tip="Cómo suena esta toma en el proyecto ahora mismo">En el proyecto: {ahora}</span>}</div>;
  if (!modos.length) return <section className="lua-voz" aria-label="Mejora de voz">{cab()}<p className="nota">Para mejorar la voz hace falta el motor de mejora instalado en este ordenador.</p></section>;
  if (!toma || !rid || modo === null) return <section className="lua-voz" aria-label="Mejora de voz">{cab()}<p className="nota" data-prueba="lv-sin-voz">No hay voz en este proyecto. Pon una locución o una entrevista y saldrá aquí. La música y los efectos no pasan por la mejora de voz.</p><p className="nota">¿Hay una voz en una pista de efectos? Transcríbela en Guion y la reconoceré.</p></section>;

  const dePista = tomas.filter((t) => t.p.id === toma.p.id);
  const ridsPista = [...new Set(dePista.map((t) => t.c.recurso!))];
  const faltan = ridsPista.filter((r) => (P.recursos[r]?.mejoraVoz ?? '') !== modo);
  const ocupado = vivos.length > 0;
  const mio = trabajos.find((t) => t.rid === rid && t.modo === modo && (t.estado === 'cola' || t.estado === 'mejorando'));
  const fallo = trabajos.find((t) => t.rid === rid && t.modo === modo && t.estado === 'error');   // antes un fallo no se veía en ningún sitio
  const nombreModo = (m: string | null) => (m ? modos.find((x) => x.id === m)?.nombre ?? m : 'el original');
  const enUso = (actual ?? '') === modo;   // la toma ya suena con este modo

  const aplicarPista = async () => {
    if (original) { poner(ridsPista, null, `Voz original en ${toma.p.nombre}`); avisar(`${toma.p.nombre} vuelve a la voz original`); return; }
    const T = await calcular(ridsPista, modo);
    if (!T.length) return;
    const ids = T.map((t) => t.id);
    const fin = () => {
      finLote.current = () => {};
      setLote(null);
      poner(ridsPista, modo, `Mejora de voz ${nombreModo(modo)} en ${toma.p.nombre}`);
      avisar(`${ridsPista.length === 1 ? 'La toma' : `Las ${ridsPista.length} tomas`} de ${toma.p.nombre} suenan con ${nombreModo(modo)}`);
    };
    if (T.every((t) => t.estado === 'hecho')) { fin(); return; }
    setLote({ ids, modo, rids: ridsPista, pista: toma.p.nombre });
    finLote.current = () => { setTrabajos((x) => { if (x.some((t) => t.estado === 'error')) avisar('Alguna toma no se pudo mejorar. Las demás quedan calculadas'); return x; }); fin(); };
  };
  const hechosLote = lote ? trabajos.filter((t) => lote.ids.includes(t.id) && t.estado === 'hecho').length : 0;
  const desc = original ? 'La voz tal como se grabó.' : descCorta(modo, modos.find((m) => m.id === modo)?.resumen);
  // lo que falta para poder oír este modo, dicho en una línea
  const estado = 'Calcula este modo para poder oírlo. Se hace una vez y tarda uno o dos minutos';

  return (
    <section className="lua-voz" aria-label="Mejora de voz" data-prueba="estudio-voz">
      {cab(nombreModo(actual))}
      <div className="lv-filas">
        <label className="lv-fila"><span className="etq">Toma</span>
          <Desplegable className="campo peq" aria-label="Toma" data-prueba="lv-toma" value={toma.c.id} onChange={(e) => { setElegida(e.target.value); setProbar(null); }}>
            {tomas.map((t) => <option key={t.c.id} value={t.c.id}>{t.p.nombre} · toma {t.n} · desde {reloj(t.c.en, fps)}</option>)}
          </Desplegable>
        </label>
        <label className="lv-fila"><span className="etq">Modo</span>
          <Desplegable className="campo peq" aria-label="Modo de mejora de voz" data-prueba="lv-modo" value={modo} disabled={ocupado} onChange={(e) => setProbar(e.target.value)}>
            <option value="">Original</option>
            {modos.map((m) => <option key={m.id} value={m.id}>{m.nombre}{hechos[rid]?.includes(m.id) ? ' · lista' : ''}</option>)}
          </Desplegable>
        </label>
      </div>
      <p className="nota lv-desc">{desc}</p>
      {/* el flujo, en el orden en que se hace: calcular, escuchar y comparar, usar. Lo que aún no se puede hacer no se enseña */}
      {!original && !listo && !mio && !lote && !fallo && <p className="nota lv-estado" data-prueba="lv-estado">{estado}.</p>}
      {(mio || lote) && (
        <div className="vl-prog" data-prueba="lv-progreso">
          <div className="vl-barra"><span style={{ width: `${lote ? Math.round((hechosLote / Math.max(1, lote.ids.length)) * 100) : mio!.pct}%` }} /></div>
          <span className="nota">{lote ? `Calculando ${Math.min(hechosLote + 1, lote.ids.length)} de ${lote.ids.length} tomas de ${lote.pista}` : `${mio!.texto}${mio!.pct ? ` · ${mio!.pct} %` : ''}`}</span>
        </div>
      )}
      {fallo && !mio && <p className="nota lv-error" role="alert" data-prueba="lv-error">{fallo.error ? `No se pudo mejorar: ${fallo.error}` : 'No se pudo mejorar la voz.'}</p>}
      {(original || listo) && (
        <>
          <p className="nota lv-estado" data-prueba="lv-estado">{original ? (enUso ? 'Esta toma suena tal como se grabó.' : 'Vuelve a la voz tal como se grabó.') : enUso ? 'Esta toma ya suena con este modo.' : 'Calculado. Compara con el original y úsalo si te convence.'}</p>
          <div className="lv-oir">
            <button className="btn peq contorno lv-tocar" data-prueba="lv-tocar" aria-label={sonando ? 'Parar' : 'Escuchar la toma'} data-tip={sonando ? 'Parar' : 'Escuchar el tramo de la toma en bucle'} onClick={() => void tocar()}>
              {sonando ? Ic.pausa(14) : Ic.play(14)} {sonando ? 'Parar' : 'Escuchar'}</button>
            {!original && (
              <div className="lv-seg" role="group" aria-label="Qué voz oyes">
                <button className={oir === 'antes' ? 'sel' : ''} aria-pressed={oir === 'antes'} data-prueba="lv-ab-antes" onClick={() => setOir('antes')}>Original</button>
                <button className={oir === 'despues' ? 'sel' : ''} aria-pressed={oir === 'despues'} data-prueba="lv-ab-despues"
                  data-tip="Cambia al momento entre las dos voces mientras suena" onClick={() => setOir('despues')}>Mejorada</button>
              </div>
            )}
          </div>
        </>
      )}
      <div className="lv-acciones">
        {!original && !listo
          ? <button className="btn peq principal" data-prueba="lv-calcular" disabled={ocupado} data-tip="Calcula este modo para esta toma. Después la oyes y la comparas con el original"
              onClick={() => { setTrabajos((x) => x.filter((t) => !(t.rid === rid && t.modo === modo))); void calcular([rid], modo); }}>{Ic.ondas(14)} {mio ? 'Calculando…' : fallo ? 'Reintentar' : `Calcular ${nombreModo(modo)}`}</button>
          : <button className="btn peq principal" data-prueba="lv-usar" disabled={ocupado || enUso}
              onClick={() => poner([rid], original ? null : modo, original ? 'Voz original' : `Voz mejorada, ${nombreModo(modo)}`)}>
              {Ic.ok(14)} {enUso ? 'En uso en esta toma' : 'Usar en esta toma'}</button>}
        <button className="btn peq claro" data-prueba="lv-pista" disabled={ocupado || !faltan.length}
          data-tip={faltan.length ? `Calcula lo que falte y pone ${nombreModo(modo)} en ${ridsPista.length === 1 ? 'la toma' : `las ${ridsPista.length} tomas`} de ${toma.p.nombre}` : `Toda la pista ya suena con ${nombreModo(modo)}`}
          onClick={() => void aplicarPista()}>{Ic.pistaAudio(14)} A toda la pista</button>
      </div>
      <audio ref={antes} src={urlMedia(rid, 'audio')} preload="auto" onTimeUpdate={alAvanzar} onEnded={parar} />
      {listo && <audio ref={despues} src={`${urlMedia(rid, 'audio')}&vl=${modo}`} preload="auto" />}
    </section>
  );
}
