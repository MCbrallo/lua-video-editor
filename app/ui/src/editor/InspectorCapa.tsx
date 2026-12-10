// Lua · las pestañas Máscara y Croma del inspector de un vídeo o una imagen. Máscara lleva
// el modo de fusión arriba (una fila) y las máscaras del clip, cada una como un bloque plegable igual que los efectos,
// con su forma, qué lado se ve, cómo se junta con las de antes y sus parámetros con rombo de clave por grupos para que
// la pestaña quepa. Croma lleva el color (con el cuentagotas del visor), tolerancia, suavidad, quitar el reflejo y ver
// la máscara en blanco y negro.
import { useState } from 'react';
import Seccion from '../ui/Seccion';
import Fila from '../ui/Fila';
import Desplegable from '../ui/Desplegable';
import { Ic } from './iconos';
import { FilasParams, Rombo, SelectorGrupo, gruposDe, type Contexto } from './EfectosParams';
import { abrirGotero, abrirMascara, cerrarMascara } from './ManejadoresMascara';
import { FORMAS, JUNTAS, MAX_MASCARAS, PARAMS_MASCARA, alternarForma, nombreForma, nuevaMascara, puntosEn, type FormaMascara, type JuntaMascara, type Mascara } from '../motor/mascaras';
import { GRUPOS_FUSION, MODOS } from '../motor/fusion';
import { PARAMS_CROMA, TELAS } from '../motor/croma';
import { hexDe } from '../motor/efectosParams';
import type { ValoresParam } from '../motor/tipos';
import type { Clip, Proyecto, SecuenciaP } from '../proyecto/modelo';
import { clip as buscar } from '../proyecto/ops';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;
type Props = { c: Clip; hacer: Hacer; f: number; irA?: (f: number) => void; cabezal?: () => number };

/** Las dos pestañas, para ponerlas al final de las de un vídeo o una imagen */
export function pestanasCapa(p: Props): [string, string, React.ReactNode][] {
  return [['mascara', 'Máscara', <MascarasSec key="m" {...p} />], ['croma', 'Croma', <><CromaSec key="c" {...p} /><FusionSec key="f" {...p} /></>]];
}

// abiertas al llegar. No se recuerda lo plegado: el inspector pliega solo lo de abajo si no cabe, y eso no es del usuario
function Sec({ id, titulo, children, restablecer, resumen }: { id: string; titulo: string; children: React.ReactNode; restablecer?: () => void; resumen?: React.ReactNode }) {
  const [abierta, setAbierta] = useState(true);
  return (
    <Seccion titulo={titulo} abierta={abierta} prueba={`sec-${id}`} resumen={abierta ? undefined : resumen}
      onCambiar={setAbierta}
      extra={restablecer && <button className="btn mini" aria-label={`Restablecer ${titulo.toLowerCase()}`} data-tip={`Restablecer ${titulo.toLowerCase()}`} onClick={restablecer}>{Ic.restaurar(13)}</button>}>
      {children}
    </Seccion>
  );
}

const ctxDe = (c: Clip, f: number, irA?: (f: number) => void, cabezal?: () => number): Contexto => {
  const rel = f - c.en;
  return { rel, dentro: rel >= 0 && rel < c.dur, relYa: () => { const r = (cabezal?.() ?? f) - c.en; return r >= 0 && r < c.dur ? r : null; }, irA: irA ? (r) => irA(c.en + r) : undefined };
};

// ---- fusión y máscaras ------------------------------------------------------------------------------------------

