// Lua · plantillas de texto. Seis de serie, sobrias (título, sección, nombre y cargo, dato con fuente,
// cita y créditos), las formas para explicar y las que el usuario guarda desde un rótulo o una forma, con su letra,
// tamaño, color, caja, animación y posición. Una plantilla no es un estilo nuevo: es un clip de partida con un estilo
// debajo y lo cambiado encima (Clip.rotulo), así un proyecto viejo no cambia y la plantilla se edita después
// como cualquier rótulo. Las propias viven en el servidor (servidor/srv_texto.py) y valen para todos los proyectos.
import type { AjustesRotulo, Clave, EstiloRotulo, Transform } from '../motor/tipos';
import type { AnimTexto, PasoTexto } from '../motor/textoAnim';
import { FORMAS, type Forma } from '../motor/formas';
import { valor } from '../motor/curvas';
import { api } from '../api';
import { nuevoId, type Clip, type SecuenciaP } from './modelo';
import { clip as buscar, normalizar, ponerTexto } from './ops';

/** Un paso de animación con su duración en segundos (la plantilla vale para cualquier cadencia) */
export type PasoS = Omit<PasoTexto, 'dur'> & { s: number };
export interface Plantilla {
  id: string;
  nombre: string;
  explica?: string;
  propia?: boolean;
  texto?: string;
  estilo?: string;
  rotulo?: AjustesRotulo;
  /** posición fija, como la transformación del clip sin claves (x e y desde donde pone el bloque su estilo) */
  pos?: { x?: number; y?: number; escala?: number; rot?: number; opacidad?: number; ancho?: number };
  anim?: { entra?: PasoS; sale?: PasoS };
  forma?: Forma;
  /** segundos */
  dur: number;
}

// ---- de serie ---------------------------------------------------------------------------------------------------

// Todas parten de «etiqueta» (Montserrat Bold, sombra corta, sin animación) y cambian la letra. Son letras
// que ya traen los estilos, así están cargadas siempre
const BASE = 'etiqueta';
const SERIF = 'fonts/estudio/InstrumentSerif-Regular.ttf', MEDIA = 'fonts/estudio/Montserrat-Medium.ttf';
const GRIS = '#D7DEE5';
/** tam: sobre la letra del estilo; x e y: dónde va el bloque (o su borde, si va anclado), en fracciones del lienzo */
interface Sitio { tam: number; x: number; y: number }
interface DeSerie { id: string; nombre: string; explica: string; texto: string; rotulo: AjustesRotulo; v: Sitio; h: Sitio; anim: Plantilla['anim']; dur: number }

