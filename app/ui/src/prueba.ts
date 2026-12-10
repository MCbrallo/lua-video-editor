// Lua · prueba. Mide lo que decide si el camino del motor vale.
// Importar, decodificar el HEVC de 10 bits del iPhone, saltar a un fotograma, reproducir 10 s, paridad entre la
// vista previa y la exportación, velocidad de exportación y duraciones de audio y vídeo en el MP4.
import type { Recurso, Secuencia } from './motor/tipos';
import { FuenteVideo } from './motor/fuente';
import { Pintor } from './motor/pintor';
import { Textos } from './motor/texto';
import { pintar, type Proveedor } from './motor/pintar';
import { Reproductor } from './motor/reproductor';
import { exportar } from './motor/exportar';
import { api, registro, urlMedia } from './api';

export type RecursoServidor = Recurso & { audio: string | null; maestro_propio: boolean };

export function secuenciaDePrueba(rec: Recurso, desde: number, n: number): Secuencia {
  return {
    ancho: 1080, alto: 1920, fps: 30, duracion_f: n,
    video: [{ id: 'c1', recurso: rec.id, en: 0, dur: n, desde, transform: { escala: [[0, 1], [Math.floor(n / 2) - 1, 1], [Math.floor(n / 2), 1.2]] } }],
    textos: [{ id: 't1', en: 0, dur: n, texto: 'Prueba de paridad Lua', estilo: {
      fuente: 'Montserrat Black', alto_pct: 3.2, color: '#FFFFFF', contorno_px: 2, contorno_color: '#000000',
      sombra_blur: 16, sombra_dy: 5, sombra_alpha: 0.9, y_pct: 70, max_ancho_pct: 78, mayusculas: true } }],
    audio: rec.medidas.tiene_audio ? [{ id: 'a1', recurso: rec.id, en: 0, dur: n, desde, fundidos: [15, 15] }] : [],
  };
}

function psnr(a: Uint8Array | Uint8ClampedArray, b: Uint8Array | Uint8ClampedArray): number {
  let s = 0, n = 0;
  for (let i = 0; i < a.length; i += 4) {
    for (let k = 0; k < 3; k++) { const d = a[i + k] - b[i + k]; s += d * d; }
    n += 3;
  }
  const mse = s / n;
  return mse === 0 ? 99 : 10 * Math.log10((255 * 255) / mse);
}

/** El techo de cualquier H.264 de 8 bits en 4:2:0. El fotograma pasado a YUV de rango completo BT.709 con el color a
 *  la mitad de resolución y vuelto a RGB, sin códec. Lo que se pierda por debajo de esto es del códec o del lector.
 *  A 540 de ancho da 46 o 47 dB, así que el 4:2:0 no es lo que limita la paridad del proxy */
function suelo420(px: Uint8Array | Uint8ClampedArray, w: number, h: number): number {
  const Y = new Float32Array(w * h), U = new Float32Array((w >> 1) * (h >> 1)), V = new Float32Array(U.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, r = px[i], g = px[i + 1], b = px[i + 2];
    const yy = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    Y[y * w + x] = Math.round(yy);
    const c = (y >> 1) * (w >> 1) + (x >> 1);
    U[c] += ((b - yy) / 1.8556) / 4; V[c] += ((r - yy) / 1.5748) / 4;
  }
  const out = new Uint8ClampedArray(px.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, c = (y >> 1) * (w >> 1) + (x >> 1), yy = Y[y * w + x], u = Math.round(U[c]), v = Math.round(V[c]);
    out[i] = yy + 1.5748 * v; out[i + 1] = yy - 0.1873 * u - 0.4681 * v; out[i + 2] = yy + 1.8556 * u; out[i + 3] = 255;
  }
  return psnr(px, out);
}

