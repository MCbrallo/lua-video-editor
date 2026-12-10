// Lua · barrera de errores. Un fallo al pintar un panel ya no deja la ventana en blanco: ese
// panel enseña un aviso con «Volver al editor» y los demás siguen. El proyecto no corre peligro (se guarda solo y el
// diario cubre lo último), y el fallo va al registro del servidor con su pila para poder arreglarlo.
import { Component, Fragment, type ReactNode } from 'react';
import { registro } from '../api';
import { Ic } from '../editor/iconos';

type Props = {
  children: ReactNode;
  /** dónde, para el aviso y el registro: «la línea de tiempo», «el inspector» */
  donde: string;
  /** clase del panel, para que el aviso ocupe su mismo sitio en la rejilla */
  clase?: string;
  /** qué hace el botón. Sin él, se vuelve a montar el panel */
  volver?: () => void;
  textoVolver?: string;
};
type Estado = { error: Error | null; n: number };

/** Lo que va al registro: el mensaje y las primeras líneas de las pilas, sin rutas largas */
export function detalle(e: unknown, pila?: string): string {
  const x = e as Error;
  const corta = (s?: string, n = 6) => (s ?? '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, n).join(' | ');
  return `${x?.name ?? 'Error'}: ${x?.message ?? String(e)}${x?.stack ? ` · pila ${corta(x.stack)}` : ''}${pila ? ` · componentes ${corta(pila, 8)}` : ''}`;
}

export class Barrera extends Component<Props, Estado> {
  state: Estado = { error: null, n: 0 };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    registro(`Fallo en ${this.props.donde}. ${detalle(error, info.componentStack ?? undefined)}`);
  }
  volver = () => {
    if (this.props.volver) { this.props.volver(); return; }
    this.setState((s) => ({ error: null, n: s.n + 1 }));      // otra clave: el panel se monta de cero
  };
  render() {
    if (!this.state.error) return <Fragment key={this.state.n}>{this.props.children}</Fragment>;
    return (
      <div className={`barrera ${this.props.clase ?? ''}`} role="alert" data-prueba="barrera">
        <span className="barrera-ic">{Ic.advertencia(18)}</span>
        <b>Algo ha fallado en {this.props.donde}</b>
        <span>Tu proyecto está guardado. No se ha perdido nada.</span>
        <button className="btn bajo principal" data-prueba="barrera-volver" onClick={this.volver}>{Ic.restaurar(14)} {this.props.textoVolver ?? 'Volver al editor'}</button>
        <span className="etq barrera-nota" title={this.state.error.message}>El detalle queda en el registro de Lua.</span>
      </div>
    );
  }
}

/** Los fallos fuera de React (un clic, una promesa) también van al registro. Los repetidos, una vez */
export function vigilarFallos() {
  const vistos = new Set<string>();
  const apuntar = (e: unknown, de: string) => {
    const t = detalle(e);
    if (vistos.has(t) || vistos.size > 40) return;
    vistos.add(t); registro(`Fallo ${de}. ${t}`);
  };
  window.addEventListener('error', (ev) => apuntar(ev.error ?? ev.message, 'en la página'));
  window.addEventListener('unhandledrejection', (ev) => apuntar(ev.reason, 'sin atender'));
}