export const DE_SERIE: DeSerie[] = [
  { id: 'titulo', nombre: 'Título', explica: 'El título del vídeo, en serifa fina y al centro', texto: 'Título del vídeo',
    rotulo: { fuente: SERIF }, v: { tam: 2.9, x: 0.5, y: 0.42 }, h: { tam: 4, x: 0.5, y: 0.45 },
    anim: { entra: { tipo: 'subir', s: 0.7 }, sale: { tipo: 'aparecer', s: 0.4 } }, dur: 4 },
  { id: 'seccion', nombre: 'Sección', explica: 'Para abrir una parte del vídeo, arriba a la izquierda y subrayado', texto: 'Primera parte',
    rotulo: { alinear: 'izquierda', anclar: true }, v: { tam: 1.8, x: 0.09, y: 0.16 }, h: { tam: 1.9, x: 0.07, y: 0.12 },
    anim: { entra: { tipo: 'trazo', s: 0.8 }, sale: { tipo: 'aparecer', s: 0.3 } }, dur: 3 },
  { id: 'nombre', nombre: 'Nombre y cargo', explica: 'Quién habla y a qué se dedica, abajo a la izquierda', texto: 'Nombre Apellido\nCargo o profesión',
    rotulo: { alinear: 'izquierda', anclar: true, ultima: { tam: 0.7, color: GRIS, fuente: MEDIA }, separacion: 0.4 },
    v: { tam: 1.9, x: 0.09, y: 0.69 }, h: { tam: 1.8, x: 0.07, y: 0.82 },
    anim: { entra: { tipo: 'deslizar', s: 0.5, curva: 'salida_rapida' }, sale: { tipo: 'aparecer', s: 0.35 } }, dur: 4 },
  // Dos rótulos de nombre más (con caja, para fondos movidos, y de documental, con serifa) y el contador
  { id: 'nombre_caja', nombre: 'Nombre en caja', explica: 'Nombre y cargo sobre una caja oscura: se lee encima de cualquier fondo', texto: 'Nombre Apellido\nCargo o profesión',
    rotulo: { alinear: 'izquierda', anclar: true, caja: { color: '#101418', opacidad: 0.78 }, ultima: { tam: 0.66, color: GRIS, fuente: MEDIA }, separacion: 0.35, anchoMax: 0.8 },
    v: { tam: 1.7, x: 0.08, y: 0.7 }, h: { tam: 1.6, x: 0.06, y: 0.82 },
    anim: { entra: { tipo: 'deslizar', s: 0.45, curva: 'salida_rapida' }, sale: { tipo: 'aparecer', s: 0.3 } }, dur: 4 },
  { id: 'nombre_doc', nombre: 'Nombre de documental', explica: 'Nombre en serifa y cargo debajo, más pequeño. Sobrio, para entrevistas', texto: 'Nombre Apellido\nCargo o profesión',
    rotulo: { fuente: SERIF, alinear: 'izquierda', anclar: true, ultima: { tam: 0.5, color: GRIS, fuente: MEDIA, espaciado: 0.04 }, separacion: 0.45, anchoMax: 0.8 },
    v: { tam: 2.1, x: 0.09, y: 0.72 }, h: { tam: 2, x: 0.07, y: 0.83 },
    anim: { entra: { tipo: 'aparecer', s: 0.6, curva: 'entrada_salida' }, sale: { tipo: 'aparecer', s: 0.4 } }, dur: 4 },
  { id: 'contador', nombre: 'Contador', explica: 'Una cifra que sube desde cero hasta la suya. Cambia el número y la unidad', texto: '1.250 km',
    rotulo: { fuente: SERIF }, v: { tam: 5.5, x: 0.5, y: 0.44 }, h: { tam: 6, x: 0.5, y: 0.45 },
    anim: { entra: { tipo: 'contar', s: 1.6, curva: 'salida_rapida' }, sale: { tipo: 'aparecer', s: 0.35 } }, dur: 4 },
  { id: 'dato', nombre: 'Dato con fuente', explica: 'Una cifra grande y de dónde sale, debajo y pequeño', texto: '73 %\nFuente: INE, 2025',
    rotulo: { fuente: SERIF, ultima: { tam: 0.17, color: '#E3E7EB', fuente: MEDIA }, separacion: 0.55 },
    v: { tam: 6, x: 0.5, y: 0.44 }, h: { tam: 6.5, x: 0.5, y: 0.45 },
    anim: { entra: { tipo: 'borroso', s: 0.6 }, sale: { tipo: 'aparecer', s: 0.35 } }, dur: 4 },
  { id: 'cita', nombre: 'Cita', explica: 'Una frase entre comillas y quién la dijo', texto: '«Lo que no se mide\nno se puede mejorar»\nNombre Apellido',
    rotulo: { fuente: SERIF, ultima: { tam: 0.5, color: GRIS, fuente: MEDIA }, separacion: 0.25 },
    v: { tam: 2.3, x: 0.5, y: 0.45 }, h: { tam: 2.8, x: 0.5, y: 0.45 },
    anim: { entra: { tipo: 'palabras', s: 1.4 }, sale: { tipo: 'aparecer', s: 0.4 } }, dur: 5 },
  { id: 'creditos', nombre: 'Créditos finales', explica: 'Quién hizo qué, al centro, para el final', texto: 'Guion y montaje\nNombre Apellido\n\nMúsica\nTítulo de la pieza',
    rotulo: { fuente: MEDIA, separacion: 0.55 }, v: { tam: 1.3, x: 0.5, y: 0.5 }, h: { tam: 1.6, x: 0.5, y: 0.5 },
    anim: { entra: { tipo: 'aparecer', s: 0.8, curva: 'entrada_salida' }, sale: { tipo: 'aparecer', s: 0.8, curva: 'entrada_salida' } }, dur: 6 },
];

/** Una plantilla de serie para un lienzo vertical u horizontal. La y del estilo se descuenta, porque la posición del
 *  rótulo mueve el bloque desde donde lo pone su estilo */
