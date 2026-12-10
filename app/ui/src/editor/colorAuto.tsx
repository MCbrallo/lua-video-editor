// Lua · color automático, cuentagotas de balance e igualar la secuencia. Todo deja valores normales en el
// básico de la corrección de color, para retocarlos a mano después. Las medidas son las de igualar el color
// (servidor, modelos_trabajo.color: seis fotogramas del tramo del clip), sin inteligencia artificial.
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Clip, Proyecto, SecuenciaP } from '../proyecto/modelo';
import { clip as buscar } from '../proyecto/ops';
import { corregirAuto, igualarColor, ponerBasico, tramoFuente, type EstadColor } from '../motor/modelos';
import { entradaDe } from '../motor/color';
import { textoError } from '../ui/explicar';
import { abrirGotero, alBalance } from './ManejadoresMascara';
import { Ic } from './iconos';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;

/** Los clips de vídeo con archivo que se pueden medir. Los grabados en log se dejan: la medida es del archivo y el
 *  color de la cámara se aplica después, así que el automático se equivocaría */
export function medibles(P: Proyecto, cs: Clip[]) {
  const s = P.secuencias[0];
  return cs.filter((c) => c.recurso && P.recursos[c.recurso]?.tipo === 'video' && s.pistas.find((p) => p.id === c.pista)?.tipo === 'video' && !entradaDe(P.recursos[c.recurso]));
}

async function medir(cs: Clip[], fps: number): Promise<(EstadColor | null)[]> {
  const r = await api<{ clips: (EstadColor | null)[] }>('/api/modelos/color', {
    clips: cs.map((c) => { const [a, b] = tramoFuente(c, fps); return { rid: c.recurso, a, b }; }),
  });
  return r.clips;
}

/** Automático para varios clips a la vez, en un solo paso de deshacer */
export async function automaticoEn(P: Proyecto, cs: Clip[], fps: number, hacer: Hacer): Promise<number> {
  const xs = medibles(P, cs);
  if (!xs.length) return 0;
  const es = await medir(xs, fps);
  const vs = xs.map((c, i) => [c.id, es[i] ? corregirAuto(es[i]!) : null] as const).filter(([, v]) => v);
  hacer(vs.length === 1 ? 'Color automático' : `Color automático en ${vs.length} clips`, (sq) => { for (const [id, v] of vs) { const y = buscar(sq, id); if (y) ponerBasico(y, v!); } });
  return vs.length;
}

/** Iguala todos los clips de vídeo de la secuencia (menos `ref`) a `ref`, en un solo paso */
export async function igualarTodosA(P: Proyecto, ref: Clip, fps: number, hacer: Hacer): Promise<number> {
  const s = P.secuencias[0];
  const otros = medibles(P, s.clips.filter((x) => x.id !== ref.id && !x.ajuste));
  if (!otros.length || !medibles(P, [ref]).length) return 0;
  const es = await medir([ref, ...otros], fps);
  if (!es[0]) return 0;
  const vs = otros.map((c, i) => [c.id, es[i + 1] ? igualarColor(es[0]!, es[i + 1]!) : null] as const).filter(([, v]) => v);
  hacer(`Igualar ${vs.length} clips a uno`, (sq) => { for (const [id, v] of vs) { const y = buscar(sq, id); if (y) ponerBasico(y, v!); } });
  return vs.length;
}

/** Los botones de arriba del básico: automático y cuentagotas */
export function ColorAuto({ c, P, fps, hacer, avisar }: { c: Clip; P: Proyecto; fps: number; hacer: Hacer; avisar: (t: string) => void }) {
  const [midiendo, setMidiendo] = useState(false);
  useEffect(() => { alBalance(avisar); return () => alBalance(null); }, [avisar]);
  const log = !!(c.recurso && entradaDe(P.recursos[c.recurso]));
  const medible = medibles(P, [c]).length > 0;
  const auto = async () => {
    setMidiendo(true);
    try {
      const n = await automaticoEn(P, [c], fps, hacer);
      avisar(n ? 'Color automático puesto. Los valores están en el básico para retocarlos.' : 'No he podido medir el clip.');
    } catch (e) { avisar(textoError(e, 'medir el color')); }
    finally { setMidiendo(false); }
  };
  return (
    <div className="col-auto" data-prueba="col-auto">
      <button className="btn bajo claro" data-prueba="col-automatico" disabled={!medible || midiendo} onClick={() => void auto()}
        data-tip={log ? 'Va grabado en log: primero el color de la cámara, y el automático no lo mide bien' : medible ? 'Exposición, balance, contraste y saturación medidos en el clip' : 'Solo para clips de vídeo'}>
        {Ic.varita(13)} {midiendo ? 'Midiendo' : 'Automático'}</button>
      <button className="btn bajo claro" data-prueba="col-cuentagotas" onClick={() => abrirGotero(c.id, 'balance')}
        data-tip="Pulsa en el visor sobre algo que debería ser blanco o gris y el balance se arregla">
        {Ic.gotero(13)} Balance</button>
    </div>
  );
}

/** Para varios clips elegidos: automático en todos e igualar todos a uno */
export function ColorAutoVarios({ cs, P, fps, hacer, avisar }: { cs: Clip[]; P: Proyecto; fps: number; hacer: Hacer; avisar: (t: string) => void }) {
  const [midiendo, setMidiendo] = useState(false);
  const xs = medibles(P, cs);
  if (!xs.length) return null;
  const correr = async (fn: () => Promise<number>, hecho: (n: number) => string) => {
    setMidiendo(true);
    try { const n = await fn(); avisar(n ? hecho(n) : 'No he podido medir los clips.'); }
    catch (e) { avisar(textoError(e, 'medir el color')); }
    finally { setMidiendo(false); }
  };
  return (
    <div className="col-auto" data-prueba="col-auto-varios">
      <button className="btn bajo claro" data-prueba="col-automatico-varios" disabled={midiendo}
        onClick={() => void correr(() => automaticoEn(P, xs, fps, hacer), (n) => `Color automático en ${n} clips.`)}
        data-tip="Cada clip con su propia medida">{Ic.paleta(13)} {midiendo ? 'Midiendo' : `Automático en los ${xs.length}`}</button>
    </div>
  );
}
