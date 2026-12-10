// Lua · lo del tiempo en el editor: el menú «Tiempo y encuadre» del clip, los diálogos de
// curvas y de velocidad en curva, invertir, separar escenas, seguir a la persona, los clips compuestos con sus migas y
// sus atajos (Alt+G, Alt+Mayús+G, Alt+K y Mayús+B). Un solo componente en el editor (DialogosTiempo) atiende todo, así
// los archivos compartidos solo llevan una línea que lo llama.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type RecursoServidor } from '../api';
import { hay } from '../funciones';
import Menu from '../ui/Menu';
import { textoError } from '../ui/explicar';
import { Ic } from './iconos';
import { accion, atajo } from './atajos';
import { CurvasEditor } from './CurvasEditor';
import { CurvasVelocidad } from './CurvasVelocidad';
import type { Clip, Proyecto, SecuenciaP } from '../proyecto/modelo';
import * as op from '../proyecto/ops';
import * as Med from '../proyecto/medios';
import { crearCompuesto, deshacerCompuesto, entrar, migas, salirA } from '../proyecto/compuesto';
import { clavesSeguir, cortarEscenas, ponerInvertido, ponerSeguir, quitarInvertido, tramoDe, videoDe, type Muestra } from '../proyecto/tiempo_ops';
import '../estilos/tiempo.css';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;
type Peticion = { tipo: 'curvas' | 'velocidad'; cid: string } | { tipo: 'sub'; cid: string; rect: DOMRect } | { tipo: 'escenasMedio'; rid: string };

// el componente del editor se apunta aquí al montarse; los menús de la línea de tiempo y de Medios le piden cosas
let alHost: ((p: Peticion) => void) | null = null;
const pedir = (p: Peticion) => alHost?.(p);

/** En el menú del clip: abre al lado el de «Tiempo y encuadre» */
export function BotonMenuTiempo({ cid }: { cid: string }) {
  return (
    <button data-prueba="menu-tiempo" onClick={(e) => pedir({ tipo: 'sub', cid, rect: e.currentTarget.getBoundingClientRect() })}>
      {Ic.velocidad(14)}<span>Tiempo, compuesto y encuadre</span><kbd>{Ic.chevronDerecha(12)}</kbd></button>
  );
}

/** En el menú de un vídeo de Medios: lo parte en tramos guardados, uno por plano */
export function BotonEscenasMedio({ rid }: { rid: string }) {
  return <button data-prueba="escenas-medio" onClick={() => pedir({ tipo: 'escenasMedio', rid })}>{Ic.escenas(14)}<span>Separar en escenas</span></button>;
}

/** Doble clic en un clip compuesto: se entra a editarlo */
export const entrarEn = (hacer: Hacer, c: Clip) => { if (c.compuesto) hacer('Entrar en el clip compuesto', (_, PP) => { entrar(PP, c.id); }); };

/** Las migas de la cabecera dentro de un compuesto: la secuencia de fuera y las de dentro, la última es donde se está */
export function MigasCompuesto({ P, hacer }: { P: Proyecto; hacer: Hacer }) {
  const ruta = migas(P);
  if (ruta.length < 2) return null;
  return (
    <nav className="migas-c" aria-label="Dentro del clip compuesto" data-prueba="migas">
      {ruta.slice(0, -1).map((x) => <span key={x.id} style={{ display: 'contents' }}>
        <button className="btn" data-prueba={`miga-${x.id}`} data-tip={`Salir a ${x.nombre}`} onClick={() => hacer(`Volver a ${x.nombre}`, (_, PP) => { salirA(PP, x.id); })}>
          {x === ruta[0] ? Ic.chevronIzquierda(12) : null}{x.nombre}</button>
        <span className="sep">{Ic.chevronDerecha(12)}</span>
      </span>)}
      <span className="aqui">{ruta[ruta.length - 1].nombre}</span>
    </nav>
  );
}

