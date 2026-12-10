// Lua · juego de iconos propio. Rejilla de 20, trazo de 1,5, puntas y uniones redondeadas, formas cerradas con
// relleno suave del 14 % (ver P), 16 por defecto
// (14 en filas densas). Zona útil de 3 a 17 y esquinas de radio 2 en los rectángulos, para que todos pesen lo mismo.
// Se usan siempre como Ic.nombre(tamaño). Dueño: sistema. Para pedir uno nuevo, herramientas/peticiones.md.
import type { ReactNode } from 'react';

const T = 16;
const S = (t: number | undefined, hijos: ReactNode) => (
  <svg width={t ?? T} height={t ?? T} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{hijos}</svg>
);
/** las formas cerradas llevan un relleno suave del mismo color (clase ic-r, 14 %): es la seña del juego, da cuerpo a
 * los iconos sin ponerles colores y los separa de los de catálogo, que son solo línea */
const cerrada = (d: string) => d.split(/(?=[Mm])/).every(t => /[zZ]\s*$/.test(t));
const P = (d: string) => <path d={d} className={cerrada(d) ? 'ic-r' : undefined} />;
/** relleno con el mismo contorno redondeado (transporte, puntos) */
const R = (d: string) => <path d={d} fill="currentColor" />;
const C = (cx: number, cy: number, r: number) => <circle cx={cx} cy={cy} r={r} className="ic-r" />;
const Pto = (cx: number, cy: number, r = 1.1) => <circle cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />;
const Rc = (x: number, y: number, w: number, h: number, rx = 2) => <rect x={x} y={y} width={w} height={h} rx={rx} className="ic-r" />;

const ojo = 'M2.75 10s2.6-5 7.25-5 7.25 5 7.25 5-2.6 5-7.25 5-7.25-5-7.25-5z';
const altavoz = 'M3.5 8h2.6l3.9-3.2v10.4L6.1 12H3.5z';
const lupa = <>{C(8.75, 8.75, 5.25)}{P('M12.6 12.6l3.9 3.9')}</>;
const reloj = <>{C(10, 10, 7)}{P('M10 6.5V10l2.5 1.6')}</>;
const pinza = 'M8 3.5h4a.75.75 0 0 1 .75.75v1.5A.75.75 0 0 1 12 6.5H8a.75.75 0 0 1-.75-.75v-1.5A.75.75 0 0 1 8 3.5z';
const rueda = 'M7.56 5.07L8.10 2.85L11.90 2.85L12.44 5.07L13.05 5.42L15.24 4.78L17.14 8.07L15.49 9.65L15.49 10.35L17.14 11.93L15.24 15.22L13.05 14.58L12.44 14.93L11.90 17.15L8.10 17.15L7.56 14.93L6.95 14.58L4.76 15.22L2.86 11.93L4.51 10.35L4.51 9.65L2.86 8.07L4.76 4.78L6.95 5.42Z';
const destello = (x: number, y: number, r: number) => {
  const k = r * 0.22;
  return `M${x} ${y - r}C${x + k} ${y - k} ${x + k} ${y - k} ${x + r} ${y}C${x + k} ${y + k} ${x + k} ${y + k} ${x} ${y + r}C${x - k} ${y + k} ${x - k} ${y + k} ${x - r} ${y}C${x - k} ${y - k} ${x - k} ${y - k} ${x} ${y - r}z`;
};

