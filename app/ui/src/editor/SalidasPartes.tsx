// Lua · piezas del diálogo de exportar para las salidas: ajustes a mano, GIF, audio, subtítulos,
// portada con su vista y el kit de serie. Todo con desplegables, nada que desplace.
import { textoError } from '../ui/explicar';
import { useEffect, useRef, useState } from 'react';
import { api, urlMedia } from '../api';
import type { EstiloRotulo, Secuencia } from '../motor/tipos';
import { aImagen, pintarPortada } from '../motor/salidas_portada';
import { cadenciaTexto } from '../proyecto/entrega';
import { nombreEstilo } from '../proyecto/estilos';
import {
  AUDIOS, CALIDADES, FPS_SALIDA, GIF_DUR, GIF_FPS, GIF_LADOS, LADOS, MODOS_SUBS, PORTADAS, SITIOS, conLado, medidasPortada, nombreLado,
  type AjustesManual, type Bilingue, type FormatoAudio, type KitSerie, type ModoSubs, type SitioRotulo,
} from '../proyecto/salidas';
import Desplegable from '../ui/Desplegable';
import { Ic } from './iconos';
import '../estilos/salidas.css';

const coma = (x: number) => String(Math.round(x * 1000) / 1000).replace('.', ',');

/** Una etiqueta pequeña encima de su control */
function Campo({ k, children, ancho, tip }: { k: string; children: React.ReactNode; ancho?: number; tip?: string }) {
  return <label className="sal-campo" style={ancho ? { flex: `0 0 ${ancho}px` } : undefined} data-tip={tip}><span className="etq">{k}</span>{children}</label>;
}

