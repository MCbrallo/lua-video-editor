// Lua · voces en el inspector. Tres secciones que pone Inspector.tsx:
//   Separar la voz: qué suena del clip (todo, solo la voz, voz con algo de fondo, sin voz o a mano con dos barras).
//     La separación se calcula una vez por medio con Demucs (servidor/voces_separar.py) y después cambiar es al momento.
//   Efecto de voz: teléfono o radio con su intensidad (motor/voces.ts).
//   Ajustar al vídeo: la música cortada por compases, con su final o con un fundido al acabar una frase (proyecto/voces.ts).
import { useEffect, useRef, useState } from 'react';
import Seccion from '../ui/Seccion';
import Fila from '../ui/Fila';
import Desplegable from '../ui/Desplegable';
import { Ic } from './iconos';
import { api } from '../api';
import { hay } from '../funciones';
import { textoError } from '../ui/explicar';
import type { Clip, Proyecto, SecuenciaP } from '../proyecto/modelo';
import { MEZCLAS_SEP, encajarPorCompases, mezclaDe, type FinalMusica } from '../proyecto/voces';
import { alargarMusica, clip as buscar } from '../proyecto/ops';
import { FILTROS_VOZ } from '../motor/voces';
import { pedirPestana } from './Inspector';

/** Al abrir una sección, el inspector la respeta al plegar otras para caber (useSinDesbordar en Inspector.tsx) */
const alAbrir = (set: (a: boolean) => void, pest: string, id: string) => (a: boolean) => { set(a); if (a) pedirPestana(pest, id); };

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;
interface Estado { disponible: boolean; hecho: boolean; modelo?: string; bajar_mb?: number; motivo?: string }
interface Trabajo { id: string; rid: string; estado: 'cola' | 'separando' | 'hecho' | 'error'; pct: number; texto: string; error: string | null; modelo: string }
const pct = (x: number) => `${Math.round(x * 100)} %`;
const coma = (x: number) => x.toFixed(1).replace('.', ',');

/** Separar la voz y el efecto de voz, para la pestaña Voz de un clip de audio (o del audio de un vídeo) */
export function VocesSec({ c, P, hacer, avisar }: { c: Clip; P: Proyecto; hacer: Hacer; avisar: (t: string) => void }) {
  return <>{c.recurso && hay('separar_voz') && <SepararSec c={c} rid={c.recurso} P={P} hacer={hacer} avisar={avisar} />}<FiltroVozSec c={c} hacer={hacer} /></>;
}

