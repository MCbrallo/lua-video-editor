// Lua · los colores de la interfaz para lo que se pinta en un lienzo (medidores, mezclador, monitores, ondas y
// miniaturas), leídos de las variables de estilos/base.css. Un lienzo no entiende var(--x): se pide el
// valor una vez y se guarda hasta que cambia el tema o el color de la acción (apariencia.ts llama a olvidarTema).
const guardados = new Map<string, string>();
export function colorTema(variable: string): string {
  let c = guardados.get(variable);
  if (c === undefined) {
    c = typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
    guardados.set(variable, c || '#808080');
    c = c || '#808080';
  }
  return c;
}
export function olvidarTema() { guardados.clear(); }
