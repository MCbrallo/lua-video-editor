// Lua · sonda del HDR. Qué entrega WebCodecs al decodificar un HLG de iPhone en WebView2 y qué hace
// WebGL al subirlo a una textura. Compara lo que sale con el maestro que hace ffmpeg (hable) en el mismo instante.
// Guarda las imágenes en cache\salidas para mirarlas.
import { FuenteVideo } from './motor/fuente';
import { Pintor } from './motor/pintor';
import { api, urlMedia } from './api';
import type { RecursoServidor } from './prueba';

const r1 = (x: number) => Math.round(x * 10) / 10;

function psnr(a: Uint8Array | Uint8ClampedArray, b: Uint8Array | Uint8ClampedArray) {
  let s = 0, n = 0;
  const m = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < a.length; i += 4) {
    for (let k = 0; k < 3; k++) { const d = a[i + k] - b[i + k]; s += d * d; m[k] += a[i + k]; m[3 + k] += b[i + k]; }
    n += 3;
  }
  const px = a.length / 4;
  return { psnr: r1(s ? 10 * Math.log10((255 * 255) / (s / n)) : 99), media_a: m.slice(0, 3).map((x) => r1(x / px)), media_b: m.slice(3).map((x) => r1(x / px)) };
}

async function guardarPng(px: Uint8Array | Uint8ClampedArray, w: number, h: number, nombre: string) {
  const c = new OffscreenCanvas(w, h);
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px), w, h), 0, 0);
  const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  await api(`/api/salida/${nombre}?pos=0&nuevo=1`, b);
}

/** Pinta un fotograma girado según su metadato, cubriendo el lienzo */
function pintarGirado(p: Pintor, fr: VideoFrame, rot: number, W: number, H: number) {
  const cw = fr.displayWidth, ch = fr.displayHeight;
  const giro = rot % 180 !== 0;
  const dw = giro ? ch : cw, dh = giro ? cw : ch;
  const k = Math.max(W / dw, H / dh);
  p.limpiar();
  p.capa(fr, { cx: W / 2, cy: H / 2, w: cw * k, h: ch * k, rot });
}