function SepararSec({ c, rid, P, hacer, avisar }: { c: Clip; rid: string; P: Proyecto; hacer: Hacer; avisar: (t: string) => void }) {
  const [abierta, setAbierta] = useState(true);
  const [estado, setEstado] = useState<Estado | null>(null);
  const [trabajo, setTrabajo] = useState<Trabajo | null>(null);
  const separado = !!P.recursos[rid]?.separado;
  useEffect(() => {
    let vivo = true;
    api<Estado>(`/api/voces/separar?rid=${rid}`).then((r) => { if (vivo) setEstado(r); }).catch(() => { if (vivo) setEstado({ disponible: false, hecho: false }); });
    return () => { vivo = false; };
  }, [rid]);
  // la mezcla que se pidió antes de tener la separación, para ponerla al acabar
  const pedida = useRef<{ voz: number; fondo: number } | null>(null);
  const poner = (v: { voz: number; fondo: number } | null, etiqueta: string, modelo?: string, unir?: string) => hacer(etiqueta, (s, PP) => {
    if (modelo && PP.recursos[rid]) PP.recursos[rid].separado = modelo;
    const x = buscar(s, c.id); if (!x) return;
    if (v) x.separar = v; else delete x.separar;
  }, unir);
  const alAcabar = useRef<(t: Trabajo) => void>(() => {});
  alAcabar.current = (t) => {
    if (t.estado === 'hecho') { setEstado((e) => e && { ...e, hecho: true }); poner(pedida.current ?? { voz: 1, fondo: 0 }, 'Separar la voz', t.modelo); }
    if (t.estado === 'error') avisar(textoError(new Error(t.error ?? ''), 'separar la voz'));
  };
  // el reloj depende solo del trabajo
  const vivoId = trabajo && (trabajo.estado === 'cola' || trabajo.estado === 'separando') ? trabajo.id : null;
  useEffect(() => {
    if (!vivoId) return;
    const id = window.setInterval(async () => {
      try {
        const L = await api<{ trabajos: Trabajo[] }>('/api/voces/trabajos');
        const x = L.trabajos.find((t) => t.id === vivoId); if (!x) return;
        setTrabajo(x);
        if (x.estado === 'hecho' || x.estado === 'error') alAcabar.current(x);
      } catch { /* el servidor contesta en la siguiente vuelta */ }
    }, 800);
    return () => clearInterval(id);
  }, [vivoId]);
  const elegir = async (id: string) => {
    const m = MEZCLAS_SEP.find((x) => x.id === id); if (!m) return;
    if (!m.v) { poner(null, 'Audio sin separar'); return; }
    if (separado && estado?.hecho) { poner(m.v, `Audio, ${m.nombre.toLowerCase()}`); return; }
    pedida.current = m.v;
    try { const T = await api<Trabajo>('/api/voces/separar', { rid }); setTrabajo(T); if (T.estado === 'hecho') alAcabar.current(T); }
    catch (e) { avisar(textoError(e, 'separar la voz')); }
  };
  if (!estado) return null;
  const ocupado = !!trabajo && (trabajo.estado === 'cola' || trabajo.estado === 'separando');
  const listo = separado && estado.hecho;
  const S = listo ? c.separar : undefined, actual = mezclaDe(S);
  const barra = (k: 'voz' | 'fondo', nombre: string, tip: string) => (
    <Fila nombre={nombre} tip={tip} valor={Math.round((S?.[k] ?? 0) * 100)} min={0} max={100} paso={5} unidad="%" prueba={`sep-${k}`} porDefecto={k === 'voz' ? 100 : 20}
      cambiar={(v) => poner({ voz: S?.voz ?? 1, fondo: S?.fondo ?? 0, [k]: v / 100 }, `Separar, ${nombre.toLowerCase()}`, undefined, `sep-${k}-${c.id}`)} />
  );
  return (
    <Seccion titulo="Separar la voz" prueba="sec-separar" abierta={abierta} onCambiar={alAbrir(setAbierta, 'voz', 'separar')}
      resumen={S ? `Voz ${pct(S.voz)}, fondo ${pct(S.fondo)}` : undefined}>
      {!estado.disponible ? <p className="nota insp-desc">{estado.motivo ?? 'Para separar la voz hace falta Demucs en este ordenador.'}</p> : <>
        <Fila nombre="Qué suena" tip={MEZCLAS_SEP.find((m) => m.id === actual)?.tip ?? 'Ajustado a mano con las dos barras'}>
          <Desplegable className="campo peq" aria-label="Qué suena del audio" data-prueba="sep-mezcla" value={actual} disabled={ocupado}
            onChange={(e) => void elegir(e.target.value)}>
            {MEZCLAS_SEP.map((m) => <option key={m.id} value={m.id}>{m.nombre}{m.v && !listo ? ' (separar)' : ''}</option>)}
            {actual === 'mano' && <option value="mano">A mano</option>}
          </Desplegable>
        </Fila>
        {S && <>{barra('voz', 'Voz', 'Cuánto suena la voz separada')}{barra('fondo', 'Fondo', 'Cuánto suena todo lo que no es voz: música, ruido, ambiente')}</>}
        {ocupado && (
          <div className="vl-prog" data-prueba="sep-progreso">
            <div className="vl-barra"><span style={{ width: `${trabajo!.pct}%` }} /></div>
            <span className="nota">{trabajo!.texto}</span>
          </div>
        )}
        {!ocupado && !listo && <p className="nota insp-desc">Separa la voz de la música y el ruido con Demucs, en este ordenador. Se calcula una vez para todo el medio{estado.bajar_mb ? `. La primera vez baja el modelo, unos ${estado.bajar_mb} MB` : ''}.</p>}
      </>}
    </Seccion>
  );
}