function deSerie(d: DeSerie, vertical: boolean, estilos: Map<string, EstiloRotulo>): Plantilla {
  const s = vertical ? d.v : d.h, E = estilos.get(BASE);
  const yE = (E?.posicion_y_pct ?? 40) / 100;
  return { id: `serie:${d.id}`, nombre: d.nombre, explica: d.explica, texto: d.texto, estilo: BASE, rotulo: { ...d.rotulo, tam: s.tam },
    pos: { x: s.x, y: s.y - yE + 0.5 }, anim: d.anim, dur: d.dur };
}

/** Las formas como plantillas: en el centro, con el trazo que se dibuja. «<tipo>_mano» es la misma dibujada a mano */
const A_MANO = ['flecha', 'elipse', 'rect', 'linea'];
function deForma(id: string): Plantilla | null {
  const mano = id.endsWith('_mano'), F0 = FORMAS.find((x) => x.id === id.replace(/_mano$/, ''));
  if (!F0) return null;
  const F = mano ? { ...F0, id: id as typeof F0.id, nombre: `${F0.id === 'elipse' ? 'Círculo' : F0.nombre} a mano`, explica: `${F0.explica}. Dibujada a mano, como con un rotulador sobre la imagen`, forma: { ...F0.forma, mano: true, semilla: 3 } } : F0;
  // la barra de progreso va abajo y dura lo de un short: se alarga o se acorta como cualquier clip
  if (F.id === 'progreso') return { id: 'forma:progreso', nombre: F.nombre, explica: F.explica, forma: { ...F.forma }, pos: { y: 0.985 }, dur: 30 };
  // smash: la mancha y el fondo no tienen trazo que dibujar. Entran con el corte
  if (F.id === 'mancha' || F.id === 'fondo') return { id: `forma:${F.id}`, nombre: F.nombre, explica: F.explica, forma: { ...F.forma }, dur: 3 };
  // el mapa dura lo que tarda en acercarse y quedarse un momento quieto
  if (F.id === 'mapa') return { id: 'forma:mapa', nombre: F.nombre, explica: F.explica, forma: { ...F.forma }, anim: { entra: { tipo: 'aparecer', s: 0.4 }, sale: { tipo: 'aparecer', s: 0.4 } }, dur: 5 };
  return { id: `forma:${F.id}`, nombre: F.nombre, explica: F.explica, forma: { ...F.forma }, anim: { entra: { tipo: 'trazo', s: 0.6 }, sale: { tipo: 'aparecer', s: 0.3 } }, dur: 3 };
}

// ---- las propias ------------------------------------------------------------------------------------------------

let propias: Plantilla[] = [];
let carga: Promise<void> | null = null;
const oyentes = new Set<() => void>();
const avisar = () => oyentes.forEach((f) => f());
export const escucharPropias = (f: () => void) => { oyentes.add(f); return () => { oyentes.delete(f); }; };
export const listaPropias = () => propias;

export function cargarPropias(): Promise<void> {
  if (!carga) carga = api<{ plantillas: Plantilla[] }>('/api/plantillas_texto').then((r) => { propias = r.plantillas ?? []; avisar(); }).catch(() => { carga = null; });
  return carga;
}

async function guardarPropias(lista: Plantilla[]) {
  const antes = propias;
  propias = lista; avisar();
  try { await api('/api/plantillas_texto', { plantillas: lista }, 'PUT'); }
  catch (e) { propias = antes; avisar(); throw e; }
}
export const anadirPropia = (p: Plantilla) => guardarPropias([...propias, p]);
export const quitarPropia = (id: string) => guardarPropias(propias.filter((x) => x.id !== id));
export const renombrarPropia = (id: string, nombre: string) => guardarPropias(propias.map((x) => (x.id === id ? { ...x, nombre } : x)));

/** Cualquier plantilla por su id: «serie:…», «forma:…» o «propia:…» */
export function plantillaPorId(id: string, vertical: boolean, estilos: Map<string, EstiloRotulo>): Plantilla | null {
  const [t, k] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)];
  if (t === 'serie') { const d = DE_SERIE.find((x) => x.id === k); return d ? deSerie(d, vertical, estilos) : null; }
  if (t === 'forma') return deForma(k);
  return propias.find((x) => x.id === id) ?? null;
}
export const plantillasDeSerie = (vertical: boolean, estilos: Map<string, EstiloRotulo>) => DE_SERIE.map((d) => deSerie(d, vertical, estilos));
export const plantillasForma = () => [...FORMAS.map((F) => deForma(F.id)!), ...A_MANO.map((t) => deForma(`${t}_mano`)!)];

