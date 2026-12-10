// Lua · medidores de audio del máster, junto al visor (como DaVinci). Leen el reproductor mientras suena: pico de
// muestra por canal con caída de 24 dB/s y marca que se queda 1,5 s, y una tercera barra con la sonoridad de los
// últimos 3 s (corta, BS.1770) con una raya en −14, que es donde queda el vídeo entero. Arriba, el pico real más alto
// (se reinicia al pulsarlo). Abajo, el botón de la mezcla. Escala de 0 a −60, lineal en dB. Los números técnicos van en
// la etiqueta flotante, a la vista solo cifras.
import { colorTema } from '../ui/tema';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { medicion, type Nivel } from '../motor/audio';
import { OBJETIVO_LUFS, TECHO_DBTP, TECHO_LIMITADOR } from '../motor/sonoridad';
import { abrirMezclador } from './Mezclador';
import { Ic } from './iconos';

const SUELO = -60, CAIDA = 24, RETEN = 1500;
const MARCAS = [0, -6, -12, -18, -24, -36, -48, -60];
const aDb = (x: number) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
export const coma1 = (d: number) => (d === -Infinity || d < SUELO ? '−∞' : `${d > 0.04 ? '+' : d < -0.04 ? '−' : ''}${Math.abs(d).toFixed(1).replace('.', ',')}`);

/** La última medida del máster de toda la secuencia (audio.ts, medicion): ganancia, sonoridad y pico real estimados */
export function useMedidaMaster() {
  return useSyncExternalStore((f) => medicion.escuchar(f), () => medicion.ultima);
}