export const Ic = {
  // navegación y edición
  atras: (t?: number) => S(t, P('M12.25 4.5 6.75 10l5.5 5.5')),
  deshacer: (t?: number) => S(t, P('M7.5 4.25 4 7.75l3.5 3.5M4 7.75h8a4 4 0 0 1 0 8H9.5')),
  rehacer: (t?: number) => S(t, P('M12.5 4.25 16 7.75l-3.5 3.5M16 7.75H8a4 4 0 0 0 0 8h2.5')),
  // transporte: rellenos, con las esquinas redondeadas por el trazo
  play: (t?: number) => S(t, R('M6.5 4.6v10.8a.6.6 0 0 0 .9.5l8.6-5.4a.6.6 0 0 0 0-1L7.4 4.1a.6.6 0 0 0-.9.5z')),
  pausa: (t?: number) => S(t, <>{R('M5.75 4.5h2.5v11h-2.5z')}{R('M11.75 4.5h2.5v11h-2.5z')}</>),
  anterior: (t?: number) => S(t, <>{P('M4.75 4.75v10.5')}{R('M15.25 5.2v9.6a.5.5 0 0 1-.8.4L8 10.4a.5.5 0 0 1 0-.8l6.45-4.8a.5.5 0 0 1 .8.4z')}</>),
  siguiente: (t?: number) => S(t, <>{P('M15.25 4.75v10.5')}{R('M4.75 5.2v9.6a.5.5 0 0 0 .8.4L12 10.4a.5.5 0 0 0 0-.8L5.55 4.8a.5.5 0 0 0-.8.4z')}</>),
  // herramientas de la línea de tiempo
  seleccion: (t?: number) => S(t, P('M4.5 3.5l11.25 5-4.75 1.75-1.75 5.25z')),
  cuchilla: (t?: number) => S(t, <>{C(5.5, 5.75, 2.25)}{C(5.5, 14.25, 2.25)}{P('M7.4 7 16.5 13.75M7.4 13 16.5 6.25')}</>),
  dividir: (t?: number) => S(t, <>{P('M10 3v14')}{P('M7.5 6.25H5a1.5 1.5 0 0 0-1.5 1.5v4.5A1.5 1.5 0 0 0 5 13.75h2.5M12.5 6.25H15a1.5 1.5 0 0 1 1.5 1.5v4.5a1.5 1.5 0 0 1-1.5 1.5h-2.5')}</>),
  rizo: (t?: number) => S(t, P('M4 4.5v11M7.5 10h8.5M13 6.5l3.5 3.5-3.5 3.5')),
  // herramientas de recorte (con el mismo trazo)
  rodillo: (t?: number) => S(t, <>{P('M10 3.5v13')}{P('M7.5 5.5H5.25a1.5 1.5 0 0 0-1.5 1.5v6a1.5 1.5 0 0 0 1.5 1.5H7.5M12.5 5.5h2.25a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H12.5')}{P('M8.25 8.25 10 10l-1.75 1.75M11.75 8.25 10 10l1.75 1.75')}</>),
  desplazar: (t?: number) => S(t, <>{Rc(3.5, 5.5, 13, 9)}{P('M6.75 10h6.5M8.75 8l-2 2 2 2M11.25 8l2 2-2 2')}</>),
  deslizar: (t?: number) => S(t, <>{Rc(6.5, 6, 7, 8, 1.5)}{P('M3 10h1.5M15.5 10H17M3.5 4.5v11M16.5 4.5v11')}</>),
  mano: (t?: number) => S(t, P('M7 10.5V5.25a1.25 1.25 0 0 1 2.5 0V9.5M9.5 9V4a1.25 1.25 0 0 1 2.5 0v5M12 9.25v-3.5a1.25 1.25 0 0 1 2.5 0V11a5.5 5.5 0 0 1-5.5 5.5h-.4a4.8 4.8 0 0 1-3.7-1.75L3.7 12.2a1.3 1.3 0 0 1 2-1.65L7 12')),
  imanPrincipal: (t?: number) => S(t, <>{P('M6.25 3.5h2.5v4a1.25 1.25 0 0 0 2.5 0v-4h2.5v4a3.75 3.75 0 0 1-7.5 0z')}{Rc(3, 13.25, 14, 3.25, 1.5)}</>),
  enganche: (t?: number) => S(t, <>{Rc(3.5, 4, 8.5, 3.25, 1.5)}{Rc(3.5, 12.75, 13, 3.25, 1.5)}{P('M7.75 7.25v5.5')}{Pto(7.75, 10, 1.3)}</>),
  ojear: (t?: number) => S(t, <>{P('M2.75 10s2.6-4.25 7.25-4.25S17.25 10 17.25 10s-2.6 4.25-7.25 4.25S2.75 10 2.75 10z')}{P('M10 2.75v14.5')}</>),
  iman: (t?: number) => S(t, P('M4.5 3.5h3.25v6.75a2.25 2.25 0 0 0 4.5 0V3.5h3.25v6.75a5.5 5.5 0 0 1-11 0zM4.5 7h3.25M12.25 7h3.25')),
  enlace: (t?: number) => S(t, P('M8.6 11.4a3 3 0 0 0 4.25 0l2.6-2.6a3 3 0 0 0-4.25-4.25l-.7.7M11.4 8.6a3 3 0 0 0-4.25 0l-2.6 2.6a3 3 0 0 0 4.25 4.25l.7-.7')),
  desenlazar: (t?: number) => S(t, P('M12.1 10.65l1.35-1.35a3 3 0 0 0-4.25-4.25L7.85 6.4M7.9 9.35 6.55 10.7a3 3 0 0 0 4.25 4.25l1.35-1.35M3.5 3.5l13 13')),
  marcador: (t?: number) => S(t, P('M6.25 3.5h7.5a1 1 0 0 1 1 1v6.9a1 1 0 0 1-.33.74L10 16.25 5.58 12.14a1 1 0 0 1-.33-.74V4.5a1 1 0 0 1 1-1z')),
  entrada: (t?: number) => S(t, <>{P('M9.5 3.75H6.75a1 1 0 0 0-1 1v10.5a1 1 0 0 0 1 1H9.5')}{R('M10.5 7.4v5.2a.4.4 0 0 0 .64.32l3.47-2.6a.4.4 0 0 0 0-.64l-3.47-2.6a.4.4 0 0 0-.64.32z')}</>),
  salida: (t?: number) => S(t, <>{P('M10.5 3.75h2.75a1 1 0 0 1 1 1v10.5a1 1 0 0 1-1 1H10.5')}{R('M9.5 7.4v5.2a.4.4 0 0 1-.64.32l-3.47-2.6a.4.4 0 0 1 0-.64l3.47-2.6a.4.4 0 0 1 .64.32z')}</>),
  encajar: (t?: number) => S(t, P('M3.5 4.75v10.5M16.5 4.75v10.5M6.75 10h6.5M8.75 8 6.75 10l2 2M11.25 8l2 2-2 2')),
  ajustar: (t?: number) => S(t, P('M3 10h14M6 7l-3 3 3 3M14 7l3 3-3 3')),
  recortar: (t?: number) => S(t, P('M6 2.75v10.5a.75.75 0 0 0 .75.75h10.5M2.75 6h10.5a.75.75 0 0 1 .75.75v10.5')),
  // pistas y sus interruptores
  ojo: (t?: number) => S(t, <>{P(ojo)}{C(10, 10, 2.25)}</>),
  ojoNo: (t?: number) => S(t, <>{P('M8.3 5.2A7.6 7.6 0 0 1 10 5c4.65 0 7.25 5 7.25 5a12 12 0 0 1-2 2.6M12.1 12.2a2.25 2.25 0 0 1-3.2-3.15M5.7 6.4A12 12 0 0 0 2.75 10s2.6 5 7.25 5a7.3 7.3 0 0 0 3.6-.95')}{P('M3.5 3.5l13 13')}</>),
  candado: (t?: number) => S(t, <>{Rc(4.25, 8.75, 11.5, 8)}{P('M6.75 8.75V6.5a3.25 3.25 0 0 1 6.5 0v2.25')}</>),
  abierto: (t?: number) => S(t, <>{Rc(4.25, 8.75, 11.5, 8)}{P('M6.75 8.75V6.5a3.25 3.25 0 0 1 6.3-1.1')}</>),
  sonido: (t?: number) => S(t, <>{P(altavoz)}{P('M13 7.5a3.5 3.5 0 0 1 0 5M15.25 5.25a6.7 6.7 0 0 1 0 9.5')}</>),
  mudo: (t?: number) => S(t, <>{P(altavoz)}{P('M13.25 8l4 4M17.25 8l-4 4')}</>),
  auriculares: (t?: number) => S(t, P('M3.5 13.5V11a6.5 6.5 0 0 1 13 0v2.5M3.5 12.25h1.75a1 1 0 0 1 1 1v2.5a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1zM16.5 12.25h-1.75a1 1 0 0 0-1 1v2.5a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1z')),
  pistaVideo: (t?: number) => S(t, <>{Rc(3, 4.5, 14, 11)}{P('M6.5 4.5v11M13.5 4.5v11M3 10h3.5M13.5 10H17')}</>),
  pistaAudio: (t?: number) => S(t, P('M2.75 10h1.75l1.75-4.5 2.5 9 2.5-11 2.5 9 1.5-2.5h2')),
  pistaTexto: (t?: number) => S(t, <>{Rc(3, 3, 14, 14, 3)}{P('M7 7h6M10 7v6.25')}</>),
  // acciones generales
  mas: (t?: number) => S(t, P('M10 4.5v11M4.5 10h11')),
  menos: (t?: number) => S(t, P('M4.5 10h11')),
  nuevo: (t?: number) => S(t, <>{P('M11.25 3H6.25a1.5 1.5 0 0 0-1.5 1.5v11a1.5 1.5 0 0 0 1.5 1.5h7.5a1.5 1.5 0 0 0 1.5-1.5V7z')}{P('M11.25 3v4h4M10 9.25v5M7.5 11.75h5')}</>),
  puntos: (t?: number) => S(t, <>{Pto(10, 4.75, 1.35)}{Pto(10, 10, 1.35)}{Pto(10, 15.25, 1.35)}</>),
  puntosH: (t?: number) => S(t, <>{Pto(4.75, 10, 1.35)}{Pto(10, 10, 1.35)}{Pto(15.25, 10, 1.35)}</>),
  papelera: (t?: number) => S(t, P('M3.5 5.75h13M8 5.75V4.25a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 .75.75v1.5M5 5.75l.75 9.85a1.5 1.5 0 0 0 1.5 1.4h5.5a1.5 1.5 0 0 0 1.5-1.4L15 5.75M8.5 9v4.75M11.5 9v4.75')),
  subir: (t?: number) => S(t, P('M10 15.5v-11M5.5 9 10 4.5 14.5 9')),
  bajar: (t?: number) => S(t, P('M10 4.5v11M5.5 11l4.5 4.5 4.5-4.5')),
  exportar: (t?: number) => S(t, P('M10 12V3.5M6.5 7 10 3.5 13.5 7M4 11v3.5a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V11')),
  importar: (t?: number) => S(t, P('M10 3.5V12M6.5 8.5 10 12l3.5-3.5M4 11v3.5a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V11')),
  descargar: (t?: number) => S(t, P('M10 3.5v9M6.5 9l3.5 3.5L13.5 9M4.5 16.5h11')),
  copiar: (t?: number) => S(t, <>{Rc(7.25, 7.25, 9.25, 9.25)}{P('M12.75 7.25V5.5a2 2 0 0 0-2-2H5.5a2 2 0 0 0-2 2v5.25a2 2 0 0 0 2 2h1.75')}</>),
  duplicar: (t?: number) => S(t, <>{Rc(7.25, 7.25, 9.25, 9.25)}{P('M12.75 7.25V5.5a2 2 0 0 0-2-2H5.5a2 2 0 0 0-2 2v5.25a2 2 0 0 0 2 2h1.75M11.9 9.75v4.25M9.75 11.9H14')}</>),
  pegar: (t?: number) => S(t, <>{P('M7.25 4.75H6a1.5 1.5 0 0 0-1.5 1.5v9.25A1.5 1.5 0 0 0 6 17h8a1.5 1.5 0 0 0 1.5-1.5V6.25A1.5 1.5 0 0 0 14 4.75h-1.25')}{P(pinza)}</>),
  renombrar: (t?: number) => S(t, P('M12.25 4.75l3 3-8.5 8.5H3.75v-3zM10.25 6.75l3 3')),
  abrir: (t?: number) => S(t, P('M2.75 14.5V5.25a1.5 1.5 0 0 1 1.5-1.5h3.1l1.75 1.75h5.15a1.5 1.5 0 0 1 1.5 1.5v1.25M2.75 14.5l2.05-5.1a1.5 1.5 0 0 1 1.4-.9h10.2a.9.9 0 0 1 .84 1.24l-1.9 4.7a1.5 1.5 0 0 1-1.4.94H4.25a1.5 1.5 0 0 1-1.5-1.5z')),
  carpeta: (t?: number) => S(t, P('M2.75 6a1.5 1.5 0 0 1 1.5-1.5h3.1l1.75 1.75h6.65a1.5 1.5 0 0 1 1.5 1.5v6.75a1.5 1.5 0 0 1-1.5 1.5H4.25a1.5 1.5 0 0 1-1.5-1.5z')),
  buscar: (t?: number) => S(t, lupa),
  cerrar: (t?: number) => S(t, P('M5.5 5.5l9 9M14.5 5.5l-9 9')),
  ok: (t?: number) => S(t, P('M4.5 10.25l3.5 3.5 7.5-7.75')),
  restaurar: (t?: number) => S(t, P('M3.75 10a6.25 6.25 0 1 0 1.85-4.45L3.75 7.4M3.75 3.75V7.4H7.4')),
  inicio: (t?: number) => S(t, P('M3.5 8.75 10 3.5l6.5 5.25M5 7.6v7.9a1 1 0 0 0 1 1h2.5V12.5h3v4H14a1 1 0 0 0 1-1V7.6')),
  ajustes: (t?: number) => S(t, <>{P(rueda)}{C(10, 10, 2.25)}</>),
  ayuda: (t?: number) => S(t, <>{C(10, 10, 7)}{P('M8 8a2 2 0 1 1 2.75 1.85c-.45.2-.75.6-.75 1.1v.55')}{Pto(10, 13.75, 0.95)}</>),
  info: (t?: number) => S(t, <>{C(10, 10, 7)}{P('M10 9.25v4.5')}{Pto(10, 6.5, 0.95)}</>),
  advertencia: (t?: number) => S(t, <>{P('M8.7 3.9a1.5 1.5 0 0 1 2.6 0l5.95 10.35A1.5 1.5 0 0 1 15.95 16.5H4.05a1.5 1.5 0 0 1-1.3-2.25z')}{P('M10 8v3.25')}{Pto(10, 13.6, 0.95)}</>),
  // riel de la biblioteca
  medios: (t?: number) => S(t, <>{Rc(2.75, 4.25, 14.5, 11.5)}{R('M8.5 7.6v4.8a.4.4 0 0 0 .6.35l4-2.4a.4.4 0 0 0 0-.7l-4-2.4a.4.4 0 0 0-.6.35z')}</>),
  musica: (t?: number) => S(t, <>{P('M7.75 14.25V5.1a.75.75 0 0 1 .6-.73l7.5-1.5a.75.75 0 0 1 .9.73v9.15')}{C(5.75, 14.25, 2)}{C(14.75, 12.75, 2)}</>),
  sonidos: (t?: number) => S(t, P('M3.5 8.75v2.5M6.75 6.25v7.5M10 3.75v12.5M13.25 6.75v6.5M16.5 8.75v2.5')),
  imagenes: (t?: number) => S(t, <>{Rc(2.75, 3.75, 14.5, 12.5)}{P('M2.75 13.25l3.9-3.9a1 1 0 0 1 1.4 0l2.7 2.7M10 11.25l1.4-1.4a1 1 0 0 1 1.4 0l4.45 4.45')}{C(12.75, 7.5, 1.25)}</>),
  texto: (t?: number) => S(t, P('M4.5 5.75V4.5h11v1.25M10 4.5v11M7.75 15.5h4.5')),
  subtitulos: (t?: number) => S(t, <>{Rc(2.75, 4.25, 14.5, 11.5)}{P('M5.75 10.25h3.5M11.25 10.25h3M5.75 12.75h8.5')}</>),
  transiciones: (t?: number) => S(t, P('M3.5 5.1v9.8a.5.5 0 0 0 .8.4L10 10l-5.7-5.3a.5.5 0 0 0-.8.4zM16.5 5.1v9.8a.5.5 0 0 1-.8.4L10 10l5.7-5.3a.5.5 0 0 1 .8.4z')),
  efectos: (t?: number) => S(t, <>{P('M3.75 16.25 12 8')}{P(destello(14, 6, 3))}{P('M6.5 3.5v2M5.5 4.5h2M16.25 12v2M15.25 13h2')}</>),
  ia: (t?: number) => S(t, <>{P(destello(8.75, 9.5, 6))}{P(destello(15, 15, 2.25))}</>),
  transcripcion: (t?: number) => S(t, <>{P('M11.25 3H6.25a1.5 1.5 0 0 0-1.5 1.5v11a1.5 1.5 0 0 0 1.5 1.5h7.5a1.5 1.5 0 0 0 1.5-1.5V7z')}{P('M11.25 3v4h4M7.75 10.25h4.5M7.75 13.25h3')}</>),
  microfono: (t?: number) => S(t, <>{Rc(7.25, 2.75, 5.5, 9.5, 2.75)}{P('M4.75 9.75a5.25 5.25 0 0 0 10.5 0M10 15v2.25')}</>),
  inspector: (t?: number) => S(t, P('M3.5 6h6.5M14 6h2.5M3.5 14H6M10 14h6.5M12 4v4M8 12v4')),
  // visor y vista
  zona: (t?: number) => S(t, <>{Rc(3, 3, 14, 14, 2.5)}<rect x={6.25} y={6.25} width={7.5} height={7.5} rx={1} strokeDasharray="1.5 1.75" /></>),
  pantallaCompleta: (t?: number) => S(t, P('M3.5 7.5v-3a1 1 0 0 1 1-1h3M12.5 3.5h3a1 1 0 0 1 1 1v3M16.5 12.5v3a1 1 0 0 1-1 1h-3M7.5 16.5h-3a1 1 0 0 1-1-1v-3')),
  zoomMas: (t?: number) => S(t, <>{lupa}{P('M6.5 8.75h4.5M8.75 6.5V11')}</>),
  zoomMenos: (t?: number) => S(t, <>{lupa}{P('M6.5 8.75h4.5')}</>),
  formato: (t?: number) => S(t, <>{Rc(5.5, 2.75, 9, 14.5, 2)}{P('M8.75 14.5h2.5')}</>),
  monitor: (t?: number) => S(t, <>{Rc(2.5, 3.5, 15, 10.25)}{P('M7 16.75h6M10 13.75v3')}</>),
  teclado: (t?: number) => S(t, <>{Rc(2.5, 5, 15, 10)}{P('M5.75 8.25h0M8.6 8.25h0M11.4 8.25h0M14.25 8.25h0M6.75 11.75h6.5')}</>),
  // inspector
  velocidad: (t?: number) => S(t, <>{P('M3.4 14.75a7 7 0 1 1 13.2 0')}{P('M10 12.5l3.5-4')}{Pto(10, 12.5, 1.4)}</>),
  escala: (t?: number) => S(t, <>{Rc(3.5, 10.5, 6, 6, 1.5)}{P('M11.25 3.5h5.25v5.25M16.5 3.5l-5.25 5.25')}</>),
  posicion: (t?: number) => S(t, P('M10 3v14M3 10h14M8 5l2-2 2 2M8 15l2 2 2-2M5 8l-2 2 2 2M15 8l2 2-2 2')),
  rotacion: (t?: number) => S(t, P('M16 10a6 6 0 1 1-1.75-4.25M16 3.75V7.5h-3.75')),
  opacidad: (t?: number) => S(t, <>{C(10, 10, 6.75)}{R('M10 3.25a6.75 6.75 0 0 1 0 13.5z')}</>),
  mezcla: (t?: number) => S(t, P('M5 3.5v13M10 3.5v13M15 3.5v13M3.5 12.5h3M8.5 7h3M13.5 10.5h3')),
  bucle: (t?: number) => S(t, P('M4.5 9V8.25A3.25 3.25 0 0 1 7.75 5h8.5M13.75 2.5l2.5 2.5-2.5 2.5M15.5 11v.75A3.25 3.25 0 0 1 12.25 15h-8.5M6.25 17.5 3.75 15l2.5-2.5')),
  reloj: (t?: number) => S(t, reloj),
  recientes: (t?: number) => S(t, <>{P('M3.75 10a6.25 6.25 0 1 0 1.85-4.45L3.75 7.4M3.75 3.75V7.4H7.4')}{P('M10 7v3.25l2.25 1.5')}</>),
  // flechas pequeñas
  chevronAbajo: (t?: number) => S(t, P('M6 8l4 4 4-4')),
  golpe: (t?: number) => S(t, P('M10 2.75v3M10 14.25v3M2.75 10h3M14.25 10h3M4.9 4.9l2.1 2.1M13 13l2.1 2.1M4.9 15.1L7 13M13 7l2.1-2.1')),
  brillo: (t?: number) => S(t, P('M10 3c.6 3.2 1.8 4.4 5 5-3.2.6-4.4 1.8-5 5-.6-3.2-1.8-4.4-5-5 3.2-.6 4.4-1.8 5-5zM15.5 13.5c.25 1.2.8 1.75 2 2-1.2.25-1.75.8-2 2-.25-1.2-.8-1.75-2-2 1.2-.25 1.75-.8 2-2z')),
  subida: (t?: number) => S(t, P('M3 15.5c4 0 5-9 14-11M13.5 4h3.5v3.5')),
  bienMal: (t?: number) => S(t, P('M3 10.5l2.5 2.5L10 8.5M12 7.5l5 5M17 7.5l-5 5')),
  cursor: (t?: number) => S(t, P('M5 3.5l10 5.5-4.5 1.2 2.6 4.6-1.9 1-2.6-4.6L5 14.5z')),
  caja: (t?: number) => S(t, P('M3.5 6.5L10 3.25l6.5 3.25v7L10 16.75 3.5 13.5zM3.5 6.5L10 9.75l6.5-3.25M10 9.75v7')),
  bandera: (t?: number) => S(t, P('M5 17V3.5M5 4h9l-2 3 2 3H5')),
  estrella: (t?: number) => S(t, P('M10 3.2l2 4.3 4.6.5-3.4 3.1 1 4.6L10 13.4l-4.2 2.3 1-4.6L3.4 8l4.6-.5z')),
  chevronDerecha: (t?: number) => S(t, P('M8 6l4 4-4 4')),
  chevronIzquierda: (t?: number) => S(t, P('M12 6l-4 4 4 4')),
  chevronArriba: (t?: number) => S(t, P('M6 12l4-4 4 4')),
  punto: (t?: number) => S(t, Pto(10, 10, 2.5)),
  // vistas y orden
  cuadricula: (t?: number) => S(t, <>{Rc(3.5, 3.5, 5.25, 5.25, 1.5)}{Rc(11.25, 3.5, 5.25, 5.25, 1.5)}{Rc(3.5, 11.25, 5.25, 5.25, 1.5)}{Rc(11.25, 11.25, 5.25, 5.25, 1.5)}</>),
  lista: (t?: number) => S(t, <>{P('M7.75 5.5h8.75M7.75 10h8.75M7.75 14.5h8.75')}{Pto(4.25, 5.5)}{Pto(4.25, 10)}{Pto(4.25, 14.5)}</>),
  filtro: (t?: number) => S(t, P('M3.75 4.5h12.5a.5.5 0 0 1 .38.82L12 10.75v4.6a.5.5 0 0 1-.28.45l-2.5 1.25a.5.5 0 0 1-.72-.45v-5.85L3.37 5.32a.5.5 0 0 1 .38-.82z')),
  ordenar: (t?: number) => S(t, P('M6.5 4v12M3.75 13.25 6.5 16l2.75-2.75M13.5 16V4M10.75 6.75 13.5 4l2.75 2.75')),
  proyecto: (t?: number) => S(t, <>{P('M3.5 8.25h13v6.75a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z')}{P('M3.5 8.25l-.3-2.05a1 1 0 0 1 .84-1.13l10.7-1.6a1 1 0 0 1 1.13.84l.3 2M6.75 4.55l1.75 3.5M10.5 4l1.75 3.5')}</>),
  editar: (t?: number) => S(t, <>{Rc(2.75, 4, 7.5, 3, 1.5)}{Rc(5.75, 8.5, 9, 3, 1.5)}{Rc(2.75, 13, 5, 3, 1.5)}{P('M13.25 2.75v1.5M13.25 13v4.25')}</>),
  // la marca de Lua: tres pistas con clips de esquinas casi rectas (blanco, verde de Galicia y
  // arena) y el cabezal coral, que corta el clip verde en dos. Montar es cortar. Sobre el azul del Atlántico en
  // degradado. Es la variante para tamaños pequeños, la misma del icono de 16 a 32 px (logo en app\lua.ico)
  marca: (t?: number) => (
    <svg width={t ?? 18} height={t ?? 18} viewBox="0 0 256 256" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="mx-marca-f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#3A7DAE" /><stop offset="1" stopColor="#1F4E74" /></linearGradient>
      </defs>
      <rect width="256" height="256" rx="58" fill="url(#mx-marca-f)" />
      <rect x="46" y="58" width="92" height="44" rx="8" fill="#FFFFFF" />
      <rect x="86" y="120" width="54" height="44" rx="8" fill="#B5DEC5" />
      <rect x="172" y="120" width="38" height="44" rx="8" fill="#B5DEC5" />
      <rect x="46" y="182" width="70" height="44" rx="8" fill="#F5DDB3" />
      <path d="M139 40h34q4 0 4 4v11.75l-21 17.85-21-17.85V44q0-4 4-4z" fill="#FF9E86" />
      <rect x="148" y="59" width="16" height="157" rx="8" fill="#FF9E86" />
    </svg>
  ),
  // entrega: parar una exportación y las secuencias (un cuadro con su línea de tiempo debajo)
  parar: (t?: number) => S(t, Rc(5.5, 5.5, 9, 9, 1.75)),
  secuencia: (t?: number) => S(t, <>{Rc(3, 3.25, 14, 8.75, 2)}{P('M3 15.25h14M6.5 13.5v3.5M12 13.5v3.5')}</>),
  // visor: monitores de color, comparar con cortinilla y fijar una referencia
  ondas: (t?: number) => S(t, <>{Rc(2.75, 3.5, 14.5, 13, 2)}{P('M5.5 13.5l2.25-4 2 2.5 2.5-5.5 2.25 4')}</>),
  comparar: (t?: number) => S(t, <>{Rc(2.75, 3.5, 14.5, 13, 2)}{P('M10 2v16M6 10h1.5M12.5 10H14')}</>),
  chincheta: (t?: number) => S(t, <>{P('M7.5 3.25h5l-.75 4.5 2.5 2.75h-8.5l2.5-2.75z')}{P('M10 10.5v6.25')}</>),
  // medios: sincronizar por el sonido (dos ondas con una línea que las alinea) y multicámara
  sincronizar: (t?: number) => S(t, <>{P('M2.75 6.5h2l1.5-2.5 2 5 1.5-2.5h2.5M2.75 14.5h4l1.5-2.5 2 5 1.5-2.5h5.5')}{P('M8.25 2.75v14.5')}</>),
  camaras: (t?: number) => S(t, <>{Rc(2.75, 3.5, 6.5, 5.5, 1.5)}{Rc(10.75, 3.5, 6.5, 5.5, 1.5)}{Rc(2.75, 11, 6.5, 5.5, 1.5)}{Rc(10.75, 11, 6.5, 5.5, 1.5)}{Pto(6, 6.25, 1.2)}</>),
  // pulido: paleta para Apariencia en Preferencias (la rueda dentada es de Preferencias entera)
  paleta: (t?: number) => S(t, <>{P('M10 2.75a7.25 7.25 0 0 0 0 14.5c1.1 0 1.75-.7 1.75-1.6 0-.5-.25-.85-.5-1.15-.25-.3-.45-.6-.45-1.05 0-.85.7-1.45 1.55-1.45h1.6a3.3 3.3 0 0 0 3.3-3.3C17.25 5.6 14 2.75 10 2.75z')}{Pto(6.25, 9.25)}{Pto(8.25, 6)}{Pto(12, 6)}</>),
  // paneles plegables (línea): el marco de la ventana con el panel de un lado marcado
  panelIzq: (t?: number) => S(t, <>{Rc(3, 4, 14, 12)}{P('M8 4.5v11')}</>),
  panelDer: (t?: number) => S(t, <>{Rc(3, 4, 14, 12)}{P('M12 4.5v11')}</>),
  // máscaras: el clip con su máscara redonda, y el cuentagotas del croma
  mascara: (t?: number) => S(t, <>{Rc(3, 4, 14, 12)}{C(10, 10, 3.75)}</>),
  // color automático: la varita con sus destellos
  varita: (t?: number) => S(t, <>{P('M4 16 12.5 7.5')}{P('M11.25 6.25l2.5 2.5')}{P('M15 2.75v2.5M13.75 4h2.5M5.5 3.5v2M4.5 4.5h2M16 10.5v2M15 11.5h2')}</>),
  gotero: (t?: number) => S(t, <>{P('M12.6 3.9a1.9 1.9 0 0 1 2.7 2.7l-1.55 1.55.7.7-1.25 1.25-4.1-4.1 1.25-1.25.7.7z')}{P('M9.9 7.3 4.6 12.6a1.5 1.5 0 0 0-.4.75l-.45 2.9 2.9-.45a1.5 1.5 0 0 0 .75-.4l5.3-5.3')}</>),
  // texto: forma para explicar (un rectángulo y un círculo que se tocan) y guardar como plantilla
  forma: (t?: number) => S(t, <>{Rc(2.75, 2.75, 8.5, 8.5, 1.5)}{C(12.75, 12.75, 4.5)}</>),
  plantilla: (t?: number) => S(t, <>{Rc(3, 3, 14, 14, 2)}{P('M6 7h8M6 10.25h5M6 13.5h6.5')}</>),
  // smash: receta de montaje, fichas apiladas (un bloque que se repite)
  receta: (t?: number) => S(t, <>{P('M6.5 3.25h8.25a2 2 0 0 1 2 2v8.5')}{Rc(3.25, 6, 11, 11, 2)}{P('M6.25 9.75h5M6.25 13h3.5')}</>),
  // color: capa de ajuste, una capa encima de otras dos que cubre lo de debajo
  capaAjuste: (t?: number) => S(t, <>{P('M4 13.25 10 16.5l6-3.25')}{P('M10 3.5 16 6.75 10 10 4 6.75z')}{P('M4 10l6 3.25L16 10')}</>),
  // tiempo: curva con sus dos tiradores, reproducir al revés, clip compuesto (dos clips dentro de uno), separar
  // escenas (dos planos con el corte en medio) y seguir a la persona (la silueta dentro de las esquinas del encuadre)
  curvas: (t?: number) => S(t, <>{P('M3.5 16C9.5 16 10.5 4 16.5 4')}{P('M3.5 16h4M16.5 4h-4')}{Pto(3.5, 16, 1.4)}{Pto(16.5, 4, 1.4)}</>),
  invertir: (t?: number) => S(t, <>{P('M12.5 5.25v9.5L5.75 10z')}{P('M15.5 5.5v9')}</>),
  compuesto: (t?: number) => S(t, <>{Rc(2.75, 4, 14.5, 12, 2)}{Rc(5.25, 7, 6, 2.5, 1)}{Rc(8.75, 10.5, 6, 2.5, 1)}</>),
  escenas: (t?: number) => S(t, <>{Rc(2.75, 5, 6.25, 10, 1.5)}{Rc(11, 5, 6.25, 10, 1.5)}{P('M10 3v14')}</>),
  persona: (t?: number) => S(t, <>{C(10, 8.25, 2.5)}{P('M5.75 15.5c.7-2.3 2.2-3.5 4.25-3.5s3.55 1.2 4.25 3.5')}{P('M3 6.5V4a1 1 0 0 1 1-1h2.5M13.5 3H16a1 1 0 0 1 1 1v2.5M17 13.5V16a1 1 0 0 1-1 1h-2.5M6.5 17H4a1 1 0 0 1-1-1v-2.5')}</>),
  // móvil: las notas de la revisión que llegan del teléfono, un móvil con una línea de texto en la pantalla
  movil: (t?: number) => S(t, <>{Rc(5.25, 2.75, 9.5, 14.5, 2.25)}{P('M7.75 7h4.5M7.75 9.75h3')}{Pto(10, 14.5, 0.9)}</>),
};
