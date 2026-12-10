// Lua · biblioteca e inspector plegables (plegar paneles). En 1280x650 el visor gana casi el doble
// con los dos lados plegados. Un botón para cada lado en la cabecera y Alt+1 y Alt+2. Se recuerda en este equipo.
import { useCallback, useState } from 'react';
import { Ic } from './iconos';
import { atajo } from './atajos';

type Lado = 'biblio' | 'insp';
const CLAVE = 'montaxe.paneles';

function leer(): Record<Lado, boolean> {
  try { const x = JSON.parse(localStorage.getItem(CLAVE) ?? '{}'); return { biblio: !!x.biblio, insp: !!x.insp }; } catch { return { biblio: false, insp: false }; }
}

export function usePaneles() {
  const [plegado, setPlegado] = useState(leer);
  const alternar = useCallback((l: Lado) => setPlegado((p) => {
    const n = { ...p, [l]: !p[l] };
    try { localStorage.setItem(CLAVE, JSON.stringify(n)); } catch { /* sin almacenamiento */ }
    return n;
  }), []);
  const clase = `${plegado.biblio ? 'sin-biblio' : ''} ${plegado.insp ? 'sin-insp' : ''}`.trim();
  return { plegado, alternar, clase };
}

export function BotonesPaneles({ plegado, alternar, guion, alternarGuion }: { plegado: Record<Lado, boolean>; alternar: (l: Lado) => void; guion?: boolean; alternarGuion?: () => void }) {
  return (
    <span className="paneles-b">
      {/* modo guion: el texto de lo que se dice en la columna izquierda, para montar una charla leyendo */}
      {alternarGuion && <button className={`btn bajo ${guion ? 'activo' : ''}`} aria-pressed={!!guion} data-prueba="modo-guion"
        data-tip={guion ? 'Volver a la biblioteca' : 'Modo guion. La transcripción en lugar de la biblioteca'} data-atajo={atajo('guion')} onClick={alternarGuion}>{Ic.texto(15)} Guion</button>}
      <button className={`btn peq ${plegado.biblio ? '' : 'activo'}`} aria-pressed={!plegado.biblio} data-prueba="plegar-biblio"
        aria-label={plegado.biblio ? 'Abrir la biblioteca' : 'Plegar la biblioteca'} data-tip={plegado.biblio ? 'Abrir la biblioteca' : 'Plegar la biblioteca'}
        data-atajo={atajo('plegarBiblio')} onClick={() => alternar('biblio')}>{Ic.panelIzq(16)}</button>
      <button className={`btn peq ${plegado.insp ? '' : 'activo'}`} aria-pressed={!plegado.insp} data-prueba="plegar-inspector"
        aria-label={plegado.insp ? 'Abrir el inspector' : 'Plegar el inspector'} data-tip={plegado.insp ? 'Abrir el inspector' : 'Plegar el inspector'}
        data-atajo={atajo('plegarInspector')} onClick={() => alternar('insp')}>{Ic.panelDer(16)}</button>
    </span>
  );
}