// ------------------------------------------------------------ ajustes a mano
export function AjustesFila({ a, set, ancho, alto, fpsSec, hevcDirecto, sinHevc }: {
  a: AjustesManual; set: (x: AjustesManual) => void; ancho: number; alto: number; fpsSec: [number, number]; hevcDirecto: boolean | null; sinHevc?: boolean;
}) {
  const corto = Math.min(ancho, alto);
  const m = (l: number) => conLado(ancho, alto, l);
  return (
    <div className="sal-ajustes" data-prueba="exportar-ajustes">
      <Campo k="Resolución">
        <Desplegable aria-label="Resolución" data-prueba="aj-resolucion" value={String(a.lado)} onChange={(e) => set({ ...a, lado: +e.target.value })}>
          <option value="0">{ancho}×{alto}</option>
          {LADOS.filter((l) => l !== corto).map((l) => { const x = m(l); return <option key={l} value={l}>{nombreLado(l)}, {x.ancho}×{x.alto}</option>; })}
        </Desplegable>
      </Campo>
      <Campo k="Cadencia" ancho={128} tip="Más fotogramas que la secuencia repite los que hay. Menos, salta alguno">
        <Desplegable aria-label="Cadencia" data-prueba="aj-cadencia" value={String(a.fps)} onChange={(e) => set({ ...a, fps: +e.target.value })}>
          <option value="0">{cadenciaTexto(fpsSec)} f/s, la suya</option>
          {FPS_SALIDA.filter((f) => Math.abs(f - fpsSec[0] / fpsSec[1]) > 0.01).map((f) => <option key={f} value={f}>{f} f/s</option>)}
        </Desplegable>
      </Campo>
      <Campo k="Calidad" ancho={a.calidad === 'tasa' ? 118 : 150}>
        <Desplegable aria-label="Calidad" data-prueba="aj-calidad" value={a.calidad} onChange={(e) => set({ ...a, calidad: e.target.value as AjustesManual['calidad'] })}>
          {CALIDADES.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </Desplegable>
      </Campo>
      {a.calidad === 'tasa' && (
        <Campo k="Mb/s" ancho={58}>
          <input className="campo num" type="number" min={1} max={200} step={1} value={a.mbps} aria-label="Tasa en Mb/s" data-prueba="aj-mbps"
            onChange={(e) => set({ ...a, mbps: Math.max(1, Math.min(200, +e.target.value || 1)) })} />
        </Campo>
      )}
      <Campo k="Códec" ancho={92} tip={a.codec === 'hevc' ? (hevcDirecto ? 'HEVC por la tarjeta desde el editor' : 'HEVC hecho en el servidor con la tarjeta (NVENC), desde el vídeo del editor') : sinHevc ? 'H.264, el que abre todo. El HEVC pide una tarjeta gráfica que este PC no tiene' : 'H.264, el que abre todo'}>
        <Desplegable aria-label="Códec" data-prueba="aj-codec" value={a.codec} onChange={(e) => set({ ...a, codec: e.target.value as 'h264' | 'hevc' })}>
          <option value="h264">H.264</option>
          <option value="hevc" disabled={sinHevc}>HEVC</option>
        </Desplegable>
      </Campo>
      <Campo k="Archivo" ancho={82}>
        <Desplegable aria-label="Contenedor" data-prueba="aj-contenedor" value={a.contenedor} onChange={(e) => set({ ...a, contenedor: e.target.value as 'mp4' | 'mov' })}>
          <option value="mp4">MP4</option>
          <option value="mov">MOV</option>
        </Desplegable>
      </Campo>
    </div>
  );
}

// ------------------------------------------------------------ GIF, audio y subtítulos sueltos (en el sitio de los destinos)
export function BloqueGif({ g, set, W, H, hayRango, tramoTexto, largo }: {
  g: { lado: number; fps: number; dur: number }; set: (x: { lado: number; fps: number; dur: number }) => void; W: number; H: number;
  hayRango: boolean; tramoTexto: string; largo: boolean;
}) {
  return (
    <div className="sal-bloque" data-prueba="bloque-gif">
      <span className="sal-bloque-ico">{Ic.bucle(20)}</span>
      <Campo k="Tramo" tip={hayRango ? 'Entre la entrada y la salida (I y O)' : 'No hay entrada y salida marcadas (I y O), así que sale desde el cabezal'}>
        {hayRango ? <span className={`sal-dato num${largo ? ' mal' : ''}`}>{tramoTexto}</span>
          : <Desplegable aria-label="Duración del GIF" data-prueba="gif-duracion" value={String(g.dur)} onChange={(e) => set({ ...g, dur: +e.target.value })}>
            {GIF_DUR.map((d) => <option key={d} value={d}>{d} s desde el cabezal</option>)}
          </Desplegable>}
      </Campo>
      <Campo k="Tamaño" ancho={150}>
        <Desplegable aria-label="Tamaño del GIF" data-prueba="gif-tamano" value={String(g.lado)} onChange={(e) => set({ ...g, lado: +e.target.value })}>
          {GIF_LADOS.map((l) => { const x = conLado(W, H, l); return <option key={l} value={l}>{x.ancho}×{x.alto}</option>; })}
        </Desplegable>
      </Campo>
      <Campo k="Fotogramas" ancho={104}>
        <Desplegable aria-label="Fotogramas por segundo del GIF" data-prueba="gif-fps" value={String(g.fps)} onChange={(e) => set({ ...g, fps: +e.target.value })}>
          {GIF_FPS.map((f) => <option key={f} value={f}>{f} f/s</option>)}
        </Desplegable>
      </Campo>
    </div>
  );
}

export function BloqueAudio({ f, set, lufs, dbtp }: { f: FormatoAudio; set: (x: FormatoAudio) => void; lufs: string; dbtp: string }) {
  return (
    <div className="sal-bloque" data-prueba="bloque-audio">
      <span className="sal-bloque-ico">{Ic.ondas(20)}</span>
      <Campo k="Formato" ancho={220}>
        <Desplegable aria-label="Formato del audio" data-prueba="audio-formato" value={f} onChange={(e) => set(e.target.value as FormatoAudio)}>
          {AUDIOS.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
        </Desplegable>
      </Campo>
      <span className="sal-nota">La mezcla final, la misma del vídeo, a {lufs} LUFS con el pico real bajo {dbtp} dBTP. {AUDIOS.find((a) => a.id === f)?.ayuda}.</span>
    </div>
  );
}

export function BloqueSubs({ n, idiomas, bil, setBil }: { n: number; idiomas: string; bil: Bilingue; setBil: (x: Bilingue) => void }) {
  return (
    <div className="sal-bloque" data-prueba="bloque-subtitulos">
      <span className="sal-bloque-ico">{Ic.subtitulos(20)}</span>
      {n > 1 ? (
        <Campo k="Dos idiomas" ancho={230} tip={idiomas}>
          <Desplegable aria-label="Subtítulos en dos idiomas" data-prueba="subs-bilingue" value={bil} onChange={(e) => setBil(e.target.value as Bilingue)}>
            <option value="pistas">Un archivo por idioma</option>
            <option value="lineas">Los dos en un archivo, en dos líneas</option>
          </Desplegable>
        </Campo>
      ) : null}
      <span className="sal-nota">{n ? `SRT y VTT con el texto y los tiempos de la pista de subtítulos${n > 1 ? `, ${idiomas}` : ''}. Para subirlos aparte a YouTube o a Instagram.` : 'Esta secuencia no tiene pista de subtítulos. Créala en la pestaña Subtítulos.'}</span>
    </div>
  );
}

/** Subtítulos del vídeo: en la imagen, en archivo, las dos cosas o nada, y cómo van si hay dos idiomas (solo si los hay).
 *  Cada uno en una fila con su nombre delante, del alto de las casillas de al lado */
export function FilaSubs({ n, modo, setModo, bil, setBil, idiomas }: { n: number; modo: ModoSubs; setModo: (m: ModoSubs) => void; bil: Bilingue; setBil: (b: Bilingue) => void; idiomas: string }) {
  return (
    <div className="sal-subs">
      <label className="sal-linea" data-tip={n ? MODOS_SUBS.find((m) => m.id === modo)?.ayuda : 'Esta secuencia no tiene pista de subtítulos'}>
        <span className="etq">Subtítulos</span>
        <Desplegable aria-label="Subtítulos" data-prueba="exportar-subtitulos" value={n ? modo : 'ninguna'} disabled={!n} onChange={(e) => setModo(e.target.value as ModoSubs)}>
          {!n && <option value="ninguna" hidden>Sin pista de subtítulos</option>}
          {MODOS_SUBS.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
        </Desplegable>
      </label>
      {n > 1 && (
        <label className="sal-linea" data-tip={`${idiomas}. En la imagen salen las dos pistas como las ves`}>
          <span className="etq">Dos idiomas</span>
          <Desplegable aria-label="Subtítulos en dos idiomas" data-prueba="exportar-bilingue" value={bil} disabled={modo === 'quemados' || modo === 'nada'} onChange={(e) => setBil(e.target.value as Bilingue)}>
            <option value="pistas">Un archivo por idioma</option>
            <option value="lineas">Dos líneas en un archivo</option>
          </Desplegable>
        </label>
      )}
    </div>
  );
}

// ------------------------------------------------------------ portada
export interface Portada { red: string; formato: 'jpg' | 'png'; texto: string; estilo: string; sitio: SitioRotulo; f: number }
export function TilesPortada({ red, set, W, H }: { red: string; set: (r: string) => void; W: number; H: number }) {
  return (
    <div className="exp-destinos sal-portadas" role="radiogroup" aria-label="Tamaño de la portada">
      {PORTADAS.map((d) => {
        const x = medidasPortada(d.id, W, H);
        return (
          <button key={d.id} role="radio" aria-checked={red === d.id} className={`destino${red === d.id ? ' sel' : ''}`} disabled={!x.ok}
            data-prueba={`portada-${d.id}`} data-tip={d.ayuda} onClick={() => set(d.id)}>
            <span className="destino-ico">{(d.id === 'youtube' ? Ic.monitor : d.id === 'reels' ? Ic.formato : d.id === 'publicacion' ? Ic.imagenes : Ic.secuencia)(20)}</span>
            <span className="destino-nombre">{d.nombre}</span>
            <span className="etq num">{x.ok ? `${x.ancho}×${x.alto}` : x.motivo}</span>
          </button>
        );
      })}
    </div>
  );
}

export function OpcionesPortada({ p, set, sec, estilos, durF, fps, cabezal, ancho, alto }: {
  p: Portada; set: (x: Portada) => void; sec: Secuencia; estilos: Map<string, EstiloRotulo>; durF: number; fps: number; cabezal: () => number; ancho: number; alto: number;
}) {
  // la vista se pinta con la misma función que la portada, a un cuarto de su tamaño, un momento después de cambiar algo
  const [url, setUrl] = useState<string | null>(null);
  const [pintando, setPintando] = useState(false);
  const ult = useRef(0);
  const k = 0.25, w = Math.max(2, Math.round(ancho * k / 2) * 2), h = Math.max(2, Math.round(alto * k / 2) * 2);
  const E = estilos.get(p.estilo);
  useEffect(() => {
    const n = ++ult.current;
    setPintando(true);
    const t = setTimeout(async () => {
      try {
        const px = await pintarPortada(sec, p.f, { urlVideo: (rid) => urlMedia(rid, 'proxy'), ancho: w, alto: h, rotulo: p.texto.trim() && E ? { texto: p.texto, estilo: E, sitio: p.sitio } : null });
        if (n !== ult.current) return;
        const u = URL.createObjectURL(await aImagen(px, w, h, 'jpg'));
        setUrl((v) => { if (v) URL.revokeObjectURL(v); return u; });
      } catch { /* sin vista: la portada se pinta igual al exportar */ }
      if (n === ult.current) setPintando(false);
    }, 280);
    return () => clearTimeout(t);
  }, [sec, p.f, p.texto, p.estilo, p.sitio, w, h, E]);
  useEffect(() => () => { setUrl((v) => { if (v) URL.revokeObjectURL(v); return null; }); }, []);
  const mmss = (f: number) => { const s = f / fps; return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')},${String(Math.floor((s % 1) * 10))}`; };
  const rotulos = [...estilos.values()].filter((x) => !x.agrupar);
  return (
    <div className="sal-portada" data-prueba="opciones-portada">
      <div className={`sal-vista${pintando ? ' pintando' : ''}`} style={{ aspectRatio: `${ancho} / ${alto}` }}>
        {url && <img src={url} alt="Vista de la portada" />}
      </div>
      <div className="sal-portada-ctl">
        <div className="sal-fila">
          <Campo k={`Fotograma, en ${mmss(p.f)}`}>
            <input type="range" className="deslizador" min={0} max={Math.max(0, durF - 1)} step={1} value={p.f} aria-label="Fotograma de la portada" data-prueba="portada-fotograma"
              onChange={(e) => set({ ...p, f: +e.target.value })} />
          </Campo>
          <button className="btn contorno sal-cabezal" data-prueba="portada-cabezal" onClick={() => set({ ...p, f: Math.max(0, Math.min(durF - 1, Math.round(cabezal()))) })} data-tip="El fotograma donde está el cabezal">{Ic.marcador(14)} Cabezal</button>
        </div>
        <Campo k="Rótulo encima, si quieres">
          <span className="campo"><input value={p.texto} placeholder="Sin rótulo" spellCheck aria-label="Rótulo de la portada" data-prueba="portada-texto" onChange={(e) => set({ ...p, texto: e.target.value })} /></span>
        </Campo>
        <div className="sal-fila">
          <Campo k="Estilo">
            <Desplegable aria-label="Estilo del rótulo" data-prueba="portada-estilo" value={p.estilo} disabled={!p.texto.trim()} onChange={(e) => set({ ...p, estilo: e.target.value })}>
              {rotulos.map((x) => <option key={x.id} value={x.id}>{nombreEstilo(x.id)}</option>)}
            </Desplegable>
          </Campo>
          <Campo k="Sitio" ancho={150}>
            <Desplegable aria-label="Sitio del rótulo" data-prueba="portada-sitio" value={p.sitio} disabled={!p.texto.trim()} onChange={(e) => set({ ...p, sitio: e.target.value as SitioRotulo })}>
              {SITIOS.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </Desplegable>
          </Campo>
          <Campo k="Imagen" ancho={78}>
            <Desplegable aria-label="Formato de la imagen" data-prueba="portada-formato" value={p.formato} onChange={(e) => set({ ...p, formato: e.target.value as 'jpg' | 'png' })}>
              <option value="jpg">JPG</option>
              <option value="png">PNG</option>
            </Desplegable>
          </Campo>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ kit de serie
export interface KitLista extends KitSerie { plantilla?: string }
export function useKits() {
  const [kits, setKits] = useState<KitLista[]>([]);
  const cargar = () => api<{ kits: KitLista[] }>('/api/salidas/kits').then((x) => setKits(x.kits)).catch(() => setKits([]));
  useEffect(() => { void cargar(); }, []);
  return { kits, cargar };
}

/** El kit en el pie del diálogo: elegir uno lo aplica, y se guarda lo de ahora como kit con un nombre */
export function KitPie({ kits, actual, elegir, guardar, borrar }: {
  kits: KitLista[]; actual: KitSerie | null; elegir: (k: KitSerie | null) => void; guardar: (nombre: string) => Promise<void>; borrar: (k: KitLista) => Promise<void>;
}) {
  const [nombrando, setNombrando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lista = [...kits];
  if (actual && !lista.some((k) => k.nombre.toLowerCase() === actual.nombre.toLowerCase())) lista.unshift(actual);
  const sel = actual ? lista.find((k) => k.nombre.toLowerCase() === actual.nombre.toLowerCase()) ?? null : null;
  if (nombrando !== null) {
    const ok = async () => {
      if (!nombrando.trim()) return;
      try { await guardar(nombrando.trim()); setNombrando(null); setError(null); } catch (e: any) { setError(textoError(e, 'guardar el kit')); }
    };
    return (
      <span className="sal-kit izq" data-tip={error ?? undefined}>
        <span className="campo"><input autoFocus value={nombrando} placeholder="Nombre de la serie" aria-label="Nombre del kit" data-prueba="kit-nombre"
          onChange={(e) => setNombrando(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); void ok(); } if (e.key === 'Escape') { e.stopPropagation(); setNombrando(null); } }} /></span>
        <button className="btn contorno" data-prueba="kit-guardar" disabled={!nombrando.trim()} onClick={() => void ok()}>Guardar</button>
        <button className="btn peq" aria-label="No guardar" onClick={() => setNombrando(null)}>{Ic.cerrar(14)}</button>
      </span>
    );
  }
  return (
    <span className="sal-kit izq" data-tip="Los ajustes de exportación, de la portada y los estilos de los rótulos de una serie, para repetirlos con un clic. Viaja también en las plantillas de proyecto">
      <span className="etq">Kit</span>
      <Desplegable aria-label="Kit de serie" data-prueba="kit" value={sel ? `k:${sel.nombre}` : ''} onChange={(e) => {
        const v = e.target.value;
        if (v === '__guardar') setNombrando(sel?.nombre ?? '');
        else if (v === '__borrar' && sel) void borrar(sel);
        else elegir(v.startsWith('k:') ? lista.find((k) => `k:${k.nombre}` === v) ?? null : null);
      }}>
        <option value="">Ninguno</option>
        {lista.length > 0 && <optgroup label="Series">
          {lista.map((k) => <option key={k.nombre} value={`k:${k.nombre}`}>{k.nombre}{k.plantilla ? ' · de plantilla' : ''}</option>)}
        </optgroup>}
        <optgroup label="Guardar">
          <option value="__guardar">{sel ? `Guardar los cambios en «${sel.nombre}» o uno nuevo` : 'Guardar lo de ahora como kit'}</option>
          {sel && !sel.plantilla && kits.some((k) => k.nombre === sel.nombre) && <option value="__borrar">Borrar «{sel.nombre}»</option>}
        </optgroup>
      </Desplegable>
    </span>
  );
}

export const textoCadencia = (f: number) => `${coma(f)} f/s`;
