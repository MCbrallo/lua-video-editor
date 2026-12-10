// Lua · ayuda dentro del editor (F1). Breve: cómo se monta un vídeo en cinco pasos y las teclas que más se usan,
// con las del perfil elegido (CapCut o Premiere). El resto, en el diálogo de todos los atajos.
import { useState } from 'react';
import Dialogo from './Dialogo';
import { Ic } from '../editor/iconos';
import { atajo } from '../editor/atajos';
import { DialogoAtajos, partes } from '../editor/LineaAtajos';

export function AyudaEditor({ cerrar }: { cerrar: () => void }) {
  const [todos, setTodos] = useState(false);
  if (todos) return <DialogoAtajos cerrar={cerrar} />;
  const fila = (texto: string, teclas: string) => (
    <div className="ayuda-fila"><span>{texto}</span><span className="teclas">{teclas.split(' ').flatMap((t, i) => partes(t).map((k, j) => <kbd key={`${i}-${j}`}>{k}</kbd>))}</span></div>
  );
  return (
    <Dialogo titulo="Cómo se monta" onCerrar={cerrar} ancho="estrecho" prueba="dialogo-ayuda-editor"
      pie={<><button className="btn alto contorno izq" onClick={() => setTodos(true)}>{Ic.teclado(16)} Todos los atajos</button><button className="btn alto principal" onClick={cerrar}>Entendido</button></>}>
      <ol className="ayuda-pasos">
        <li><b>Importa</b> con el botón + de Medios o soltando los archivos en la ventana. En un proyecto vacío van solos a la línea de tiempo.</li>
        <li><b>Corta</b> en el cabezal y quita lo que sobra. Arrastra los bordes de un clip para acortarlo.</li>
        <li><b>Elige un clip</b> y ajústalo a la derecha. Sus pestañas tienen el vídeo, el audio, los efectos y la velocidad.</li>
        <li><b>Añade</b> música, rótulos, transiciones o efectos desde la izquierda. Van al clip elegido o al del cabezal.</li>
        <li><b>Exporta</b> cuando esté. Todo se guarda solo y se puede deshacer siempre.</li>
      </ol>
      <div className="ayuda-atajos">
        <span className="etq mayus">Lo que más se usa</span>
        {fila('Reproducir y parar', atajo('reproducir'))}
        {fila('Dividir en el cabezal', atajo('dividir'))}
        {fila('Borrar lo de un lado del cabezal', `${atajo('borrarIzq')} ${atajo('borrarDer')}`)}
        {fila('Deshacer', atajo('deshacer'))}
        {fila('Exportar', atajo('exportar'))}
      </div>
    </Dialogo>
  );
}
