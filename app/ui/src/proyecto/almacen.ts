// Lua · el proyecto abierto. Cada cambio es una transacción con etiqueta y autor. Se guarda
// en el diario como el parche que la hace y el que la deshace (parche.ts), junto con el proyecto entero, al poco de
// parar. Por eso el deshacer no tiene límite y sigue al cerrar y abrir, y si Lua se cierra a la fuerza, al abrir se
// aplica lo que el diario tenga por delante del proyecto guardado (se pierde como mucho el último gesto).
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { sesion } from '../srvSesion';
import type { Clip, Proyecto, SecuenciaP } from './modelo';
import { aplicarCopiando, diferencia } from './parche';
import { pilas, recuperar, sinRev, idTx, chocaCon, acotar, type Autor, type Entrada, type Tx } from './diario';
import { notarMano } from './fijados';
export type { Autor, Entrada } from './diario';

export function useProyecto(inicial: Proyecto) {
  const [P, setP] = useState(inicial);
  const ref = useRef(inicial);
  const atras = useRef<Tx[]>([]);
  const alante = useRef<Tx[]>([]);
  // deshacer por autor: en qué orden entró cada paso en la pila y cuándo se deshizo (diario.pilas)
  const sello = useRef(new Map<string, number>());
  const selloDes = useRef(new Map<string, number>());
  const nSello = useRef(0);
  // la última transacción que aún se puede unir con la siguiente, y el estado de antes de su grupo
  const abierta = useRef<{ tx: Tx; base: Proyecto; unir: string; t: number } | null>(null);
  const porEscribir = useRef<Entrada[]>([]);
  const [guardado, setGuardado] = useState<{ t: number; error?: string }>({ t: Date.now() });
  const pendiente = useRef<{ timer: number; etiqueta: string } | null>(null);
  const reintento = useRef(0);
  const [, refrescar] = useState(0);
  const [listo, setListo] = useState(false);

  // Los guardados van de uno en uno. Dos a la vez podían llegar al disco cambiados de orden
  const enCurso = useRef<Promise<void>>(Promise.resolve());
  const escribir = useCallback(async (etiqueta: string) => {
    const diario = porEscribir.current; porEscribir.current = [];
    try {
      // con la sesión: si otra ventana se quedó con el proyecto, el servidor no deja pisarlo (srv_cerrojo.py)
      await api(`/api/proyecto/${ref.current.id}?sesion=${sesion()}`, { proyecto: ref.current, etiqueta, diario }, 'PUT');
      setGuardado({ t: Date.now() });
    } catch (e: any) {
      porEscribir.current = [...diario, ...porEscribir.current];
      setGuardado({ t: Date.now(), error: String(e.message ?? e) });
      // Sin sitio en el disco o sin servidor un momento, se vuelve a intentar sola cada 10 s hasta que guarde. Antes
      // esperaba al siguiente cambio, y si no lo había, lo último se quedaba sin guardar
      if (!reintento.current) reintento.current = window.setTimeout(() => { reintento.current = 0; if (!pendiente.current) void guardarRef.current(etiqueta); }, 10_000);
    }
  }, []);
  const guardar = useCallback((etiqueta: string) => (enCurso.current = enCurso.current.then(() => escribir(etiqueta))), [escribir]);
  const guardarRef = useRef(guardar); guardarRef.current = guardar;

  const programarGuardado = useCallback((etiqueta: string) => {
    if (pendiente.current) clearTimeout(pendiente.current.timer);
    pendiente.current = { etiqueta, timer: window.setTimeout(() => { pendiente.current = null; void guardar(etiqueta); }, 700) };
  }, [guardar]);

  const poner = useCallback((nuevo: Proyecto, etiqueta: string) => {
    ref.current = nuevo; setP(nuevo); programarGuardado(etiqueta);
  }, [programarGuardado]);

  // Al abrir, el diario da el historial y recupera lo que no llegó a guardarse
  useEffect(() => {
    let vivo = true;
    api<{ diario: Entrada[] }>(`/api/proyecto/${inicial.id}/diario`).then(({ diario }) => {
      if (!vivo) return;
      const Q = recuperar(ref.current, diario);
      const p = pilas(diario);
      acotar(p.atras); acotar(p.alante);     // un diario de otro tiempo puede traer más del tope
      atras.current = p.atras; alante.current = p.alante;
      sello.current = p.sello; selloDes.current = p.selloDes; nSello.current = p.n;
      if (Q.rev !== ref.current.rev) poner(Q, 'Recuperado del diario');
      else refrescar((x) => x + 1);
    }).catch(() => { /* proyecto sin diario nuevo: historial vacío */ }).finally(() => vivo && setListo(true));
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inicial.id]);

  /** Abre una transacción. `fn` cambia una copia de la secuencia (y del proyecto). Con `unir`, los cambios seguidos
   *  de la misma clave en menos de 1,5 s son un solo paso de deshacer (escribir un texto, arrastrar un deslizador).
   *  Devuelve el id del paso (para deshacer justo ese), o nada si no cambió nada.
   *  Una sola puerta: los clips nuevos quedan firmados con el autor del paso, venga de la interfaz, de una receta,
   *  del chat o de un agente de fuera, así lo que puso la IA se sabe siempre aunque la operación firme como el usuario */
  const hacer = useCallback((etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string, autor: Autor = 'usuario'): string | undefined => {
    const antes = ref.current;
    const nuevo = copiaPerezosa(antes);
    fn(nuevo.secuencias[0], nuevo);
    fijarCopia(nuevo);
    firmar(antes, nuevo, autor);
    if (autor === 'usuario') notarMano(antes, nuevo);   // ia_chat: lo que el usuario cambia de la IA se apunta y se fija
    nuevo.rev = antes.rev;
    const ad = diferencia(sinRev(antes), sinRev(nuevo));
    if (!ad.length) return;                     // nada cambió: no hay paso de deshacer
    nuevo.rev = antes.rev + 1;
    const a = abierta.current, ahora = Date.now();
    let id: string;
    if (unir && a && a.unir === unir && ahora - a.t < 1500 && atras.current[atras.current.length - 1] === a.tx) {
      // mismo grupo: la transacción va desde el estado de antes del grupo hasta ahora
      const tx: Tx = { ...a.tx, t: ahora, rev1: nuevo.rev, ad: diferencia(sinRev(a.base), sinRev(nuevo)), at: diferencia(sinRev(nuevo), sinRev(a.base)) };
      atras.current[atras.current.length - 1] = tx;
      abierta.current = { ...a, tx, t: ahora };
      porEscribir.current = [...porEscribir.current.filter((e) => !(e.k === 'tx' && e.id === tx.id)), tx];
      id = tx.id;
    } else {
      const tx: Tx = { k: 'tx', id: idTx(), etiqueta, autor, t: ahora, rev0: antes.rev, rev1: nuevo.rev, ad, at: diferencia(sinRev(nuevo), sinRev(antes)) };
      atras.current.push(tx); acotar(atras.current);
      sello.current.set(tx.id, ++nSello.current);
      abierta.current = unir ? { tx, base: antes, unir, t: ahora } : null;
      porEscribir.current.push(tx);
      id = tx.id;
      // un paso nuevo solo vacía lo que su mismo autor podía rehacer: lo de la IA no te quita tu rehacer
      alante.current = alante.current.filter((x) => x.autor !== autor);
    }
    poner(nuevo, `${autor === 'ia' ? 'IA' : 'Usuario'}. ${etiqueta}`);
    return id;
  }, [poner]);

  /** Un arreglo que no es una decisión de nadie (una ruta que el servidor ha encontrado en otra carpeta). Cambia el
   *  proyecto y lo guarda, pero no abre un paso de deshacer ni toca el historial: el primer Ctrl+Z sigue deshaciendo lo
   *  último que hizo la persona. No sube `rev`, así el diario sigue encadenado */
  const ajustar = useCallback((etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void) => {
    const antes = ref.current;
    const nuevo = copiaPerezosa(antes);
    fn(nuevo.secuencias[0], nuevo);
    fijarCopia(nuevo);
    nuevo.rev = antes.rev;
    if (!diferencia(sinRev(antes), sinRev(nuevo)).length) return;
    poner(nuevo, etiqueta);
  }, [poner]);

  /** Deshace. Sin nada, el último paso de quien sea (el historial). Con un autor, el último suyo: Ctrl+Z deshace lo de
   *  El usuario y el agente lo suyo, aunque el otro haya hecho algo después. Con { id }, ese paso (el aviso de la IA).
   *  Un paso que no es el último solo se deshace si lo de después no tocó lo mismo; si no, se dice quién y qué */
  const deshacer = useCallback((quien?: Autor | { id: string }): { ok: boolean; motivo?: string } => {
    const L = atras.current;
    let i = L.length - 1;
    if (typeof quien === 'string') while (i >= 0 && L[i].autor !== quien) i--;
    else if (quien) while (i >= 0 && L[i].id !== quien.id) i--;
    if (i < 0) return { ok: false, motivo: quien === 'ia' ? 'La IA no tiene nada que deshacer' : typeof quien === 'object' ? 'Ese paso ya no está en el historial' : 'No hay nada que deshacer' };
    const tx = L[i];
    const choca = chocaCon(tx, L.slice(i + 1));
    if (choca) return { ok: false, motivo: `No se puede deshacer «${tx.etiqueta}»: después ${choca.autor === 'ia' ? 'la IA' : 'tú'} ${choca.autor === tx.autor ? 'volvió a cambiar' : 'cambiaste'} lo mismo (${choca.etiqueta}). Deshaz antes eso` };
    abierta.current = null;
    L.splice(i, 1);
    alante.current.push(tx);
    selloDes.current.set(tx.id, ++nSello.current);
    const rev0 = ref.current.rev, Q = { ...aplicarCopiando(ref.current, tx.at), rev: rev0 + 1 };
    porEscribir.current.push({ k: 'des', id: tx.id, t: Date.now(), rev0, rev1: Q.rev });
    poner(Q, `Deshacer. ${tx.etiqueta}`);
    return { ok: true };
  }, [poner]);

  /** Rehace. Sin nada, lo último deshecho; con un autor, lo último suyo. Si después se cambió lo mismo, no */
  const rehacer = useCallback((quien?: Autor): { ok: boolean; motivo?: string } => {
    const L = alante.current;
    let i = L.length - 1;
    if (quien) while (i >= 0 && L[i].autor !== quien) i--;
    if (i < 0) return { ok: false, motivo: 'No hay nada que rehacer' };
    const tx = L[i], desde = selloDes.current.get(tx.id) ?? 0;
    const choca = chocaCon(tx, atras.current.filter((x) => (sello.current.get(x.id) ?? 0) > desde));
    if (choca) return { ok: false, motivo: `No se puede rehacer «${tx.etiqueta}»: después se cambió lo mismo (${choca.etiqueta})` };
    abierta.current = null;
    L.splice(i, 1);
    atras.current.push(tx);
    sello.current.set(tx.id, ++nSello.current);
    const rev0 = ref.current.rev, Q = { ...aplicarCopiando(ref.current, tx.ad), rev: rev0 + 1 };
    porEscribir.current.push({ k: 're', id: tx.id, t: Date.now(), rev0, rev1: Q.rev });
    poner(Q, `Rehacer. ${tx.etiqueta}`);
    return { ok: true };
  }, [poner]);

  /** Mueve el historial n pasos (negativo deshace, positivo rehace), para el panel de historial */
  const irAPaso = useCallback((n: number) => {
    for (let i = 0; i < Math.abs(n); i++) { if (n < 0) deshacer(); else rehacer(); }
  }, [deshacer, rehacer]);

  // Al cerrar o salir, lo pendiente se guarda ya
  const cerrar = useCallback(async () => {
    if (pendiente.current) { clearTimeout(pendiente.current.timer); const e = pendiente.current.etiqueta; pendiente.current = null; await guardar(e); } else await enCurso.current;
  }, [guardar]);
  useEffect(() => { const t = setInterval(() => refrescar((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  // si se cierra la ventana con cambios por guardar, se intenta guardar (el diario cubre el resto)
  useEffect(() => {
    // al cerrarse la ventana no hay tiempo de esperar turno
    const fuera = () => { if (pendiente.current) { clearTimeout(pendiente.current.timer); const e = pendiente.current.etiqueta; pendiente.current = null; void escribir(e); } };
    window.addEventListener('beforeunload', fuera);
    return () => window.removeEventListener('beforeunload', fuera);
  }, [cerrar]);

  return {
    P, hacer, ajustar, deshacer, rehacer, irAPaso, cerrar, guardado, listo,
    puedeDeshacer: atras.current.length > 0, puedeRehacer: alante.current.length > 0,
    ultimo: atras.current[atras.current.length - 1]?.etiqueta,
    siguiente: alante.current[alante.current.length - 1]?.etiqueta,
    /** lo último de un autor, para el botón y Ctrl+Z (cada uno deshace lo suyo) */
    // de atrás adelante sin copiar el historial (la cabecera lo pregunta en cada repintado)
    ultimoDe: (a: Autor) => atras.current.findLast((x) => x.autor === a),
    siguienteDe: (a: Autor) => alante.current.findLast((x) => x.autor === a),
    /** Pasos hechos (el último al final) y los que se pueden rehacer, para el panel de historial */
    historial: () => ({ hechos: atras.current.map(({ id, etiqueta, autor, t }) => ({ id, etiqueta, autor, t })),
      deshechos: alante.current.map(({ id, etiqueta, autor, t }) => ({ id, etiqueta, autor, t })).reverse() }),
    ref,
  };
}

/** Firma los clips nuevos de un paso con su autor. Los de siempre llevan `por` de las operaciones (casi siempre
 *  El usuario); aquí manda quién hizo el paso. El motivo (la receta) se conserva */
function firmar(antes: Proyecto, nuevo: Proyecto, autor: Autor) {
  const viejos = new Set<string>();
  for (const s of antes.secuencias) for (const c of s.clips) viejos.add(c.id);
  for (const s of nuevo.secuencias) for (const c of s.clips) {
    if (viejos.has(c.id)) continue;
    if (c.por?.autor !== autor) c.por = { ...(c.por ?? {}), autor } as Clip['por'];
  }
}

/** Copia para una transacción. Las secuencias se copian enteras (es lo que cambian casi todas las
 *  operaciones) y el resto del proyecto (recursos, transcripciones, grupos…) solo si la operación lo lee o lo escribe.
 *  Antes cada paso copiaba el proyecto entero: con 1 h de charla transcrita, 1,5 MB y unos 300 ms por corte, y luego
 *  lo comparaba entero dos veces. Lo que no se toca se queda compartido con el estado de antes, que nadie cambia, y
 *  la comparación lo salta al ver que es el mismo objeto */
const PEREZOSO = Symbol('perezoso');
function copiaPerezosa(P: Proyecto): Proyecto {
  const out: any = {}, pendientes = new Set<string>();
  for (const k of Object.keys(P)) {
    const v = (P as any)[k];
    if (k === 'secuencias') { out[k] = structuredClone(v); continue; }
    if (v === null || typeof v !== 'object') { out[k] = v; continue; }
    pendientes.add(k);
    Object.defineProperty(out, k, {
      configurable: true, enumerable: true,
      get() { const c = structuredClone(v); Object.defineProperty(out, k, { value: c, writable: true, configurable: true, enumerable: true }); pendientes.delete(k); return c; },
      set(x) { Object.defineProperty(out, k, { value: x, writable: true, configurable: true, enumerable: true }); pendientes.delete(k); },
    });
  }
  out[PEREZOSO] = { P, pendientes };
  return out;
}
/** Lo que la operación no tocó vuelve a ser el objeto de antes (compartido), como dato normal */
function fijarCopia(Q: Proyecto) {
  const x = (Q as any)[PEREZOSO]; if (!x) return;
  for (const k of x.pendientes) if (Object.getOwnPropertyDescriptor(Q, k)?.get) Object.defineProperty(Q, k, { value: (x.P as any)[k], writable: true, configurable: true, enumerable: true });
  delete (Q as any)[PEREZOSO];
}