const mediana = (xs: number[]) => { const s = [...xs].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
const p95 = (xs: number[]) => { const s = [...xs].sort((p, q) => p - q); return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]; };
const r1 = (x: number) => Math.round(x * 10) / 10;
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function guardarPng(px: Uint8Array | Uint8ClampedArray, w: number, h: number, nombre: string) {
  const c = new OffscreenCanvas(w, h);
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px), w, h), 0, 0);
  const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  await api(`/api/salida/${nombre}?pos=0&nuevo=1`, b);
}

/** Lee lo exportado con el mismo camino que la vista previa (textura de WebGL), para que la comparación mida el
 *  códec y no dos conversiones de color distintas */
async function leerExportado(src: string | ArrayBuffer, fs: number[], fps: number, w: number, h: number) {
  const f = await new FuenteVideo(src).abrir();
  const pintor = new Pintor(new OffscreenCanvas(w, h), w, h);
  const out = new Map<number, Uint8Array>();
  for (const k of fs) {
    const s = await f.muestra(k / fps);
    if (!s) continue;
    const fr = s.toVideoFrame();
    pintor.limpiar();
    pintor.capa(fr, { cx: w / 2, cy: h / 2, w, h, rot: 0 });
    fr.close(); s.close();
    out.set(k, pintor.leer());
  }
  f.cerrar();
  return out;
}

async function vistaPrevia(sec: Secuencia, url: (rid: string) => string, fs: number[], w: number, h: number) {
  const pintor = new Pintor(new OffscreenCanvas(w, h), w, h), textos = new Textos();
  const fuentes = new Map<string, FuenteVideo>();
  const prov: Proveedor = {
    cierra: true,
    async muestra(clip, t) {
      let f = fuentes.get(clip.recurso);
      if (!f) { f = await new FuenteVideo(url(clip.recurso)).abrir(); fuentes.set(clip.recurso, f); }
      return f.muestra(t);
    },
  };
  const out = new Map<number, Uint8Array>();
  for (const k of fs) { await pintar(sec, k, prov, pintor, textos); out.set(k, pintor.leer()); }
  fuentes.forEach((f) => f.cerrar());
  return out;
}

