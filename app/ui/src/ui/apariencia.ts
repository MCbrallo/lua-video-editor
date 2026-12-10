// Lua · apariencia (Preferencias). El diseño (Lua oscuro, Lua claro o el que diga Windows), el color de la acción, lo
// apretada que va la interfaz y cómo te llama al abrir. Se guarda en este equipo (localStorage de WebView2) y se aplica
// antes de pintar nada, en main.tsx. El verde de la IA no cambia.
import { useSyncExternalStore } from 'react';
import { olvidarTema } from './tema';

export type Acento = 'atlantico' | 'ria' | 'xeixo' | 'camelia' | 'outono';
export type Densidad = 'comoda' | 'compacta';
/** el diseño. solo Lua: «sistema» (de serie) sigue el modo de color de Windows y pone Lua oscuro
 *  o Lua claro. «claro» era el diseño de Lua, que el usuario quitó; si quedó guardado, cuenta como «sistema».
 *  «prueba» no sale en Preferencias: solo sirve para cazar colores sueltos */
export type Tema = 'sistema' | 'lua-oscuro' | 'lua-claro' | 'prueba' | 'claro';
/** cuánto se amplía toda la interfaz. «auto» la ajusta a la pantalla, un número la deja fija (1,25 es el 125 %) */
export type Escala = 'auto' | number;
export interface Apariencia { acento: Acento; densidad: Densidad; nombre: string; tema?: Tema; escala?: Escala }

export const ACENTOS: { id: Acento; nombre: string; color: string; nota: string }[] = [
  { id: 'atlantico', nombre: 'Atlántico', color: 'var(--acento-atlantico)', nota: 'El azul de Lua' },
  { id: 'ria', nombre: 'Ría', color: 'var(--acento-ria)', nota: 'Verde azulado de agua de ría' },
  { id: 'xeixo', nombre: 'Xeixo', color: 'var(--acento-xeixo)', nota: 'Gris pizarra, sobrio' },
  { id: 'camelia', nombre: 'Camelia', color: 'var(--acento-camelia)', nota: 'Rosa de camelia' },
  { id: 'outono', nombre: 'Outono', color: 'var(--acento-outono)', nota: 'Teja y castaña' },
];

/** los diseños que se pueden elegir en Preferencias. «prueba» no sale: solo sirve para cazar colores sueltos */
export const TEMAS: { id: Tema; nombre: string; nota: string }[] = [
  { id: 'sistema', nombre: 'Como Windows', nota: 'Oscuro o claro según el modo de color de Windows, y cambia con él.' },
  { id: 'lua-oscuro', nombre: 'Oscuro', nota: 'Siempre oscuro. Para montar de noche o con la luz baja.' },
  { id: 'lua-claro', nombre: 'Claro', nota: 'Siempre claro.' },
];

const CLAVE = 'montaxe.apariencia';
const DEF: Apariencia = { acento: 'atlantico', densidad: 'comoda', nombre: '' };

/** Sin elegir, la densidad depende de la pantalla: por debajo de 1366 px de ancho, compacta, que es la que
 *  cabe mejor. Lo que el usuario elija en Preferencias manda */
const porPantalla = (): Densidad => (typeof screen !== 'undefined' && Math.min(screen.width, window.innerWidth || screen.width) < 1366 ? 'compacta' : 'comoda');
// Leer() iba al almacenamiento, al JSON y al ancho de la ventana en cada repintado del editor, y al
// reproducir eso era 30 veces por segundo. Se guarda en memoria hasta que cambia (guardar, otra ventana o el tamaño)
let enMemoria: Apariencia | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('resize', () => { enMemoria = null; });
  window.addEventListener('storage', (e) => { if (e.key === CLAVE) enMemoria = null; });
}
export function leer(): Apariencia {
  if (enMemoria) return { ...enMemoria };
  enMemoria = leerDeVerdad();
  return { ...enMemoria };
}
function leerDeVerdad(): Apariencia {
  const def = { ...DEF, densidad: porPantalla() };
  try { return { ...def, ...JSON.parse(localStorage.getItem(CLAVE) || '{}') }; } catch { return def; }
}

/** el diseño que se elige en Preferencias (lo viejo, «claro», pasa a «sistema») */
export const temaElegido = (a: Apariencia = leer()): Exclude<Tema, 'claro'> => (!a.tema || a.tema === 'claro' ? 'sistema' : a.tema);
let oscuroMq: MediaQueryList | null = null;
const oscuroWindows = () => { if (typeof matchMedia === 'undefined') return false; oscuroMq ??= matchMedia('(prefers-color-scheme: dark)'); return oscuroMq.matches; };
/** el que se pone de verdad: «sistema» se resuelve en Lua oscuro o Lua claro */
export function temaReal(a: Apariencia = leer()): Exclude<Tema, 'sistema' | 'claro'> {
  const t = temaElegido(a);
  return t === 'sistema' ? (oscuroWindows() ? 'lua-oscuro' : 'lua-claro') : t;
}

export function aplicar(a: Apariencia = leer()) {
  const r = document.documentElement;
  r.dataset.acento = a.acento; r.dataset.densidad = a.densidad;
  r.dataset.tema = temaReal(a);
  olvidarTema();   // los lienzos vuelven a leer sus colores
  void ponerEscala(a);
}