// ------------------------------------------------------------ seguir a la persona al duplicar en otro formato
const CLAVE_SEGUIR = 'montaxe.seguirPersona';
const seguirAlDuplicar = () => { try { return hay('caras') && localStorage.getItem(CLAVE_SEGUIR) === '1'; } catch { return false; } };
/** La opción del submenú «Duplicar en otro formato» */
export function OpcionSeguir() {
  const [v, setV] = useState(seguirAlDuplicar);
  if (!hay('caras')) return null;
  return (
    <button data-mantener="1" role="menuitemcheckbox" aria-checked={v} data-prueba="seguir-al-duplicar"
      data-tip="Al pasar de horizontal a vertical, el encuadre sigue la cara de quien sale. Se puede retocar después"
      onClick={() => { const x = !v; try { localStorage.setItem(CLAVE_SEGUIR, x ? '1' : '0'); } catch { /* sin almacenamiento */ } setV(x); }}>
      <span className="mf-caja">{v ? Ic.ok(14) : Ic.persona(14)}</span><span className="cortar">Seguir a la persona al reencuadrar</span></button>
  );
}

/** Busca la cara en el tramo que lee cada clip y devuelve sus muestras (o el motivo si no se puede buscar) */
async function caras(rid: string, a: number, b: number): Promise<{ muestras: Muestra[] | null; motivo?: string }> {
  return api('/api/tiempo/caras', { rid, a, b, cada: 0.25 });
}

/** Tras duplicar la secuencia `antes` en otro formato: cada vídeo de la copia sigue a la persona. Los clips de la copia
 *  van en el mismo orden que los de antes (duplicarSecuencia los clona tal cual con ids nuevos) */
export async function seguirTrasDuplicar(antes: SecuenciaP, P: Proyecto, hacer: Hacer, avisar: (t: string) => void) {
  if (!seguirAlDuplicar()) return;
  const fps = antes.formato.fps[0] / antes.formato.fps[1];
  const vids = antes.clips.map((c, i) => ({ c, i })).filter(({ c }) => c.recurso && P.recursos[c.recurso]?.tipo === 'video' && !c.congelado && antes.pistas.find((p) => p.id === c.pista)?.tipo === 'video');
  if (!vids.length) return;
  let destino = '';
  hacer('', (sq) => { destino = sq.id; });         // solo lee cuál es la copia (no cambia nada, no deja paso)
  avisar(`Buscando a la persona en ${vids.length === 1 ? 'un clip' : `${vids.length} clips`}…`);
  const res: { i: number; m: Muestra[] }[] = [];
  try {
    for (const { c, i } of vids) {
      const [a, b] = tramoDe(c, fps), r = await caras(c.recurso!, a, b);
      if (!r.muestras) { avisar(r.motivo ?? 'No se ha podido buscar la cara'); return; }
      res.push({ i, m: r.muestras });
    }
  } catch (e) { avisar(textoError(e, 'seguir a la persona')); return; }
  let n = 0;
  hacer('Seguir a la persona', (sq, PP) => {
    if (sq.id !== destino) return;
    for (const { i, m } of res) {
      const c = sq.clips[i], o = antes.clips[i];
      if (!c || !o || c.recurso !== o.recurso || c.en !== o.en || c.dur !== o.dur) continue;
      const k = clavesSeguir(c, PP.recursos[c.recurso!], m, sq.formato.ancho, sq.formato.alto, fps);
      if (k) { ponerSeguir(sq, c.id, k); n++; }
    }
  });
  avisar(n ? `El encuadre sigue a la persona en ${n === 1 ? 'un clip' : `${n} clips`}` : 'No he visto a nadie en los vídeos. El encuadre se queda en el centro');
}

