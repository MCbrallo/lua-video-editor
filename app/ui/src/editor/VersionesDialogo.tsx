// Lua · versiones con nombre y copias de seguridad de un proyecto. Desde el historial se
// guarda una versión con su nombre, se ven todas y se vuelve a una. Volver es un paso más del historial: Ctrl+Z
// deshace la vuelta y nada se pierde. «Abrir aparte» crea otro proyecto con ella y este no cambia. Las copias de
// seguridad de cada día (servidor/srv_copias.py) se ven y se recuperan igual.
import { textoError } from '../ui/explicar';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { Proyecto, SecuenciaP } from '../proyecto/modelo';
import { Ic } from './iconos';
import Dialogo from '../ui/Dialogo';
import Desplegable from '../ui/Desplegable';
import { confirmar } from '../ui/Confirmar';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;
interface Version { archivo: string; nombre: string; t: number; clips: number }
interface Copia { dia: string; t: number; clips: number; rev?: number }

/** El proyecto pasa a ser V, con su id y su nombre de ahora. Es una transacción como otra: se deshace con Ctrl+Z */
export function volverA(hacer: Hacer, V: Proyecto, etiqueta: string) {
  hacer(etiqueta, (_, PP) => {
    const { id, nombre, rev } = PP;
    for (const k of Object.keys(PP)) delete (PP as unknown as Record<string, unknown>)[k];
    Object.assign(PP, structuredClone(V), { id, nombre, rev });
  });
}

const fecha = (t: number) => new Date(t).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).replace('.', '');
const dia = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
const clipsTxt = (n: number) => (n === 1 ? '1 clip' : `${n} clips`);

