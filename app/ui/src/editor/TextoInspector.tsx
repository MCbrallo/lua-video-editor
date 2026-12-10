// Lua · lo del texto en el inspector: la animación de entrada y salida de un rótulo o una forma, las
// líneas de un rótulo (hacia dónde crece, aire entre líneas y la última línea distinta), guardar un rótulo como
// plantilla y el aspecto de una forma. El inspector (editor/Inspector.tsx) solo pone estas secciones en sus pestañas.
import { OpcionesLetras, nombreLetra } from './letras';
import { useState } from 'react';
import Seccion from '../ui/Seccion';
import Fila, { numTexto } from '../ui/Fila';
import Desplegable from '../ui/Desplegable';
import ColorDesplegable from '../ui/ColorDesplegable';
import { Ic } from './iconos';
import type { AjustesRotulo, EstiloRotulo } from '../motor/tipos';
import { nombreFuente } from '../motor/texto';
import { ANIM_TEXTO, COLOR_DECO, CURVAS_TEXTO, curvaDe, type AnimTexto, type PasoTexto } from '../motor/textoAnim';
import { FORMAS, formaLineal, type Forma, type TipoForma } from '../motor/formas';
import { leerLugar } from '../motor/mapa';
import { oculto, useOcultos } from '../ui/galeria';
import { anadirPropia, plantillaDeClip } from '../proyecto/textoPlantillas';
import { clip as buscar } from '../proyecto/ops';
import { aplicarSeguimiento } from '../motor/modelos';
import type { Clip, Proyecto, SecuenciaP } from '../proyecto/modelo';
import { textoError } from '../ui/explicar';
import { FUENTES_EXTRA } from '../proyecto/estilos';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;
const r1 = (x: number) => Math.round(x * 10) / 10;
const COLORES: [string, string][] = [['#FFFFFF', 'Blanco'], ['#111111', 'Negro'], ['#F5EBDC', 'Crema'], ['#FFD84D', 'Amarillo'],
  ['#E8735A', 'Coral'], ['#2E6E9E', 'Atlántico'], ['#3E8E5E', 'Verde'], ['#9AA5AD', 'Gris']];
const muestra = (color: string) => <span className="rot-muestra" style={{ background: color }} />;

/** Sección plegable que recuerda si está abierta mientras la app está abierta, con el resumen solo plegada */
const plegadas = new Set<string>();
function Sec({ id, titulo, resumen, extra, children }: { id: string; titulo: string; resumen?: string; extra?: React.ReactNode; children: React.ReactNode }) {
  const [abierta, setAbierta] = useState(!plegadas.has(id));
  return <Seccion titulo={titulo} prueba={`sec-${id}`} abierta={abierta} resumen={abierta ? undefined : resumen} extra={extra}
    onCambiar={(x) => { setAbierta(x); if (x) plegadas.delete(id); else plegadas.add(id); }}>{children}</Seccion>;
}

function Colores({ valor, otro }: { valor?: string; otro?: boolean }) {
  return <>
    {COLORES.map(([v, n]) => <option key={v} value={v}>{muestra(v)}{n}</option>)}
    {otro && valor && !COLORES.some(([v]) => v === valor) && <option value={valor}>{muestra(valor)}Otro</option>}
  </>;
}

/** Entrada y salida de un rótulo o de una forma: tipo, duración, curva y, en el subrayado y el resaltador, su color y
 *  la palabra. Cada lado en su sección, que se pliega */
