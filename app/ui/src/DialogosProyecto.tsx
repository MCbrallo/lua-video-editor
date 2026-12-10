// Lua · lo del inicio que es del servidor: empezar desde una plantilla, guardar un
// proyecto como plantilla y recoger un proyecto con todos sus medios en otra carpeta.
import { textoError } from './ui/explicar';
import { useEffect, useRef, useState } from 'react';
import { api, puente } from './api';
import { Ic } from './editor/iconos';
import Dialogo from './ui/Dialogo';
import Menu from './ui/Menu';
import Desplegable from './ui/Desplegable';
import { confirmar } from './ui/Confirmar';
import type { Aviso, ResumenProyecto } from './Inicio';

interface Plantilla { id: string; nombre: string; ancho?: number; alto?: number; fps?: number; pistas: number; clips: number }
const mcd = (a: number, b: number): number => (b ? mcd(b, a % b) : a);
const proporcion = (w?: number, h?: number) => (w && h ? `${w / mcd(w, h)}:${h / mcd(w, h)}` : '');
const cadencia = (f?: number) => (f ? `${String(Math.round(f * 100) / 100).replace('.', ',')} f/s` : '');

/** Botón «Plantillas» de la cabecera de Proyectos: un menú con las plantillas para empezar desde una */
export function BotonPlantillas({ desde, avisar }: { desde: (id: string) => void; avisar: (a: Aviso) => void }) {
  const [lista, setLista] = useState<Plantilla[] | null>(null);
  const [abierto, setAbierto] = useState(false);
  const boton = useRef<HTMLButtonElement>(null);
  const leer = () => api<{ plantillas: Plantilla[] }>('/api/plantillas').then((r) => setLista(r.plantillas)).catch(() => setLista([]));
  useEffect(() => { void leer(); }, []);
  useEffect(() => { if (abierto) void leer(); }, [abierto]);   // eslint-disable-line react-hooks/exhaustive-deps
  const borrar = async (p: Plantilla) => {
    if (!(await confirmar({ titulo: `¿Borrar la plantilla «${p.nombre}»?`, texto: 'Los proyectos que empezaste con ella no cambian.', aceptar: 'Borrar', peligro: true }))) return;
    try { await api(`/api/plantillas/${encodeURIComponent(p.id)}`, undefined, 'DELETE'); await leer(); }
    catch (e: any) { avisar({ texto: textoError(e, `borrar la plantilla «${p.nombre}»`), error: true }); }
  };
  if (!lista?.length) return null;
  return (
    <>
      <button ref={boton} className="btn bajo" aria-haspopup="menu" aria-expanded={abierto} data-prueba="plantillas"
        data-tip="Empezar un proyecto desde una plantilla"
        onClick={() => setAbierto(!abierto)}>{Ic.nuevo(14)} Desde plantilla {Ic.chevronAbajo(12)}</button>
      {abierto && (
        <Menu ancla={boton.current} onCerrar={() => setAbierto(false)} alinear="fin" minAncho={300} prueba="menu-plantillas" cerrarAlPulsar={false}>
          <div className="titulo-m">Empezar desde una plantilla</div>
          {lista.map((p) => (
            <div key={p.id} className="srv-menu-fila">
              <button className="srv-menu-elegir" data-prueba={`plantilla-${p.id}`} onClick={() => { setAbierto(false); desde(p.id); }}>
                {Ic.proyecto(14)}<span className="cortar">{p.nombre}</span>
                <kbd>{[proporcion(p.ancho, p.alto), cadencia(p.fps), p.clips ? `${p.clips} clips` : ''].filter(Boolean).join(' · ')}</kbd>
              </button>
              <button className="btn mini" aria-label={`Borrar la plantilla ${p.nombre}`} data-tip="Borrar la plantilla" onClick={() => void borrar(p)}>{Ic.papelera(12)}</button>
            </div>
          ))}
        </Menu>
      )}
    </>
  );
}

