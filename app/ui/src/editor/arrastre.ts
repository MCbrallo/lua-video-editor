// Lua · lo que se está arrastrando desde la biblioteca. Mientras se arrastra, el navegador no deja leer los datos
// del arrastre (solo al soltar), así que la línea de tiempo no sabría qué dibujar. Quien empieza el arrastre lo apunta
// aquí y la línea de tiempo dibuja dónde caerá (el fantasma), como CapCut o Premiere. Se borra al acabar el arrastre.
export interface Arrastrado { tipo: string; [k: string]: unknown }
let actual: Arrastrado | null = null;
export const empezarArrastre = (d: Arrastrado) => { actual = d; };
export const arrastreActual = () => actual;
if (typeof document !== 'undefined') document.addEventListener('dragend', () => { actual = null; }, true);
if (typeof document !== 'undefined') document.addEventListener('drop', () => { setTimeout(() => { actual = null; }, 0); }, true);
