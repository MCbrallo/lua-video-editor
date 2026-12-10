// Lua · exportación. Pinta cada fotograma con la misma función que la vista previa sobre un lienzo fuera de
// pantalla, lo codifica con WebCodecs (H.264 por hardware) y empaqueta el MP4 con Mediabunny. El audio sale de la
// misma programación que suena al reproducir, mezclada sin tiempo real.
import { Output, Mp4OutputFormat, StreamTarget, BufferTarget, CanvasSource, AudioBufferSource, type StreamTargetChunk } from 'mediabunny';
import type { ClipVideo, Secuencia } from './tipos';
import { FuenteVideo, Lectores } from './fuente';
import { Pintor } from './pintor';
import { Textos } from './texto';
import { pintar, type Proveedor } from './pintar';
import { mezclarPorTramos } from './audio';
import { elegirCodificador, type Codificador } from './codificador';
import { api } from '../api';

export interface OpcionesExportar {
  urlVideo: (recurso: string) => string;          // proxy o maestro
  buffers: Map<string, AudioBuffer>;
  ancho: number;
  alto: number;
  desde?: number;
  hasta?: number;
  bitrate?: number;
  modoBitrate?: 'constant' | 'variable';
  /** Calidad fija por fotograma (cuantizador de H.264, menor es mejor). El codificador de Windows ignora la tasa
   *  de bits pedida y se queda en unos 6 Mb/s (LECCIONES 5), así que la calidad se fija así */
  cuantizador?: number;
  destino: { tipo: 'memoria' } | { tipo: 'servidor'; nombre: string };
  progreso?: (hecho: number, total: number) => void;
  /** Para las pruebas. Fotogramas cuyos píxeles se guardan justo antes de codificarlos */
  capturar?: Set<number>;
  /** Entrega final. Rango de vídeo (16 a 235) antes de codificar, y el servidor marca el archivo como BT.709 de
   *  rango de vídeo y pone el índice delante (`/terminar`). Las capturas se toman antes de este paso */
  final?: boolean;
  /** Para parar a medias (Cancelar). Cierra lectores y fuentes, descarta el archivo y lanza un AbortError */
  abortar?: AbortSignal;
  /** Para la prueba de rendimiento: los lectores como antes (uno por clip, sin cerrar ni heredar) */
  lectoresSimples?: boolean;
  /** Trozos de 8 MB que pueden ir de camino al servidor mientras se sigue codificando. Con 1 (como antes) cada trozo
   *  para la codificación hasta que el servidor lo ha escrito */
  colaEscritura?: number;
  /** Cadencia del archivo si no es la de la secuencia (salidas). Cada fotograma de salida pinta el de la secuencia que
   *  le toca en el tiempo: se repiten o se saltan, nunca se inventan. El audio es el mismo */
  fpsSalida?: number;
  /** 'hevc' solo si WebCodecs lo codifica en este equipo (puedeHevc en salidas_cola.ts). Por defecto H.264 */
  codec?: 'avc' | 'hevc';
  /** sin pista de audio (el GIF) */
  sinAudio?: boolean;
}

export interface Resultado {
  fotogramas: number;
  segundos: number;
  fps: number;
  /** con qué codificó, para el registro */
  codificador: string;
  buffer?: ArrayBuffer;
  capturas?: Map<number, Uint8Array>;
  /** lectores abiertos a la vez como mucho, heredados en los cortes y abiertos antes de tiempo */
  lectores?: { maximo: number; heredados: number; adelantados: number };
  /** en qué se fue el tiempo, en segundos: mezclar el audio, pintar (con esperar a los fotogramas), pasar a rango de
   *  vídeo, entregar al codificador (con esperarle) y cerrar el archivo */
  tiempos?: { audio: number; pintar: number; rango: number; codificar: number; cerrar: number };
}

