// Lua · atajos de teclado. Dos perfiles completos que no se mezclan: CapCut (por defecto) y
// Premiere. Cada acción tiene su nombre, su grupo y sus teclas en cada perfil. El editor pregunta `accion(e)` en cada
// pulsación y la lista de atajos se pinta desde aquí, así nunca dicen cosas distintas.

export type Perfil = 'capcut' | 'premiere';
export type Herramienta = 'seleccion' | 'cuchilla' | 'rizo' | 'rodillo' | 'desplazar' | 'deslizar';
export type Grupo = 'Reproducción' | 'Edición' | 'Línea de tiempo' | 'Marcas' | 'Archivo' | 'Paneles';

export interface Atajo { id: string; nombre: string; grupo: Grupo; capcut: string[]; premiere?: string[] }

/** Teclas escritas como se ven: "Ctrl+Mayús+B", "Alt+M", "←", "Supr", "Espacio". */
export const ATAJOS: Atajo[] = [
  { id: 'reproducir', nombre: 'Reproducir y parar', grupo: 'Reproducción', capcut: ['Espacio'] },
  { id: 'atras', nombre: 'Hacia atrás. Otra vez, más rápido', grupo: 'Reproducción', capcut: ['J'] },
  { id: 'parar', nombre: 'Parar. Con J o L pulsada, lento', grupo: 'Reproducción', capcut: ['K'] },
  { id: 'adelante', nombre: 'Hacia delante. Otra vez, más rápido', grupo: 'Reproducción', capcut: ['L'] },
  { id: 'desdeEntrada', nombre: 'Desde la marca de entrada', grupo: 'Reproducción', capcut: ['Mayús+Intro'] },
  { id: 'fotogramaAnt', nombre: 'Fotograma anterior', grupo: 'Reproducción', capcut: ['←'] },
  { id: 'fotogramaSig', nombre: 'Fotograma siguiente', grupo: 'Reproducción', capcut: ['→'] },
  { id: 'saltoAnt', nombre: 'Diez fotogramas atrás', grupo: 'Reproducción', capcut: ['Mayús+←'] },
  { id: 'saltoSig', nombre: 'Diez fotogramas adelante', grupo: 'Reproducción', capcut: ['Mayús+→'] },
  { id: 'corteAnt', nombre: 'Corte anterior', grupo: 'Reproducción', capcut: ['↑'] },
  { id: 'corteSig', nombre: 'Corte siguiente', grupo: 'Reproducción', capcut: ['↓'] },
  { id: 'principio', nombre: 'Ir al principio', grupo: 'Reproducción', capcut: ['Inicio'] },
  { id: 'final', nombre: 'Ir al final', grupo: 'Reproducción', capcut: ['Fin'] },

  { id: 'dividir', nombre: 'Dividir en el cabezal', grupo: 'Edición', capcut: ['Ctrl+B'], premiere: ['Ctrl+K'] },
  { id: 'dividirTodas', nombre: 'Dividir todas las pistas', grupo: 'Edición', capcut: ['Ctrl+Mayús+B'], premiere: ['Ctrl+Mayús+K'] },
  { id: 'borrarIzq', nombre: 'Borrar a la izquierda del cabezal', grupo: 'Edición', capcut: ['Q'] },
  { id: 'borrarDer', nombre: 'Borrar a la derecha del cabezal', grupo: 'Edición', capcut: ['W'] },
  { id: 'borrar', nombre: 'Borrar', grupo: 'Edición', capcut: ['Supr', 'Retroceso'] },
  { id: 'borrarRizo', nombre: 'Borrar y cerrar el hueco', grupo: 'Edición', capcut: ['Mayús+Supr'] },
  { id: 'activar', nombre: 'Activar o desactivar el clip', grupo: 'Edición', capcut: ['V'], premiere: ['Mayús+E'] },
  { id: 'copiar', nombre: 'Copiar', grupo: 'Edición', capcut: ['Ctrl+C'] },
  { id: 'cortarClip', nombre: 'Cortar', grupo: 'Edición', capcut: ['Ctrl+X'] },
  { id: 'pegar', nombre: 'Pegar en el cabezal', grupo: 'Edición', capcut: ['Ctrl+V'] },
  { id: 'duplicar', nombre: 'Duplicar', grupo: 'Edición', capcut: ['Ctrl+D'] },
  { id: 'separarAudio', nombre: 'Separar el audio', grupo: 'Edición', capcut: ['Ctrl+Mayús+S'] },
  { id: 'congelar', nombre: 'Congelar el fotograma', grupo: 'Edición', capcut: ['Mayús+F'] },
  { id: 'copiarAtributos', nombre: 'Copiar cómo se ve y suena', grupo: 'Edición', capcut: ['Ctrl+Alt+C'] },
  { id: 'pegarAtributos', nombre: 'Pegar cómo se ve y suena', grupo: 'Edición', capcut: ['Ctrl+Alt+V'] },
  { id: 'transicion', nombre: 'Transición en el corte', grupo: 'Edición', capcut: ['Ctrl+T'] },
  // tiempo: los atiende editor/CurvasTiempo.tsx
  { id: 'compuesto', nombre: 'Clip compuesto con lo elegido', grupo: 'Edición', capcut: ['Alt+G'] },
  { id: 'deshacerCompuesto', nombre: 'Deshacer el compuesto', grupo: 'Edición', capcut: ['Alt+Mayús+G'] },
  { id: 'curvas', nombre: 'Curvas de las claves del clip', grupo: 'Edición', capcut: ['Alt+K'] },
  { id: 'velocidadCurva', nombre: 'Velocidad en curva', grupo: 'Edición', capcut: ['Mayús+B'] },
  // medios: en el visor de fuente las atiende FuenteVisor; los ángulos, el editor
  { id: 'insertarFuente', nombre: 'Insertar el tramo de la fuente', grupo: 'Edición', capcut: [','] },
  { id: 'sobrescribirFuente', nombre: 'Sobrescribir con la fuente', grupo: 'Edición', capcut: ['.'] },
  { id: 'angulo1', nombre: 'Multicámara, cortar al ángulo 1', grupo: 'Edición', capcut: ['1'] },
  { id: 'angulo2', nombre: 'Multicámara, cortar al ángulo 2', grupo: 'Edición', capcut: ['2'] },
  { id: 'angulo3', nombre: 'Multicámara, cortar al ángulo 3', grupo: 'Edición', capcut: ['3'] },
  { id: 'angulo4', nombre: 'Multicámara, cortar al ángulo 4', grupo: 'Edición', capcut: ['4'] },
  { id: 'deshacer', nombre: 'Deshacer', grupo: 'Edición', capcut: ['Ctrl+Z'] },
  { id: 'rehacer', nombre: 'Rehacer', grupo: 'Edición', capcut: ['Ctrl+Mayús+Z', 'Ctrl+Y'] },

  { id: 'seleccion', nombre: 'Herramienta de selección', grupo: 'Línea de tiempo', capcut: ['A'], premiere: ['V'] },
  { id: 'cuchilla', nombre: 'Herramienta cuchilla', grupo: 'Línea de tiempo', capcut: ['B'], premiere: ['C'] },
  { id: 'rizo', nombre: 'Herramienta de rizo', grupo: 'Línea de tiempo', capcut: [], premiere: ['B'] },
  { id: 'rodillo', nombre: 'Herramienta rodillo', grupo: 'Línea de tiempo', capcut: [], premiere: ['N'] },
  { id: 'desplazar', nombre: 'Herramienta desplazar', grupo: 'Línea de tiempo', capcut: [], premiere: ['Y'] },
  { id: 'deslizar', nombre: 'Herramienta deslizar', grupo: 'Línea de tiempo', capcut: [], premiere: ['U'] },
  { id: 'ojear', nombre: 'Eje de vista previa al pasar el ratón', grupo: 'Línea de tiempo', capcut: ['S'], premiere: [] },
  { id: 'iman', nombre: 'Ajuste a cortes y cabezal', grupo: 'Línea de tiempo', capcut: ['N'], premiere: ['S'] },
  { id: 'imanPrincipal', nombre: 'Imán de la pista principal', grupo: 'Línea de tiempo', capcut: ['P'] },
  { id: 'selIzq', nombre: 'Elegir lo que hay a la izquierda', grupo: 'Línea de tiempo', capcut: ['['] },
  { id: 'selDer', nombre: 'Elegir lo que hay a la derecha', grupo: 'Línea de tiempo', capcut: [']'] },
  { id: 'todo', nombre: 'Elegir todo', grupo: 'Línea de tiempo', capcut: ['Ctrl+A'] },
  { id: 'ninguno', nombre: 'Quitar la selección', grupo: 'Línea de tiempo', capcut: ['Esc'] },
  { id: 'zoomMas', nombre: 'Acercar', grupo: 'Línea de tiempo', capcut: ['Ctrl++', '+'] },
  { id: 'zoomMenos', nombre: 'Alejar', grupo: 'Línea de tiempo', capcut: ['Ctrl+-', '-'] },
  { id: 'encajar', nombre: 'Ver todo el montaje', grupo: 'Línea de tiempo', capcut: ['Mayús+Z', '\\'] },

  { id: 'marcador', nombre: 'Poner un marcador', grupo: 'Marcas', capcut: ['M'] },
  { id: 'marcadorSig', nombre: 'Marcador siguiente', grupo: 'Marcas', capcut: ['Mayús+M'] },
  { id: 'marcadorAnt', nombre: 'Marcador anterior', grupo: 'Marcas', capcut: ['Alt+Mayús+M'] },
  { id: 'entrada', nombre: 'Marcar la entrada', grupo: 'Marcas', capcut: ['I'] },
  { id: 'salida', nombre: 'Marcar la salida', grupo: 'Marcas', capcut: ['O'] },
  { id: 'quitarRango', nombre: 'Quitar entrada y salida', grupo: 'Marcas', capcut: ['Alt+X'] },

  { id: 'importar', nombre: 'Importar', grupo: 'Archivo', capcut: ['Ctrl+I'] },
  { id: 'exportar', nombre: 'Exportar', grupo: 'Archivo', capcut: ['Ctrl+E'], premiere: ['Ctrl+M'] },
  { id: 'version', nombre: 'Guardar una versión', grupo: 'Archivo', capcut: ['Ctrl+S'] },
  { id: 'atajos', nombre: 'Ver los atajos', grupo: 'Archivo', capcut: ['Ctrl+/'] },

  { id: 'plegarBiblio', nombre: 'Plegar o abrir la biblioteca', grupo: 'Paneles', capcut: ['Alt+1'] },
  { id: 'plegarInspector', nombre: 'Plegar o abrir el inspector', grupo: 'Paneles', capcut: ['Alt+2'] },
  { id: 'guion', nombre: 'Modo guion, en vez de la biblioteca', grupo: 'Paneles', capcut: ['Alt+3'] },
];