export function AnimTextoSec({ c, fps, hacer, forma, previa }: { c: Clip; fps: number; hacer: Hacer; forma?: boolean;
  /** Ver la animación en el visor al pasar por ella en la lista */
  previa?: (id: string, k: 'entra' | 'sale' | 'durante', tipo: string | null, campo?: 'animacion' | 'animTexto') => void }) {
  const a = c.animTexto ?? {};
  const cambiar = (et: string, fn: (x: AnimTexto) => void, junta?: string) => hacer(et, (sq) => {
    const y = buscar(sq, c.id); if (!y) return;
    const x: AnimTexto = { ...(y.animTexto ?? {}) }; fn(x);
    if (!x.entra) delete x.entra; if (!x.sale) delete x.sale;
    if (x.entra || x.sale) y.animTexto = x; else delete y.animTexto;
  }, junta);
  useOcultos();   // lo quitado de la galería no sale; lo puesto sí
  const tipos = ANIM_TEXTO.filter((t) => (forma ? t.forma : t.texto) && (!oculto(`animtexto:${t.id}`) || t.id === a.entra?.tipo || t.id === a.sale?.tipo));
  // las palabras del rótulo, para elegir la que se subraya o se resalta
  const palabras = (c.texto ?? '').split(/\s+/).filter(Boolean);
  const maxDur = r1(Math.max(0.2, Math.min(4, c.dur / fps / 2)));
  const lado = (k: 'entra' | 'sale', titulo: string) => {
    const v = a[k], def = ANIM_TEXTO.find((t) => t.id === v?.tipo);
    const poner = (fn: (p: PasoTexto) => void, et: string, junta?: string) => cambiar(et, (x) => { if (x[k]) { const p = { ...x[k]! }; fn(p); x[k] = p; } }, junta);
    return (
      <Sec id={`tanim-${k}`} titulo={titulo} resumen={def ? (k === 'entra' ? def.entrada : def.salida) : 'Ninguna'}
        extra={v && <button className="btn mini" aria-label={`Quitar la ${titulo.toLowerCase()}`} data-tip={`Quitar la ${titulo.toLowerCase()}`}
          onClick={() => cambiar(`Sin ${titulo.toLowerCase()}`, (x) => { delete x[k]; })}>{Ic.restaurar(13)}</button>}>
        <Fila nombre="Tipo" tip={def?.explica}>
          <Desplegable className="campo peq" aria-label={`${titulo} del ${forma ? 'dibujo' : 'texto'}`} data-prueba={`tanim-${k}`} value={v?.tipo ?? ''} alPasar={previa && ((t) => previa(c.id, k, t || null, 'animTexto'))}
            onChange={(e) => { const t = e.target.value; cambiar(`${titulo} del ${forma ? 'dibujo' : 'texto'}`, (x) => {
              if (!t) { delete x[k]; return; }
              // al cambiar de tipo la curva vuelve a la suya, la duración se queda
              x[k] = { tipo: t, dur: v?.dur ?? Math.min(Math.round(0.6 * fps), Math.max(1, Math.floor(c.dur / 2))), ...(v?.color ? { color: v.color } : {}), ...(v?.palabra !== undefined ? { palabra: v.palabra } : {}) };
            }); }}>
            <option value="">Ninguna</option>
            {tipos.map((t) => <option key={t.id} value={t.id}>{k === 'entra' ? t.entrada : t.salida}</option>)}
          </Desplegable>
        </Fila>
        {v && <Fila nombre="Dura" valor={r1(v.dur / fps)} min={0.1} max={maxDur} paso={0.1} texto={numTexto(r1(v.dur / fps), 0.1)} unidad="s" prueba={`tanim-${k}-dur`} porDefecto={0.6}
          cambiar={(s2) => poner((p) => { p.dur = Math.max(1, Math.min(Math.floor(c.dur / 2), Math.round(s2 * fps))); }, 'Duración de la animación', `tanim-${k}-${c.id}`)} />}
        {v && <Fila nombre="Ritmo" tip="Cómo reparte el movimiento en el tiempo">
          <Desplegable className="campo peq" aria-label="Ritmo de la animación" data-prueba={`tanim-${k}-curva`} value={curvaDe(v)}
            onChange={(e) => { const q = e.target.value as PasoTexto['curva']; poner((p) => { p.curva = q; }, 'Ritmo de la animación'); }}>
            {CURVAS_TEXTO.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
          </Desplegable>
        </Fila>}
        {v && !forma && (v.tipo === 'trazo' || v.tipo === 'resaltador') && <>
          <Fila nombre="Color">
            <Desplegable className="campo peq" aria-label={v.tipo === 'trazo' ? 'Color del subrayado' : 'Color del resaltador'} data-prueba={`tanim-${k}-color`}
              value={v.color ?? (v.tipo === 'trazo' ? '' : COLOR_DECO)}
              onChange={(e) => { const q = e.target.value; poner((p) => { if (q) p.color = q; else delete p.color; }, v.tipo === 'trazo' ? 'Color del subrayado' : 'Color del resaltador'); }}>
              {v.tipo === 'trazo' && <option value="">Del texto</option>}
              <Colores valor={v.color} otro />
            </Desplegable>
          </Fila>
          <Fila nombre="Dónde" tip={v.tipo === 'trazo' ? 'Lo que se subraya' : 'Lo que se resalta'}>
            <Desplegable className="campo peq" aria-label="Qué palabra" data-prueba={`tanim-${k}-palabra`} value={String(v.palabra ?? -1)}
              onChange={(e) => { const n = Number(e.target.value); poner((p) => { if (n >= 0) p.palabra = n; else delete p.palabra; }, 'Palabra de la animación'); }}>
              <option value="-1">{v.tipo === 'trazo' ? 'La última línea' : 'Todo el texto'}</option>
              {palabras.map((w, i) => <option key={i} value={String(i)}>{w.length > 22 ? `${w.slice(0, 21)}…` : w}</option>)}
            </Desplegable>
          </Fila>
        </>}
      </Sec>
    );
  };
  return <>{lado('entra', 'Entrada')}{lado('sale', 'Salida')}</>;
}

/** Las líneas de un rótulo: hacia dónde crece al escribir, el aire entre líneas y la última línea con otro tamaño,
 *  color o letra. Se guarda en Clip.rotulo, encima del estilo, como el resto del aspecto */
export function LineasSec({ c, estilos, hacer }: { c: Clip; estilos: Map<string, EstiloRotulo>; hacer: Hacer }) {
  const A = c.rotulo ?? {}, n = (c.texto ?? '').split('\n').length;
  const cambiar = (et: string, fn: (x: AjustesRotulo) => void, junta?: string) => hacer(et, (sq) => {
    const y = buscar(sq, c.id); if (!y) return;
    const x: AjustesRotulo = { ...(y.rotulo ?? {}) }; fn(x);
    if (x.ultima) { const u = { ...x.ultima }; for (const k of Object.keys(u) as (keyof typeof u)[]) if (u[k] === undefined) delete u[k]; x.ultima = Object.keys(u).length ? u : undefined; }
    for (const k of Object.keys(x) as (keyof AjustesRotulo)[]) if (x[k] === undefined) delete x[k];
    if (Object.keys(x).length) y.rotulo = x; else delete y.rotulo;
  }, junta);
  const crece = A.anclar && A.alinear === 'izquierda' ? 'derecha' : A.anclar && A.alinear === 'derecha' ? 'izquierda' : 'ambos';
  const letras = [...new Set([...[...estilos.values()].flatMap((x) => [x.fuente, x.fuente_inactiva, x.fuente_activa]), ...FUENTES_EXTRA].filter((x): x is string => !!x))]
    .sort((a, b) => nombreLetra(a).localeCompare(nombreLetra(b)));
  const u = A.ultima ?? {};
  return (
    <Sec id="lineas" titulo="Líneas">
      <Fila nombre="Crece" tip="Hacia dónde crece el rótulo al escribir. Hacia un lado, ese borde se queda quieto">
        <Desplegable className="campo peq" aria-label="Hacia dónde crece" data-prueba="rot-crece" value={crece}
          onChange={(e) => { const v = e.target.value; cambiar('Hacia dónde crece el rótulo', (x) => {
            if (v === 'ambos') { x.anclar = undefined; return; }
            x.anclar = true; x.alinear = v === 'derecha' ? 'izquierda' : 'derecha';
          }); }}>
          <option value="ambos">A los dos lados</option>
          <option value="derecha">Hacia la derecha</option>
          <option value="izquierda">Hacia la izquierda</option>
        </Desplegable>
      </Fila>
      {n > 1 && <>
        <Fila nombre="Entre líneas" tip="El aire entre una línea y la siguiente. Con menos de cero se montan" valor={Math.round((A.separacion ?? -0.3) * 100)}
          min={-40} max={150} paso={1} unidad="%" prueba="rot-separacion" porDefecto={-30}
          cambiar={(v) => cambiar('Aire entre líneas', (x) => { x.separacion = v === -30 ? undefined : v / 100; }, `rsep-${c.id}`)} />
        <Fila nombre="Última" tip="El tamaño de la última línea frente a las demás" valor={Math.round((u.tam ?? 1) * 100)} min={10} max={150} paso={1} unidad="%" prueba="rot-ultima-tam" porDefecto={100}
          cambiar={(v) => cambiar('Tamaño de la última línea', (x) => { x.ultima = { ...(x.ultima ?? {}), tam: v === 100 ? undefined : v / 100 }; }, `rult-${c.id}`)} />
        <Fila nombre="Su color">
          <ColorDesplegable valor={u.color} vacio="Como las demás" etiqueta="Color de la última línea" prueba="rot-ultima-color"
            cambiar={(v) => cambiar('Color de la última línea', (x) => { x.ultima = { ...(x.ultima ?? {}), color: v }; })} />
        </Fila>
        <Fila nombre="Su letra">
          <Desplegable className="campo peq" aria-label="Letra de la última línea" data-prueba="rot-ultima-letra" value={u.fuente ?? ''}
            onChange={(e) => { const v = e.target.value; cambiar('Letra de la última línea', (x) => { x.ultima = { ...(x.ultima ?? {}), fuente: v || undefined }; }); }}>
            <option value="">Como las demás</option>
            <OpcionesLetras letras={letras} />
          </Desplegable>
        </Fila>
      </>}
    </Sec>
  );
}

/** smash: la letra por dentro. Degradado de arriba abajo, inclinación, espacio entre letras, contorno y sombra,
 *  y la última línea con su inclinación y su contorno (el nombre recto y la frase de debajo en cursiva). Se guarda en
 *  Clip.rotulo encima del estilo. Los píxeles, con el vídeo a 1080 de lado corto */
const SOMBRAS: [string, string, NonNullable<AjustesRotulo['sombra']> | null][] = [
  ['', 'La del estilo', null], ['no', 'Sin sombra', { dx: 0, dy: 0, blur: 0, alpha: 0, color: '#000000' }],
  ['suave', 'Suave', { dx: 0, dy: 6, blur: 14, alpha: 0.55, color: '#000000' }],
  ['dura', 'Dura, abajo a la derecha', { dx: 7, dy: 9, blur: 1, alpha: 0.85, color: '#000000' }]];
export function LetraSec({ c, hacer }: { c: Clip; hacer: Hacer }) {
  const A = c.rotulo ?? {}, u = A.ultima ?? {}, n = (c.texto ?? '').split('\n').length;
  const cambiar = (et: string, fn: (x: AjustesRotulo) => void, junta?: string) => hacer(et, (sq) => {
    const y = buscar(sq, c.id); if (!y) return;
    const x: AjustesRotulo = { ...(y.rotulo ?? {}) }; fn(x);
    if (x.ultima) { const w = { ...x.ultima }; for (const k of Object.keys(w) as (keyof typeof w)[]) if (w[k] === undefined) delete w[k]; x.ultima = Object.keys(w).length ? w : undefined; }
    for (const k of Object.keys(x) as (keyof AjustesRotulo)[]) if (x[k] === undefined) delete x[k];
    if (Object.keys(x).length) y.rotulo = x; else delete y.rotulo;
  }, junta);
  const sombra = !A.sombra ? '' : SOMBRAS.find(([, , v]) => v && JSON.stringify(v) === JSON.stringify(A.sombra))?.[0] ?? 'suave';
  return (
    <Sec id="letra" titulo="Letra" resumen={[A.degradado && 'degradado', A.inclinar && `${A.inclinar}°`, A.contorno && (A.contorno2 ? 'doble contorno' : 'contorno'), A.extrusion && 'extrusión'].filter(Boolean).join(', ') || undefined}>
      <Fila nombre="Degradado" tip="El color de abajo. Arriba queda el color del rótulo">
        <ColorDesplegable valor={A.degradado} vacio="Sin degradado" etiqueta="Color de abajo del degradado" prueba="rot-degradado"
          cambiar={(v) => cambiar(v ? 'Degradado del rótulo' : 'Sin degradado', (x) => { x.degradado = v; })} />
      </Fila>
      <Fila nombre="Inclinar" tip="Cursiva hacia la derecha, o hacia la izquierda con menos de cero" valor={A.inclinar ?? 0} min={-25} max={25} paso={1} unidad="°" prueba="rot-inclinar" porDefecto={0}
        cambiar={(v) => cambiar('Inclinación del rótulo', (x) => { x.inclinar = v || undefined; }, `rinc-${c.id}`)} />
      <Fila nombre="Espacio" tip="Entre letras, en proporción del alto de la letra" valor={Math.round((A.espaciado ?? 0) * 100)} min={-10} max={50} paso={1} unidad="%" prueba="rot-espaciado" porDefecto={0}
        cambiar={(v) => cambiar('Espacio entre letras', (x) => { x.espaciado = v ? v / 100 : undefined; }, `resp-${c.id}`)} />
      <Fila nombre="Ancho máx." tip="Si el texto es más ancho, la letra encoge para caber. En proporción del ancho del vídeo" valor={Math.round((A.anchoMax ?? 1) * 100)} min={20} max={100} paso={1} unidad="%" prueba="rot-ancho-max" porDefecto={100}
        cambiar={(v) => cambiar('Ancho máximo del rótulo', (x) => { x.anchoMax = v >= 100 ? undefined : v / 100; }, `ranch-${c.id}`)} />
      <Fila nombre="Contorno" tip="Un borde alrededor de cada letra. Sin elegir, el del estilo">
        <ColorDesplegable valor={A.contorno?.color} vacio="El del estilo" etiqueta="Color del contorno" prueba="rot-contorno"
          cambiar={(v) => cambiar(v ? 'Contorno del rótulo' : 'Contorno como el estilo', (x) => { x.contorno = v ? { px: x.contorno?.px ?? 6, color: v } : undefined; })} />
      </Fila>
      {A.contorno && <Fila nombre="Grosor" tip="Del contorno, con el vídeo a 1080" valor={A.contorno.px} min={0} max={30} paso={0.5} unidad="px" prueba="rot-contorno-px" porDefecto={6}
        cambiar={(v) => cambiar('Grosor del contorno', (x) => { if (x.contorno) x.contorno = { ...x.contorno, px: v }; }, `rcpx-${c.id}`)} />}
      <Fila nombre="Contorno 2" tip="Otro borde por fuera del primero, para letras con doble filo">
        <ColorDesplegable valor={A.contorno2?.color} vacio="Sin segundo contorno" etiqueta="Color del segundo contorno" prueba="rot-contorno2"
          cambiar={(v) => cambiar(v ? 'Segundo contorno del rótulo' : 'Sin segundo contorno', (x) => { x.contorno2 = v ? { px: x.contorno2?.px ?? 5, color: v } : undefined; })} />
      </Fila>
      {A.contorno2 && <Fila nombre="Su grosor" tip="Lo que asoma por fuera del primero, con el vídeo a 1080" valor={A.contorno2.px} min={0} max={30} paso={0.5} unidad="px" prueba="rot-contorno2-px" porDefecto={5}
        cambiar={(v) => cambiar('Grosor del segundo contorno', (x) => { if (x.contorno2) x.contorno2 = { ...x.contorno2, px: v }; }, `rc2px-${c.id}`)} />}
      <Fila nombre="Extrusión" tip="La letra repetida hacia un lado, como un bloque en 3D o una sombra larga">
        <ColorDesplegable valor={A.extrusion?.color} vacio="Sin extrusión" etiqueta="Color de la extrusión" prueba="rot-extrusion"
          cambiar={(v) => cambiar(v ? 'Extrusión del rótulo' : 'Sin extrusión', (x) => { x.extrusion = v ? { px: x.extrusion?.px ?? 14, angulo: x.extrusion?.angulo ?? 45, color: v, ...(x.extrusion?.degradado ? { degradado: x.extrusion.degradado } : {}) } : undefined; })} />
      </Fila>
      {A.extrusion && <>
        <Fila nombre="Largo" tip="Hasta dónde llega, con el vídeo a 1080" valor={A.extrusion.px} min={1} max={80} paso={1} unidad="px" prueba="rot-extrusion-px" porDefecto={14}
          cambiar={(v) => cambiar('Largo de la extrusión', (x) => { if (x.extrusion) x.extrusion = { ...x.extrusion, px: v }; }, `rexpx-${c.id}`)} />
        <Fila nombre="Hacia" tip="El ángulo, 0 a la derecha y 90 hacia abajo" valor={A.extrusion.angulo} min={0} max={359} paso={5} unidad="°" prueba="rot-extrusion-ang" porDefecto={45}
          cambiar={(v) => cambiar('Dirección de la extrusión', (x) => { if (x.extrusion) x.extrusion = { ...x.extrusion, angulo: v }; }, `rexan-${c.id}`)} />
        <Fila nombre="Al fondo" tip="El color de la parte más lejana. Sin elegir, todo del mismo color">
          <ColorDesplegable valor={A.extrusion.degradado} vacio="El mismo" etiqueta="Color del fondo de la extrusión" prueba="rot-extrusion-fondo"
            cambiar={(v) => cambiar('Fondo de la extrusión', (x) => { if (x.extrusion) x.extrusion = { ...x.extrusion, degradado: v }; })} />
        </Fila>
      </>}
      <Fila nombre="Sombra">
        <Desplegable className="campo peq" aria-label="Sombra del rótulo" data-prueba="rot-sombra" value={sombra}
          onChange={(e) => { const k = e.target.value; cambiar('Sombra del rótulo', (x) => { x.sombra = SOMBRAS.find(([id]) => id === k)?.[2] ?? undefined; }); }}>
          {SOMBRAS.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
        </Desplegable>
      </Fila>
      {n > 1 && <>
        <Fila nombre="Última, inclinar" tip="La inclinación de la última línea" valor={u.inclinar ?? A.inclinar ?? 0} min={-25} max={25} paso={1} unidad="°" prueba="rot-ultima-inclinar" porDefecto={A.inclinar ?? 0}
          cambiar={(v) => cambiar('Inclinación de la última línea', (x) => { x.ultima = { ...(x.ultima ?? {}), inclinar: v === (x.inclinar ?? 0) ? undefined : v }; }, `ruinc-${c.id}`)} />
        <Fila nombre="Última, espacio" valor={Math.round((u.espaciado ?? A.espaciado ?? 0) * 100)} min={-10} max={50} paso={1} unidad="%" prueba="rot-ultima-espaciado" porDefecto={Math.round((A.espaciado ?? 0) * 100)}
          cambiar={(v) => cambiar('Espacio de la última línea', (x) => { x.ultima = { ...(x.ultima ?? {}), espaciado: v === Math.round((x.espaciado ?? 0) * 100) ? undefined : v / 100 }; }, `ruesp-${c.id}`)} />
        <Fila nombre="Última, contorno">
          <ColorDesplegable valor={u.contorno?.color} vacio="Como las demás" etiqueta="Contorno de la última línea" prueba="rot-ultima-contorno"
            cambiar={(v) => cambiar('Contorno de la última línea', (x) => { x.ultima = { ...(x.ultima ?? {}), contorno: v ? { px: x.ultima?.contorno?.px ?? 4, color: v } : undefined }; })} />
        </Fila>
        {u.contorno && <Fila nombre="Su grosor" valor={u.contorno.px} min={0} max={30} paso={0.5} unidad="px" prueba="rot-ultima-contorno-px" porDefecto={4}
          cambiar={(v) => cambiar('Grosor del contorno de la última línea', (x) => { if (x.ultima?.contorno) x.ultima = { ...x.ultima, contorno: { ...x.ultima.contorno, px: v } }; }, `rucpx-${c.id}`)} />}
      </>}
    </Sec>
  );
}

/** Guardar el rótulo o la forma como plantilla propia: el nombre se escribe en el sitio */
export function GuardarPlantilla({ c, fps, avisar }: { c: Clip; fps: number; avisar: (t: string) => void }) {
  const [nombrando, setNombrando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const inicial = c.forma ? 'Mi forma' : (c.texto ?? '').split('\n')[0].slice(0, 32) || 'Mi rótulo';
  const guardar = async (nombre: string) => {
    setGuardando(true);
    try { await anadirPropia(plantillaDeClip(c, fps, nombre)); avisar(`«${nombre}» está en Texto, Plantillas`); setNombrando(false); }
    catch (e) { avisar(textoError(e, 'guardar la plantilla')); }
    finally { setGuardando(false); }
  };
  if (!nombrando) return (
    <button className="btn bajo claro tx-guardar" data-prueba="guardar-plantilla" onClick={() => setNombrando(true)}
      data-tip="Con su letra, tamaño, color, caja, animación y posición, para usarlo en cualquier proyecto">{Ic.plantilla(14)} Guardar como plantilla</button>
  );
  return (
    <form className="tx-guardar-fila" onSubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get('n') ?? '').trim(); if (v) void guardar(v); }}>
      <input name="n" className="campo peq" autoFocus defaultValue={inicial} aria-label="Nombre de la plantilla" data-prueba="nombre-plantilla"
        onFocus={(e) => e.target.select()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') setNombrando(false); }} />
      <button className="btn peq principal" type="submit" disabled={guardando} data-prueba="guardar-plantilla-ok">Guardar</button>
    </form>
  );
}

/** Cómo es una forma: tipo y medidas, y trazo y relleno. Las medidas en proporción del lado corto del vídeo */
export function FormaSec({ c, fps, hacer }: { c: Clip; fps: number; hacer: Hacer }) {
  const F = c.forma!;
  const cambiar = (et: string, fn: (x: Forma) => void, junta?: string) => hacer(et, (sq) => {
    const y = buscar(sq, c.id); if (!y?.forma) return;
    const x: Forma = { ...y.forma }; fn(x);
    for (const k of Object.keys(x) as (keyof Forma)[]) if (x[k] === undefined) delete x[k];
    y.forma = x;
  }, junta);
  const lineal = formaLineal(F.tipo);
  // smash: la mancha y el fondo se rellenan y no llevan trazo
  // El mapa de documental. El sitio en coordenadas, de cuánto a cuánto se acerca y sus tres colores
  if (F.tipo === 'mapa') return <>
    <Sec id="forma" titulo="Mapa">
      <Fila nombre="Lugar" tip="Latitud y longitud, como las copia cualquier mapa: 43.0121, -7.5558">
        <input className={`campo peq${leerLugar(F.lugar) ? '' : ' mal'}`} defaultValue={F.lugar ?? ''} key={`${c.id}-${F.lugar}`} aria-label="Coordenadas del lugar" data-prueba="mapa-lugar"
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
          onBlur={(e) => { const v = e.target.value.trim(); if (v !== (F.lugar ?? '') && leerLugar(v)) cambiar('Lugar del mapa', (x) => { x.lugar = v; }); }} />
      </Fila>
      <Fila nombre="Al empezar" tip="Los km de ancho que se ven al principio" valor={F.desde ?? 2500} min={20} max={20000} paso={10} unidad="km" prueba="mapa-desde" porDefecto={2500}
        cambiar={(v) => cambiar('Mapa al empezar', (x) => { x.desde = v; }, `mde-${c.id}`)} />
      <Fila nombre="Al acabar" tip="Los km de ancho que se ven al final. Natural Earth no trae pueblos ni carreteras: por debajo de unos 60 km se ve poco más que tierra" valor={F.hasta ?? 250} min={20} max={5000} paso={5} unidad="km" prueba="mapa-hasta" porDefecto={250}
        cambiar={(v) => cambiar('Mapa al acabar', (x) => { x.hasta = v; }, `mha-${c.id}`)} />
      <Fila nombre="Duración" valor={r1(c.dur / fps)} min={1} max={30} paso={0.1} texto={numTexto(r1(c.dur / fps), 0.1)} unidad="s" prueba="forma-duracion" porDefecto={5}
        cambiar={(v) => hacer('Duración del mapa', (sq) => { const x = buscar(sq, c.id); if (x) x.dur = Math.max(1, Math.round(v * fps)); }, `fdur-${c.id}`)} />
    </Sec>
    <Sec id="forma-trazo" titulo="Color">
      <Fila nombre="Tierra"><ColorDesplegable valor={F.relleno} etiqueta="Color de la tierra" prueba="mapa-tierra" cambiar={(v) => cambiar('Color de la tierra', (x) => { x.relleno = v ?? '#ECE6D8'; })} /></Fila>
      <Fila nombre="Mar"><ColorDesplegable valor={F.relleno2} etiqueta="Color del mar" prueba="mapa-mar" cambiar={(v) => cambiar('Color del mar', (x) => { x.relleno2 = v ?? '#9DC3D9'; })} /></Fila>
      <Fila nombre="Fronteras"><ColorDesplegable valor={F.trazo} etiqueta="Color de las fronteras" prueba="mapa-lineas" cambiar={(v) => cambiar('Color de las fronteras', (x) => { x.trazo = v ?? '#6B7A86'; })} /></Fila>
      <p className="nota">Datos de Natural Earth, de dominio público.</p>
    </Sec>
  </>;
  if (F.tipo === 'mancha' || F.tipo === 'fondo' || F.tipo === 'progreso') return <>
    <Sec id="forma" titulo="Forma">
      <Fila nombre="Tipo">
        <Desplegable className="campo peq" aria-label="Tipo de forma" data-prueba="forma-tipo" value={F.tipo}
          onChange={(e) => { const t = e.target.value as TipoForma; cambiar('Tipo de forma', (x) => { Object.assign(x, { ...FORMAS.find((q) => q.id === t)!.forma, relleno: x.relleno }); }); }}>
          {FORMAS.map((q) => <option key={q.id} value={q.id}>{q.id === 'elipse' ? 'Círculo o elipse' : q.nombre}</option>)}
        </Desplegable>
      </Fila>
      {F.tipo === 'mancha' && <>
        <Fila nombre="Ancho" tip="En proporción del lado corto del vídeo" valor={Math.round(F.ancho * 100)} min={10} max={250} paso={1} unidad="%" prueba="forma-ancho"
          cambiar={(v) => cambiar('Ancho de la mancha', (x) => { x.ancho = v / 100; }, `fan-${c.id}`)} />
        <Fila nombre="Alto" tip="En proporción del lado corto del vídeo" valor={Math.round(F.alto * 100)} min={10} max={250} paso={1} unidad="%" prueba="forma-alto"
          cambiar={(v) => cambiar('Alto de la mancha', (x) => { x.alto = v / 100; }, `fal-${c.id}`)} />
        <Fila nombre="Dibujo" tip="Cada número es otra mancha" valor={F.semilla ?? 1} min={1} max={999} paso={1} prueba="forma-semilla" porDefecto={7}
          cambiar={(v) => cambiar('Dibujo de la mancha', (x) => { x.semilla = Math.round(v); }, `fsem-${c.id}`)} />
      </>}
      {F.tipo === 'progreso' && <>
        <Fila nombre="Largo" tip="En proporción del ancho del vídeo" valor={Math.round(F.ancho * 100)} min={10} max={100} paso={1} unidad="%" prueba="forma-ancho" porDefecto={100}
          cambiar={(v) => cambiar('Largo de la barra', (x) => { x.ancho = v / 100; }, `fan-${c.id}`)} />
        <Fila nombre="Grosor" tip="En proporción del lado corto del vídeo" valor={Math.round(F.alto * 1000) / 10} min={0.3} max={5} paso={0.1} unidad="%" prueba="forma-alto" porDefecto={1.1}
          cambiar={(v) => cambiar('Grosor de la barra', (x) => { x.alto = v / 100; }, `fal-${c.id}`)} />
      </>}
      <Fila nombre="Duración" valor={r1(c.dur / fps)} min={0.2} max={F.tipo === 'progreso' ? 600 : 60} paso={0.1} texto={numTexto(r1(c.dur / fps), 0.1)} unidad="s" prueba="forma-duracion" porDefecto={3}
        cambiar={(v) => hacer('Duración de la forma', (sq) => { const x = buscar(sq, c.id); if (x) x.dur = Math.max(1, Math.round(v * fps)); }, `fdur-${c.id}`)} />
    </Sec>
    <Sec id="forma-trazo" titulo="Color">
      <Fila nombre={F.tipo === 'fondo' ? 'Color 1' : 'Color'}>
        <ColorDesplegable valor={F.relleno} etiqueta="Color de la forma" prueba="forma-relleno" cambiar={(v) => cambiar('Color de la forma', (x) => { x.relleno = v ?? '#000000'; })} />
      </Fila>
      {F.tipo === 'progreso' && <Fila nombre="Fondo" tip="Lo que falta por avanzar, más tenue">
        <ColorDesplegable valor={F.relleno2} etiqueta="Fondo de la barra" prueba="forma-relleno2" cambiar={(v) => cambiar('Fondo de la barra', (x) => { x.relleno2 = v; })} />
      </Fila>}
      {F.tipo === 'fondo' && <>
        <Fila nombre="Color 2" tip="Hacia donde va el degradado">
          <ColorDesplegable valor={F.relleno2} etiqueta="Segundo color del fondo" prueba="forma-relleno2" cambiar={(v) => cambiar('Segundo color del fondo', (x) => { x.relleno2 = v; })} />
        </Fila>
        <Fila nombre="Ángulo" tip="Hacia dónde va el degradado. 0, de izquierda a derecha" valor={F.angulo ?? 0} min={-180} max={180} paso={1} unidad="°" prueba="forma-angulo" porDefecto={20}
          cambiar={(v) => cambiar('Ángulo del degradado', (x) => { x.angulo = v; }, `fang-${c.id}`)} />
        <Fila nombre="Textura">
          <Desplegable className="campo peq" aria-label="Textura del fondo" data-prueba="forma-textura" value={F.textura ?? 'nubes'}
            onChange={(e) => { const v = e.target.value as 'nubes'; cambiar('Textura del fondo', (x) => { x.textura = v; }); }}>
            <option value="nubes">Nubes y luz</option>
            <option value="brillos">Nubes y brillos</option>
            <option value="ninguna">Solo el degradado</option>
          </Desplegable>
        </Fila>
        {F.textura !== 'ninguna' && <Fila nombre="Movimiento" tip="Lo que se mueven las nubes y la luz. 0, quietas" valor={Math.round((F.mueve ?? 1) * 100)} min={0} max={300} paso={5} unidad="%" prueba="forma-mueve" porDefecto={100}
          cambiar={(v) => cambiar('Movimiento del fondo', (x) => { x.mueve = v / 100; }, `fmue-${c.id}`)} />}
      </>}
      <Fila nombre="Opacidad" valor={Math.round((F.rellenoOp ?? 1) * 100)} min={5} max={100} paso={1} unidad="%" prueba="forma-relleno-op" porDefecto={100}
        cambiar={(v) => cambiar('Opacidad de la forma', (x) => { x.rellenoOp = v === 100 ? undefined : v / 100; }, `frop-${c.id}`)} />
    </Sec>
  </>;
  return <>
    <Sec id="forma" titulo="Forma">
      <Fila nombre="Tipo">
        <Desplegable className="campo peq" aria-label="Tipo de forma" data-prueba="forma-tipo" value={F.tipo}
          onChange={(e) => { const t = e.target.value as TipoForma; cambiar('Tipo de forma', (x) => {
            // al pasar de una línea a una figura toma el alto de la de serie, y al revés deja el largo
            const d = FORMAS.find((q) => q.id === t)!.forma;
            const deRotulador = x.tipo === 'rotulador';
            x.tipo = t; if (!x.alto && d.alto) x.alto = d.alto; if (t === 'rect' && x.radio === undefined) x.radio = d.radio;
            // el rotulador es otra cosa: su grosor, su color y su transparencia, y al salir de él se recuperan los normales
            if (t === 'rotulador' || deRotulador) { x.grosor = d.grosor; x.trazo = d.trazo; x.rellenoOp = d.rellenoOp; if (t === 'rotulador') delete x.mano; }
          }); }}>
          {FORMAS.map((q) => <option key={q.id} value={q.id}>{q.id === 'elipse' ? 'Círculo o elipse' : q.nombre}</option>)}
        </Desplegable>
      </Fila>
      <Fila nombre={lineal ? 'Largo' : 'Ancho'} tip="En proporción del lado corto del vídeo" valor={Math.round(F.ancho * 100)} min={2} max={150} paso={1} unidad="%" prueba="forma-ancho"
        cambiar={(v) => cambiar(lineal ? 'Largo de la forma' : 'Ancho de la forma', (x) => { x.ancho = v / 100; }, `fan-${c.id}`)} />
      {!lineal && <Fila nombre="Alto" tip="En proporción del lado corto del vídeo" valor={Math.round(F.alto * 100)} min={2} max={150} paso={1} unidad="%" prueba="forma-alto"
        cambiar={(v) => cambiar('Alto de la forma', (x) => { x.alto = v / 100; }, `fal-${c.id}`)} />}
      <Fila nombre="Duración" valor={r1(c.dur / fps)} min={0.2} max={30} paso={0.1} texto={numTexto(r1(c.dur / fps), 0.1)} unidad="s" prueba="forma-duracion" porDefecto={3}
        cambiar={(v) => hacer('Duración de la forma', (sq) => { const x = buscar(sq, c.id); if (x) x.dur = Math.max(1, Math.round(v * fps)); }, `fdur-${c.id}`)} />
    </Sec>
    <Sec id="forma-trazo" titulo="Trazo y relleno">
      <Fila nombre="Trazo">
        <Desplegable className="campo peq" aria-label="Color del trazo" data-prueba="forma-trazo" value={F.trazo ?? ''}
          onChange={(e) => { const v = e.target.value; cambiar(v ? 'Color del trazo' : 'Sin trazo', (x) => { x.trazo = v || undefined; if (!v && !x.relleno && !lineal) x.relleno = '#FFFFFF'; }); }}>
          {!lineal && <option value="">Sin trazo</option>}
          <Colores valor={F.trazo} otro />
        </Desplegable>
      </Fila>
      {F.trazo && <Fila nombre="Grosor" tip="Con el vídeo a 1080 de lado corto" valor={F.grosor} min={1} max={F.tipo === 'rotulador' ? 140 : 40} paso={0.5} unidad="px" prueba="forma-grosor" porDefecto={F.tipo === 'rotulador' ? 44 : 7}
        cambiar={(v) => cambiar('Grosor del trazo', (x) => { x.grosor = v; }, `fgr-${c.id}`)} />}
      {F.tipo === 'rotulador' && <Fila nombre="Opacidad" tip="Lo que deja ver de debajo, como un fluorescente" valor={Math.round((F.rellenoOp ?? 0.55) * 100)} min={10} max={100} paso={1} unidad="%" prueba="forma-rotulador-op" porDefecto={55}
        cambiar={(v) => cambiar('Opacidad del rotulador', (x) => { x.rellenoOp = v / 100; }, `frop-${c.id}`)} />}
      {F.tipo !== 'rotulador' && <Fila nombre="Dibujo" tip="A mano: algo curvo e imperfecto, como hecho con un rotulador sobre la imagen">
        <Desplegable className="campo peq" aria-label="Dibujo de la forma" data-prueba="forma-mano" value={F.mano ? 'mano' : 'limpio'}
          onChange={(e) => { const v = e.target.value === 'mano'; cambiar(v ? 'Forma a mano' : 'Forma limpia', (x) => { x.mano = v || undefined; if (v && x.semilla === undefined) x.semilla = 3; }); }}>
          <option value="limpio">Limpio</option>
          <option value="mano">A mano</option>
        </Desplegable>
      </Fila>}
      {F.mano && <Fila nombre="Pulso" tip="Cada número es otro trazo a mano" valor={F.semilla ?? 3} min={1} max={99} paso={1} prueba="forma-pulso" porDefecto={3}
        cambiar={(v) => cambiar('Pulso del trazo', (x) => { x.semilla = Math.round(v); }, `fsem-${c.id}`)} />}
      {F.trazo && F.tipo !== 'rotulador' && <Fila nombre="Puntas" tip={lineal ? 'Los extremos del trazo' : 'Las esquinas del trazo'}>
        <Desplegable className="campo peq" aria-label="Puntas" data-prueba="forma-redondo" value={F.redondo ? 'si' : 'no'}
          onChange={(e) => { const v = e.target.value === 'si'; cambiar('Puntas del trazo', (x) => { x.redondo = v || undefined; }); }}>
          <option value="si">Redondeadas</option>
          <option value="no">Rectas</option>
        </Desplegable>
      </Fila>}
      {F.tipo === 'rect' && <Fila nombre="Esquinas" tip="Lo redondeadas que van las esquinas del rectángulo" valor={Math.round((F.radio ?? 0) * 1000) / 10} min={0} max={15} paso={0.5} unidad="%" prueba="forma-radio" porDefecto={2.5}
        cambiar={(v) => cambiar('Esquinas del rectángulo', (x) => { x.radio = v / 100; }, `frad-${c.id}`)} />}
      {!lineal && <Fila nombre="Relleno">
        <Desplegable className="campo peq" aria-label="Color del relleno" data-prueba="forma-relleno" value={F.relleno ?? ''}
          onChange={(e) => { const v = e.target.value; cambiar(v ? 'Relleno' : 'Sin relleno', (x) => { x.relleno = v || undefined; if (!v && !x.trazo) x.trazo = '#FFFFFF'; if (v && x.rellenoOp === undefined) x.rellenoOp = 0.35; }); }}>
          <option value="">Sin relleno</option>
          <Colores valor={F.relleno} otro />
        </Desplegable>
      </Fila>}
      {!lineal && F.relleno && <Fila nombre="Opacidad" tip="Del relleno" valor={Math.round((F.rellenoOp ?? 1) * 100)} min={5} max={100} paso={1} unidad="%" prueba="forma-relleno-op" porDefecto={35}
        cambiar={(v) => cambiar('Opacidad del relleno', (x) => { x.rellenoOp = v / 100; }, `frop-${c.id}`)} />}
    </Sec>
  </>;
}

/** Pegar el rótulo o la forma a algo que se mueve. El seguimiento ya existía en el clip de vídeo (Modelos, Seguir
 *  una zona, «Que lo siga»); aquí se llega desde el rótulo, que es donde se piensa en ello. Si el vídeo de debajo no
 *  tiene la zona seguida, dice dónde se elige */
export function SeguirSec({ c, P, fps, hacer, avisar }: { c: Clip; P: Proyecto; fps: number; hacer: Hacer; avisar: (t: string) => void }) {
  const s = P.secuencias[0];
  const bajo = s.clips.filter((x) => x.id !== c.id && x.recurso && x.en < c.en + c.dur && x.en + x.dur > c.en
    && s.pistas.find((p) => p.id === x.pista)?.tipo === 'video' && P.recursos[x.recurso.split('@')[0]]?.tipo === 'video');
  const con = bajo.filter((x) => x.modelos?.seguimiento);
  const [cual, setCual] = useState('');
  const v = con.find((x) => x.id === cual) ?? con[0];
  const pegado = !!c.transform?.x && c.transform.x.length > 4 && !!c.transform?.y && c.transform.y.length > 4;
  const pegar = () => {
    if (!v) return;
    let n = 0;
    hacer('Seguir una zona', (sq, PP) => { n = aplicarSeguimiento(sq, PP, v.id, `clip:${c.id}`, fps); });
    avisar(n ? `Pegado a la zona seguida: ${n} claves de posición. Se tocan en Posición` : 'La zona seguida no coincide con este rótulo en el tiempo');
  };
  const soltar = () => hacer('Dejar de seguir', (sq) => {
    const y = buscar(sq, c.id); if (!y?.transform) return;
    for (const k of ['x', 'y'] as const) { const cl = y.transform[k]; if (cl && cl.length > 1) y.transform[k] = [[0, cl[0][1]]]; }
  });
  return (
    <Sec id="seguir" titulo="Seguir algo que se mueve" resumen={pegado ? 'pegado' : undefined}>
      {con.length > 0 ? <>
        {con.length > 1 && <Fila nombre="Zona de">
          <Desplegable className="campo peq" aria-label="Clip con la zona seguida" data-prueba="txt-seguir-clip" value={v?.id ?? ''} onChange={(e) => setCual(e.target.value)}>
            {con.map((x) => <option key={x.id} value={x.id}>{P.recursos[x.recurso!.split('@')[0]]?.nombre ?? x.id}</option>)}
          </Desplegable>
        </Fila>}
        <p className="nota insp-desc">{`Se mueve con la zona que seguiste en ${P.recursos[v!.recurso!.split('@')[0]]?.nombre ?? 'el vídeo'}. Donde está ahora es donde empieza.`}</p>
        <button className="btn bajo claro ancho insp-igualar" data-prueba="txt-seguir" onClick={pegar}>{Ic.zona(13)} {pegado ? 'Pegar otra vez' : 'Pegar a la zona'}</button>
        {pegado && <button className="btn bajo claro ancho insp-igualar" data-prueba="txt-soltar" onClick={soltar}>Soltar, que se quede quieto</button>}
      </> : <p className="nota insp-desc">{bajo.length
        ? 'Elige el vídeo de debajo y, en Imagen, Arreglos, Seguir una zona, marca lo que se mueve. Después vuelve aquí y pégalo.'
        : 'No hay vídeo debajo de este rótulo para seguir.'}</p>}
    </Sec>
  );
}
