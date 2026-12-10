// Lua · pestaña Color del inspector. Un desplegable elige qué se ve (Básico, HSL, Curvas, Ruedas, LUT y,
// en un vídeo, el color de la cámara), así la pestaña cabe sin desplazarse a 1280x650. A la derecha, el menú del color
// (copiar, pegar, preajustes, capa de ajuste) y restablecer lo que se ve. Básico, HSL, ruedas y la intensidad del LUT
// se animan con el rombo de clave, como los efectos; las curvas y el LUT elegido, con su propio rombo (cabos). Zona
// limita la corrección a una forma del visor. Con varios clips elegidos, ColorVarios pone lo mismo en todos.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Fila from '../ui/Fila';
import Desplegable from '../ui/Desplegable';
import Menu from '../ui/Menu';
import { Ic } from './iconos';
import { FilasParams, Rombo, SelectorGrupo, type Contexto } from './EfectosParams';
import { abrirMascara } from './ManejadoresMascara';
import { Curvas, CANALES } from './ColorCurvas';
import { Rueda } from './ColorRuedas';
import { alCambiarPreajustes, borrarPreajuste, colorCopiado, copiarColor, elegirCube, guardarPreajuste, hayDialogo, lutsDisco, nombreLut, preajustesYa, verPreajustes, type LutDisco } from './ColorLut';
import { aLaVista, useOcultos } from '../ui/galeria';
import { alternarCurvas, alternarLut, curvasEn, errorLut, esRecta, GAMAS, lutEn, LUTS_LUA, olvidarLut, P_BASICO, P_HSL, P_LUT, PARAMS_COLOR, partesDe, ponerCurva, ponerLut, RUEDAS, type Canal, type Correccion, type Punto } from '../motor/colorClip';
import { FORMAS, PARAMS_MASCARA, nuevaMascara, type FormaMascara } from '../motor/mascaras';
import { ponerParam, valoresEn, type Param } from '../motor/efectosParams';
import { clip as buscar } from '../proyecto/ops';
import { crearAjuste, ponerCorreccion } from '../proyecto/color_ops';
import type { Clip, Proyecto, SecuenciaP } from '../proyecto/modelo';
import type { ValoresParam } from '../motor/tipos';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;
export type Seccion = 'basico' | 'hsl' | 'curvas' | 'ruedas' | 'lut' | 'zona' | 'camara';
// cabos: Zona limita la corrección a una forma (y en la capa de ajuste lleva también su opacidad)
const SECCIONES: [Seccion, string][] = [['basico', 'Básico'], ['hsl', 'HSL'], ['curvas', 'Curvas'], ['ruedas', 'Ruedas'], ['lut', 'LUT'], ['zona', 'Zona']];
const P_OPACIDAD: Param = { id: 'opacidad', nombre: 'Opacidad', defecto: 1, min: 0, max: 1, paso: 0.01, escala: 100, unidad: '%', explica: 'Cuánto se nota la capa sobre lo de debajo' };

// un punto tras el nombre (•) dice qué sección, gama o curva está tocada
// lo que se ve se recuerda mientras la app está abierta, así al pasar de un clip a otro se sigue en el mismo sitio
let vista: Seccion = 'basico', gama = 'rojo', canal: Canal = 'm';
/** pedir desde fuera una sección (las pruebas, o el editor al poner un LUT) */
export function verColor(s: Seccion) { vista = s; }

// los nombres de las formas dichos como zona
const ZONAS: Partial<Record<FormaMascara, string>> = { lineal: 'Un lado de una línea', espejo: 'Una banda', elipse: 'Un círculo', rect: 'Un rectángulo', pluma: 'Una forma a mano' };
const IDS_HSL = new Set(P_HSL.map((p) => p.id)), IDS_BASICO = new Set(P_BASICO.map((p) => p.id));
const IDS_RUEDAS = new Set(RUEDAS.flatMap(([r]) => [`${r}_x`, `${r}_y`, `${r}_l`])), IDS_LUT = new Set(P_LUT.map((p) => p.id));
const sinGrupo = (ps: Param[]) => ps.map(({ grupo: _g, ...p }) => p);