/* ------------------------------------------------------------ la escala
   Lua tiene que verse igual de bien en cualquier pantalla. La referencia es 2560x1440 con el
   aumento de Windows al 200 %, que deja a Lua unos 1280x650 puntos. En una pantalla con más puntos (1920x1080 al
   100 %, un monitor ancho), en vez de letras pequeñas y huecos, la ventana amplía toda la interfaz como el zoom del
   navegador (ventana.py, ampliar) hasta volver a tener unos 1280x650. Nunca reduce. Lo que cambia según la forma de
   la pantalla (más alta, más ancha) lo cubre una prueba a varios tamaños. Con un número en
   Preferencias la ampliación es fija, para quien quiera más sitio. */
const REF_ANCHO = 1280, REF_ALTO = 650;
export const ESCALAS: { id: Escala; nombre: string }[] = [
  { id: 'auto', nombre: 'Automático' }, { id: 1, nombre: '100 %' }, { id: 1.1, nombre: '110 %' }, { id: 1.25, nombre: '125 %' },
  { id: 1.5, nombre: '150 %' }, { id: 1.75, nombre: '175 %' }, { id: 2, nombre: '200 %' },
];
let zActual = 1;
const oyentesEscala = new Set<() => void>();
/** la ampliación que hay puesta ahora (1 en el navegador o en la ventana de pruebas) */
export const escalaActual = () => zActual;
/** la que toca con esta pantalla. Se mide sin la ampliación actual, así no cambia por haberla puesto */
export function escalaQueToca(a: Apariencia = leer()): number {
  if (typeof a.escala === 'number') return a.escala;
  const ancho = window.innerWidth * zActual, alto = window.innerHeight * zActual;
  const z = Math.min(ancho / REF_ANCHO, alto / REF_ALTO);
  return Math.max(1, Math.min(3, Math.floor(z * 20) / 20));
}
let pregunta: Promise<void> | null = null;
async function ponerEscala(a: Apariencia = leer()) {
  const api = (window as unknown as { pywebview?: { api?: { ampliar?: (z: number) => Promise<number>; ampliacion?: () => Promise<number> } } }).pywebview?.api;
  if (!api?.ampliar) return;
  // la ampliación sigue puesta al recargar: la primera vez se pregunta cuál hay
  pregunta ??= (async () => { try { const r = Number(await api.ampliacion?.()); if (r > 0) zActual = r; } catch { /* se queda en 1 */ } })();
  await pregunta;
  const z = escalaQueToca(a);
  if (Math.abs(z - zActual) < 0.01) return;
  const antes = zActual; zActual = z;
  try { const r = Number(await api.ampliar(z)); zActual = r > 0 ? r : antes; } catch { zActual = antes; }
  // con la ampliación cambia el ancho que ve Lua, y con él la densidad que toca si no se eligió
  document.documentElement.dataset.densidad = leer().densidad;
  oyentesEscala.forEach((f) => f());
}
export function useEscala(): number { return useSyncExternalStore((f) => { oyentesEscala.add(f); return () => { oyentesEscala.delete(f); }; }, () => zActual); }
if (typeof window !== 'undefined') {
  // pywebview llega después de pintar la página; y al cambiar el tamaño de la ventana se vuelve a calcular
  window.addEventListener('pywebviewready', () => void ponerEscala());
  let t = 0;
  window.addEventListener('resize', () => { window.clearTimeout(t); t = window.setTimeout(() => void ponerEscala(), 250); });
}

const oyentes = new Set<(a: Apariencia) => void>();
export function guardar(cambio: Partial<Apariencia>) {
  const a = { ...leer(), ...cambio };
  try { localStorage.setItem(CLAVE, JSON.stringify(a)); } catch { /* sin almacenamiento, vale para esta sesión */ }
  enMemoria = null;
  aplicar(a); oyentes.forEach((f) => f(a));
  return a;
}
export function alCambiar(f: (a: Apariencia) => void) { oyentes.add(f); return () => { oyentes.delete(f); }; }
// si Windows cambia de modo con «Como Windows» elegido, Lua cambia con él sin reiniciar
if (typeof matchMedia !== 'undefined') matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  const a = leer(); if (temaElegido(a) !== 'sistema') return;
  aplicar(a); oyentes.forEach((f) => f(a));
});
/** si el tema es uno de los dos de Lua: la forma de Lua cambia dónde van algunas piezas, no solo sus colores */
export function useLua(): boolean {
  return useSyncExternalStore((f) => alCambiar(() => f()), () => temaReal().startsWith('lua'));
}

/** «Buenos días», «Buenas tardes» o «Buenas noches», según la hora */
export function saludo(d = new Date()) {
  const h = d.getHours();
  return h >= 6 && h < 13 ? 'Buenos días' : h >= 13 && h < 21 ? 'Buenas tardes' : 'Buenas noches';
}

// las pruebas con clics cambian el tema por aquí (window.luaTema('prueba')), sin enseñarlo en Preferencias todavía
if (typeof window !== 'undefined') (window as unknown as { luaTema: (t: Tema) => Apariencia }).luaTema = (t: Tema) => guardar({ tema: t });