export async function pruebaEtapa0(rutas: string[], visor: HTMLCanvasElement, escribe: (t: string) => void) {
  const R: Record<string, any> = { fecha: new Date().toISOString(), ua: navigator.userAgent, seguro: isSecureContext, rutas };
  const paso = (t: string) => { escribe(t); registro(t); };
  try {
    if (!isSecureContext) throw new Error('La página no está en un contexto seguro (LECCIONES 1)');
    // 1. Importar
    const recs: RecursoServidor[] = [];
    for (const r of rutas) {
      paso(`Importando ${r}`);
      const t0 = performance.now();
      const rec = await api<RecursoServidor>('/api/importar', { ruta: r });
      recs.push(rec);
      R[`importar_${recs.length}`] = { segundos: r1((performance.now() - t0) / 1000), medidas: rec.medidas, maestro_propio: rec.maestro_propio };
    }
    // 2. HEVC original del iPhone, sin pasar por el maestro
    const iphone = recs.find((r) => (r.medidas as any).codec === 'hevc');
    if (iphone) {
      paso('Decodificando el HEVC original');
      const f = await new FuenteVideo(urlMedia(iphone.id, 'original')).abrir();
      const l = f.lector(60);
      const t0 = performance.now(); let n = 0;
      for (let k = 0; k < 90; k++) { if (await l.en(60 + k / 30)) n++; }
      const seq = (performance.now() - t0) / 1000;
      const saltos: number[] = [];
      for (let k = 0; k < 8; k++) { const t1 = performance.now(); const s = await f.muestra(Math.random() * (f.duracion - 1)); s?.close(); saltos.push(performance.now() - t1); }
      l.cerrar(); f.cerrar();
      R.hevc_original = { ancho: f.ancho, alto: f.alto, fps_secuencial: r1(n / seq), salto_ms_mediana: r1(mediana(saltos)) };
    }
    for (const [i, rec] of recs.entries()) {
      const nombre = rec.nombre.replace(/\.[^.]+$/, '');
      const N = 300, desde = Math.min(20, Math.max(0, rec.medidas.duracion - 12));
      const sec = secuenciaDePrueba(rec, desde, N);
      const res: Record<string, any> = {};
      R[`caso_${i + 1}_${nombre}`] = res;
      // 3. Saltar con el cabezal y reproducir en el visor, con proxies a 540×960
      paso(`${nombre}. Vista previa`);
      const rep = new Reproductor(visor, sec, 540, 960, (rid) => urlMedia(rid, 'proxy'), (rid) => (rec.audio ? urlMedia(rid, 'audio') : null));
      await rep.preparar();
      await rep.irA(0);
      const saltos: number[] = [];
      for (let k = 0; k < 30; k++) {
        const t0 = performance.now();
        await rep.irA(Math.floor(Math.random() * N));
        rep.pintor.terminar();
        saltos.push(performance.now() - t0);
      }
      res.salto_ms = { mediana: r1(mediana(saltos)), p95: r1(p95(saltos)), max: r1(Math.max(...saltos)) };
      await rep.irA(0);
      await rep.reproducir();
      await espera(10500);
      const st = { ...rep.stats };
      rep.parar();
      res.reproducir = { pintados: st.pintados, saltados: st.saltados, segundos: r1(st.segundos), fps: r1(st.pintados / Math.max(0.1, st.segundos)) };
      const buffers = rep.buffers;
      // 4. Paridad a la resolución del proxy
      paso(`${nombre}. Paridad con proxy`);
      const fs = Array.from({ length: 30 }, () => 1 + Math.floor(Math.random() * (N - 2))).concat([1, N / 2 - 1, N / 2, N - 2]);
      const fsMas = fs.concat(fs.map((k) => k + 1), fs.map((k) => k - 1));
      const A = await vistaPrevia(sec, (rid) => urlMedia(rid, 'proxy'), fs, 540, 960);
      for (const br of [18, 14]) {
        const ex = await exportar(sec, { urlVideo: (rid) => urlMedia(rid, 'proxy'), buffers, ancho: 540, alto: 960, cuantizador: br, destino: { tipo: 'memoria' }, capturar: new Set(fs) });
        const B = await leerExportado(ex.buffer!, fsMas, 30, 540, 960);
        const ps = fs.filter((k) => B.has(k)).map((k) => psnr(A.get(k)!, B.get(k)!));
        // Composición. La vista previa contra lo que la exportación pinta antes de codificar. Tiene que ser idéntico
        const pc = fs.map((k) => psnr(A.get(k)!, ex.capturas!.get(k)!));
        // Códec. Lo que se pinta antes de codificar contra lo que sale del archivo
        const pk = fs.filter((k) => B.has(k)).map((k) => psnr(ex.capturas!.get(k)!, B.get(k)!));
        res[`composicion_q${br}`] = { psnr_min: r1(Math.min(...pc)), identicos: pc.filter((x) => x >= 99).length, de: pc.length };
        res[`codec_q${br}`] = { psnr_min: r1(Math.min(...pk)), psnr_media: r1(pk.reduce((a, b) => a + b, 0) / pk.length), bytes: ex.buffer!.byteLength };
        if (br === 18) res.suelo_420_proxy = r1(Math.min(...fs.slice(0, 8).map((k) => suelo420(ex.capturas!.get(k)!, 540, 960))));
        // Si el fotograma de al lado se parece más que el propio, hay desfase de un fotograma
        const desfase = fs.filter((k) => B.has(k + 1) && B.has(k - 1)).filter((k) => Math.max(psnr(A.get(k)!, B.get(k + 1)!), psnr(A.get(k)!, B.get(k - 1)!)) > psnr(A.get(k)!, B.get(k)!) + 0.5).length;
        res[`paridad_proxy_q${br}`] = { fotogramas: ps.length, psnr_min: r1(Math.min(...ps)), psnr_media: r1(ps.reduce((a, b) => a + b, 0) / ps.length),
          peores: fs.map((k, i) => [k, r1(ps[i])]).sort((x, y) => (x[1] as number) - (y[1] as number)).slice(0, 5), desfasados: desfase };
      }
      res.paridad_proxy = res['paridad_proxy_q18'];
      // 5. Exportación a calidad final y velocidad
      paso(`${nombre}. Exportando 1080×1920 desde el maestro`);
      const archivo = `etapa0_${nombre}.mp4`;
      const exf = await exportar({ ...sec }, { urlVideo: (rid) => urlMedia(rid, 'maestro'), buffers, ancho: 1080, alto: 1920, destino: { tipo: 'servidor', nombre: archivo }, capturar: new Set([9, N / 2 + 8]), final: true });
      await api(`/api/salida/${archivo}/terminar`, {});
      res.exportar_final = { fotogramas: exf.fotogramas, segundos: r1(exf.segundos), fps: r1(exf.fps) };
      const comp = await api(`/api/salida/${archivo}/comprobar`);
      res.comprobar = comp;
      const v = comp.pistas.find((p: any) => p.tipo === 'video'), a = comp.pistas.find((p: any) => p.tipo === 'audio');
      if (v && a) res.audio_video = { inicio_v: v.inicio, inicio_a: a.inicio, dur_v: v.duracion, dur_a: a.duracion, diferencia_muestras: Math.round(Math.abs(v.duracion - a.duracion) * 48000) };
      // Lo mismo visto por ffmpeg, que respeta las marcas de color del archivo, contra lo que se pintó antes de codificar
      const ind: number[] = [];
      for (const k of [9, N / 2 + 8]) {
        const ref = `etapa0_${nombre}_f${k}.png`;
        await guardarPng(exf.capturas!.get(k)!, 1080, 1920, ref);
        const r = await api(`/api/salida/${archivo}/independiente?ref=${ref}&f=${k}`);
        res[`independiente_f${k}`] = r;
        ind.push(r.psnr ?? 0);
      }
      res.independiente = { psnr: Math.min(...ind) };
      // 6. Paridad a calidad completa sobre lo exportado
      paso(`${nombre}. Paridad a calidad completa`);
      // Con el archivo final (cuantizador 18) y con uno a 14, que es casi el suelo de la conversión a 4:2:0
      const fs2 = [1, 37, N / 2 - 1, N / 2, N / 2 + 8];
      const A2 = await vistaPrevia(sec, (rid) => urlMedia(rid, 'maestro'), fs2, 1080, 1920);
      const B2 = await leerExportado(`/api/salida/${archivo}/archivo?t=${new URLSearchParams(location.hash.slice(1)).get('t')}`, fs2, 30, 1080, 1920);
      const ps2 = fs2.filter((k) => B2.has(k)).map((k) => psnr(A2.get(k)!, B2.get(k)!));
      res.final_q18 = { fotogramas: ps2.length, psnr_min: r1(Math.min(...ps2)), psnr_media: r1(ps2.reduce((a, b) => a + b, 0) / ps2.length) };
      const ex3 = await exportar(sec, { urlVideo: (rid) => urlMedia(rid, 'maestro'), buffers, ancho: 1080, alto: 1920, hasta: N / 2 + 10, cuantizador: 14, destino: { tipo: 'memoria' } });
      const B3 = await leerExportado(ex3.buffer!, fs2, 30, 1080, 1920);
      const ps3 = fs2.filter((k) => B3.has(k)).map((k) => psnr(A2.get(k)!, B3.get(k)!));
      res.paridad_completa = { fotogramas: ps3.length, psnr_min: r1(Math.min(...ps3)), psnr_media: r1(ps3.reduce((a, b) => a + b, 0) / ps3.length) };
      rep.cerrar();
    }
    // Umbrales de la prueba
    const casos = Object.keys(R).filter((k) => k.startsWith('caso_')).map((k) => R[k]);
    R.puertas = {
      reproduce_30fps: casos.every((c) => c.reproducir.fps >= 29.5 && c.reproducir.saltados <= 3),
      salto_menos_100ms: casos.every((c) => c.salto_ms.p95 < 100),
      exporta_45fps: casos.every((c) => c.exportar_final.fps >= 45),
      composicion_identica: casos.every((c) => c.composicion_q18.identicos === c.composicion_q18.de),
      // El códec se mide en la exportación final, leída por el navegador y por ffmpeg. A 540 de ancho la lectura del
      // navegador se queda en unos 40 dB con cualquier cuantizador (q14 da casi lo mismo que q18) y el techo del 4:2:0
      // está en 46 o 47, así que ahí mide el lector y no el códec. Se apunta, pero no es puerta
      codec_40db: casos.every((c) => c.final_q18.psnr_min >= 40 && c.independiente.psnr >= 40),
      audio_a_la_par: casos.every((c) => !c.audio_video || (c.audio_video.diferencia_muestras <= 1024 && Math.abs(c.audio_video.inicio_a - c.audio_video.inicio_v) < 0.001)),
      otro_reproductor_40db: casos.every((c) => (c.independiente?.psnr ?? 0) >= 40),
      decodifica_sin_errores: casos.every((c) => !c.comprobar.errores_decodificado),
    };
    paso('Prueba terminada. ' + JSON.stringify(R.puertas));
  } catch (e: any) {
    R.error = String(e?.stack ?? e);
    paso('Error. ' + R.error);
  }
  R.fin = true;
  await api('/api/prueba', R);
  return R;
}