// ---- de la plantilla al clip y al revés ---------------------------------------------------------------------------

const P_TR = ['x', 'y', 'escala', 'rot', 'opacidad', 'ancho'] as const;

/** Lo que pone una plantilla en un clip, con las duraciones en fotogramas */
export function camposDe(pl: Plantilla, fps: number): Pick<Clip, 'texto' | 'estilo' | 'rotulo' | 'transform' | 'animTexto' | 'forma' | 'dur'> {
  const dur = Math.max(1, Math.round(pl.dur * fps));
  // una animación nunca pasa de la mitad del clip
  const paso = (p?: PasoS): PasoTexto | undefined => {
    if (!p) return undefined;
    const { s, ...resto } = p;
    return { ...resto, dur: Math.max(1, Math.min(Math.floor(dur / 2), Math.round(s * fps))) };
  };
  const anim: AnimTexto | undefined = pl.anim && (pl.anim.entra || pl.anim.sale) ? { ...(pl.anim.entra ? { entra: paso(pl.anim.entra) } : {}), ...(pl.anim.sale ? { sale: paso(pl.anim.sale) } : {}) } : undefined;
  const tr: Transform = {};
  for (const k of P_TR) if (pl.pos?.[k] !== undefined) tr[k] = [[0, pl.pos[k]!]] as Clave[];
  return {
    dur,
    ...(pl.forma ? { forma: structuredClone(pl.forma) } : { texto: pl.texto ?? 'Escribe aquí', ...(pl.estilo ? { estilo: pl.estilo } : {}) }),
    ...(pl.rotulo && !pl.forma ? { rotulo: structuredClone(pl.rotulo) } : {}),
    ...(Object.keys(tr).length ? { transform: tr } : {}),
    ...(anim ? { animTexto: anim } : {}),
  };
}

/** Pone una plantilla en el fotograma f, en la pista de rótulos pid si vale o en la primera. Devuelve el id del clip */
export function ponerPlantilla(s: SecuenciaP, pl: Plantilla, f: number, fps: number, pid?: string): string {
  // ponerTexto busca la pista y el hueco; después se pone lo de la plantilla y se reparte otra vez (normalizar) por si
  // con su duración choca con lo que hay detrás
  const id = ponerTexto(s, pl.estilo ?? '', pl.texto ?? '', f, fps, pid);
  const c = buscar(s, id)!;
  const x = camposDe(pl, fps);
  delete c.texto; delete c.estilo;
  Object.assign(c, x);
  // cabos: el rótulo recuerda su plantilla, así el inspector enseña su descripción y no la del estilo «etiqueta»
  if (!pl.forma) c.plantilla = { id: pl.id, nombre: pl.nombre, ...(pl.explica ? { explica: pl.explica } : {}) };
  normalizar(s);
  return id;
}

/** Una plantilla propia sacada de un clip: su texto o su forma, su aspecto, la posición donde está al principio del
 *  clip (sin claves), la animación de texto y la duración */
export function plantillaDeClip(c: Clip, fps: number, nombre: string): Plantilla {
  const pos: NonNullable<Plantilla['pos']> = {};
  const tr = c.transform as Record<string, Clave[] | undefined> | undefined;
  for (const k of P_TR) if (tr?.[k]?.length) pos[k] = Math.round(valor(tr[k], 0, 0) * 10000) / 10000;
  const seg = (p?: PasoTexto): PasoS | undefined => { if (!p) return undefined; const { dur, ...r } = p; return { ...r, s: Math.round((dur / fps) * 100) / 100 }; };
  const a = c.animTexto;
  return {
    id: nuevoId('propia:'), nombre, propia: true, dur: Math.round((c.dur / fps) * 100) / 100,
    ...(c.forma ? { forma: structuredClone(c.forma) } : { texto: c.texto ?? '', ...(c.estilo ? { estilo: c.estilo } : {}) }),
    ...(c.rotulo ? { rotulo: structuredClone(c.rotulo) } : {}),
    ...(Object.keys(pos).length ? { pos } : {}),
    ...(a && (a.entra || a.sale) ? { anim: { ...(a.entra ? { entra: seg(a.entra) } : {}), ...(a.sale ? { sale: seg(a.sale) } : {}) } } : {}),
  };
}