export function VersionesDialogo({ pid, nombreProyecto, hacer, guardar, cerrar, avisar, inicial = 'versiones' }: {
  pid: string; nombreProyecto: string; hacer: Hacer; guardar: () => Promise<void>; cerrar: () => void; avisar: (t: string) => void;
  inicial?: 'versiones' | 'copias';
}) {
  const [ver, setVer] = useState<'versiones' | 'copias'>(inicial);
  const [versiones, setVersiones] = useState<Version[] | null>(null);
  const [copias, setCopias] = useState<Copia[] | null>(null);
  const [nombre, setNombre] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const leer = () => {
    api<{ versiones: Version[] }>(`/api/proyecto/${pid}/versiones`).then((r) => setVersiones(r.versiones)).catch(() => setVersiones([]));
    api<{ copias: Copia[] }>(`/api/proyecto/${pid}/copias`).then((r) => setCopias(r.copias)).catch(() => setCopias([]));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(leer, [pid]);

  const guardarVersion = async () => {
    setOcupado(true);
    try {
      await guardar();
      const r = await api<{ nombre: string }>(`/api/proyecto/${pid}/version`, { nombre: nombre.trim() });
      avisar(`Versión guardada. ${r.nombre}`); setNombre(''); leer();
    } catch (e: any) { avisar(textoError(e, 'guardar la versión')); }
    finally { setOcupado(false); }
  };
  const volver = async (url: string, etiqueta: string) => {
    try {
      const r = await api<{ proyecto: Proyecto }>(url);
      volverA(hacer, r.proyecto, etiqueta);
      avisar(`${etiqueta}. Ctrl+Z lo deshace`); cerrar();
    } catch (e: any) { avisar(textoError(e, 'volver a esa versión')); }
  };
  const aparte = async (url: string) => {
    try {
      await guardar();
      const r = await api<{ id: string }>(url, {});
      location.href = `/?proyecto=${encodeURIComponent(r.id)}${location.hash}`;
    } catch (e: any) { avisar(textoError(e, 'abrir la versión aparte')); }
  };
  const borrar = async (v: Version) => {
    if (!(await confirmar({ titulo: `¿Borrar la versión «${v.nombre}»?`, texto: 'El proyecto no cambia. Solo se borra esta versión guardada.', aceptar: 'Borrar', peligro: true }))) return;
    try { await api(`/api/proyecto/${pid}/versiones/${encodeURIComponent(v.archivo)}`, undefined, 'DELETE'); leer(); }
    catch (e: any) { avisar(textoError(e, 'borrar la versión')); }
  };

  const lista = ver === 'versiones' ? versiones : copias;
  return (
    <Dialogo titulo="Versiones y copias" onCerrar={cerrar} prueba="dialogo-versiones" ancho={560} foco=".ver-nombre input"
      pie={<button className="btn alto principal" onClick={cerrar}>Hecho</button>}>
      <div className="srv-cab">
        <Desplegable className="campo peq" aria-label="Qué ver" data-prueba="ver-versiones" value={ver} onChange={(e) => setVer(e.target.value as typeof ver)}>
          <option value="versiones">Versiones guardadas{versiones ? ` (${versiones.length})` : ''}</option>
          <option value="copias">Copias de seguridad de cada día{copias ? ` (${copias.length})` : ''}</option>
        </Desplegable>
      </div>
      {ver === 'versiones' && (
        <div className="ver-nombre">
          <label className="campo peq">
            <input ref={campo} value={nombre} maxLength={60} placeholder="Nombre de la versión, por ejemplo «La que vio la asociación»" aria-label="Nombre de la versión"
              data-prueba="nombre-version" onChange={(e) => setNombre(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !ocupado) void guardarVersion(); }} />
          </label>
          <button className="btn bajo contorno" disabled={ocupado} data-prueba="guardar-version-nombre" onClick={() => void guardarVersion()}>{Ic.marcador(13)} Guardar</button>
        </div>
      )}
      <div className="srv-lista ver-lista">
        {lista === null && <span className="etq">Buscando…</span>}
        {lista?.length === 0 && (
          <span className="etq">{ver === 'versiones' ? 'Aún no hay versiones. Ponle un nombre arriba o pulsa Ctrl+S.' : 'Aún no hay copias de este proyecto. Se hace una cada día mientras Lua está abierto.'}</span>
        )}
        {ver === 'versiones' && versiones?.map((v) => (
          <div key={v.archivo} className="srv-fila" data-prueba="fila-version">
            <span className="srv-ic">{Ic.marcador(15)}</span>
            <span className="srv-txt"><b className="cortar">{v.nombre}</b><span className="etq num">{fecha(v.t * 1000)} · {clipsTxt(v.clips)}</span></span>
            <button className="btn bajo contorno" data-prueba="volver-version" onClick={() => void volver(`/api/proyecto/${pid}/versiones/${encodeURIComponent(v.archivo)}`, `Volver a la versión «${v.nombre}»`)}
              data-tip="El proyecto vuelve a estar así. Se puede deshacer">{Ic.restaurar(13)} Volver a esta</button>
            <button className="btn peq" aria-label="Abrir aparte" data-tip="Abrir como otro proyecto. Este no cambia"
              onClick={() => void aparte(`/api/proyecto/${pid}/versiones/${encodeURIComponent(v.archivo)}/abrir`)}>{Ic.abrir(14)}</button>
            <button className="btn peq" aria-label="Borrar la versión" data-tip="Borrar la versión" onClick={() => void borrar(v)}>{Ic.papelera(14)}</button>
          </div>
        ))}
        {ver === 'copias' && copias?.map((c) => (
          <div key={c.dia} className="srv-fila" data-prueba="fila-copia">
            <span className="srv-ic">{Ic.reloj(15)}</span>
            <span className="srv-txt"><b className="cortar">{dia(c.dia)}</b><span className="etq num">{clipsTxt(c.clips)}</span></span>
            <button className="btn bajo contorno" onClick={() => void volver(`/api/proyecto/${pid}/copias/${c.dia}`, `Volver a la copia del ${dia(c.dia)}`)}
              data-tip="El proyecto vuelve a estar así. Se puede deshacer">{Ic.restaurar(13)} Volver a esta</button>
            <button className="btn peq" aria-label="Abrir aparte" data-tip="Abrir como otro proyecto. Este no cambia"
              onClick={() => void aparte(`/api/proyecto/${pid}/copias/${c.dia}/abrir`)}>{Ic.abrir(14)}</button>
          </div>
        ))}
      </div>
      <p className="etq">{ver === 'versiones'
        ? `Las versiones de «${nombreProyecto}» viven en su carpeta. Volver a una es un paso más del historial.`
        : 'Lua copia tus proyectos una vez al día y guarda las últimas siete. Se cambia en Preferencias.'}</p>
    </Dialogo>
  );
}