/** Guardar un proyecto como plantilla: nombre y qué se lleva */
export function GuardarPlantilla({ p, cerrar, avisar }: { p: ResumenProyecto; cerrar: () => void; avisar: (a: Aviso) => void }) {
  const [nombre, setNombre] = useState(p.nombre);
  const [que, setQue] = useState<'formato' | 'musica'>('musica');
  const [ocupado, setOcupado] = useState(false);
  const guardar = async () => {
    if (!nombre.trim()) return;
    setOcupado(true);
    try {
      const r = await api<Plantilla>('/api/plantillas', { pid: p.id, nombre: nombre.trim(), que });
      avisar({ texto: `Plantilla «${r.nombre}» guardada. Está en «Desde plantilla», junto a Proyectos` }); cerrar();
    } catch (e: any) { avisar({ texto: textoError(e, 'guardar la plantilla'), error: true }); setOcupado(false); }
  };
  return (
    <Dialogo titulo="Guardar como plantilla" onCerrar={cerrar} ancho="estrecho" prueba="dialogo-plantilla"
      pie={<><button className="btn alto" onClick={cerrar}>Cancelar</button><button className="btn alto principal" disabled={ocupado || !nombre.trim()} data-prueba="guardar-plantilla" onClick={() => void guardar()}>Guardar</button></>}>
      <div className="srv-form">
        <span className="etq">Nombre</span>
        <label className="campo"><input value={nombre} maxLength={60} aria-label="Nombre de la plantilla" onChange={(e) => setNombre(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void guardar(); }} /></label>
        <span className="etq">Se lleva</span>
        <Desplegable className="campo" aria-label="Qué se lleva la plantilla" data-prueba="que-plantilla" value={que} onChange={(e) => setQue(e.target.value as typeof que)}>
          <option value="musica">Formato, pistas, estilos, música y rótulos</option>
          <option value="formato">Solo formato, pistas y estilos</option>
        </Desplegable>
      </div>
      <p className="etq">El formato, la cadencia, las pistas y los estilos de los subtítulos van siempre. Los vídeos, la voz y la transcripción no.</p>
    </Dialogo>
  );
}

/** Recoger archivos: copia el proyecto y todos sus medios a una carpeta y reapunta las rutas de la copia */
export function Recoger({ p, cerrar, avisar }: { p: ResumenProyecto; cerrar: () => void; avisar: (a: Aviso) => void }) {
  const b = puente();
  const [destino, setDestino] = useState('');
  const [T, setT] = useState<{ avance: number; texto: string; hecho: boolean; error: string | null; carpeta?: string; faltan: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const empezar = async () => {
    setError(null);
    try {
      const r = await api<{ trabajo: string }>(`/api/proyecto/${p.id}/recoger`, { destino });
      const mira = async () => {
        const x = await api<NonNullable<typeof T>>(`/api/recoger/${r.trabajo}`);
        setT(x);
        if (!x.hecho) window.setTimeout(mira, 400);
        else if (!x.error) avisar({ texto: x.texto });
      };
      void mira();
    } catch (e: any) { setError(textoError(e, 'recoger el proyecto')); }
  };
  const elegir = async () => { if (!b) return; const r: string = await b.elegir_carpeta(destino); if (r) setDestino(r); };
  const enMarcha = !!T && !T.hecho;
  return (
    <Dialogo titulo="Recoger archivos" onCerrar={enMarcha ? undefined : cerrar} ancho={520} prueba="dialogo-recoger"
      pie={T?.hecho
        ? <>{T.carpeta && b && <button className="btn alto contorno izq" onClick={() => b.mostrar_en_carpeta(T.carpeta!)}>{Ic.carpeta(14)} Mostrar</button>}<button className="btn alto principal" onClick={cerrar}>Hecho</button></>
        : <><button className="btn alto" disabled={enMarcha} onClick={cerrar}>Cancelar</button><button className="btn alto principal" data-prueba="recoger-empezar" disabled={!destino || enMarcha} onClick={() => void empezar()}>Recoger</button></>}>
      <p className="srv-nota">Copia «{p.nombre}» y todos sus vídeos, audios e imágenes a una carpeta, para archivarlo o pasárselo a otra persona. La copia apunta a sus medios copiados. Tu proyecto no cambia.</p>
      <div className="srv-form">
        <span className="etq">Carpeta</span>
        <span className="srv-ruta">
          <label className="campo"><input value={destino} placeholder="Elige dónde" aria-label="Carpeta de destino" data-prueba="recoger-destino"
            onChange={(e) => setDestino(e.target.value)} disabled={enMarcha} /></label>
          {b && <button className="btn bajo contorno" disabled={enMarcha} onClick={() => void elegir()}>{Ic.carpeta(13)} Elegir…</button>}
        </span>
      </div>
      {T && (
        <div className="srv-progreso" data-prueba="recoger-progreso">
          <div className="barra-p"><div style={{ width: `${Math.round((T.hecho && !T.error ? 1 : T.avance) * 100)}%` }} /></div>
          <span className="etq cortar">{T.error ?? T.texto}</span>
          {T.hecho && T.faltan.length > 0 && <span className="etq">No estaban y no se copiaron: {T.faltan.join(', ')}.</span>}
          {T.hecho && !T.error && <span className="etq">Para abrirlo en otro equipo, copia la carpeta en sus Proyectos de Lua.</span>}
        </div>
      )}
      {error && <div className="aviso-mal">{error}</div>}
    </Dialogo>
  );
}
