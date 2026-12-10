// Lua · confirmar una acción que no se deshace. Dos formas de usarlo.
//   1. Como componente:  {pidiendo && <Confirmar titulo="¿Vaciar la papelera?" texto="Se borran 3 proyectos para siempre."
//        aceptar="Vaciar" peligro onAceptar={vaciar} onCancelar={() => setPidiendo(false)} />}
//   2. Con una promesa, sin estado:  if (await confirmar({ titulo: '¿Vaciar la papelera?', aceptar: 'Vaciar', peligro: true })) vaciar();
//      (la capa CapaConfirmar ya está montada en main.tsx)
// Con peligro, el botón de aceptar es coral y el foco empieza en Cancelar, para que un Intro despistado no borre nada.
import { useEffect, useState, type ReactNode } from 'react';
import Dialogo from './Dialogo';

export type PropsConfirmar = {
  titulo: ReactNode;
  texto?: ReactNode;
  aceptar?: string;
  cancelar?: string;
  peligro?: boolean;
  onAceptar: () => void;
  onCancelar: () => void;
  prueba?: string;
};

export default function Confirmar({ titulo, texto, aceptar = 'Aceptar', cancelar = 'Cancelar', peligro, onAceptar, onCancelar, prueba }: PropsConfirmar) {
  return (
    <Dialogo titulo={titulo} ancho="estrecho" onCerrar={onCancelar} sinCruz prueba={prueba}
      foco={peligro ? '[data-confirmar=no]' : '[data-confirmar=si]'}
      pie={<>
        <button className="btn alto" data-confirmar="no" data-prueba={prueba ? `${prueba}-cancelar` : undefined} onClick={onCancelar}>{cancelar}</button>
        <button className={peligro ? 'btn alto peligro lleno' : 'btn alto principal'} data-confirmar="si" data-prueba={prueba ? `${prueba}-aceptar` : undefined} onClick={onAceptar}>{aceptar}</button>
      </>}>
      {texto !== undefined && (typeof texto === 'string' ? <p>{texto}</p> : texto)}
    </Dialogo>
  );
}

type Pedido = Omit<PropsConfirmar, 'onAceptar' | 'onCancelar'> & { responder: (si: boolean) => void; id: number };
let n = 0;
let avisar: ((p: Pedido | null) => void) | null = null;
const cola: Pedido[] = [];

/** Pide confirmación y resuelve true si acepta. */
export function confirmar(o: Omit<PropsConfirmar, 'onAceptar' | 'onCancelar'>): Promise<boolean> {
  return new Promise((res) => {
    const p: Pedido = { ...o, responder: res, id: ++n };
    cola.push(p);
    if (cola.length === 1) avisar?.(p);
  });
}

export function CapaConfirmar() {
  const [p, setP] = useState<Pedido | null>(null);
  useEffect(() => { avisar = setP; if (cola.length) setP(cola[0]); return () => { avisar = null; }; }, []);
  if (!p) return null;
  const responder = (si: boolean) => { cola.shift(); setP(cola[0] ?? null); p.responder(si); };
  const { responder: _r, id, ...resto } = p;
  void _r;
  return <Confirmar key={id} {...resto} onAceptar={() => responder(true)} onCancelar={() => responder(false)} />;
}