/** Qué hay tocado de cada sección (para el restablecer y el resumen) */
export function tocado(c: Correccion | undefined, s: Seccion): boolean {
  const k = Object.keys(c?.p ?? {});
  if (s === 'basico') return k.some((x) => IDS_BASICO.has(x));
  if (s === 'hsl') return k.some((x) => IDS_HSL.has(x));
  if (s === 'ruedas') return k.some((x) => IDS_RUEDAS.has(x));
  if (s === 'curvas') return Object.values(c?.curvas ?? {}).some((x) => !esRecta(x)) || !!c?.curvasClaves?.length;
  if (s === 'lut') return !!c?.lut || !!c?.lutClaves?.length;
  if (s === 'zona') return !!c?.zona?.length;
  return false;
}
/** Quita lo vacío; undefined si no queda nada */
function limpiar(x: Correccion): Correccion | undefined {
  if (x.p && !Object.keys(x.p).length) delete x.p;
  if (x.curvas) { for (const k of Object.keys(x.curvas) as Canal[]) if (esRecta(x.curvas[k])) delete x.curvas[k]; if (!Object.keys(x.curvas).length) delete x.curvas; }
  if (!x.lut && !x.lutClaves?.length && x.p) for (const k of IDS_LUT) delete x.p[k];
  if (x.p && !Object.keys(x.p).length) delete x.p;
  if (x.zona && !x.zona.length) delete x.zona;
  return x.p || x.curvas || x.lut || x.curvasClaves?.length || x.lutClaves?.length || x.zona ? x : undefined;
}
/** Quita de los parámetros los de una sección */
const sinIds = (p: ValoresParam | undefined, ids: Set<string>) => { if (!p) return p; const o = { ...p }; for (const k of ids) delete o[k]; return o; };

/** Las partes del color, para que el inspector las ponga como pestañas del grupo Color: antes iban en un
 *  desplegable y HSL, curvas, ruedas y LUT quedaban dos niveles por debajo */
export function seccionesColor(o: { camara?: boolean; ajuste?: boolean } = {}): [Seccion, string][] {
  return o.camara ? [...SECCIONES, ['camara', 'Cámara']] : o.ajuste ? SECCIONES.map(([k, n]) => [k, k === 'zona' ? 'Opacidad y zona' : n]) : SECCIONES;
}

/** Las pestañas de Color del inspector de un clip: cinco en vez de siete. LUT, Zona y la cámara van juntas en
 *  «Look y zona», cada una con su título, porque LUT sola dejaba el 41 % de la página vacía y siete pestañas no cabían
 *  sin apretar la letra. El ajuste conserva sus partes sueltas */
export function paginasColor(o: { camara?: boolean; ajuste?: boolean } = {}): [string, string][] {
  if (o.ajuste) return seccionesColor({ ajuste: true });
  return [['basico', 'Básico'], ['hsl', 'HSL'], ['curvas', 'Curvas'], ['ruedas', 'Ruedas'], ['look', 'Look y zona']];
}

