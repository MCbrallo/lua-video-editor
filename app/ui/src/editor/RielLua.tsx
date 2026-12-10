// Lua · la columna plegada (plegado). En lugar de desaparecer, la biblioteca o el inspector plegados dejan un riel
// estrecho con su nombre en vertical y sus secciones a la vista. Pulsar una sección abre la columna en ella
import { Ic } from './iconos';
import { TABS } from './Biblioteca';
import { atajo } from './atajos';

const pedir = (cual: 'lua-biblio' | 'lua-insp', id: string) => window.dispatchEvent(new CustomEvent(cual, { detail: id }));

export function RielBiblio({ abrir }: { abrir: () => void }) {
  return (
    <aside className="lua-riel izq" aria-label="Biblioteca plegada" data-prueba="riel-biblio">
      <button className="riel-abrir" aria-label="Abrir la biblioteca" data-tip="Abrir la biblioteca" data-atajo={atajo('plegarBiblio')} onClick={abrir}>{Ic.panelIzq(16)}</button>
      <span className="riel-nombre">Biblioteca</span>
      {TABS.map(([id, n, ic], i) => (
        <button key={id} className={`riel-ic${i === 4 ? ' corte' : ''}`} aria-label={n} data-tip={n} data-tip-lado="derecha"
          onClick={() => { abrir(); pedir('lua-biblio', id); }}>{ic(17)}</button>
      ))}
    </aside>
  );
}

export function RielInsp({ abrir }: { abrir: () => void }) {
  const P: [string, string, (t?: number) => JSX.Element][] = [['insp', 'Inspector', Ic.inspector], ['trans', 'Transcripción', Ic.transcripcion], ['ia', 'IA', Ic.ia]];
  return (
    <aside className="lua-riel der" aria-label="Inspector plegado" data-prueba="riel-inspector">
      <button className="riel-abrir" aria-label="Abrir el inspector" data-tip="Abrir el inspector" data-atajo={atajo('plegarInspector')} onClick={abrir}>{Ic.panelDer(16)}</button>
      <span className="riel-nombre">Inspector</span>
      {P.map(([id, n, ic]) => (
        <button key={id} className="riel-ic" aria-label={n} data-tip={n} data-tip-lado="izquierda" onClick={() => { abrir(); pedir('lua-insp', id); }}>{ic(17)}</button>
      ))}
    </aside>
  );
}