export async function pruebaHdr(rutas: string[], escribe: (t: string) => void) {
  const R: Record<string, any> = { fecha: new Date().toISOString(), tipo: 'hdr' };
  const W = 1080, H = 1920, t = Number(new URLSearchParams(location.search).get('t_hdr') ?? 20.3);
  try {
    const rec = await api<RecursoServidor>('/api/importar', { ruta: rutas[0] });
    R.medidas = rec.medidas;
    const fo = await new FuenteVideo(urlMedia(rec.id, 'original')).abrir();
    const fm = await new FuenteVideo(urlMedia(rec.id, 'maestro')).abrir();
    const so = (await fo.muestra(t))!, sm = (await fm.muestra(t))!;
    R.muestra_original = { format: so.format, colorSpace: so.colorSpace, rotation: so.rotation, coded: [so.codedWidth, so.codedHeight], display: [so.displayWidth, so.displayHeight], ts: so.timestamp };
    R.muestra_maestro = { format: sm.format, colorSpace: sm.colorSpace, rotation: sm.rotation, display: [sm.displayWidth, sm.displayHeight], ts: sm.timestamp };
    const fr = so.toVideoFrame(), frm = sm.toVideoFrame();
    R.frame_original = { format: fr.format, colorSpace: fr.colorSpace?.toJSON?.() ?? fr.colorSpace, coded: [fr.codedWidth, fr.codedHeight], display: [fr.displayWidth, fr.displayHeight], rotation: (fr as any).rotation ?? null };
    // copyTo en el formato propio y en RGBA
    for (const fmt of [undefined, 'RGBA'] as const) {
      try {
        const t0 = performance.now();
        const opts: any = fmt ? { format: fmt, colorSpace: 'srgb' } : {};
        const n = fr.allocationSize(opts);
        const buf = new Uint8Array(n);
        const lay = await fr.copyTo(buf, opts);
        R[`copyTo_${fmt ?? 'propio'}`] = { bytes: n, ms: r1(performance.now() - t0), planos: lay.length };
      } catch (e: any) { R[`copyTo_${fmt ?? 'propio'}`] = { error: String(e?.message ?? e) }; }
    }
    // WebGL, el camino actual de pintar()
    const p = new Pintor(new OffscreenCanvas(W, H), W, H);
    pintarGirado(p, frm, sm.rotation, W, H);
    const A = p.leer();
    pintarGirado(p, fr, so.rotation, W, H);
    const B = p.leer();
    R.webgl_original_vs_maestro = psnr(B, A);
    await guardarPng(A, W, H, 'hdr_maestro.png');
    await guardarPng(B, W, H, 'hdr_webgl.png');
    // Canvas 2D, para ver si el navegador hace otra cosa
    const c2 = new OffscreenCanvas(W, H), x = c2.getContext('2d')!;
    x.save(); x.translate(W / 2, H / 2); x.rotate((so.rotation * Math.PI) / 180);
    const giro = so.rotation % 180 !== 0, k = Math.max(W / (giro ? fr.displayHeight : fr.displayWidth), H / (giro ? fr.displayWidth : fr.displayHeight));
    x.drawImage(fr, -fr.displayWidth * k / 2, -fr.displayHeight * k / 2, fr.displayWidth * k, fr.displayHeight * k); x.restore();
    const C = x.getImageData(0, 0, W, H).data;
    R.canvas2d_original_vs_maestro = psnr(C, A);
    await guardarPng(C, W, H, 'hdr_canvas2d.png');
    // Variantes para subir el HLG a WebGL con la conversión de color del navegador. La referencia es Canvas 2D
    const reCanvas = new OffscreenCanvas(fr.displayWidth, fr.displayHeight), rx = reCanvas.getContext('2d')!;
    const variantes: Record<string, () => Promise<TexImageSource>> = {
      via_canvas2d: async () => { rx.drawImage(fr, 0, 0); return reCanvas; },
      via_imagebitmap: async () => createImageBitmap(fr),
    };
    for (const [nombre, hacer] of Object.entries(variantes)) {
      const img = await hacer();
      p.limpiar();
      const k2 = Math.max(W / fr.displayHeight, H / fr.displayWidth);
      p.capa(img as any, { cx: W / 2, cy: H / 2, w: fr.displayWidth * k2, h: fr.displayHeight * k2, rot: so.rotation });
      const D = p.leer();
      R[`${nombre}_vs_canvas2d`] = psnr(D, C);
      R[`${nombre}_vs_maestro`] = psnr(D, A);
      if (nombre === 'via_canvas2d') await guardarPng(D, W, H, 'hdr_via_canvas2d.png');
      (img as any).close?.();
    }
    {
      const gl = p.gl as any;
      gl.unpackColorSpace = 'srgb';
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
      pintarGirado(p, fr, so.rotation, W, H);
      R.webgl_unpack_srgb_vs_canvas2d = psnr(p.leer(), C);
    }
    // Velocidad de cada camino con 120 fotogramas seguidos
    for (const camino of ['webgl', 'via_canvas2d', 'via_imagebitmap']) {
      const lec2 = fo.lector(t, t + 4);
      let m = 0; const t1 = performance.now();
      for (let f = 0; f < 120; f++) {
        const s = await lec2.en(t + f / 30); if (!s) break; const v = s.toVideoFrame();
        if (camino === 'webgl') pintarGirado(p, v, s.rotation, W, H);
        else {
          const img: any = camino === 'via_canvas2d' ? (rx.drawImage(v, 0, 0), reCanvas) : await createImageBitmap(v);
          p.limpiar(); const k3 = Math.max(W / v.displayHeight, H / v.displayWidth);
          p.capa(img, { cx: W / 2, cy: H / 2, w: v.displayWidth * k3, h: v.displayHeight * k3, rot: s.rotation });
          img.close?.();
        }
        v.close(); m++;
      }
      p.terminar();
      R[`fps_${camino}`] = r1(m / ((performance.now() - t1) / 1000));
      lec2.cerrar();
    }
    // Velocidad de subir el original a la textura
    const lec = fo.lector(t, t + 4);
    let n = 0; const t0 = performance.now();
    for (let f = 0; f < 120; f++) { const s = await lec.en(t + f / 30); if (!s) break; const v = s.toVideoFrame(); pintarGirado(p, v, s.rotation, W, H); v.close(); n++; }
    p.terminar();
    R.webgl_original_fps = r1(n / ((performance.now() - t0) / 1000));
    lec.cerrar();
    fr.close(); frm.close(); so.close(); sm.close(); fo.cerrar(); fm.cerrar();
  } catch (e: any) { R.error = String(e?.stack ?? e); }
  R.fin = true;
  escribe(JSON.stringify(R));
  await api('/api/prueba', R);
}
