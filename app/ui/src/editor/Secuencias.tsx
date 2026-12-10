// Lua · varias líneas de tiempo por proyecto, el formato a medida, la cadencia y la pregunta
// de encajar o llenar (0.2 y 0.21). La activa es siempre la primera del proyecto (entrega.ts), así que cambiar de
// secuencia es un paso más del historial y Ctrl+Z vuelve a la de antes. Un desplegable en la cabecera, sin pestañas.
import { useRef, useState } from 'react';
import { FORMATOS, cambiarFormato } from '../proyecto/ops';
import {
  CADENCIAS, activarSecuencia, borrarSecuencia, cadenciaTexto, cambiarCadencia, duplicarSecuencia, es4K, formatoDe, nuevaSecuencia,
  renombrarSecuencia, restaurarSecuencia, vaciarPapeleraSecuencias,
} from '../proyecto/entrega';
import { duracionSecuencia, fpsDe, type Proyecto, type SecuenciaP } from '../proyecto/modelo';
import type { useProyecto } from '../proyecto/almacen';
import Menu from '../ui/Menu';
import Dialogo from '../ui/Dialogo';
import Desplegable from '../ui/Desplegable';
import Fila from '../ui/Fila';
import { confirmar } from '../ui/Confirmar';
import { Ic } from './iconos';
import '../estilos/entrega.css';
import { OpcionSeguir, seguirTrasDuplicar } from './CurvasTiempo';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => unknown;
const mmss = (f: number, fps: number) => { const s = Math.floor(f / fps); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const datos = (s: SecuenciaP) => `${formatoDe(s.formato).id}${es4K(s.formato) ? ' 4K' : ''} · ${cadenciaTexto(s.formato.fps)} f/s · ${mmss(duracionSecuencia(s), fpsDe(s))}`;
const cuando = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

/** El tamaño de un formato de la lista para una secuencia: en 4K si la de partida lo es y el formato lo tiene */
const tamano = (x: (typeof FORMATOS)[number], en4K: boolean) => (en4K && x.uhd ? { ancho: x.uhd[0], alto: x.uhd[1] } : { ancho: x.ancho, alto: x.alto });

// ------------------------------------------------------------ en la cabecera
export function SelectorSecuencia({ P, hacer, avisar }: { P: Proyecto; hacer: Hacer; avisar: (t: string) => void }) {
  const s = P.secuencias[0];
  // cabos: las de dentro de los compuestos no cuentan como secuencias del proyecto
  const propias = P.secuencias.filter((x) => !x.compuesto).length;
  const [abierto, setAbierto] = useState(false);
  const [vista, setVista] = useState<'lista' | 'formatos' | 'renombrar' | 'papelera'>('lista');
  const [nombre, setNombre] = useState('');
  const boton = useRef<HTMLButtonElement>(null);
  const cerrar = () => { setAbierto(false); setVista('lista'); };
  const borradas = P.papeleraSecuencias ?? [];
  const renombrar = () => { if (nombre.trim() && nombre.trim() !== s.nombre) hacer('Renombrar la secuencia', (_, PP) => renombrarSecuencia(PP, s.id, nombre)); cerrar(); };
  return (
    <>
      <button ref={boton} className={`sec-boton${abierto ? ' abierto' : ''}`} aria-haspopup="menu" aria-expanded={abierto} data-prueba="secuencias"
        data-tip={`Secuencia ${s.nombre}${propias > 1 ? `, una de ${propias}` : ''}. Pulsa para cambiar, crear o duplicar en otro formato`}
        onClick={() => (abierto ? cerrar() : setAbierto(true))}>
        {Ic.secuencia(14)}<span className="cortar">{s.nombre}</span>{Ic.chevronAbajo(12)}
      </button>
      {abierto && (
        <Menu ancla={boton.current} onCerrar={cerrar} className="menu-sec" prueba="menu-secuencias" cerrarAlPulsar={vista === 'lista'}>
          {vista === 'lista' && <>
            <div className="titulo-m">Secuencias del proyecto</div>
            {P.secuencias.map((x, i) => x.compuesto && i ? null : (   // la de dentro de un clip compuesto no sale (tiempo)
              <button key={x.id} className={`sec-fila${i === 0 ? ' marcado' : ''}`} role="menuitemradio" aria-checked={i === 0} data-prueba={`secuencia-${x.id}`}
                onClick={() => { if (i) hacer(`Abrir la secuencia ${x.nombre}`, (_, PP) => activarSecuencia(PP, x.id)); }}>
                {i === 0 ? Ic.ok(14) : Ic.secuencia(14)}<span className="cortar">{x.nombre}</span><span className="sec-datos num">{datos(x)}</span>
              </button>
            ))}
            <hr />
            <button data-prueba="secuencia-nueva" onClick={() => { hacer('Nueva secuencia', (_, PP) => { nuevaSecuencia(PP); }); avisar('Secuencia nueva, con el formato de la otra. Los medios son los mismos'); }}>
              {Ic.nuevo(14)}<span>Nueva secuencia</span></button>
            <button data-prueba="secuencia-duplicar" disabled={s.compuesto} data-tip={s.compuesto ? 'Es lo de dentro de un clip compuesto. Sal de él para duplicar la secuencia' : undefined} onClick={() => hacer('Duplicar la secuencia', (_, PP) => { duplicarSecuencia(PP, s.id); })}>{Ic.duplicar(14)}<span>Duplicar esta</span></button>
            <button data-mantener="1" data-prueba="secuencia-otro-formato" disabled={s.compuesto} onClick={() => setVista('formatos')} className="sec-sub">
              {Ic.formato(14)}<span>Duplicar en otro formato</span>{Ic.chevronDerecha(12)}</button>
            <button data-mantener="1" data-prueba="secuencia-renombrar" onClick={() => { setNombre(s.nombre); setVista('renombrar'); }}>{Ic.renombrar(14)}<span>Renombrar</span></button>
            <button className="peligro" data-prueba="secuencia-borrar" disabled={propias < 2 || s.compuesto}
              data-tip={s.compuesto ? 'Es lo de dentro de un clip compuesto. Para quitarlo, borra el clip compuesto' : propias < 2 ? 'Es la única. Un proyecto tiene al menos una secuencia' : 'Se puede recuperar desde la papelera de este menú'}
              onClick={() => { hacer(`Mover ${s.nombre} a la papelera`, (_, PP) => { borrarSecuencia(PP, s.id); }); avisar(`${s.nombre} está en la papelera de secuencias`); }}>
              {Ic.papelera(14)}<span>Mover a la papelera</span></button>
            {borradas.length > 0 && <><hr /><button data-mantener="1" className="sec-sub" data-prueba="secuencias-papelera" onClick={() => setVista('papelera')}>
              {Ic.restaurar(14)}<span>Papelera de secuencias</span><kbd>{borradas.length}</kbd>{Ic.chevronDerecha(12)}</button></>}
          </>}
          {vista === 'formatos' && <>
            <button data-mantener="1" onClick={() => setVista('lista')}>{Ic.chevronIzquierda(14)}<span>Duplicar {s.nombre} en</span></button>
            <hr />
            <OpcionSeguir />
            <hr />
            {FORMATOS.filter((x) => formatoDe(s.formato).id !== x.id).map((x) => (
              <button key={x.id} data-prueba={`duplicar-en-${x.id}`} onClick={() => {
                const t = tamano(x, es4K(s.formato));
                // un nombre puesto solo pasa al de la forma nueva; uno del usuario se queda con el formato detrás
                const auto = ['Horizontal', 'Vertical', 'Cuadrado'].includes(s.nombre.replace(/ \d+$/, ''));
                const nom = auto ? (t.ancho > t.alto ? 'Horizontal' : t.ancho < t.alto ? 'Vertical' : 'Cuadrado') : `${s.nombre} ${x.id}`;
                hacer(`Duplicar en ${x.id}`, (_, PP) => { duplicarSecuencia(PP, s.id, { ...t, nombre: nom }); });
                void seguirTrasDuplicar(s, P, hacer, avisar);   // tiempo: si se pidió, el encuadre sigue a la persona
                avisar(`Copia en ${x.id}, reencuadrada por el centro. Mueve lo que haga falta en el inspector`); cerrar();
              }}>
                <span className="mf-caja"><span className="mf-forma" style={{ width: 14 * Math.min(1, x.ancho / x.alto), height: 14 * Math.min(1, x.alto / x.ancho) }} /></span>
                <span className="cortar">{x.id} <span className="sec-datos">{x.nombre.replace(/ [\d,]+:\d+$/, '')}</span></span>
              </button>
            ))}
          </>}
          {vista === 'renombrar' && <>
            <div className="titulo-m">Nombre de la secuencia</div>
            <div className="sec-renombrar">
              <input className="campo" autoFocus value={nombre} maxLength={60} spellCheck={false} aria-label="Nombre de la secuencia" data-prueba="secuencia-nombre"
                onChange={(e) => setNombre(e.target.value)} onFocus={(e) => e.target.select()}
                onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') renombrar(); if (e.key === 'Escape') cerrar(); }} />
            </div>
            <button data-prueba="secuencia-nombre-ok" onClick={renombrar}>{Ic.ok(14)}<span>Guardar el nombre</span><kbd>Intro</kbd></button>
          </>}
          {vista === 'papelera' && <>
            <button data-mantener="1" onClick={() => setVista('lista')}>{Ic.chevronIzquierda(14)}<span>Papelera de secuencias</span></button>
            <hr />
            {borradas.map((x) => (
              <button key={x.id} className="sec-fila" data-tip="Recuperarla y abrirla" data-prueba={`restaurar-${x.id}`}
                onClick={() => { hacer(`Recuperar ${x.nombre}`, (_, PP) => restaurarSecuencia(PP, x.id)); cerrar(); }}>
                {Ic.restaurar(14)}<span className="cortar">{x.nombre}</span><span className="sec-datos num">borrada el {cuando(x.borrada)}</span>
              </button>
            ))}
            <hr />
            <button className="peligro" data-prueba="vaciar-papelera-sec" onClick={async () => {
              cerrar();
              if (await confirmar({ titulo: '¿Vaciar la papelera de secuencias?', texto: `${borradas.length === 1 ? 'La secuencia se borra' : `Las ${borradas.length} secuencias se borran`} de este proyecto. Los medios no se tocan. Se puede deshacer con Ctrl+Z mientras el proyecto esté abierto.`, aceptar: 'Vaciar', peligro: true }))
                hacer('Vaciar la papelera de secuencias', (_, PP) => vaciarPapeleraSecuencias(PP));
            }}>{Ic.papelera(14)}<span>Vaciar la papelera</span></button>
          </>}
        </Menu>
      )}
    </>
  );
}

// ------------------------------------------------------------ formato a medida
export function FormatoMedida({ s, hacer, cerrar }: { s: SecuenciaP; hacer: Hacer; cerrar: () => void }) {
  const [w, setW] = useState(String(s.formato.ancho)), [h, setH] = useState(String(s.formato.alto));
  const W = Math.round(Number(w) / 2) * 2, H = Math.round(Number(h) / 2) * 2;
  const ok = W >= 240 && H >= 240 && W <= 4096 && H <= 4096;
  const poner = () => { if (!ok) return; hacer(`Formato ${W}×${H}`, (sq) => cambiarFormato(sq, W, H)); cerrar(); };
  const k = ok ? 64 / Math.max(W, H) : 0;
  return (
    <Dialogo titulo="Formato a medida" ancho="estrecho" onCerrar={cerrar} prueba="dialogo-formato-medida"
      pie={<><button className="btn alto" onClick={cerrar}>Cancelar</button><button className="btn alto principal" disabled={!ok} onClick={poner} data-prueba="formato-medida-ok">Poner</button></>}>
      <div className="med-fila">
        <label className="exp-campo"><span className="etq fuerte">Ancho</span>
          <span className="campo"><input inputMode="numeric" value={w} onChange={(e) => setW(e.target.value.replace(/\D/g, ''))} data-prueba="medida-ancho" onKeyDown={(e) => e.key === 'Enter' && poner()} /><span className="ext">px</span></span></label>
        <span className="med-x">×</span>
        <label className="exp-campo"><span className="etq fuerte">Alto</span>
          <span className="campo"><input inputMode="numeric" value={h} onChange={(e) => setH(e.target.value.replace(/\D/g, ''))} data-prueba="medida-alto" onKeyDown={(e) => e.key === 'Enter' && poner()} /><span className="ext">px</span></span></label>
        <span className="enc-dibujo" style={{ width: 64, height: 64, background: 'none' }}>{ok && <i style={{ width: W * k, height: H * k, background: 'var(--sup3)', boxShadow: 'inset 0 0 0 1.5px var(--apagado)' }} />}</span>
      </div>
      <p className="etq">{ok ? `Proporción ${formatoDe({ ancho: W, alto: H }).id}. Los tamaños van de dos en dos, como pide el codificador.` : 'Entre 240 y 4096 píxeles de lado.'}</p>
    </Dialogo>
  );
}

// ------------------------------------------------------------ encajar o llenar
/** Primera vez que entra un vídeo de otra forma que la secuencia: encajarlo entero (con bandas) o llenar el cuadro
 *  (recortando por el centro). Se recuerda en el proyecto y se cambia en el inspector del proyecto */
export function PreguntaEncaje({ s, horizontal, elegir, cerrar }: { s: SecuenciaP; horizontal: boolean; elegir: (m: 'encajar' | 'llenar') => void; cerrar: () => void }) {
  const W = s.formato.ancho, H = s.formato.alto, k = 76 / Math.max(W, H), cw = W * k, ch = H * k;
  const vw = horizontal ? 16 : 9, vh = horizontal ? 9 : 16;
  const encajar = Math.min(cw / vw, ch / vh), llenar = Math.max(cw / vw, ch / vh);
  const sec = W > H * 1.05 ? 'horizontal' : H > W * 1.05 ? 'vertical' : 'cuadrada';
  return (
    <Dialogo titulo={`Un vídeo ${horizontal ? 'horizontal' : 'vertical'} en una secuencia ${sec}`} onCerrar={cerrar} ancho={460} prueba="dialogo-encaje"
      foco="[data-prueba=encaje-encajar]">
      <div className="enc-opciones">
        {(['encajar', 'llenar'] as const).map((m) => (
          <button key={m} className="enc-op" data-prueba={`encaje-${m}`} onClick={() => elegir(m)}>
            <span className="enc-dibujo" style={{ width: cw, height: ch }}><i style={{ width: vw * (m === 'encajar' ? encajar : llenar), height: vh * (m === 'encajar' ? encajar : llenar) }} /></span>
            <b>{m === 'encajar' ? 'Entero, con bandas' : 'Llenar el cuadro'}</b>
            <span className="etq">{m === 'encajar' ? 'Se ve todo el plano, con el fondo arriba y abajo' : 'Ocupa todo y se recorta por el centro'}</span>
          </button>
        ))}
      </div>
      <p className="etq enc-nota">Lo recuerdo para los siguientes de este proyecto. Lo cambias en el inspector, sin nada elegido. Cada clip se puede ajustar después en Transformación.</p>
    </Dialogo>
  );
}

// ------------------------------------------------------------ en el inspector del proyecto
/** Formato, resolución, cadencia y qué hacer con un vídeo de otra forma, para el inspector sin nada elegido */
export function AjustesSecuencia({ P, hacer, avisar }: { P: Proyecto; hacer: Hacer; avisar: (t: string) => void }) {
  const s = P.secuencias[0], fm = formatoDe(s.formato), en4K = es4K(s.formato);
  const [medida, setMedida] = useState(false);
  const cadencia = CADENCIAS.find((c) => c.q[0] * s.formato.fps[1] === s.formato.fps[0] * c.q[1])?.id ?? 'otra';
  return (
    <>
      <Fila nombre="Formato">
        <Desplegable className="campo peq" aria-label="Formato" data-prueba="insp-formato" value={fm.nombre === 'A medida' ? 'medida' : fm.id}
          onChange={(e) => {
            if (e.target.value === 'medida') { setMedida(true); return; }
            const x = FORMATOS.find((y) => y.id === e.target.value); if (!x) return;
            const t = tamano(x, en4K); hacer(`Formato ${x.id}`, (sq) => cambiarFormato(sq, t.ancho, t.alto));
          }}>
          {FORMATOS.map((x) => <option key={x.id} value={x.id}>{x.id} · {x.nombre.replace(/ [\d,]+:\d+$/, '')}</option>)}
          <option value="medida">{fm.nombre === 'A medida' ? `${fm.id} · a medida` : 'A medida…'}</option>
        </Desplegable>
      </Fila>
      <Fila nombre="Resolución">
        <Desplegable className="campo peq" aria-label="Resolución" data-prueba="insp-resolucion" value={en4K ? '4k' : 'hd'} disabled={!fm.uhd && !en4K}
          data-tip={fm.uhd || en4K ? `${s.formato.ancho}×${s.formato.alto}` : 'El 4K solo está en los formatos horizontales'}
          onChange={(e) => {
            const x = FORMATOS.find((y) => y.id === fm.id); if (!x?.uhd) return;
            const t = tamano(x, e.target.value === '4k'); hacer(e.target.value === '4k' ? 'Resolución 4K' : 'Resolución HD', (sq) => cambiarFormato(sq, t.ancho, t.alto));
          }}>
          <option value="hd">HD · {fm.uhd ? `${(FORMATOS.find((y) => y.id === fm.id) ?? fm).ancho}×${(FORMATOS.find((y) => y.id === fm.id) ?? fm).alto}` : `${s.formato.ancho}×${s.formato.alto}`}</option>
          <option value="4k">4K{fm.uhd ? ` · ${fm.uhd[0]}×${fm.uhd[1]}` : ''}</option>
        </Desplegable>
      </Fila>
      <Fila nombre="Cadencia">
        <Desplegable className="campo peq" aria-label="Cadencia" data-prueba="insp-cadencia" value={cadencia}
          data-tip="Fotogramas por segundo de la secuencia y de lo que se exporta. Lo normal en Europa, 25 o 50"
          onChange={(e) => {
            const c = CADENCIAS.find((x) => x.id === e.target.value); if (!c) return;
            hacer(`Cadencia ${c.nombre} f/s`, (sq, PP) => cambiarCadencia(sq, c.q, PP.recursos));
            if (s.clips.length) avisar(`Cadencia ${c.nombre} f/s. Los clips siguen en el mismo segundo`);
          }}>
          {CADENCIAS.map((c) => <option key={c.id} value={c.id}>{c.nombre} f/s</option>)}
          {cadencia === 'otra' && <option value="otra" hidden>{cadenciaTexto(s.formato.fps)} f/s</option>}
        </Desplegable>
      </Fila>
      <Fila nombre="Otra proporción" tip="Qué hacer con un vídeo que no tiene la forma de la secuencia (vertical en horizontal o al revés)">
        <Desplegable className="campo peq" aria-label="Vídeo de otra forma" data-prueba="insp-encaje" value={P.encajeVideo ?? 'preguntar'}
          data-tip="Qué hacer con un vídeo horizontal en una secuencia vertical, o al revés"
          onChange={(e) => { const v = e.target.value; hacer('Vídeo de otra forma', (_, PP) => { if (v === 'preguntar') delete PP.encajeVideo; else PP.encajeVideo = v as 'encajar' | 'llenar'; }); }}>
          <option value="preguntar">Preguntar</option>
          <option value="encajar">Entero, con bandas</option>
          <option value="llenar">Llenar el cuadro</option>
        </Desplegable>
      </Fila>
      {medida && <FormatoMedida s={s} hacer={hacer} cerrar={() => setMedida(false)} />}
    </>
  );
}
