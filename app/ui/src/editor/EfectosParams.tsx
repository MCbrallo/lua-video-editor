// Lua · filas de los parámetros con nombre de un efecto o de una transición en el inspector (cambio M1). Cada
// parámetro que se anima es una fila con la barra de valor (ui/Fila.tsx) y el rombo de la clave, como en
// Transformación: pulsado pone una clave en el cabezal con el valor que hay ahí (o la quita), y con claves mover el
// valor cambia o añade la del cabezal. Las listas y los colores van en desplegable y no se animan.
import { Fragment, createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import Fila, { numTexto } from '../ui/Fila';
import Desplegable from '../ui/Desplegable';
import Pestanitas from '../ui/Pestanitas';
import { Ic } from './iconos';
import { alternarClave, claveEn } from '../proyecto/ops';
import { animable, COLORES, hexDe, ponerParam, valorParam, type Param } from '../motor/efectosParams';
import { valor } from '../motor/curvas';
import type { Clave, ValoresParam } from '../motor/tipos';

export interface Contexto {
  /** el fotograma del cabezal dentro del clip o de la transición, y si está dentro */
  rel: number; dentro: boolean;
  /** el del cabezal en el momento de actuar (puede ir por delante del pintado), o null si está fuera */
  relYa: () => number | null;
  /** ir a un fotograma dentro (para las flechas de clave anterior y siguiente) */
  irA?: (rel: number) => void;
}

/** El rombo y las flechas de una lista de claves. alternar() recibe las claves nuevas (o undefined si no queda ninguna) */
export function Rombo({ cl, nombre, ctx, valorEn, alternar, prueba }: {
  cl: Clave[] | undefined; nombre: string; ctx: Contexto; valorEn: (r: number) => number;
  alternar: (nuevas: Clave[] | undefined, quitar: boolean) => void; prueba?: string;
}) {
  const hay = claveEn(cl, ctx.rel) >= 0, animada = (cl?.length ?? 0) > 1;
  const marcas = animada ? cl!.map((x) => x[0]) : [];
  const ant = [...marcas].reverse().find((x) => x < ctx.rel), sig = marcas.find((x) => x > ctx.rel);
  const n = nombre.toLowerCase();
  return (
    <span className="claves">
      {animada && <button className="clave-ir" aria-label={`Clave anterior de ${n}`} disabled={ant === undefined} onClick={() => ctx.irA?.(ant!)}>{Ic.chevronIzquierda(11)}</button>}
      <button className={`clave ${hay ? 'puesta' : animada ? 'animada' : ''}`} aria-pressed={hay} disabled={!ctx.dentro} data-prueba={prueba}
        data-tip={!ctx.dentro ? 'Pon el cabezal dentro' : hay ? `Quitar la clave de ${n} del cabezal` : `Clave de ${n} en el cabezal`}
        onClick={() => { const r = ctx.relYa(); if (r === null) return; alternar(alternarClave(cl, r, valorEn(r)), claveEn(cl, r) >= 0); }}><i /></button>
      {animada && <button className="clave-ir" aria-label={`Clave siguiente de ${n}`} disabled={sig === undefined} onClick={() => ctx.irA?.(sig!)}>{Ic.chevronDerecha(11)}</button>}
    </span>
  );
}

const grupoVisto = new Map<string, string>();
/** En el espacio Color el inspector es una columna alta. Allí el color básico enseña Luz y Color una debajo de la
 *  otra, con su título, en vez de dos pestañitas con media columna vacía. Solo para las filas «col» (el color) */
export const TodosLosGrupos = createContext(false);
/** Los grupos juntos solo si la pantalla da para ellos (640 de alto o más). En una ventana baja siguen las pestañitas */
export function GruposJuntos({ activo, children }: { activo: boolean; children: ReactNode }) {
  const [alto, setAlto] = useState(() => window.innerHeight);
  useEffect(() => { const f = () => setAlto(window.innerHeight); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  return <TodosLosGrupos.Provider value={activo && alto >= 640}>{children}</TodosLosGrupos.Provider>;
}
/** Los grupos de una lista de parámetros (vacío si no tiene) y el que se ve ahora en la fila `prueba` */
export function gruposDe(params: Param[], prueba: string): { grupos: string[]; g: string | undefined } {
  const grupos = [...new Set(params.filter((p) => !p.interno && p.grupo).map((p) => p.grupo!))];
  return { grupos: grupos.length > 1 ? grupos : [], g: grupos.includes(grupoVisto.get(prueba) ?? '') ? grupoVisto.get(prueba)! : grupos[0] };
}
/** Los grupos de un efecto (o del color básico) como una fila de pestañas de texto, todos a la vista. Antes
 *  eran un desplegable y lo que había dentro no se veía. Los desplegables quedan para elegir un valor, no para navegar */
export function SelectorGrupo({ params, prueba, cambio }: { params: Param[]; prueba: string; cambio: () => void }) {
  const { grupos, g } = gruposDe(params, prueba);
  const todos = useContext(TodosLosGrupos);
  if (!grupos.length || (todos && prueba === 'col')) return null;
  return <Pestanitas opciones={grupos.map((x) => [x, x[0].toUpperCase() + x.slice(1)])} valor={g ?? grupos[0]} etiqueta="Qué ajustes" prueba={`${prueba}-grupo`}
    cambiar={(x) => { grupoVisto.set(prueba, x); cambio(); }} />;
}
/** Las filas de una lista de parámetros. Con grupos (el foco tiene nueve), solo las del grupo elegido en su
 *  SelectorGrupo, para que el inspector quepa. poner() recibe la etiqueta del paso de deshacer, los valores nuevos y la
 *  clave para unir los cambios seguidos de un deslizador */
export function FilasParams({ params, v, ctx, poner, prueba }: {
  params: Param[]; v: ValoresParam | undefined; ctx: Contexto;
  poner: (etiqueta: string, nuevos: ValoresParam | undefined, unir?: string) => void; prueba: string;
}) {
  const { grupos, g } = gruposDe(params, prueba);
  const todos = useContext(TodosLosGrupos) && prueba === 'col' && grupos.length > 0;
  let ultimo: string | undefined;
  return <>{params.filter((p) => !p.interno && (todos || !p.grupo || !grupos.length || p.grupo === g)).map((p) => {
    const tit = todos && p.grupo && p.grupo !== ultimo ? <h4 className="fp-grupo" key={`g-${p.grupo}`}>{p.grupo[0].toUpperCase() + p.grupo.slice(1)}</h4> : null;
    if (todos) ultimo = p.grupo;
    const fila = (() => {
    const x = valorParam(p, v, ctx.rel);
    if (p.opciones || p.color) {
      const ops: [number, string][] = p.color ? (COLORES.some(([c]) => c === x) ? COLORES : [...COLORES, [x, hexDe(x)]]) : p.opciones!;
      return (
        <Fila key={p.id} nombre={p.nombre} tip={p.explica}>
          <Desplegable className="campo peq" aria-label={p.nombre} data-prueba={`${prueba}-${p.id}`} value={String(x)}
            onChange={(e) => { const n = Number(e.target.value); poner(p.nombre, ponerParam(v, { ...p, opciones: undefined, color: false }, 0, n)); }}>
            {ops.map(([k, nom]) => <option key={k} value={String(k)}>{nom}</option>)}
          </Desplegable>
        </Fila>
      );
    }
    const k = p.escala ?? 1, paso = (p.paso ?? 0.01) * k;
    const cl = v?.[p.id];
    return (
      <div className="fila-clave" key={p.id}>
        <Fila nombre={p.nombre} tip={p.explica} valor={+(x * k).toFixed(4)} min={(p.min ?? 0) * k} max={(p.max ?? 1) * k} paso={paso}
          texto={numTexto(x * k, paso)} unidad={p.unidad} prueba={`${prueba}-${p.id}`} porDefecto={+(p.defecto * k).toFixed(4)}
          cambiar={(y) => { const r = ctx.relYa() ?? 0; poner(p.nombre, ponerParam(v, p, r, y / k), `${prueba}-${p.id}-${r}`); }} />
        {animable(p) && <Rombo cl={cl} nombre={p.nombre} ctx={ctx} prueba={`${prueba}-${p.id}-clave`} valorEn={(r) => valorParam(p, v, r)}
          alternar={(nuevas, quitar) => { const o = { ...(v ?? {}) }; if (nuevas) o[p.id] = nuevas; else delete o[p.id]; poner(quitar ? 'Quitar clave' : 'Poner clave', Object.keys(o).length ? o : undefined); }} />}
      </div>
    );
    })();
    return tit ? <Fragment key={p.id}>{tit}{fila}</Fragment> : fila;
  })}</>;
}

/** La intensidad de un efecto en rel: la fija o la de sus claves */
export const intensidadVista = (e: { intensidad: number; p?: ValoresParam }, rel: number) =>
  e.p?.intensidad && e.p.intensidad.length > 1 ? valor(e.p.intensidad, rel, e.intensidad) : e.intensidad;