export function Medidores({ leer, activo }: { leer: () => { pico: number[]; master?: Nivel } | null; activo: boolean }) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const caja = useRef<HTMLDivElement>(null);
  const est = useRef({ nivel: [SUELO, SUELO, SUELO], marca: [SUELO, SUELO], tMarca: [0, 0], t: 0 });
  const [maximo, setMaximo] = useState(-Infinity);
  const maxRef = useRef(-Infinity);

  // El tamaño de la caja lo da el ResizeObserver y `leer` va por referencia. Antes cada fotograma leía
  // clientWidth, que obliga al navegador a recolocar la página entera justo después de que React la cambiara (600 ms de
  // cada 6 s al reproducir un proyecto de 1 h), y cada repintado del editor traía otro `leer` y rehacía el efecto
  const leerRef = useRef(leer); leerRef.current = leer;
  const medida = useRef({ W: 0, H: 0 });
  useEffect(() => {
    let vivo = true, raf = 0, antes = -1e9;
    // Con el PC cargado los medidores se llevaban una quinta parte del hilo principal al reproducir.
    // Ahora se pintan a 30 por segundo como mucho, y lo que no se mueve (la escala con sus números y los huecos de los
    // segmentos de Lua) se dibuja una vez en dos lienzos aparte y se pega de un golpe
    let fijo: { clave: string; escala: OffscreenCanvas; mascara: OffscreenCanvas | null } | null = null;
    const pintar = (ahora: number) => {
      const c = lienzo.current, d = caja.current; if (!c || !d) return;
      if (ahora - antes < 30) { if (vivo) raf = requestAnimationFrame(pintar); return; }
      antes = ahora;
      if (!medida.current.W) medida.current = { W: d.clientWidth, H: d.clientHeight };
      const dpr = window.devicePixelRatio || 1, { W, H } = medida.current;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
      const x = c.getContext('2d')!; x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
      const e = est.current, dt = e.t ? Math.min(0.1, (ahora - e.t) / 1000) : 0; e.t = ahora;
      const n = leerRef.current();
      const caida = (activo ? CAIDA : 3 * CAIDA) * dt;
      for (let k = 0; k < 2; k++) {
        const v = Math.max(SUELO, aDb(n?.pico[k] ?? 0));
        e.nivel[k] = Math.max(v, e.nivel[k] - caida);
        if (v >= e.marca[k]) { e.marca[k] = v; e.tMarca[k] = ahora; } else if (!activo || ahora - e.tMarca[k] > RETEN) e.marca[k] = Math.max(SUELO, e.marca[k] - caida);
      }
      // sonoridad corta: ya va promediada en 3 s, no cae como un pico
      const corta = n?.master?.corta ?? -Infinity;
      e.nivel[2] = activo && isFinite(corta) ? Math.max(SUELO, corta) : Math.max(SUELO, e.nivel[2] - caida);
      const tp = aDb(n?.master?.tp ?? 0);
      if (tp > SUELO && tp > maxRef.current + 0.05) { maxRef.current = tp; setMaximo(tp); }

      const y = (db: number) => Math.round(((0 - db) / (0 - SUELO)) * (H - 1));
      const ancho = 5, sep = 2;
      for (let k = 0; k < 2; k++) {
        const bx = k * (ancho + sep);
        x.fillStyle = colorTema('--med-fondo'); x.fillRect(bx, 0, ancho, H);
        const top = y(e.nivel[k]);
        if (e.nivel[k] > SUELO) {
          // tramos de color: verde hasta −12, arena hasta donde trabaja el limitador, coral encima
          const tramos: [number, number, string][] = [[SUELO, -12, colorTema('--med-bien')], [-12, TECHO_LIMITADOR, colorTema('--med-alto')], [TECHO_LIMITADOR, 0, colorTema('--med-pico')]];
          for (const [a, b, col] of tramos) {
            if (e.nivel[k] <= a) continue;
            const ya = y(a), yb = Math.max(top, y(b));
            x.fillStyle = col; x.fillRect(bx, yb, ancho, ya - yb + (a === SUELO ? 1 : 0));
          }
        }
        if (e.marca[k] > SUELO + 1) { x.fillStyle = e.marca[k] > TECHO_LIMITADOR + 0.1 ? colorTema('--med-pico') : colorTema('--med-marca'); x.fillRect(bx, y(e.marca[k]), ancho, 1.5); }
      }
      // la sonoridad, en azul, con la raya del objetivo
      const sx = 2 * (ancho + sep) + 2;
      x.fillStyle = colorTema('--med-fondo'); x.fillRect(sx, 0, ancho, H);
      if (e.nivel[2] > SUELO) { const t = y(e.nivel[2]); x.fillStyle = colorTema('--med-lufs'); x.fillRect(sx, t, ancho, H - t); }
      x.fillStyle = colorTema('--med-objetivo'); x.fillRect(sx - 1, y(OBJETIVO_LUFS), ancho + 2, 1.5);
      const lua = !!document.documentElement.dataset.tema?.startsWith('lua');
      const clave = `${c.width}x${c.height}|${lua}|${colorTema('--med-texto')}|${colorTema('--letra')}`;
      if (!fijo || fijo.clave !== clave) {
        const nuevo = () => { const o = new OffscreenCanvas(c.width, c.height), g = o.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); return [o, g] as const; };
        const [escala, g] = nuevo();
        g.font = `500 9px ${colorTema('--letra')}`; g.textAlign = 'right'; g.textBaseline = 'middle';
        for (const m of MARCAS) {
          const yy = Math.min(H - 5, Math.max(5, y(m)));
          g.fillStyle = colorTema('--med-rejilla'); g.fillRect(sx + ancho + 2, y(m), 3, 1);
          g.fillStyle = colorTema('--med-texto'); g.fillText(m === 0 ? '0' : String(Math.abs(m)), W, yy);
        }
        let mascara: OffscreenCanvas | null = null;
        if (lua) { const [o, h] = nuevo(); h.fillStyle = colorTema('--negro'); for (let yy = H; yy > 0; yy -= 8) h.fillRect(0, yy - 8, sx + ancho + 1, 2); mascara = o; }
        fijo = { clave, escala, mascara };
      }
      x.setTransform(1, 0, 0, 1, 0, 0);
      // Lua: medidores por segmentos, 6 de luz y 2 de hueco. Los huecos se recortan, así se ve lo de debajo
      if (fijo.mascara) { x.globalCompositeOperation = 'destination-out'; x.drawImage(fijo.mascara, 0, 0); x.globalCompositeOperation = 'source-over'; }
      // escala
      x.drawImage(fijo.escala, 0, 0);
      const quieto = !activo && e.nivel.every((v) => v <= SUELO) && e.marca.every((v) => v <= SUELO);
      if (vivo && !quieto) raf = requestAnimationFrame(pintar);
    };
    raf = requestAnimationFrame(pintar);
    const ro = new ResizeObserver(() => { const d = caja.current; if (d) medida.current = { W: d.clientWidth, H: d.clientHeight }; cancelAnimationFrame(raf); raf = requestAnimationFrame(pintar); });
    if (caja.current) ro.observe(caja.current);
    return () => { vivo = false; cancelAnimationFrame(raf); ro.disconnect(); };
  }, [activo]);

  const alto = maximo > TECHO_DBTP;
  return (
    <div className="medidores" aria-label="Medidores de audio del máster">
      <button className={`med-max num ${alto ? 'alto' : ''}`} aria-label="Reiniciar el pico más alto" data-prueba="pico-real"
        data-tip={`Pico real más alto del máster, en dBTP. El limitador lo deja en ${coma1(TECHO_LIMITADOR)} para que el MP4 no pase de ${coma1(TECHO_DBTP)}. Pulsa para reiniciarlo`}
        onClick={() => { maxRef.current = -Infinity; setMaximo(-Infinity); }}>{coma1(maximo)}</button>
      <div className="med-barras" ref={caja}
        data-tip={`Picos de los canales izquierdo y derecho y, en azul, la sonoridad de los últimos 3 s (corta, en LUFS). La raya marca ${coma1(OBJETIVO_LUFS)}, donde queda el vídeo entero`}>
        <canvas ref={lienzo} />
      </div>
      <button className="btn mini med-mezcla" aria-label="Mezcla" data-prueba="abrir-mezcla" data-tip="Mezcla. Volumen de la voz, la música, los efectos y el ambiente"
        onClick={abrirMezclador}>{Ic.mezcla(14)}</button>
    </div>
  );
}