export const GRUPOS: Grupo[] = ['Reproducción', 'Edición', 'Línea de tiempo', 'Marcas', 'Archivo', 'Paneles'];

const CLAVE = 'montaxe.perfilAtajos';
// Cada etiqueta con atajo leía el almacenamiento en cada repintado (decenas por fotograma al
// reproducir). Se lee una vez y se olvida al cambiarlo aquí o desde otra ventana
let perfilEnMemoria: Perfil | null = null;
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === CLAVE) perfilEnMemoria = null; });
export function perfil(): Perfil {
  if (perfilEnMemoria) return perfilEnMemoria;
  try { perfilEnMemoria = localStorage.getItem(CLAVE) === 'premiere' ? 'premiere' : 'capcut'; } catch { perfilEnMemoria = 'capcut'; }
  return perfilEnMemoria;
}
export function ponerPerfil(p: Perfil) { try { localStorage.setItem(CLAVE, p); } catch { /* sin almacenamiento */ } perfilEnMemoria = p; }

export const teclas = (a: Atajo, p: Perfil = perfil()) => (p === 'premiere' && a.premiere ? a.premiere : a.capcut);
/** El texto del atajo principal de una acción, para las etiquetas flotantes y los menús ("" si no tiene). */
export const atajo = (id: string, p: Perfil = perfil()) => { const a = ATAJOS.find((x) => x.id === id); return a ? teclas(a, p)[0] ?? '' : ''; };