export function ColorPestana({ c, hacer, f, irA, cabezal, camara, avisar, ajuste, seccion, auto }: {
  c: Clip; hacer: Hacer; f: number; irA?: (f: number) => void; cabezal?: () => number;
  /** la parte que enseña, cuando el inspector la pone como pestaña; sin ella, un desplegable elige */
  seccion?: Seccion;
  /** el color de la cámara (S-Log3), que va antes que todo lo demás */
  camara?: ReactNode; avisar: (t: string) => void; ajuste?: boolean;
  /** arriba del básico: automático y cuentagotas, lo pone el inspector que sabe del proyecto */
  auto?: ReactNode;
}) {
  useOcultos();   // los looks quitados de la galería no salen
  const [, refrescar] = useState(0);
  const [menu, setMenu] = useState(false);
  const [guardando, setGuardando] = useState<string | null>(null);
  const [luts, setLuts] = useState<LutDisco[]>([]);
  const botonMenu = useRef<HTMLButtonElement>(null);
  useEffect(() => { lutsDisco().then((x) => setLuts(x.luts)); verPreajustes().then(() => refrescar((k) => k + 1)); return alCambiarPreajustes(() => refrescar((k) => k + 1)); }, []);
  const corr = c.correccion;
  const secciones = seccionesColor({ camara: !!camara, ajuste });
  const sec: Seccion = seccion ?? (secciones.some((x) => x[0] === vista) ? vista : 'basico');
  const rel = f - c.en;
  const ctx: Contexto = { rel, dentro: rel >= 0 && rel < c.dur, relYa: () => { const r = (cabezal?.() ?? f) - c.en; return r >= 0 && r < c.dur ? r : null; },
    irA: irA ? (r) => irA(c.en + r) : undefined };
  /** cambia la corrección del clip en un paso de deshacer */
  const cambiar = (etiqueta: string, fn: (x: Correccion) => void, unir?: string) => hacer(etiqueta, (sq) => {
    const y = buscar(sq, c.id); if (!y) return;
    const x: Correccion = structuredClone(y.correccion ?? {}); fn(x);
    const l = limpiar(x); if (l) y.correccion = l; else delete y.correccion;
  }, unir ? `${unir}-${c.id}` : undefined);
  const ponerP = (etiqueta: string, nuevos: ValoresParam | undefined, unir?: string) => cambiar(etiqueta, (x) => { if (nuevos) x.p = nuevos; else delete x.p; }, unir && `col-${unir}`);
  const restablecer = () => cambiar(`Restablecer ${secciones.find((x) => x[0] === sec)![1].toLowerCase()}`, (x) => {
    if (sec === 'basico') x.p = sinIds(x.p, IDS_BASICO);
    else if (sec === 'hsl') x.p = sinIds(x.p, IDS_HSL);
    else if (sec === 'ruedas') x.p = sinIds(x.p, IDS_RUEDAS);
    else if (sec === 'curvas') { delete x.curvas; delete x.curvasClaves; }
    else if (sec === 'lut') { delete x.lut; delete x.lutClaves; delete x.lutFundido; x.p = sinIds(x.p, IDS_LUT); }
    else if (sec === 'zona') delete x.zona;
  });
  const v = valoresEn(PARAMS_COLOR, corr?.p, rel);
  const pa = (id: string) => PARAMS_COLOR.find((p) => p.id === id)!;

  let cuerpo: ReactNode = null;
  // el básico en dos grupos (Luz y Color) con su desplegable arriba, para que quepa sin desplazar
  if (sec === 'basico') cuerpo = <>{auto}<FilasParams params={P_BASICO} v={corr?.p} ctx={ctx} poner={ponerP} prueba="col" /></>;
  else if (sec === 'hsl') {
    const gi = GAMAS.findIndex((x) => x[0] === gama);
    cuerpo = <>
      <Fila nombre="Gama" tip="Qué colores se tocan">
        <Desplegable className="campo peq" aria-label="Gama de color" data-prueba="col-gama" value={gama} onChange={(e) => { gama = e.target.value; refrescar((k) => k + 1); }}>
          {GAMAS.map(([g, n]) => <option key={g} value={g}>{n}{P_HSL.some((p) => p.grupo === g && corr?.p?.[p.id]) ? ' •' : ''}</option>)}
        </Desplegable>
      </Fila>
      {/* una tira con los tonos y la gama elegida marcada, para ver qué colores son */}
      <div className="col-tonos" aria-hidden><i style={{ left: `${(GAMAS[gi][2] / 360) * 100}%` }} /></div>
      <FilasParams params={sinGrupo(P_HSL.filter((p) => p.grupo === gama))} v={corr?.p} ctx={ctx} poner={ponerP} prueba={`col-${gama}`} />
      <FilasParams params={P_HSL.filter((p) => p.id === 'hsl_suave')} v={corr?.p} ctx={ctx} poner={ponerP} prueba="col" />
    </>;
  } else if (sec === 'curvas') {
    // con claves, las curvas del cabezal; cambiar una pone o cambia la clave del cabezal (cabos)
    const cv = curvasEn(corr, rel), ks = corr?.curvasClaves;
    cuerpo = <>
      <div className="fila-clave">
        <Fila nombre="Curva">
          <Desplegable className="campo peq" aria-label="Curva" data-prueba="col-canal" value={canal} onChange={(e) => { canal = e.target.value as Canal; refrescar((k) => k + 1); }}>
            {CANALES.map(([k, n]) => <option key={k} value={k}>{n}{!esRecta(cv[k]) ? ' •' : ''}</option>)}
          </Desplegable>
        </Fila>
        <Rombo cl={ks?.map((k) => [k.f, 0] as [number, number])} nombre="las curvas" ctx={ctx} prueba="col-curvas-clave" valorEn={() => 0}
          alternar={(_n, quitar) => { const r = ctx.relYa(); if (r === null) return; cambiar(quitar ? 'Quitar clave de las curvas' : 'Clave de las curvas', (x) => alternarCurvas(x, r)); }} />
      </div>
      <div className="col-curvas-caja">
        <Curvas canal={canal} puntos={cv[canal]} otras={cv} ancho={224} alto={150}
          cambiar={(p: Punto[], unir) => { const r = ctx.relYa() ?? 0; cambiar('Curva', (x) => ponerCurva(x, r, canal, p), unir); }} />
      </div>
      <p className="nota col-nota">{(ks?.length ?? 0) > 1 ? 'Las curvas van de una clave a otra. Al cambiarlas se pone una clave en el cabezal.' : 'Clic para añadir un punto y arrastrar. Doble clic en un punto lo quita.'}</p>
    </>;
  } else if (sec === 'ruedas') {
    cuerpo = <div className="col-ruedas">
      {RUEDAS.map(([r, n, explica]) => (
        <Rueda key={r} nombre={n} tip={explica} d={64} x={v[`${r}_x`]} y={v[`${r}_y`]} l={v[`${r}_l`]} prueba={`col-rueda-${r}`}
          cambiar={(x, y, l, gesto) => { const q = ctx.relYa() ?? 0; cambiar(`Rueda de ${n.toLowerCase()}`, (o) => {
            let p = o.p; p = ponerParam(p, pa(`${r}_x`), q, x); p = ponerParam(p, pa(`${r}_y`), q, y); p = ponerParam(p, pa(`${r}_l`), q, l); o.p = p;
          }, gesto); }} />
      ))}
    </div>;
  } else if (sec === 'lut') {
    // el LUT que se ve en el cabezal; con claves, elegir otro pone o cambia la clave del cabezal (cabos)
    const actual = lutEn(corr, rel), id = actual?.id ?? '', ks = corr?.lutClaves, hayLut = partesDe(corr).lut;
    const enLista = !id || id.startsWith('lua:') || luts.some((x) => x.ruta === id);
    const err = id && errorLut.get(id);
    cuerpo = <>
      <div className="fila-clave">
      <Fila nombre="LUT" tip="Los de Lua son sobrios. Los tuyos, de Biblioteca\Looks o de donde los elijas">
        <Desplegable className="campo peq" aria-label="LUT" data-prueba="col-lut" value={id}
          onChange={async (e) => {
            let val = e.target.value;
            if (val === '__elegir') { const r = await elegirCube(); if (!r) return; if (!/\.cube$/i.test(r)) { avisar('Elige un archivo .cube'); return; } val = r; }
            const nombre = val.startsWith('lua:') ? LUTS_LUA.find((x) => x.id === val)?.nombre ?? val : luts.find((x) => x.ruta === val)?.nombre ?? nombreLut(val);
            if (val && !val.startsWith('lua:')) olvidarLut(val);   // se vuelve a leer del disco por si cambió
            const r = ctx.relYa() ?? 0;
            cambiar(val ? `LUT ${nombre}` : 'Sin LUT', (x) => ponerLut(x, r, val ? { id: val, nombre } : null));
          }}>
          <option value="">Sin LUT</option>
          <optgroup label="De Lua">{aLaVista(LUTS_LUA, (x) => `look:${x.id}`, id).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</optgroup>
          {(luts.length > 0 || !enLista) && <optgroup label="Tuyos">
            {luts.map((x) => <option key={x.ruta} value={x.ruta}>{x.nombre}</option>)}
            {!enLista && <option value={id}>{actual!.nombre}</option>}
          </optgroup>}
          <optgroup label="Otro"><option value="__elegir" disabled={!hayDialogo()}>Elegir un archivo .cube…</option></optgroup>
        </Desplegable>
      </Fila>
      <Rombo cl={ks?.map((k) => [k.f, 0] as [number, number])} nombre="el LUT" ctx={ctx} prueba="col-lut-clave" valorEn={() => 0}
        alternar={(_n, quitar) => { const r = ctx.relYa(); if (r === null) return; cambiar(quitar ? 'Quitar clave del LUT' : 'Clave del LUT', (x) => alternarLut(x, r)); }} />
      </div>
      {(ks?.length ?? 0) > 1 && <Fila nombre="Fundido" tip="Lo que tarda en pasar de un LUT al de la clave siguiente" valor={corr?.lutFundido ?? 0.5} min={0} max={3} paso={0.1}
        texto={`${(corr?.lutFundido ?? 0.5).toFixed(1).replace('.', ',')} s`} porDefecto={0.5} prueba="col-lut-fundido"
        cambiar={(y) => cambiar('Fundido del LUT', (x) => { x.lutFundido = Math.max(0, Math.min(3, y)); }, 'col-lut-fundido')} />}
      {hayLut && <FilasParams params={P_LUT} v={corr?.p} ctx={ctx} poner={ponerP} prueba="col" />}
      {err ? <p className="nota col-nota col-error" data-prueba="col-lut-error">{err}</p>
        : <p className="nota col-nota">{id.startsWith('lua:') ? LUTS_LUA.find((x) => x.id === id)?.explica
          : id ? id : hayDialogo() ? 'Tus LUT de Biblioteca\\Looks salen en la lista. Para otro, Elegir un archivo.' : 'Tus LUT de Biblioteca\\Looks salen en la lista.'}</p>}
    </>;
  } else if (sec === 'zona') {
    // cabos: la corrección solo dentro (o fuera) de una forma, que se ajusta en el visor como una máscara
    const z = corr?.zona?.[0];
    const tr = c.transform ?? {};
    cuerpo = <>
      {ajuste && <FilasParams params={[P_OPACIDAD]} v={tr.opacidad ? { opacidad: tr.opacidad } : undefined} ctx={ctx} prueba="col-ajuste"
        poner={(etiqueta, nuevos, unir) => hacer(etiqueta, (sq) => { const y = buscar(sq, c.id); if (!y) return;
          const t = { ...(y.transform ?? {}) }; if (nuevos?.opacidad) t.opacidad = nuevos.opacidad; else delete t.opacidad; y.transform = t; }, unir && `${unir}-${c.id}`)} />}
      <Fila nombre="Dónde" tip="El color se aplica en todo o solo en una forma. Fuera de ella se queda como estaba">
        <Desplegable className="campo peq" aria-label="Dónde se aplica el color" data-prueba="col-zona" value={z?.forma ?? ''}
          onChange={(e) => { const fm = e.target.value as FormaMascara | '';
            const id = z?.id ?? `z${Date.now().toString(36)}`;
            cambiar(fm ? 'Zona del color' : 'Color en todo', (x) => { if (!fm) { delete x.zona; return; }
              const m = x.zona?.[0] ? { ...x.zona[0], forma: fm } : nuevaMascara(fm, id); if (fm === 'pluma' && !m.puntos) m.puntos = [];
              x.zona = [m]; });
            if (fm) abrirMascara(c.id, id, true); }}>
          <option value="">{ajuste ? 'En todo el fotograma' : 'En todo el clip'}</option>
          {FORMAS.map(([f2, n]) => <option key={f2} value={f2}>{ZONAS[f2] ?? n}</option>)}
        </Desplegable>
      </Fila>
      {z && <>
        <Fila nombre="Se corrige" tip="Lo de dentro de la forma o lo de fuera">
          <Desplegable className="campo peq" aria-label="Qué se corrige" data-prueba="col-zona-lado" value={z.invertir ? 'fuera' : 'dentro'}
            onChange={(e) => { const fuera = e.target.value === 'fuera'; cambiar('Lado de la zona', (x) => { const m = x.zona?.[0]; if (!m) return; if (fuera) m.invertir = true; else delete m.invertir; }); }}>
            <option value="dentro">Lo de dentro</option>
            <option value="fuera">Lo de fuera</option>
          </Desplegable>
        </Fila>
        <FilasParams params={PARAMS_MASCARA[z.forma]} v={z.p} ctx={ctx} prueba="col-zona"
          poner={(etiqueta, nuevos, unir) => cambiar(etiqueta, (x) => { const m = x.zona?.[0]; if (!m) return; if (nuevos) m.p = nuevos; else delete m.p; }, unir && `zona-${unir}`)} />
        <button className="btn bajo claro ancho" data-prueba="col-zona-visor" onClick={() => abrirMascara(c.id, z.id, true)}>{Ic.mascara(13)} Ajustar la forma en el visor</button>
      </>}
      {!z && <p className="nota col-nota">Para corregir solo una parte, como una cara o el cielo. La forma se coloca en el visor.</p>}
    </>;
  } else if (sec === 'camara') cuerpo = camara;

  const pres = preajustesYa();
  return (
    <div className="col-panel" data-prueba="color-panel">
      <div className="col-arriba">
        {!seccion && <Desplegable className="campo peq" aria-label="Qué ajuste de color" data-prueba="col-seccion" value={sec}
          onChange={(e) => { vista = e.target.value as Seccion; refrescar((k) => k + 1); }}>
          {secciones.map(([s, n]) => <option key={s} value={s}>{n}{tocado(corr, s) ? ' •' : ''}</option>)}
        </Desplegable>}
        {seccion && sec !== 'basico' && !(sec === 'zona' && corr?.zona?.[0]) && <span className="col-titulo">{secciones.find((x) => x[0] === sec)?.[1]}</span>}
        {sec === 'basico' && <SelectorGrupo params={P_BASICO} prueba="col" cambio={() => refrescar((k) => k + 1)} />}
        {sec === 'zona' && corr?.zona?.[0] && <SelectorGrupo params={PARAMS_MASCARA[corr.zona[0].forma]} prueba="col-zona" cambio={() => refrescar((k) => k + 1)} />}
        <button className="btn mini" aria-label={`Restablecer ${secciones.find((x) => x[0] === sec)![1].toLowerCase()}`} data-tip="Restablecer lo que se ve" data-prueba="col-restablecer"
          disabled={!tocado(corr, sec)} onClick={restablecer}>{Ic.restaurar(13)}</button>
        <button ref={botonMenu} className={`btn mini col-menu-b${menu ? ' abierto' : ''}`} aria-haspopup="menu" aria-expanded={menu} data-tip="Copiar, pegar y preajustes de color" data-prueba="col-menu"
          onClick={() => setMenu(!menu)}>{Ic.paleta(14)}{Ic.chevronAbajo(11)}</button>
      </div>
      {guardando !== null && (
        <form className="col-guardar" onSubmit={async (e) => {
          e.preventDefault(); const n = guardando.trim(); if (!n || !corr) return;
          setGuardando(null);
          try { await guardarPreajuste(n, corr); avisar(`Preajuste «${n}» guardado. Está en el menú del color de cualquier clip`); } catch { avisar('No se ha podido guardar el preajuste'); }
        }}>
          <input className="campo peq" autoFocus placeholder="Nombre del preajuste" aria-label="Nombre del preajuste" data-prueba="col-pre-nombre" value={guardando} maxLength={40}
            onChange={(e) => setGuardando(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setGuardando(null); }} />
          <button className="btn peq" type="submit" data-prueba="col-pre-guardar" disabled={!guardando.trim()}>Guardar</button>
          <button className="btn mini" type="button" aria-label="Cancelar" onClick={() => setGuardando(null)}>{Ic.cerrar(12)}</button>
        </form>
      )}
      <div className="col-cuerpo">{cuerpo}</div>
      {menu && (
        <Menu ancla={botonMenu.current} onCerrar={() => setMenu(false)} alinear="fin" minAncho={220} prueba="menu-color">
          <button disabled={!corr} data-prueba="col-copiar" onClick={() => { copiarColor(corr); avisar('Color copiado. Pégalo en otro clip desde este menú'); }}>{Ic.copiar(14)} Copiar el color</button>
          <button disabled={!colorCopiado()} data-prueba="col-pegar" onClick={() => { const x = colorCopiado(); hacer('Pegar el color', (sq) => { ponerCorreccion(sq, [c.id], x ?? undefined); }); }}>{Ic.pegar(14)} Pegar el color</button>
          <button disabled={!corr} data-prueba="col-pre-nuevo" onClick={() => setGuardando('')}>{Ic.nuevo(14)} Guardar como preajuste</button>
          {!ajuste && <button data-prueba="col-ajuste" onClick={() => { hacer('Capa de ajuste', (sq) => { crearAjuste(sq, c.en, c.dur); }); avisar('Capa de ajuste puesta encima de este tramo. Elígela en la línea de tiempo para darle color'); }}>{Ic.capaAjuste(14)} Capa de ajuste encima</button>}
          <button className="peligro" disabled={!corr} data-prueba="col-quitar" onClick={() => hacer('Quitar el color', (sq) => { const y = buscar(sq, c.id); if (y) delete y.correccion; })}>{Ic.papelera(14)} Quitar todo el color</button>
          <hr />
          {pres.length ? pres.map((x) => (
            <div className="col-pre-fila" key={x.nombre}>
              <button className="col-pre-n" data-prueba={`col-pre-${x.nombre}`} onClick={() => hacer(`Preajuste ${x.nombre}`, (sq) => { ponerCorreccion(sq, [c.id], x.correccion); })}>{Ic.paleta(14)} {x.nombre}</button>
              <button className="col-pre-x" aria-label={`Borrar el preajuste ${x.nombre}`} data-tip="Borrar el preajuste" onClick={(e) => { e.stopPropagation(); borrarPreajuste(x.nombre).catch(() => avisar('No se ha podido borrar')); }}>{Ic.cerrar(12)}</button>
            </div>
          )) : <p className="nota col-pre-vacio">Sin preajustes guardados todavía</p>}
        </Menu>
      )}
    </div>
  );
}

/** El color de varios clips a la vez: un preajuste, el color copiado o un LUT en todos, quitarlo, o una capa de ajuste
 *  sobre todo el tramo elegido */
export function ColorVarios({ cs, hacer, avisar = () => {}, auto }: { cs: Clip[]; hacer: Hacer; avisar?: (t: string) => void; auto?: ReactNode }) {
  useOcultos();
  const [, refrescar] = useState(0);
  const [luts, setLuts] = useState<LutDisco[]>([]);
  useEffect(() => { lutsDisco().then((x) => setLuts(x.luts)); verPreajustes().then(() => refrescar((k) => k + 1)); return alCambiarPreajustes(() => refrescar((k) => k + 1)); }, []);
  const ids = cs.map((c) => c.id), pres = preajustesYa(), copia = colorCopiado();
  const ini = Math.min(...cs.map((x) => x.en)), fin = Math.max(...cs.map((x) => x.en + x.dur));
  const enTodos = (etiqueta: string, fn: (c: Correccion | undefined) => Correccion | undefined) => hacer(etiqueta, (sq) => {
    for (const id of ids) { const y = buscar(sq, id); if (!y) continue; ponerCorreccion(sq, [id], fn(y.correccion ? structuredClone(y.correccion) : undefined)); }
  });
  return (
    <div className="varios-p col-varios" data-prueba="color-varios">
      {auto}
      <Fila nombre="Preajuste" tip="Sustituye el color que tuvieran">
        <Desplegable className="campo peq" aria-label="Preajuste para todos" data-prueba="col-varios-pre" value=""
          onChange={(e) => { const v = e.target.value;
            if (v === '__copia' && copia) enTodos('Pegar el color en varios clips', () => copia);
            else if (v === '__nada') enTodos('Quitar el color de varios clips', () => undefined);
            else { const x = pres.find((p) => p.nombre === v); if (x) enTodos(`Preajuste ${x.nombre} en varios clips`, () => x.correccion); } }}>
          <option value="" hidden>Elegir</option>
          {copia && <option value="__copia">El color copiado</option>}
          {pres.length > 0 && <optgroup label="Guardados">{pres.map((p) => <option key={p.nombre} value={p.nombre}>{p.nombre}</option>)}</optgroup>}
          <option value="__nada">Sin color</option>
        </Desplegable>
      </Fila>
      <Fila nombre="LUT" tip="El mismo LUT en todos. El resto del color de cada uno se queda">
        <Desplegable className="campo peq" aria-label="LUT para todos" data-prueba="col-varios-lut" value=""
          onChange={(e) => { const v = e.target.value === '__sin' ? '' : e.target.value; const nombre = v.startsWith('lua:') ? LUTS_LUA.find((x) => x.id === v)?.nombre ?? v : luts.find((x) => x.ruta === v)?.nombre ?? nombreLut(v);
            enTodos(v ? `LUT ${nombre} en varios clips` : 'Sin LUT en varios clips', (c) => { const x: Correccion = c ?? {}; if (v) x.lut = { id: v, nombre }; else delete x.lut; return limpiar(x); }); }}>
          <option value="" hidden>Elegir</option>
          <option value="__sin">Sin LUT</option>
          <optgroup label="De Lua">{aLaVista(LUTS_LUA, (x) => `look:${x.id}`).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</optgroup>
          {luts.length > 0 && <optgroup label="Tuyos">{luts.map((x) => <option key={x.ruta} value={x.ruta}>{x.nombre}</option>)}</optgroup>}
        </Desplegable>
      </Fila>
      <button className="btn bajo claro ancho col-varios-ajuste" data-prueba="col-varios-ajuste"
        onClick={() => { hacer('Capa de ajuste', (sq) => { crearAjuste(sq, ini, fin - ini); }); avisar('Capa de ajuste puesta sobre todo el tramo elegido. Elígela para darle color'); }}>{Ic.capaAjuste(13)} Capa de ajuste sobre la selección</button>
      <p className="nota insp-desc">Para tocar el color a mano, elige un solo clip. Lo guardado como preajuste sale aquí.</p>
    </div>
  );
}
