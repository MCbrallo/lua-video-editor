// Lua · los rótulos de Lua contra los (puerta, «el texto coincide con la galería de
// estilos»). Pinta cada estilo con el motor sobre negro a 1080×1920, sin animación, y lo compara con lo que
// dibujó pruebas\rotulos.py con el compositor.
import { api } from './api';
import { Pintor } from './motor/pintor';
import { Textos, animTexto } from './motor/texto';
import { ease } from './motor/curvas';
import { cargarEstilos } from './proyecto/estilos';
import { guardarPng } from './prueba';

async function leerPng(nombre: string): Promise<Uint8ClampedArray | null> {
  const t = new URLSearchParams(location.hash.slice(1)).get('t');
  const r = await fetch(`/api/salida/${nombre}/archivo?t=${t}`);
  if (!r.ok) return null;
  const bm = await createImageBitmap(await r.blob());
  const c = new OffscreenCanvas(bm.width, bm.height), x = c.getContext('2d')!;
  x.drawImage(bm, 0, 0);
  return x.getImageData(0, 0, bm.width, bm.height).data;
}

export async function pruebaRotulos(texto: string, escribe: (t: string) => void) {
  const R: Record<string, any> = { fecha: new Date().toISOString(), tipo: 'rotulos', banco: 'etapa1', texto };
  try {
    const estilos = await cargarEstilos();
    const W = 1080, H = 1920, p = new Pintor(new OffscreenCanvas(W, H), W, H), T = new Textos();
    for (const id of ['gigante', 'gigante_serif', 'capitulo', 'anton_impacto', 'mayusculas', 'editorial_serif']) {
      const E = estilos.get(id); if (!E) continue;
      const clip = { id, en: 0, dur: 300, texto, estilo: E };
      const d = T.dibujado(clip, W, H), a = animTexto(E, 60, 240, 30, ease);
      p.limpiar();
      p.capa(d.lienzo, { cx: W / 2, cy: H / 2, w: W, h: H, rot: 0 }, a.opacidad);
      const M = p.leer();
      await guardarPng(M, W, H, `rotulo_lua_${id}.png`);
      const Hd = await leerPng(`rotulo_ref_${id}.png`);
      if (!Hd) { R[id] = { error: 'falta la referencia' }; continue; }
      // PSNR solo donde hay texto en alguno de los dos (el negro de alrededor inflaría la cifra), y desplazamiento
      // del centro de masa del texto
      let s = 0, n = 0, mx = 0, my = 0, mw = 0, hx = 0, hy = 0, hw = 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4, a1 = M[i] + M[i + 1] + M[i + 2], a2 = Hd[i] + Hd[i + 1] + Hd[i + 2];
        if (a1 > 30 || a2 > 30) { for (let k = 0; k < 3; k++) { const dd = M[i + k] - Hd[i + k]; s += dd * dd; } n += 3; }
        mx += x * a1; my += y * a1; mw += a1; hx += x * a2; hy += y * a2; hw += a2;
      }
      R[id] = {
        psnr_texto: Math.round(10 * Math.log10((255 * 255) / Math.max(1e-9, s / Math.max(1, n))) * 10) / 10,
        desplazamiento_px: [Math.round((mx / mw - hx / hw) * 10) / 10, Math.round((my / mw - hy / hw) * 10) / 10],
        tinta: Math.round((mw / Math.max(1, hw)) * 1000) / 1000,   // 1 es la misma cantidad de texto
      };
      escribe(`${id} ${JSON.stringify(R[id])}`);
    }
    const ids = Object.keys(R).filter((k) => R[k]?.tinta !== undefined);
    // mismo sitio (centro del texto a menos de 2 px) y la misma cantidad de texto (±5 %) en todos los estilos
    R.puertas = { rotulos_como_referencia: ids.length >= 6 && ids.every((k) => Math.hypot(...(R[k].desplazamiento_px as [number, number])) < 2 && Math.abs(R[k].tinta - 1) < 0.05) };
  } catch (e: any) { R.error = String(e?.stack ?? e); }
  R.fin = true;
  escribe(JSON.stringify(R));
  await api('/api/prueba', R);
}