function FiltroVozSec({ c, hacer }: { c: Clip; hacer: Hacer }) {
  const [abierta, setAbierta] = useState(true);
  const F = c.filtroVoz, info = FILTROS_VOZ.find((x) => x.id === F?.tipo);
  const poner = (f: Clip['filtroVoz'] | null, etiqueta: string, unir?: string) => hacer(etiqueta, (s) => {
    const x = buscar(s, c.id); if (!x) return;
    if (f) x.filtroVoz = f; else delete x.filtroVoz;
  }, unir);
  return (
    <Seccion titulo="Efecto de voz" prueba="sec-efecto-voz" abierta={abierta} onCambiar={alAbrir(setAbierta, 'voz', 'efecto-voz')} resumen={F && info ? `${info.nombre}, ${pct(F.intensidad)}` : undefined}>
      <Fila nombre="Efecto" tip={info?.tip ?? 'La voz tal cual'}>
        <Desplegable className="campo peq" aria-label="Efecto de voz" data-prueba="efecto-voz" value={F?.tipo ?? ''}
          onChange={(e) => { const t = e.target.value as 'telefono' | 'radio' | ''; const i = FILTROS_VOZ.find((x) => x.id === t);
            poner(t ? { tipo: t, intensidad: F?.intensidad ?? 1 } : null, i ? `Voz de ${i.nombre.toLowerCase()}` : 'Voz sin efecto'); }}>
          <option value="">Ninguno</option>
          {FILTROS_VOZ.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
        </Desplegable>
      </Fila>
      {F && <Fila nombre="Intensidad" valor={Math.round(F.intensidad * 100)} min={0} max={100} paso={5} unidad="%" prueba="efecto-voz-intensidad" porDefecto={100}
        cambiar={(v) => poner({ tipo: F.tipo, intensidad: v / 100 }, 'Intensidad del efecto de voz', `fv-${c.id}`)} />}
    </Seccion>
  );
}

// ------------------------------------------------------------------ música
/** Cómo acabó la última vez, para no tener que elegirlo en cada pieza */
let finalElegido: FinalMusica | null = null;

/** Ajustar la música a la duración del vídeo cortando por compases. Si es corta, la alarga repitiendo un tramo */
export function EncajarMusicaSec({ c, P, fps, hacer, avisar }: { c: Clip; P: Proyecto; fps: number; hacer: Hacer; avisar: (t: string) => void }) {
  const [abierta, setAbierta] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const r = c.recurso ? P.recursos[c.recurso] : undefined, M = r?.musica;
  const [final, setFinal] = useState<FinalMusica>(finalElegido ?? (M?.final_claro ? 'real' : 'frase'));
  if (!r || !M) return null;
  const fin: FinalMusica = final === 'real' && M.final === undefined ? 'frase' : final;
  const ajustar = async () => {
    // primero en una copia: si no se puede, no queda un paso vacío en deshacer
    const prueba = encajarPorCompases(structuredClone(P.secuencias[0]), c.id, P.recursos, fps, fin);
    if (prueba.ok) {
      hacer('Ajustar la música al vídeo', (s, PP) => { encajarPorCompases(s, c.id, PP.recursos, fps, fin); });
      const partes = [prueba.quitados ? `Quita ${prueba.quitados === 1 ? 'un compás' : `${prueba.quitados} compases`} por el medio` : 'Empieza por su principio',
        fin === 'real' ? 'acaba con su final' : `acaba con un fundido de ${coma(prueba.fundido)} s al cerrar una frase`];
      avisar(`${partes.join(' y ')}${prueba.entrada > 0.05 ? `. Entra ${coma(prueba.entrada)} s tarde para cuadrar los compases` : ''}${c.rider ? '. Ajusta otra vez bajo la voz' : ''}`);
      return;
    }
    if (!prueba.corta) { avisar(prueba.motivo); return; }
    // más corta que el vídeo: se repite un tramo entre dos compases parecidos y acaba con su final
    setOcupado(true);
    try {
      const { salto } = await api<{ salto: { a: number; b: number } | null }>(`/api/musica/salto?ruta=${encodeURIComponent(r.ruta)}`);
      if (!salto) { avisar('Esta pieza es más corta que el vídeo y no tiene un tramo que se pueda repetir sin que se note'); return; }
      let res: ReturnType<typeof alargarMusica> | null = null;
      hacer('Alargar la música', (s, PP) => { res = alargarMusica(s, c.id, PP.recursos, fps, salto); });
      const x = res as ReturnType<typeof alargarMusica> | null;
      if (x && !x.ok) avisar(x.motivo);
      else if (x) avisar(`Es más corta que el vídeo. Repite ${x.vueltas === 1 ? 'una vez' : `${x.vueltas} veces`} un tramo de ${coma(salto.b - salto.a)} s y acaba con su final`);
    } catch (e) { avisar(textoError(e, 'alargar la música')); } finally { setOcupado(false); }
  };
  return (
    <Seccion titulo="Ajustar al vídeo" prueba="sec-encajar" abierta={abierta} onCambiar={alAbrir(setAbierta, 'musica', 'encajar')}>
      <Fila nombre="Final" tip={fin === 'real' ? 'Con el final de la pieza, sin fundido' : 'Un fundido de un compás que acaba justo donde empieza una frase'}>
        <Desplegable className="campo peq" aria-label="Cómo acaba la música" data-prueba="encajar-final" value={fin}
          onChange={(e) => { const v = e.target.value as FinalMusica; finalElegido = v; setFinal(v); }}>
          <option value="real" disabled={M.final === undefined}>Con su final</option>
          <option value="frase">Fundido al cerrar una frase</option>
        </Desplegable>
      </Fila>
      <button className="btn bajo claro ancho" data-prueba="encajar-musica" disabled={ocupado} onClick={() => void ajustar()}
        data-tip="Empieza por su principio y quita o repite compases enteros para que acabe con el vídeo">
        {ocupado ? <span className="giro" /> : Ic.ajustar(13)} Ajustar a la duración del vídeo</button>
    </Seccion>
  );
}
