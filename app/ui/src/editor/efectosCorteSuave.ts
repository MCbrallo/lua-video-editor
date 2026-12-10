// Lua · el encaje del Corte suave. Cuando un corte lleva la transición «suave», se busca la
// cara en el último fotograma del clip de antes y en el primero del de después (servidor/efectos_caras.py, YuNet) y se
// guardan sus cajas, ya pasadas a fracción del lienzo, en los parámetros internos de la transición. Así lo pinta
// pintar() igual en la vista previa y en el MP4, y al reabrir el proyecto no hay que buscar otra vez.
// Es un paso de deshacer propio («Encaje del corte suave»). Cada corte se busca una vez por sesión y por tiempos de
// la fuente: deshacer el encaje no lo vuelve a poner solo, y recortar el corte (otros tiempos) sí lo rehace.
import { useEffect } from 'react';
import { api } from '../api';
import { fpsDe, segundosDesde, type Clip, type Proyecto, type SecuenciaP } from '../proyecto/modelo';
import { anteriorPegado, clip as buscar } from '../proyecto/ops';
import type { ValoresParam } from '../motor/tipos';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void) => void;
const vistos = new Set<string>();
const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** La caja de la cara en fracción del medio a centro y alto en fracción del lienzo, con el clip cubriendo el lienzo y
 *  su escala y posición fijas (las claves no se miran: el encaje es una aproximación que se corrige con el fundido) */
function aLienzo(caja: number[], P: Proyecto, c: Clip, W: number, H: number) {
  const r = P.recursos[c.recurso!], gira = (r.medidas.rotacion ?? 0) % 180 !== 0;
  const vw = gira ? r.medidas.alto : r.medidas.ancho, vh = gira ? r.medidas.ancho : r.medidas.alto;
  const esc = c.transform?.escala?.[0]?.[1] ?? 1, tx = c.transform?.x?.[0]?.[1] ?? 0.5, ty = c.transform?.y?.[0]?.[1] ?? 0.5;
  const k = Math.max(W / vw, H / vh) * esc;
  const [x, y, w, h] = caja;
  return { x: tx + (x + w / 2 - 0.5) * vw * k / W, y: ty + (y + h / 2 - 0.5) * vh * k / H, alto: h * vh * k / H };
}

export function useCorteSuave(P: Proyecto, hacer: Hacer) {
  useEffect(() => {
    const s = P.secuencias[0], fps = fpsDe(s), { ancho: W, alto: H } = s.formato;
    for (const B of s.clips) {
      const t = B.transicion;
      if (t?.tipo !== 'suave' || t.p?.modo?.[0]?.[1] === 1) continue;
      const A = anteriorPegado(s, B.id);
      if (!A?.recurso || !B.recurso || P.recursos[A.recurso]?.tipo !== 'video' || P.recursos[B.recurso]?.tipo !== 'video') continue;
      const tA = r3(segundosDesde(A) + ((A.dur - 1) / fps) * (A.velocidad ?? 1)), tB = r3(segundosDesde(B));
      if (t.p?.ta?.[0]?.[1] === tA && t.p?.tb?.[0]?.[1] === tB && t.p?.cara) continue;
      const clave = `${B.id}|${A.recurso}@${tA}|${B.recurso}@${tB}`;
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      const pedir = (c: Clip, x: number) => api<{ caras: (number[] | null)[] | null }>('/api/efectos/caras', { ruta: P.recursos[c.recurso!].ruta, tiempos: [x] })
        .then((r) => r.caras?.[0] ?? null).catch(() => null);
      void Promise.all([pedir(A, tA), pedir(B, tB)]).then(([ca, cb]) => {
        hacer('Encaje del corte suave', (sq, PP) => {
          const y = buscar(sq, B.id), a = buscar(sq, A.id);
          if (!y?.transicion || y.transicion.tipo !== 'suave' || !a) return;
          const p: ValoresParam = { ...(y.transicion.p ?? {}), ta: [[0, tA]], tb: [[0, tB]], cara: [[0, ca && cb ? 1 : 0]] };
          if (ca && cb) {
            const fa = aLienzo(ca, PP, a, W, H), fb = aLienzo(cb, PP, y, W, H);
            Object.assign(p, { ax: [[0, r3(fa.x)]], ay: [[0, r3(fa.y)]], aa: [[0, r3(fa.alto)]], bx: [[0, r3(fb.x)]], by: [[0, r3(fb.y)]], ba: [[0, r3(fb.alto)]] });
          }
          y.transicion.p = p;
        });
      });
    }
  }, [P, hacer]);
}