/** Prueba del códec. Bytes y PSNR de la exportación con varios ajustes del codificador, sobre 120 fotogramas a
 *  1080×1920 desde el maestro. Para decidir si WebCodecs da la calidad que hace falta o si codifica ffmpeg. */
export async function pruebaCodec(rutas: string[], escribe: (t: string) => void) {
  const R: Record<string, any> = { fecha: new Date().toISOString(), tipo: 'codec' };
  try {
    for (const modo of ['quantizer', 'constant', 'variable'] as const) {
      const s = await VideoEncoder.isConfigSupported({ codec: 'avc1.640033', width: 1080, height: 1920, bitrate: 16e6, framerate: 30, bitrateMode: modo as any, hardwareAcceleration: 'prefer-hardware' });
      R[`soporta_${modo}`] = s.supported;
    }
    const rec = await api<RecursoServidor>('/api/importar', { ruta: rutas[0] });
    const N = 120, sec = secuenciaDePrueba(rec, 30, N), fs = [1, 2, 10, 30, 59, 60, 61, 90, 118];
    for (const [modo, br, q] of [['variable', 16e6, 0], ['q', 0, 26], ['q', 0, 22], ['q', 0, 18], ['q', 0, 14]] as const) {
      escribe(`Códec ${modo} ${br / 1e6} ${q}`);
      const ex = await exportar(sec, { urlVideo: (rid) => urlMedia(rid, 'maestro'), buffers: new Map(), ancho: 1080, alto: 1920, bitrate: br || 16e6, modoBitrate: q ? undefined : 'variable', cuantizador: q || undefined, destino: { tipo: 'memoria' }, capturar: new Set(fs) });
      const B = await leerExportado(ex.buffer!, fs, 30, 1080, 1920);
      const pk = fs.filter((k) => B.has(k)).map((k) => psnr(ex.capturas!.get(k)!, B.get(k)!));
      R[q ? `q${q}` : `${modo}_${br / 1e6}`] = { mbps: r1((ex.buffer!.byteLength * 8) / (N / 30) / 1e6), psnr_min: r1(Math.min(...pk)), psnr_media: r1(pk.reduce((a, b) => a + b, 0) / pk.length), fps: r1(ex.fps) };
    }
  } catch (e: any) { R.error = String(e?.stack ?? e); }
  R.fin = true;
  escribe(JSON.stringify(R));
  await api('/api/prueba', R);
}

