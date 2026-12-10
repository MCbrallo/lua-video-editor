// Lua · una fila de pestañas de texto. Para navegar entre partes de un mismo panel sin esconder ninguna:
// todas a la vista y, si no caben, en dos líneas. Es lo que sustituye a los desplegables que solo servían para navegar
// (los grupos de un efecto, las partes del color, los tipos de efectos y de transiciones). Los desplegables siguen para
// elegir un valor. Rectángulos con el radio pequeño de los campos, no pastillas.
export default function Pestanitas<T extends string>({ opciones, valor, cambiar, etiqueta, prueba, clase }: {
  opciones: [T, string][]; valor: T; cambiar: (v: T) => void; etiqueta: string; prueba?: string; clase?: string;
}) {
  return (
    <div className={`efp-grupos ${clase ?? ''}`} role="tablist" aria-label={etiqueta} data-prueba={prueba}>
      {opciones.map(([v, n]) => (
        <button key={v} role="tab" aria-selected={v === valor} className={v === valor ? 'sel' : ''} data-prueba={prueba ? `${prueba}-${v}` : undefined}
          onClick={() => cambiar(v)}>{n}</button>
      ))}
    </div>
  );
}