// ------------------------------------------------------------ el componente del editor
export function DialogosTiempo({ P, hacer, fps, avisar, sel, setSel, f, irA }: {
  P: Proyecto; hacer: Hacer; fps: number; avisar: (t: string, conDeshacer?: boolean) => void; sel: string[]; setSel: (ids: string[]) => void;
  f: number; irA: (f: number) => void;
}) {
  const [dialogo, setDialogo] = useState<{ tipo: 'curvas' | 'velocidad'; cid: string } | null>(null);
  const [sub, setSub] = useState<{ cid: string; rect: DOMRect } | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const ref = useRef({ P, sel }); ref.current = { P, sel };
  const s = P.secuencias[0];

  /** Un trabajo del servidor que tarda: avisa al empezar y no deja lanzar otro a la vez */
  const trabajo = useCallback(async (que: string, fn: () => Promise<void>) => {
    if (ocupado) { avisar(`Espera, todavía ${ocupado.toLowerCase()}`); return; }
    setOcupado(que); avisar(`${que}…`);
    try { await fn(); } catch (e) { avisar(textoError(e, que.toLowerCase())); } finally { setOcupado(null); }
  }, [ocupado, avisar]);

  const invertir = (cid: string) => {
    const { P: Pa } = ref.current, sa = Pa.secuencias[0], c = videoDe(sa, Pa, cid);
    if (!c) { avisar('Se invierte un clip de vídeo'); return; }
    if (c.recurso && Pa.recursos[c.recurso]?.invertido) { hacer('Poner al derecho', (sq, PP) => { quitarInvertido(sq, PP, cid, fps); }); avisar('Clip al derecho otra vez'); return; }
    const tramo = tramoDe(c, fps), de = c.recurso!;
    void trabajo('Preparando el clip al revés', async () => {
      const rs = await api<RecursoServidor>('/api/tiempo/invertir', { rid: de, a: tramo[0], b: tramo[1] });
      hacer('Invertir el clip', (sq, PP) => ponerInvertido(sq, PP, cid, rs, de, tramo, fps));
      avisar('Clip al revés, con su sonido también al revés', true);
    });
  };
  const escenasClip = (cid: string) => {
    const { P: Pa } = ref.current, c = videoDe(Pa.secuencias[0], Pa, cid);
    if (!c?.recurso) { avisar('Se separan las escenas de un clip de vídeo'); return; }
    void trabajo('Buscando los cambios de plano', async () => {
      const r = await api<{ cortes: number[] }>('/api/tiempo/escenas', { rid: c.recurso });
      let n = 0;
      hacer('Separar escenas', (sq, PP) => { n = cortarEscenas(sq, PP, c.id, r.cortes, fps); });
      avisar(n ? `Cortado en ${n + 1} planos` : 'No he encontrado cambios de plano en este clip', !!n);
    });
  };
  const escenasMedio = (rid: string) => {
    const r0 = ref.current.P.recursos[rid];
    if (r0?.tipo !== 'video') return;
    void trabajo('Buscando los cambios de plano', async () => {
      const r = await api<{ cortes: number[] }>('/api/tiempo/escenas', { rid });
      if (!r.cortes.length) { avisar('No he encontrado cambios de plano en este vídeo'); return; }
      const bordes = [0, ...r.cortes, r0.medidas.duracion], base = r0.nombre.replace(/\.[a-z0-9]{2,4}$/i, '');
      hacer('Separar en escenas', (_, PP) => {
        for (let k = 0; k < bordes.length - 1; k++) Med.guardarTramo(PP, rid, bordes[k], bordes[k + 1], `${base}, plano ${k + 1}`, PP.recursos[rid]?.carpeta);
      });
      avisar(`${bordes.length - 1} planos guardados como tramos en Medios`, true);
    });
  };
  const seguir = (cid: string) => {
    const { P: Pa } = ref.current, sa = Pa.secuencias[0], c = videoDe(sa, Pa, cid);
    if (!c?.recurso) { avisar('Se sigue a la persona en un clip de vídeo'); return; }
    const [a, b] = tramoDe(c, fps), r = Pa.recursos[c.recurso];
    void trabajo('Buscando a la persona', async () => {
      const x = await caras(c.recurso!, a, b);
      if (!x.muestras) { avisar(x.motivo ?? 'No se ha podido buscar la cara'); return; }
      const k = clavesSeguir(c, r, x.muestras, sa.formato.ancho, sa.formato.alto, fps);
      if (!k) { avisar('No he visto a nadie en este clip. El encuadre no cambia'); return; }
      hacer('Seguir a la persona', (sq) => ponerSeguir(sq, c.id, k));
      avisar(`El encuadre sigue a la persona con ${k.x.length} claves. Retócalas en Curvas`, true);
    });
  };
  const compuesto = (ids: string[]) => {
    if (!ids.length) { avisar('Elige los clips que van dentro del compuesto'); return; }
    let r: string | { error: string } = { error: '' };
    hacer('Clip compuesto', (sq, PP) => { r = crearCompuesto(PP, sq, ids); });
    const x = r as string | { error: string };
    if (typeof x !== 'string') { avisar(x.error); return; }
    setSel([x]);
    avisar('Clip compuesto. Doble clic para editar lo de dentro', true);
  };
  const deshacerComp = (cid: string) => {
    let ok = false;
    hacer('Deshacer el compuesto', (sq, PP) => { ok = deshacerCompuesto(PP, sq, cid); });
    if (ok) { setSel([]); avisar('Los clips vuelven a la línea de tiempo', true); }
  };
  /** El clip al que van las acciones de teclado: el primero elegido */
  const elegido = () => ref.current.sel.map((id) => op.clip(ref.current.P.secuencias[0], id)).find((x): x is Clip => !!x);

  useEffect(() => {
    alHost = (p) => {
      if (p.tipo === 'sub') setSub({ cid: p.cid, rect: p.rect });
      else if (p.tipo === 'escenasMedio') escenasMedio(p.rid);
      else setDialogo(p);
    };
    return () => { alHost = null; };
  });
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!(e.target instanceof Element)) return;
      const t = e.target as HTMLElement;
      if (e.defaultPrevented || t.closest('input, textarea, [contenteditable], [role=dialog], .menu') || document.querySelector('.velo')) return;
      if (t.closest('select') && !(e.ctrlKey || e.altKey || e.metaKey)) return;
      const a = accion(e), c = elegido();
      if (a === 'compuesto') compuesto(ref.current.sel);
      else if (a === 'deshacerCompuesto') { if (c?.compuesto) deshacerComp(c.id); else avisar('Elige un clip compuesto'); }
      else if (a === 'curvas') { if (c) setDialogo({ tipo: 'curvas', cid: c.id }); else avisar('Elige un clip para ver sus curvas'); }
      else if (a === 'velocidadCurva') { if (c) setDialogo({ tipo: 'velocidad', cid: c.id }); else avisar('Elige un clip de vídeo'); }
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const c = sub ? op.clip(s, sub.cid) : undefined;
  const v = c ? videoDe(s, P, c.id) : null;
  const inv = !!(v?.recurso && P.recursos[v.recurso]?.invertido);
  const visual = c && ['video', 'imagen', 'texto'].includes(s.pistas.find((p) => p.id === c.pista)?.tipo ?? '');
  const hacerY = (fn: () => void) => () => { setSub(null); fn(); };
  return (
    <>
      {sub && c && (
        <Menu ancla={sub.rect} lado="derecha" onCerrar={() => setSub(null)} prueba="menu-tiempo-sub" minAncho={250}>
          <button data-prueba="t-invertir" disabled={!v || !!ocupado} onClick={hacerY(() => invertir(c.id))}>{Ic.invertir(14)} {inv ? 'Poner al derecho' : 'Invertir, al revés'}</button>
          <button data-prueba="t-velocidad" disabled={!v} onClick={hacerY(() => setDialogo({ tipo: 'velocidad', cid: c.id }))}>{Ic.velocidad(14)} Velocidad en curva… <kbd>{atajo('velocidadCurva')}</kbd></button>
          <button data-prueba="t-curvas" disabled={!visual} onClick={hacerY(() => setDialogo({ tipo: 'curvas', cid: c.id }))}>{Ic.curvas(14)} Curvas de las claves… <kbd>{atajo('curvas')}</kbd></button>
          <button data-prueba="t-escenas" disabled={!v || !!ocupado} onClick={hacerY(() => escenasClip(c.id))}>{Ic.escenas(14)} Separar escenas</button>
          {hay('caras') && <button data-prueba="t-seguir" disabled={!v || !!ocupado} onClick={hacerY(() => seguir(c.id))}>{Ic.persona(14)} Seguir a la persona</button>}
          <hr />
          <button data-prueba="t-compuesto" onClick={hacerY(() => compuesto(ref.current.sel.includes(c.id) ? ref.current.sel : [c.id]))}>{Ic.compuesto(14)} Crear clip compuesto <kbd>{atajo('compuesto')}</kbd></button>
          {c.compuesto && <button data-prueba="t-entrar" onClick={hacerY(() => entrarEn(hacer, c))}>{Ic.abrir(14)} Entrar a editarlo <kbd>Doble clic</kbd></button>}
          {c.compuesto && <button data-prueba="t-deshacer-compuesto" onClick={hacerY(() => deshacerComp(c.id))}>{Ic.restaurar(14)} Deshacer el compuesto <kbd>{atajo('deshacerCompuesto')}</kbd></button>}
        </Menu>
      )}
      {dialogo?.tipo === 'curvas' && <CurvasEditor P={P} cid={dialogo.cid} hacer={hacer} f={f} irA={irA} cerrar={() => setDialogo(null)} />}
      {dialogo?.tipo === 'velocidad' && <CurvasVelocidad P={P} cid={dialogo.cid} hacer={hacer} avisar={avisar} cerrar={() => setDialogo(null)} />}
    </>
  );
}