/** Prueba de rendimiento de la exportación con muchos cortes. Tres montajes de 20 s de la misma toma: una toma
 *  seguida, 20 trozos pegados (cortes con Ctrl+B) y 20 trozos con 0,4 s quitados entre uno y otro (pausas quitadas).
 *  Cada uno se exporta con los lectores de antes (uno por clip) y con los de ahora (cerrar, heredar y adelantar), en
 *  orden antes, ahora, antes para que la caché del disco no favorezca a nadie. */
export async function pruebaRendimiento(rutas: string[], escribe: (t: string) => void) {
  const R: Record<string, any> = { fecha: new Date().toISOString(), tipo: 'rendimiento', banco: 'rendimiento', ruta: rutas[0] };
  try {
    const rec = await api<RecursoServidor>('/api/importar', { ruta: rutas[0] });
    R.medidas = rec.medidas;
    const fps = 30, N = 20, base = Math.max(0, Math.min(20, rec.medidas.duracion - 30));
    const trozos = (salto: number): Secuencia['video'] => Array.from({ length: N }, (_, k) => ({ id: `c${k}`, recurso: rec.id, en: k * fps, dur: fps, desde: base + k * (1 + salto) }));
    const montajes: [string, Secuencia['video']][] = [
      ['una_toma', [{ id: 'c0', recurso: rec.id, en: 0, dur: N * fps, desde: base }]],
      ['cortes_pegados', trozos(0)],
      ['pausas_quitadas', trozos(0.4)],
    ];
    for (const [nombre, video] of montajes) {
      const sec: Secuencia = { ancho: 1080, alto: 1920, fps, duracion_f: N * fps, video, textos: [], audio: [] };
      const r: Record<string, any> = {};
      for (const [modo, simple] of [['antes', true], ['ahora', false], ['antes2', true]] as const) {
        escribe(`${nombre}, lectores ${modo}`);
        const ex = await exportar(sec, { urlVideo: (rid) => urlMedia(rid, 'maestro'), buffers: new Map(), ancho: 1080, alto: 1920, destino: { tipo: 'memoria' }, lectoresSimples: simple });
        r[modo] = { fps: r1(ex.fps), segundos: r1(ex.segundos), ...ex.lectores };
      }
      r.mejora = r1(r.ahora.fps / ((r.antes.fps + r.antes2.fps) / 2));
      R[nombre] = r;
      escribe(`${nombre} ${JSON.stringify(r)}`);
    }
    // La entrega de verdad: al servidor, con el paso a rango de vídeo. Con la fila de escritura de antes (1) y la de
    // ahora (4), y en memoria como techo
    {
      const sec: Secuencia = { ancho: 1080, alto: 1920, fps, duracion_f: N * fps * 3, video: [{ id: 'c0', recurso: rec.id, en: 0, dur: N * fps * 3, desde: base }], textos: [], audio: [] };
      const r: Record<string, any> = {};
      for (const [modo, cola] of [['servidor_antes', 1], ['servidor_ahora', 4], ['servidor_antes2', 1], ['memoria', 0]] as const) {
        escribe(`entrega, ${modo}`);
        const nombre = `rend_${modo}_${Date.now()}.mp4`;
        const ex = await exportar(sec, { urlVideo: (rid) => urlMedia(rid, 'maestro'), buffers: new Map(), ancho: 1080, alto: 1920, final: true,
          destino: cola ? { tipo: 'servidor', nombre } : { tipo: 'memoria' }, colaEscritura: cola || undefined });
        if (cola) await api(`/api/salida/${nombre}`, undefined, 'DELETE').catch(() => {});
        r[modo] = { fps: r1(ex.fps), segundos: r1(ex.segundos), tiempos: ex.tiempos };
      }
      r.mejora = r1(r.servidor_ahora.fps / ((r.servidor_antes.fps + r.servidor_antes2.fps) / 2));
      R.entrega_60s = r;
      escribe(`entrega ${JSON.stringify(r)}`);
    }
  } catch (e: any) { R.error = String(e?.stack ?? e); }
  R.fin = true;
  escribe(JSON.stringify(R));
  await api('/api/prueba', R);
  return R;
}