const NOMBRE_TECLA: Record<string, string> = {
  ' ': 'Espacio', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Delete: 'Supr', Backspace: 'Retroceso',
  Home: 'Inicio', End: 'Fin', Enter: 'Intro', Escape: 'Esc',
};

/** Cómo se escribe la pulsación `e` en la notación de ATAJOS. */
export function pulsacion(e: KeyboardEvent): string {
  let k = NOMBRE_TECLA[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key);
  // con Mayús, los signos cambian de tecla según el teclado. Se usa la tecla física para + y la barra
  if (e.code === 'Slash' || e.code === 'NumpadDivide' || (e.key === '/' )) k = '/';
  if (e.code === 'NumpadAdd' || e.key === '+') k = '+';
  if (e.code === 'NumpadSubtract' || e.key === '-') k = '-';
  const m = [e.ctrlKey || e.metaKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey && !['+', '[', ']', '\\'].includes(k) ? 'Mayús' : ''].filter(Boolean);
  return [...m, k].join('+');
}

/** La acción que corresponde a una pulsación en el perfil activo, o null. */
export function accion(e: KeyboardEvent, p: Perfil = perfil()): string | null {
  const t = pulsacion(e);
  for (const a of ATAJOS) if (teclas(a, p).includes(t)) return a.id;
  return null;
}