const abierta = new Map<string, string>();
function MascarasSec({ c, hacer, f, irA, cabezal }: Props) {
  const [, refrescar] = useState(0);
  const lista = c.mascaras ?? [];
  const ab = abierta.get(c.id) ?? lista[lista.length - 1]?.id;
  const ctx = ctxDe(c, f, irA, cabezal);
  /** cambia una máscara del clip */
  const cambiar = (id: string, etiqueta: string, fn: (m: Mascara) => void, unir?: string) => hacer(etiqueta, (sq) => {
    const m = buscar(sq, c.id)?.mascaras?.find((x) => x.id === id); if (m) fn(m);
  }, unir ? `${unir}-${c.id}-${id}` : undefined);
  const anadir = (forma: FormaMascara) => {
    const id = `m${Date.now().toString(36)}`;
    abierta.set(c.id, id);
    hacer(`Máscara ${nombreForma(forma).toLowerCase()}`, (sq) => { const y = buscar(sq, c.id); if (y) y.mascaras = [...(y.mascaras ?? []), nuevaMascara(forma, id)]; });
    abrirMascara(c.id, id);
  };
  // los nombres llevan número si hay dos de la misma forma
  const nombre = (m: Mascara, k: number) => {
    const iguales = lista.filter((x) => x.forma === m.forma);
    return iguales.length > 1 ? `${nombreForma(m.forma)} ${lista.slice(0, k + 1).filter((x) => x.forma === m.forma).length}` : nombreForma(m.forma);
  };
  return (
    <Sec id="mascaras" titulo="Máscaras" resumen={lista.length ? `${lista.length}` : 'Ninguna'}
      restablecer={lista.length ? () => { cerrarMascara(); hacer('Sin máscaras', (sq) => { const y = buscar(sq, c.id); if (y) delete y.mascaras; }); } : undefined}>
      <div className="efp-arriba">
        <Desplegable className="campo peq" aria-label="Añadir una máscara" data-prueba="mk-anadir" value="" disabled={lista.length >= MAX_MASCARAS}
          data-tip={lista.length >= MAX_MASCARAS ? `Como mucho ${MAX_MASCARAS} por clip` : 'Una máscara deja ver solo una parte del clip'}
          onChange={(e) => anadir(e.target.value as FormaMascara)}>
          <option value="" hidden>Añadir máscara</option>
          {FORMAS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </Desplegable>
      </div>
      {!lista.length && <p className="nota insp-desc">Deja ver solo una parte del clip: un círculo, un rectángulo, una banda o una forma a mano. Se dibuja y se ajusta en el visor.</p>}
      {lista.map((m, k) => {
        const abre = ab === m.id, params = PARAMS_MASCARA[m.forma], prueba = `mk-${k}`;
        const ponerP = (etiqueta: string, nuevos: ValoresParam | undefined, unir?: string) => cambiar(m.id, etiqueta, (x) => { if (nuevos) x.p = nuevos; else delete x.p; }, unir);
        const resumen = [m.invertir ? 'fuera' : '', k > 0 && m.junta && m.junta !== 'suma' ? JUNTAS.find((j) => j[0] === m.junta)?.[1].toLowerCase() : ''].filter(Boolean).join(', ');
        return (
          <div className={`efp${abre ? ' abierto' : ''}`} key={m.id}>
            <div className="fila-clave efp-cab">
              <button className="efp-abrir" aria-expanded={abre} data-prueba={`${prueba}-abrir`}
                onClick={() => { abierta.set(c.id, abre ? '' : m.id); if (!abre) abrirMascara(c.id, m.id); refrescar((x) => x + 1); }}>
                <span className="chev">{Ic.chevronAbajo(12)}</span><span className="efp-n">{nombre(m, k)}</span>
                {resumen && <span className="efp-res">{resumen}</span>}
              </button>
              <span className="claves">
                <button className="clave-ir" aria-label={`Editar ${nombre(m, k).toLowerCase()} en el visor`} data-tip="Ajustarla en el visor" data-prueba={`${prueba}-visor`}
                  onClick={() => { abierta.set(c.id, m.id); abrirMascara(c.id, m.id); refrescar((x) => x + 1); }}>{Ic.mascara(12)}</button>
                <button className="clave-ir" aria-label={`Quitar ${nombre(m, k).toLowerCase()}`} data-tip="Quitar la máscara" data-prueba={`${prueba}-quitar`}
                  onClick={() => hacer('Quitar máscara', (sq) => { const y = buscar(sq, c.id); if (!y?.mascaras) return; y.mascaras = y.mascaras.filter((x) => x.id !== m.id); if (!y.mascaras.length) delete y.mascaras; })}>{Ic.cerrar(12)}</button>
              </span>
            </div>
            {abre && <div className="efp-cuerpo">
              <div className="efp-arriba mk-fila">
                <Desplegable className="campo peq" aria-label="Forma de la máscara" data-prueba={`${prueba}-forma`} value={m.forma} data-tip={FORMAS.find((x) => x[0] === m.forma)?.[2]}
                  onChange={(e) => { const fm = e.target.value as FormaMascara; cambiar(m.id, 'Forma de la máscara', (x) => { x.forma = fm; if (fm === 'pluma' && !x.puntos) x.puntos = []; }); abrirMascara(c.id, m.id); }}>
                  {FORMAS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
                </Desplegable>
                <Desplegable className="campo peq" aria-label="Qué se ve" data-prueba={`${prueba}-invertir`} value={m.invertir ? 'fuera' : 'dentro'} data-tip="Lo de dentro de la forma o lo de fuera"
                  onChange={(e) => { const fuera = e.target.value === 'fuera'; cambiar(m.id, 'Invertir la máscara', (x) => { if (fuera) x.invertir = true; else delete x.invertir; }); }}>
                  <option value="dentro">Se ve dentro</option>
                  <option value="fuera">Se ve fuera</option>
                </Desplegable>
              </div>
              <SelectorGrupo params={params} prueba={prueba} cambio={() => refrescar((x) => x + 1)} />
              {k > 0 && <Fila nombre="Con las de antes" tip={JUNTAS.find((j) => j[0] === (m.junta ?? 'suma'))?.[2]}>
                <Desplegable className="campo peq" aria-label="Cómo se junta con las de antes" data-prueba={`${prueba}-junta`} value={m.junta ?? 'suma'}
                  onChange={(e) => { const j = e.target.value as JuntaMascara; cambiar(m.id, 'Juntar máscaras', (x) => { if (j === 'suma') delete x.junta; else x.junta = j; }); }}>
                  {JUNTAS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
                </Desplegable>
              </Fila>}
              {/* cabos: la forma de la pluma con claves, en el grupo Tamaño, el más corto */}
              {m.forma === 'pluma' && gruposDe(params, prueba).g === 'Tamaño' && <div className="fila-clave">
                <Fila nombre="Forma" tip="Con claves, los puntos van de una forma a otra. Pon una clave, ve a otro momento y mueve los puntos en el visor">
                  <span className="mk-forma-n">{puntosEn(m, ctx.rel).length} puntos{(m.formas?.length ?? 0) > 1 ? ', animada' : ''}</span>
                </Fila>
                <Rombo cl={m.formas?.map((x) => [x.f, 0] as [number, number])} nombre="la forma" ctx={ctx} prueba={`${prueba}-forma-clave`} valorEn={() => 0}
                  alternar={(_n, quitar) => { const r = ctx.relYa(); if (r === null) return; cambiar(m.id, quitar ? 'Quitar clave de forma' : 'Clave de forma', (x) => alternarForma(x, r)); }} />
              </div>}
              <FilasParams params={params} v={m.p} ctx={ctx} poner={ponerP} prueba={prueba} />
            </div>}
          </div>
        );
      })}
    </Sec>
  );
}

/** El modo de fusión, una fila bajo el croma (si no cabe, se pliega ella y no el croma): los dos dicen cómo se junta el clip con lo de debajo */
function FusionSec({ c, hacer }: Props) {
  const modo = MODOS.find((m) => m[0] === (c.fusion ?? 'normal')) ?? MODOS[0];
  return (
    <Sec id="fusion" titulo="Fusión" resumen={modo[1]}>
      <Fila nombre="Modo" tip={modo[2]}>
        <Desplegable className="campo peq" aria-label="Modo de fusión" data-prueba="fusion-modo" value={modo[0]} data-tip={modo[2]}
          onChange={(e) => { const v = e.target.value; hacer('Modo de fusión', (sq) => { const y = buscar(sq, c.id); if (!y) return; if (v === 'normal') delete y.fusion; else y.fusion = v; }); }}>
          <option value="normal">Normal</option>
          {GRUPOS_FUSION.map((g) => <optgroup key={g} label={g}>{MODOS.filter((m) => m[3] === g).map((m) => <option key={m[0]} value={m[0]}>{m[1]}</option>)}</optgroup>)}
        </Desplegable>
      </Fila>
    </Sec>
  );
}

// ---- croma ------------------------------------------------------------------------------------------------------

function CromaSec({ c, hacer, f, irA, cabezal }: Props) {
  const cr = c.croma, ctx = ctxDe(c, f, irA, cabezal);
  const poner = (etiqueta: string, fn: (x: NonNullable<Clip['croma']>) => void, unir?: string) => hacer(etiqueta, (sq) => {
    const y = buscar(sq, c.id); if (!y) return;
    const x = { ...(y.croma ?? { color: TELAS[0][0] }) }; fn(x); y.croma = x;
  }, unir ? `${unir}-${c.id}` : undefined);
  const gotero = (
    <button className="btn bajo claro ancho" data-prueba="croma-elegir" onClick={() => abrirGotero(c.id)}
      data-tip="Pulsa después en el color del fondo, en el visor">{Ic.gotero(13)} Elegir el color en el visor</button>
  );
  if (!cr) return (
    <Sec id="croma" titulo="Croma">
      <p className="nota insp-desc">Quita un fondo de un solo color, como una tela verde o azul, y deja ver lo de debajo.</p>
      {gotero}
      <Fila nombre="O la tela">
        <Desplegable className="campo peq" aria-label="Color de tela" data-prueba="croma-tela" value=""
          onChange={(e) => { const n = Number(e.target.value); poner('Croma', (x) => { x.color = n; }); }}>
          <option value="" hidden>Elegir tela</option>
          {TELAS.map(([n, t]) => <option key={n} value={String(n)}>{t}</option>)}
        </Desplegable>
      </Fila>
    </Sec>
  );
  const enTelas = TELAS.some(([n]) => n === cr.color);
  return (
    <Sec id="croma" titulo="Croma" restablecer={() => hacer('Sin croma', (sq) => { const y = buscar(sq, c.id); if (y) delete y.croma; })}>
      <Fila nombre="Color" tip="El color que se quita">
        <span className="ck-color">
          <span className="rot-muestra" style={{ background: hexDe(cr.color) }} />
          <Desplegable className="campo peq" aria-label="Color que se quita" data-prueba="croma-color" value={String(cr.color)}
            onChange={(e) => { const n = Number(e.target.value); poner('Color del croma', (x) => { x.color = n; }); }}>
            {TELAS.map(([n, t]) => <option key={n} value={String(n)}>{t}</option>)}
            {!enTelas && <option value={String(cr.color)}>Elegido, {hexDe(cr.color).toUpperCase()}</option>}
          </Desplegable>
          <button className="btn mini" aria-label="Elegir el color en el visor" data-tip="Elegir el color en el visor" data-prueba="croma-gotero-btn" onClick={() => abrirGotero(c.id)}>{Ic.gotero(13)}</button>
        </span>
      </Fila>
      <FilasParams params={PARAMS_CROMA} v={cr.p} ctx={ctx} prueba="croma"
        poner={(etiqueta, nuevos, unir) => poner(etiqueta, (x) => { if (nuevos) x.p = nuevos; else delete x.p; }, unir)} />
      <Fila nombre="Ver" tip="La máscara en blanco y negro ayuda a ajustar: lo blanco se queda, lo negro se va. Solo en el visor, nunca en la exportación">
        <Desplegable className="campo peq" aria-label="Qué se ve" data-prueba="croma-ver" value={cr.ver ? 'mascara' : 'imagen'}
          onChange={(e) => { const v = e.target.value === 'mascara'; poner(v ? 'Ver la máscara del croma' : 'Ver la imagen', (x) => { if (v) x.ver = true; else delete x.ver; }); }}>
          <option value="imagen">La imagen</option>
          <option value="mascara">La máscara en blanco y negro</option>
        </Desplegable>
      </Fila>
      {cr.ver && <p className="nota insp-desc">Lo blanco se queda y lo negro se va. Al exportar sale la imagen.</p>}
    </Sec>
  );
}