export async function exportar(sec: Secuencia, o: OpcionesExportar): Promise<Resultado> {
  const desde = o.desde ?? 0, hasta = o.hasta ?? sec.duracion_f, fps = sec.fps;
  const lienzo = new OffscreenCanvas(o.ancho, o.alto);
  const pintor = new Pintor(lienzo, o.ancho, o.alto);
  const textos = new Textos();
  const fuentes = new Map<string, FuenteVideo>();
  // una sola apertura por fuente aunque la pidan dos clips a la vez
  const abriendo = new Map<string, Promise<FuenteVideo>>();
  const fuente = (rid: string) => {
    let f = abriendo.get(rid);
    if (!f) { f = new FuenteVideo(o.urlVideo(rid)).abrir().then((x) => { fuentes.set(rid, x); return x; }); abriendo.set(rid, f); }
    return f;
  };
  const lectores = new Lectores(sec, fuente, { simple: o.lectoresSimples, antes: 8 });
  const prov: Proveedor = { cierra: false, muestra: (clip: ClipVideo, t: number) => lectores.muestra(clip, t) };

  let target: StreamTarget | BufferTarget;
  if (o.destino.tipo === 'memoria') target = new BufferTarget();
  else {
    const nombre = o.destino.nombre;
    let primero = true;
    // Los trozos van en fila: Mediabunny solo espera cuando la fila está llena, así la codificación no se para cada vez
    // que un trozo viaja al servidor (la escritura se comía la mayor parte del tiempo de exportar)
    target = new StreamTarget(new WritableStream<StreamTargetChunk>({
      async write(ch) {
        await api(`/api/salida/${encodeURIComponent(nombre)}?pos=${ch.position}&nuevo=${primero ? 1 : 0}`, ch.data);
        primero = false;
      },
    }, new CountQueuingStrategy({ highWaterMark: o.colaEscritura ?? 4 })), { chunked: true, chunkSize: 8 * 1024 * 1024 });
  }
  // Calidad por defecto, cuantizador 18. Medido a 1080×1920, unos 20 Mb/s y 43 dB frente a lo pintado
  const salida = new Output({ format: new Mp4OutputFormat({ fastStart: o.destino.tipo === 'memoria' ? 'in-memory' : false }), target });
  const codec = o.codec ?? 'avc';
  const fo = o.fpsSalida && Math.abs(o.fpsSalida - fps) > 1e-6 ? o.fpsSalida : fps;
  const nSal = fo === fps ? hasta - desde : Math.max(1, Math.round(((hasta - desde) / fps) * fo));
  // con qué se codifica aquí (codificador.ts). ?sin_gpu hace de PC sin tarjeta: solo se acepta la CPU
  const sinGpu = typeof location !== 'undefined' && new URLSearchParams(location.search).has('sin_gpu');
  const q = o.cuantizador ?? 18;
  const cod: Codificador = await elegirCodificador(codec, o.ancho, o.alto, fo, q, sinGpu ? async (c) => c.hardwareAcceleration !== 'prefer-hardware' && !!(await VideoEncoder.isConfigSupported(c).catch(() => null))?.supported : undefined);
  const cuant = o.modoBitrate || !cod.fija ? undefined : q;
  const video = new CanvasSource(lienzo, {
    codec, bitrate: o.bitrate ?? (cod.fija ? 16e6 : cod.bitrate), bitrateMode: o.modoBitrate ?? 'variable',
    // Mediabunny solo admite constant o variable. El modo de cuantizador se pone en la configuración que llega al VideoEncoder
    onEncoderConfig: (cfg: VideoEncoderConfig) => { if (cuant) (cfg as any).bitrateMode = 'quantizer'; }, keyFrameInterval: 2, hardwareAcceleration: cod.acel, latencyMode: 'quality',
  });
  salida.addVideoTrack(video, { frameRate: fo });
  const hayAudio = !o.sinAudio && sec.audio.some((c) => o.buffers.has(c.recurso));
  // El AAC de Windows no acepta más de 192 kb/s (LECCIONES 3)
  const audio = hayAudio ? new AudioBufferSource({ codec: 'aac', bitrate: 192e3 }) : null;
  if (audio) salida.addAudioTrack(audio);
  await salida.start();

  const capturas = new Map<number, Uint8Array>();
  const t0 = performance.now();
  const parar = () => { if (o.abortar?.aborted) throw new DOMException('Exportación cancelada', 'AbortError'); };
  const T = { audio: 0, pintar: 0, rango: 0, codificar: 0, cerrar: 0 };
  let ta = performance.now();
  const marca = (k: keyof typeof T) => { const n = performance.now(); T[k] += (n - ta) / 1000; ta = n; };
  // La mezcla del audio va en su propio hilo (OfflineAudioContext) a la vez que se pintan los
  // fotogramas. En 15 min eran 65 s parados antes del primero. Mediabunny guarda el vídeo codificado hasta que llega el
  // audio, así que se deja ir por delante como mucho dos minutos de vídeo (unos 300 MB) y ahí se espera a la mezcla
  // La mezcla va por tramos de un minuto (audio.ts, mezclarPorTramos) en un bucle aparte, y el vídeo solo espera si
  // se adelanta más de dos minutos al audio ya mezclado. Así con 1 h se empieza a escribir enseguida y la memoria no crece
  let audioHasta = desde, errorAudio: unknown = null, sinMas = !audio;
  const mezcla: Promise<void> | null = audio ? (async () => {
    for await (const t of mezclarPorTramos(sec, o.buffers, desde, hasta, 60, 3, () => !!o.abortar?.aborted)) { await audio.add(t.buf); audioHasta = t.hasta; }
  })().catch((e) => { errorAudio = e; }).finally(() => { sinMas = true; }) : null;
  const tope = Math.round(fps * 120);
  const esperarMezcla = async () => { if (mezcla) await mezcla; if (errorAudio) throw errorAudio; };
  try {
    for (let k = 0; k < nSal; k++) {
      const f = fo === fps ? desde + k : Math.min(hasta - 1, desde + Math.floor((k * fps) / fo + 1e-6));
      parar();
      if (!sinMas && f - audioHasta > tope) {
        while (!sinMas && f - audioHasta > tope) { parar(); await new Promise((r) => setTimeout(r, 20)); }
        if (errorAudio) throw errorAudio;
        marca('audio');
      }
      lectores.mantener(f);
      await pintar(sec, f, prov, pintor, textos);
      if (o.capturar?.has(f)) capturas.set(f, pintor.leer());
      marca('pintar');
      if (o.final) { pintor.aRangoVideo(); marca('rango'); }
      await video.add(k / fo, 1 / fo, cuant ? ({ [codec]: { quantizer: cuant } } as VideoEncoderEncodeOptions) : undefined);
      marca('codificar');
      if (o.progreso && k % 30 === 0) o.progreso(f - desde, hasta - desde);
    }
    parar();
    await esperarMezcla(); marca('audio');
    await salida.finalize();
    marca('cerrar');
  } catch (e) {
    await salida.cancel().catch(() => {});
    throw e;
  } finally {
    lectores.cerrar();
    fuentes.forEach((f) => f.cerrar());
  }
  const seg = (performance.now() - t0) / 1000;
  return {
    fotogramas: nSal, segundos: seg, fps: nSal / seg, codificador: `${cod.acel === 'prefer-hardware' ? 'gráfica' : 'CPU o gráfica'}, ${cuant ? `calidad ${cuant}` : `${Math.round((o.bitrate ?? cod.bitrate) / 1e6)} Mb/s`}`,
    buffer: target instanceof BufferTarget ? target.buffer ?? undefined : undefined, capturas,
    lectores: { maximo: lectores.maximo, heredados: lectores.heredados, adelantados: lectores.adelantados },
    tiempos: Object.fromEntries(Object.entries(T).map(([k, v]) => [k, Math.round(v * 10) / 10])) as Resultado['tiempos'],
  };
}
