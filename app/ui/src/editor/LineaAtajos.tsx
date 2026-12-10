// Lua · diálogo de atajos de teclado (Atajos). Se pinta desde ATAJOS (editor/atajos.ts) con el perfil
// activo, agrupado por GRUPOS y en tres columnas para que quepa sin desplazarse en la pantalla de 1280x650.
import Dialogo from '../ui/Dialogo';
import { ATAJOS, GRUPOS, perfil, teclas, type Grupo } from './atajos';

/** "Ctrl+Mayús+Z" → ["Ctrl", "Mayús", "Z"], y "Ctrl++" → ["Ctrl", "+"] */
export function partes(t: string): string[] {
  if (t === '+') return ['+'];
  if (t.endsWith('++')) return [...t.slice(0, -2).split('+'), '+'];
  return t.split('+');
}

// Cuatro columnas que se llenan en orden. Un grupo largo (Edición) sigue en la columna de al lado con su título
// repetido, así el diálogo cabe sin desplazarse en 1280x650 aunque crezca la lista de atajos
const ORDEN: Grupo[] = ['Reproducción', 'Archivo', 'Paneles', 'Edición', 'Línea de tiempo', 'Marcas'];
const NCOL = 4;

export function DialogoAtajos({ cerrar }: { cerrar: () => void }) {
  const p = perfil();
  const grupos = [...ORDEN, ...GRUPOS.filter((g) => !ORDEN.includes(g))]
    .map((g) => ({ g, filas: ATAJOS.filter((a) => a.grupo === g && teclas(a, p).length) })).filter((x) => x.filas.length);
  // un título pesa como dos filas; cada columna lleva más o menos lo mismo
  const total = grupos.reduce((t, x) => t + x.filas.length + 2, 0), cabe = Math.ceil(total / NCOL) + 1;
  const columnas: { g: Grupo; filas: typeof ATAJOS; sigue: boolean }[][] = [[]];
  let usado = 0;
  for (const { g, filas } of grupos) {
    let resto = filas, sigue = false;
    // un grupo corto no se parte: si no cabe entero, empieza en la columna siguiente
    if (filas.length <= 6 && usado && usado + filas.length + 2 > cabe && columnas.length < NCOL) { columnas.push([]); usado = 0; }
    while (resto.length) {
      if (usado + 3 > cabe && columnas.length < NCOL) { columnas.push([]); usado = 0; }
      const n = columnas.length < NCOL ? Math.max(1, Math.min(resto.length, cabe - usado - 2)) : resto.length;
      columnas[columnas.length - 1].push({ g, filas: resto.slice(0, n), sigue });
      usado += n + 2; resto = resto.slice(n); sigue = true;
    }
  }
  const bloque = ({ g, filas, sigue }: { g: Grupo; filas: typeof ATAJOS; sigue: boolean }) => (
    <section key={`${g}${sigue ? '+' : ''}`} className="at-grupo">
      <h3 className="etq mayus">{g}{sigue ? ', sigue' : ''}</h3>
      {filas.map((a) => (
        <div key={a.id} className="at-fila">
          <span className="cortar" data-tip={a.nombre}>{a.nombre}</span>
          <span className="at-teclas">
            {teclas(a, p).slice(0, 2).map((t, i) => (
              <span key={t} className="at-combo">{i > 0 && <span className="o">o</span>}{partes(t).map((k, j) => <kbd key={j}>{k}</kbd>)}</span>
            ))}
          </span>
        </div>
      ))}
    </section>
  );
  return (
    <Dialogo titulo="Atajos de teclado" onCerrar={cerrar} ancho={1120} className="dlg-atajos" prueba="dialogo-atajos">
      <div className="at-cuerpo">
        {columnas.map((c, i) => <div key={i} className="at-col">{c.map(bloque)}</div>)}
      </div>
    </Dialogo>
  );
}
