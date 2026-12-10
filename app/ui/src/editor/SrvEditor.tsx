// Lua · lo que el servidor aporta dentro del editor. Tres cosas que viven fuera de los
// paneles y por eso van juntas en un gancho: el cerrojo del proyecto (no abrirlo dos veces), el avance de lo que se
// prepara detrás al importar y los medios perdidos (0.12). Al abrir y cada vez que cambian los
// medios del proyecto se le pregunta al servidor por cada uno. Lo que encuentra por su huella se reubica solo. Lo que
// falta se marca en la línea de tiempo y en el visor con su nombre, y un diálogo deja elegir dónde está ahora.
import { useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { api, puente } from '../api';
import type { Proyecto, SecuenciaP } from '../proyecto/modelo';
import type { Importando } from './Editor';
import { Ic } from './iconos';
import { partible } from '../ui/formatoTiempo';
import { textoError } from '../ui/explicar';
import Dialogo from '../ui/Dialogo';
import { useCerrojo } from '../srvSesion';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => void;
interface EstadoMedio { estado: 'ok' | 'preparando' | 'reubicado' | 'falta'; nombre?: string; ruta?: string; preparando?: boolean; sin_cache?: boolean }
interface EstadoCola { avance: number; fase: string; error: string | null; hecho: boolean }

/** El medio de un clip: «rid@1.5» es el audio a otra velocidad y «rid~estudio» la voz de la mejora de voz */
const ridDe = (r: string) => r.split('@')[0].split('~')[0];
const carpetaDe = (ruta: string) => ruta.replace(/[\\/][^\\/]*$/, '');

export function useServidorEditor(o: {
  P: Proyecto; hacer: Hacer; ajustar: (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void) => void; importando: Importando[]; setImportando: Dispatch<SetStateAction<Importando[]>>;
  avisar: (t: string) => void; refrescar: () => void; f: number; guardar: () => Promise<void>;
}): { capa: ReactNode; ui: ReactNode } {
  const { P, ajustar, setImportando, avisar } = o;
  const Pref = useRef(P); Pref.current = P;
  const cerrojo = useCerrojo(P.id);

  // ---------------------------------------------------------------- lo que se prepara detrás
  const enCola = o.importando.filter((i) => i.rid && !i.error).map((i) => i.rid!).join(',');
  useEffect(() => {
    if (!enCola) return;
    let vivo = true;
    const mira = async () => {
      try {
        const r = await api<{ medios: Record<string, EstadoCola> }>(`/api/importar/estado?ids=${enCola}`);
        if (!vivo) return;
        setImportando((x) => x.flatMap((i) => {
          const e = i.rid ? r.medios[i.rid] : undefined;
          if (!e) return [i];
          if (e.hecho) return [];
          return [{ ...i, avance: e.avance, fase: e.fase, error: e.error ?? undefined }];
        }));
      } catch { /* el servidor contesta en la siguiente vuelta */ }
    };
    void mira();
    const t = window.setInterval(mira, 700);
    return () => { vivo = false; clearInterval(t); };
  }, [enCola, setImportando]);

  // ---------------------------------------------------------------- medios perdidos
  const [medios, setMedios] = useState<Record<string, EstadoMedio>>({});
  const [dialogo, setDialogo] = useState(false);
  const clave = useMemo(() => Object.entries(P.recursos).map(([k, r]) => `${k}=${r.ruta}`).sort().join('|'), [P.recursos]);
  const mirado = useRef('');
  useEffect(() => {
    if (!clave || clave === mirado.current) return;
    const t = window.setTimeout(async () => {
      mirado.current = clave;
      try {
        const r = await api<{ medios: Record<string, EstadoMedio> }>(`/api/proyecto/${Pref.current.id}/medios`, { recursos: Pref.current.recursos });
        const mov = Object.entries(r.medios).filter(([rid, e]) => e.estado === 'reubicado' && e.ruta && Pref.current.recursos[rid]?.ruta !== e.ruta);
        if (mov.length) {
          ajustar(mov.length === 1 ? `Reubicar ${mov[0][1].nombre}` : `Reubicar ${mov.length} medios`, (_, PP) => {
            for (const [rid, e] of mov) if (PP.recursos[rid]) PP.recursos[rid].ruta = e.ruta!;
          });
          avisar(mov.length === 1 ? `${mov[0][1].nombre} estaba en otra carpeta. Ya está reubicado` : `${mov.length} medios estaban en otra carpeta. Ya están reubicados`);
        }
        // lo que hay que preparar otra vez (la caché se borró) se ve como lo recién importado, con su avance
        const prep = Object.entries(r.medios).filter(([, e]) => e.preparando);
        if (prep.length) setImportando((x) => [...x, ...prep.filter(([rid]) => !x.some((i) => i.rid === rid))
          .map(([rid, e]) => ({ ruta: Pref.current.recursos[rid]?.ruta ?? rid, nombre: e.nombre ?? rid, rid, avance: 0 }))]);
        setMedios(r.medios);
        // lo pedido antes de saber que faltaba (o mientras se preparaba) se vuelve a pedir: ahora llega el gris o el original
        if (Object.values(r.medios).some((e) => e.estado !== 'ok')) o.refrescar();
      } catch { mirado.current = ''; }
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);

  const faltan = Object.entries(medios).filter(([rid, e]) => e.estado === 'falta' && P.recursos[rid]);
  const falta = new Set(faltan.map(([rid]) => rid));
  const s = P.secuencias[0];
  const clipsSin = s.clips.filter((c) => c.recurso && falta.has(ridDe(c.recurso)));

  // reubicar a mano: el archivo elegido tiene que ser el mismo (la huella); los de su misma carpeta van con él
  const reubicar = async (rid: string, ruta: string) => {
    if (!ruta) return;
    const perdidos = Object.fromEntries(faltan.map(([k]) => [k, Pref.current.recursos[k]]));
    try {
      const r = await api<{ reubicados: Record<string, string>; recargar: boolean }>(`/api/proyecto/${P.id}/reubicar`, { rid, ruta, perdidos });
      const n = Object.keys(r.reubicados).length;
      ajustar(n === 1 ? `Reubicar ${P.recursos[rid]?.nombre}` : `Reubicar ${n} medios`, (_, PP) => {
        for (const [k, v] of Object.entries(r.reubicados)) if (PP.recursos[k]) PP.recursos[k].ruta = v;
      });
      mirado.current = '';
      setMedios((m) => { const x = { ...m }; for (const k of Object.keys(r.reubicados)) x[k] = { ...x[k], estado: 'ok' }; return x; });
      avisar(n === 1 ? 'Medio reubicado' : `${n} medios reubicados de una vez`);
      if (r.recargar) {
        // se veían en gris: el visor los tiene abiertos así. Se guarda y se vuelve a abrir el proyecto
        await o.guardar();
        location.href = `/?proyecto=${encodeURIComponent(P.id)}${location.hash}`;
      }
    } catch (e: any) { avisar(textoError(e, 'reubicar el medio')); }
  };

  // ---------------------------------------------------------------- lo que se pinta
  const marcas = clipsSin.length || faltan.length ? (
    <style>{`
${clipsSin.map((c) => `.clip[data-clip="${CSS.escape(c.id)}"]::after`).join(',\n')}${clipsSin.length ? ` {
  content: 'Falta el medio'; position: absolute; inset: 0; z-index: 3; pointer-events: none; border-radius: inherit;
  display: flex; align-items: center; justify-content: flex-end; padding: 0 8px; font-size: 11px; font-weight: 600; color: var(--coral-t); white-space: nowrap; overflow: hidden;
  text-shadow: 0 0 3px var(--papel), 0 0 3px var(--papel), 0 0 2px var(--papel);
  background: repeating-linear-gradient(135deg, color-mix(in srgb, var(--papel) 62%, transparent) 0 6px, color-mix(in srgb, var(--papel) 25%, transparent) 6px 12px);
  box-shadow: inset 0 0 0 1.5px var(--coral-t); }` : ''}
${faltan.map(([rid]) => `[data-prueba="medio-${CSS.escape(rid)}"] .mini::after`).join(',\n')}${faltan.length ? ` {
  content: 'Falta'; position: absolute; inset: 0; z-index: 2; pointer-events: none; border-radius: inherit; display: flex; align-items: flex-start;
  padding: 4px 6px; font-size: 11px; font-weight: 600; color: var(--coral-t); text-shadow: 0 0 3px var(--papel), 0 0 3px var(--papel);
  background: repeating-linear-gradient(135deg, color-mix(in srgb, var(--papel) 62%, transparent) 0 6px, color-mix(in srgb, var(--papel) 25%, transparent) 6px 12px);
  box-shadow: inset 0 0 0 1.5px var(--coral-t); }` : ''}
`}</style>
  ) : null;

  const enCabezal = clipsSin.find((c) => !c.desactivado && o.f >= c.en && o.f < c.en + c.dur
    && ['video', 'imagen'].includes(s.pistas.find((p) => p.id === c.pista)?.tipo ?? ''));
  const eCab = enCabezal ? medios[ridDe(enCabezal.recurso!)] : undefined;
  const capa = !enCabezal && faltan.length && !dialogo ? (
    <div className="srv-falta-capa" role="status" data-prueba="aviso-perdidos">
      <span className="srv-ic">{Ic.advertencia(15)}</span>
      <span className="srv-txt">
        <b className="srv-nombre">{faltan.length === 1 ? partible(`Falta ${faltan[0][1].nombre}`) : `Faltan ${faltan.length} medios`}</b>
        <span>No están donde estaban. Exportar espera a que aparezcan.</span>
      </span>
      <button className="btn bajo contorno" data-prueba="ver-perdidos" onClick={() => setDialogo(true)}>{Ic.buscar(13)} Buscar</button>
    </div>
  ) : enCabezal && eCab && !dialogo ? (
    <div className="srv-falta-capa" role="status" data-prueba="falta-capa">
      <span className="srv-ic">{Ic.advertencia(15)}</span>
      <span className="srv-txt">
        <b className="srv-nombre">Falta {partible(P.recursos[ridDe(enCabezal.recurso!)]?.nombre ?? '')}</b>
        <span>{eCab.sin_cache ? 'En su sitio se ve un gris.' : 'Se ve con la vista ligera, pero sin el original no se puede exportar.'}</span>
      </span>
      <button className="btn bajo contorno" data-prueba="ver-perdidos" onClick={() => setDialogo(true)}>{Ic.buscar(13)} Buscar</button>
    </div>
  ) : null;

  const ui = (
    <>
      {marcas}
      {cerrojo && <div className="srv-aviso mal" role="alert" data-prueba="aviso-cerrojo">{Ic.candado(14)}<span>{cerrojo}</span></div>}
      {dialogo && <Perdidos faltan={faltan} cerrar={() => setDialogo(false)} reubicar={reubicar} />}
    </>
  );
  return { capa, ui };
}

function Perdidos({ faltan, cerrar, reubicar }: { faltan: [string, EstadoMedio][]; cerrar: () => void; reubicar: (rid: string, ruta: string) => Promise<void> }) {
  const b = puente();
  const [escrita, setEscrita] = useState<Record<string, string>>({});
  useEffect(() => { if (!faltan.length) cerrar(); }, [faltan.length, cerrar]);
  return (
    <Dialogo titulo="Medios que faltan" onCerrar={cerrar} prueba="dialogo-perdidos" ancho={560}
      pie={<button className="btn alto principal" onClick={cerrar}>Hecho</button>}>
      <p className="srv-nota">Los he buscado por su contenido en la biblioteca y cerca de donde estaban, y no aparecen. Dime dónde está uno y los demás de su misma carpeta se reubican con él.</p>
      <div className="srv-lista">
        {faltan.map(([rid, e]) => (
          <div key={rid} className="srv-fila" data-prueba={`perdido-${rid}`}>
            <span className="srv-ic">{Ic.medios(15)}</span>
            <span className="srv-txt">
              <b className="cortar">{e.nombre}</b>
              <span className="etq cortar" data-tip={e.ruta}>Estaba en {e.ruta ? carpetaDe(e.ruta) : 'otra carpeta'}</span>
            </span>
            {b ? (
              <button className="btn bajo contorno" data-prueba="buscar-perdido"
                onClick={async () => { const r: string = await b.elegir_uno(e.ruta ? carpetaDe(e.ruta) : ''); if (r) await reubicar(rid, r); }}>{Ic.carpeta(13)} Buscar…</button>
            ) : (
              <span className="srv-ruta">
                <input className="campo peq" placeholder="Ruta nueva" aria-label={`Ruta nueva de ${e.nombre}`} value={escrita[rid] ?? ''}
                  onChange={(x) => setEscrita((w) => ({ ...w, [rid]: x.target.value }))} />
                <button className="btn bajo contorno" disabled={!escrita[rid]} onClick={() => void reubicar(rid, escrita[rid])}>Usar</button>
              </span>
            )}
          </div>
        ))}
      </div>
      <p className="etq">Hasta que aparezcan, exportar espera. Nada de tu montaje se pierde.</p>
    </Dialogo>
  );
}
