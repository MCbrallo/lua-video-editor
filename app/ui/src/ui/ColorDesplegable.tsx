// Lua · smash. Un desplegable de color con la paleta de siempre y «Otro color…», que abre el selector de
// Windows para cualquier color. La paleta sola no basta para un estilo con un color por tarjeta.
import { useRef } from 'react';
import Desplegable from './Desplegable';

export const PALETA: [string, string][] = [['#FFFFFF', 'Blanco'], ['#111111', 'Negro'], ['#F5EBDC', 'Crema'], ['#FFD84D', 'Amarillo'],
  ['#E8735A', 'Coral'], ['#2E6E9E', 'Atlántico'], ['#3E8E5E', 'Verde'], ['#9AA5AD', 'Gris']];
const muestra = (color: string) => <span className="rot-muestra" style={{ background: color }} />;

type Props = { valor?: string; cambiar: (v: string | undefined) => void; vacio?: string; etiqueta: string; prueba: string; paleta?: [string, string][] };

/** Sin `vacio`, siempre hay un color elegido */
export default function ColorDesplegable({ valor, cambiar, vacio, etiqueta, prueba, paleta = PALETA }: Props) {
  const nativo = useRef<HTMLInputElement>(null);
  const v = (valor ?? '').toUpperCase();
  const propio = v && !paleta.some(([c]) => c.toUpperCase() === v);
  return (
    <span className="color-desp">
      <Desplegable className="campo peq" aria-label={etiqueta} data-prueba={prueba} value={v}
        onChange={(e) => { const x = e.target.value; if (x === 'otro') { nativo.current?.click(); return; } cambiar(x || undefined); }}>
        {vacio !== undefined && <option value="">{vacio}</option>}
        {paleta.map(([c, n]) => <option key={c} value={c.toUpperCase()}>{muestra(c)}{n}</option>)}
        {propio && <option value={v}>{muestra(v)}{v}</option>}
        <option value="otro">Otro color…</option>
      </Desplegable>
      <input ref={nativo} type="color" className="color-desp-nativo" tabIndex={-1} aria-hidden="true" data-prueba={`${prueba}-nativo`}
        value={/^#[0-9A-F]{6}$/.test(v) ? v.toLowerCase() : '#ffffff'} onChange={(e) => cambiar(e.target.value.toUpperCase())} />
    </span>
  );
}
