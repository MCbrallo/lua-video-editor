// Lua · el proyecto (lua.proyecto@1). Lo que se guarda en proyecto.json y lo que la IA
// escribirá más adelante. Tiempos de la secuencia en fotogramas enteros. `desde` es el tiempo de la fuente como pareja
// valor y tasa, como el RationalTime de OpenTimelineIO.
import type { Animacion } from '../motor/animaciones';
import type { AjustesRotulo, Clave, Ecualizador, TipoTransicion, ValoresParam } from '../motor/tipos';
import type { EntradaColor } from '../motor/color';
import type { Mascara } from '../motor/mascaras';
import type { Croma } from '../motor/croma';
import type { Correccion } from '../motor/colorClip';
import type { AnimTexto } from '../motor/textoAnim';
import type { Forma } from '../motor/formas';
import type { ModelosClip } from '../motor/modelos';
export type { AjustesRotulo };

export type TipoPista = 'video' | 'imagen' | 'texto' | 'subtitulos' | 'audio';
export type Papel = 'voz' | 'musica' | 'efectos' | 'ambiente';

export interface Pista {
  id: string;
  tipo: TipoPista;
  nombre: string;
  principal?: boolean;      // la primera de vídeo, con imán (sin huecos)
  iman?: boolean;           // solo en la principal: false apaga el imán (P) y deja huecos
  papel?: Papel;
  oculta?: boolean;
  bloqueada?: boolean;
  silenciada?: boolean;
  solo?: boolean;           // solo suenan las pistas de audio con solo, si hay alguna
  alto?: number;            // alto en la línea de tiempo, en píxeles
  color?: string;           // color propio; si no, el de su tipo
  /** audio: compresor de la pista (id de motor/dinamica.ts). La pista suena por el bus de su papel */
  dinamica?: string;
}

export interface Clip {
  id: string;
  pista: string;
  en: number;
  /** Foto en 3D: cómo se mueve la cámara dentro de esta foto. Necesita la geometría de su recurso */
  foto3d?: { mov: import('../motor/foto3d').Movimiento3D; cantidad: number; foco: 'sujeto' | 'cerca' | 'lejos' | 'cambio'; desenfoque: number; suave?: number };
  dur: number;
  recurso?: string;
  desde?: [number, number];
  enlace?: string;          // el clip de audio de un vídeo y al revés
  texto?: string;
  estilo?: string;          // id de un estilo
  /** dB. Con una clave, el volumen fijo. Con varias, el volumen que cambia: el tiempo de cada clave va en fotogramas
   *  de la fuente (segundos de la fuente por los f/s de la secuencia), así recortar o partir el clip no las mueve */
  volumen?: Clave[];
  fundidos?: [number, number];   // fotogramas
  eq?: Ecualizador;
  /** Recorte en fracción de cada lado (izquierda, arriba, derecha, abajo) */
  recorte?: [number, number, number, number];
  voltear?: { h?: boolean; v?: boolean };
  /** efectos de imagen en orden, cada uno con su intensidad de 0 a 1 (motor/efectos.ts) */
  efectos?: { tipo: string; intensidad: number; p?: ValoresParam }[];
  /** animación de entrada, salida y durante (motor/animaciones.ts) */
  animacion?: Animacion;
  /** Máscaras, modo de fusión (id de motor/fusion.ts, normal si no está) y croma, en vídeos e imágenes */
  mascaras?: Mascara[]; fusion?: string; croma?: Croma;
  /** Transición con el clip que acaba justo donde empieza este, centrada en el corte. dur en fotogramas */
  transicion?: { tipo: TipoTransicion; dur: number; p?: ValoresParam };
  /** Fotograma congelado: enseña siempre el fotograma de `desde` y no suena */
  congelado?: boolean;
  /** Velocidad (1 normal, 2 el doble de rápido). El clip lee dur·velocidad fotogramas de la fuente desde `desde` */
  velocidad?: number;
  /** Al cambiar la velocidad, el audio cambia de tono como una cinta (true) o lo conserva (por defecto) */
  cambiarTono?: boolean;
  /** Qué canal del audio suena (motor/tipos.ts, Canales). Sin él, los dos tal cual */
  canales?: 'ambos' | 'izq' | 'der' | 'izq2' | 'der2';
  /** Tono de sala: los huecos y los cortes de este clip se rellenan con su propio ruido de fondo, no con silencio */
  tono?: boolean;
  /** Ajustar bajo la voz (rider.ts): con qué valores se hizo, cómo quedó y la huella de la voz que había, para avisar
   *  si la voz cambia después */
  rider?: { objetivo: number; huecos: number; techo: number; huella: string; mediana: number; peor10: number; base: number };
  /** En un rótulo, x e y mueven el bloque desde donde lo pone su estilo (0,5 es no moverlo). `ancho` estira a lo
   *  ancho sobre la escala (escalar libre con Mayús en el visor) */
  transform?: { escala?: Clave[]; x?: Clave[]; y?: Clave[]; rot?: Clave[]; opacidad?: Clave[]; ancho?: Clave[];
    /** tráiler: inclinación en perspectiva en grados (motor/pintor.ts, capaPerspectiva) */
    rx?: Clave[]; ry?: Clave[] };
  /** Lo que se cambia de un rótulo encima de su estilo. Lo que no está, lo dice el estilo (motor/texto.ts) */
  rotulo?: AjustesRotulo;
  /** Animación de entrada y salida de un rótulo o una forma (motor/textoAnim.ts), con duraciones en fotogramas */
  animTexto?: AnimTexto;
  /** Una forma para explicar en una pista de rótulos, sin texto (motor/formas.ts) */
  forma?: Forma;
  /** cabos: la plantilla de texto de la que salió el rótulo, para enseñar su descripción y no la del estilo de debajo */
  plantilla?: { id: string; nombre: string; explica?: string };
  desactivado?: boolean;    // se queda en la línea de tiempo pero no se ve ni se oye (V)
  /** Enganche al clip de la principal que tiene debajo: [id, desplazamiento, dónde estaba ese clip]. Lo pone
   *  normalizar y sirve para que el clip siga a la principal cuando esta corre (ops.ts, enganche) */
  ancla?: [string, number, number];
  /** Cortes J y L, solo en el audio enlazado a un vídeo: cuántos fotogramas empieza antes (negativo) o después y
   *  acaba después (positivo) o antes que su vídeo. Sin él, el audio va justo con su vídeo */
  desfase?: [number, number];
  /** ia_chat: `fijado`, lo que puso la IA y el usuario cambió a mano. La IA no lo toca salvo que se le pida */
  por?: { autor: 'usuario' | 'ia'; motivo?: string; fijado?: boolean; /** el punch de una receta de estilo puso x e y para quedarse en la cara */ cara?: boolean };
  /** Solo en un audio enlazado que es de otro medio (el micro de un grupo sincronizado): fotogramas que su fuente va
   *  por delante de la del vídeo. Puede tener decimales, así el sonido no salta al cambiar de ángulo (medios) */
  fuenteDesfase?: number;
  /** Un trozo de un clip multicámara: de qué grupo sincronizado sale y qué ángulo enseña, 0 el primero (medios) */
  multicam?: { grupo: string; angulo: number };
  /** tiempo: velocidad en curva (proyecto/velocidad_curva.ts). `velocidad` guarda la media, así recortar y la
   *  regla del último fotograma van igual que con una constante */
  curvaVel?: CurvaVel;
  /** tiempo: clip compuesto, la secuencia de dentro (marcada `compuesto`) y sus fotogramas (proyecto/compuesto.ts) */
  compuesto?: { sec: string; dur: number };
  /** color: corrección de color (básico, HSL, curvas, ruedas y LUT), después del color de la cámara (motor/colorClip.ts) */
  correccion?: Correccion;
  /** modelos: arreglos preparados en la caché (parpadeo, ruido, estabilizar, cámara lenta suave), quitar el fondo y la
   *  zona seguida (motor/modelos.ts). Sin él, el clip como siempre */
  modelos?: ModelosClip;
  /** color: capa de ajuste, un clip sin medio en una pista de vídeo que pasa por su color y sus efectos todo lo que
   *  tiene debajo durante su tramo */
  ajuste?: boolean;
  /** voces: voz de teléfono o de radio con su intensidad (motor/voces.ts) */
  filtroVoz?: { tipo: 'telefono' | 'radio'; intensidad: number };
  /** voces: cuánto suena la voz separada y cuánto el resto, de 0 a 1 (Voz 1, fondo 0,2). Solo si el medio está separado */
  separar?: { voz: number; fondo: number };
}

/** tiempo: puntos [u, velocidad] a lo largo del clip (u de 0 a 1 en el tiempo de la secuencia). El sonido se
 *  apaga o suena con el tono cambiado, como una cinta */
export interface CurvaVel { tipo: string; puntos: [number, number][]; audio?: 'tono' | 'silencio' }

/** `dur`, en fotogramas, para un marcador que abarca un tramo (sin él, un punto) */
export interface Marcador { id: string; f: number; texto: string; color: string; autor: string; dur?: number }

export interface Formato {
  ancho: number;
  alto: number;
  fps: [number, number];
  fondo: string;
}

export interface SecuenciaP {
  /** El formato lo eligió alguien (al crear el proyecto o la IA): el primer vídeo ya no lo cambia */
  formatoElegido?: boolean;
  id: string;
  nombre: string;
  formato: Formato;
  pistas: Pista[];          // en el orden de la pantalla, de arriba abajo
  clips: Clip[];
  /** `buses`: volumen, silencio y compresor de cada bus (el papel de las pistas de audio). Los proyectos viejos no lo
   *  tienen y suenan como siempre: todo a 0 dB, sin silencio ni compresor */
  mezcla: { master: { lufs: number; pico_dbtp: number; ganancia_db?: number }; buses?: Partial<Record<Papel, { db?: number; silencio?: boolean; dinamica?: string }>> };
  marcadores: Marcador[];
  rango?: { en?: number; sal?: number };   // entrada y salida (I y O)
  subtitulos?: Subtitulos[];
  enganche?: boolean;       // false: rótulos, capas y efectos no siguen a la principal
  /** color del lienzo donde no llega el vídeo (#rrggbb), negro si no lo dice */
  fondo?: string;
  /** cierre: fundido a negro al final de la secuencia, imagen (con rótulos y subtítulos) y sonido a la vez.
   *  negro en fotogramas; acaba en negro y en silencio justo en el último fotograma */
  cierre?: { negro: number };
  /** tiempo: la de dentro de un clip compuesto, que no sale en la lista de secuencias (proyecto/compuesto.ts) */
  compuesto?: boolean;
}

export interface RecursoP {
  tipo: 'video' | 'audio' | 'imagen';
  /** Modo de la mejora de voz con el que suena (servidor/mejora_voz.py). Sin él, el audio original */
  mejoraVoz?: string;
  /** Foto en 3D: la geometría ya sacada de esta foto (servidor/foto3d.py), con su huella y la cercanía del sujeto */
  foto3d?: { huella: string; sujeto: number; v?: number };
  /** voces: el medio tiene su voz y su fondo separados en la caché, con este modelo (servidor/voces_separar.py) */
  separado?: string;
  nombre: string;
  ruta: string;
  huella: string;
  medidas: { ancho: number; alto: number; fps: number; duracion: number; tiene_audio: boolean; hdr?: boolean; rotacion?: number;
    /** curva y primarias de la cámara si los metadatos las dicen ('s-log3', 's-gamut3.cine' o 's-gamut3') */
    gamma?: string; primarias?: string };
  /** Entrada de color elegida a mano (si no, la de los metadatos) y cuánto se aplica la conversión (motor/color.ts) */
  color?: { entrada?: EntradaColor | 'normal'; intensidad?: number };
  /** Si es música de la biblioteca, su análisis (servidor\musica_analisis.py): tempo, primeros tiempos de compás en
   *  segundos de la fuente y el final real, donde la pieza ya ha caído */
  musica?: MusicaA;
  /** Carpeta de la pestaña Medios (id de Proyecto.carpetas). Sin ella, suelto */
  carpeta?: string;
  /** Etiqueta para separar tomas (ETIQUETAS en proyecto/medios.ts) */
  etiqueta?: string;
  /** tiempo: copia al revés del tramo de a a b segundos del medio `de`, hecha en la caché. No sale en Medios */
  invertido?: { de: string; a: number; b: number };
}
/** Una carpeta de la pestaña Medios */
export interface CarpetaM { id: string; nombre: string }
/** Un tramo guardado de un medio (subclip), en segundos de la fuente */
export interface Subclip { nombre: string; recurso: string; en: number; sal: number; carpeta?: string; etiqueta?: string }
/** Medios sincronizados. Cada miembro empieza `d` segundos después del principio del grupo. `audio` es el medio cuyo
 *  sonido manda (el micro si lo hay) */
export interface GrupoSync {
  nombre: string;
  miembros: { recurso: string; d: number }[];
  metodo: 'audio' | 'fecha';
  /** de 0 a 1, lo claro que salió el pico de la correlación */
  confianza?: number;
  audio: string;
}
export interface MusicaA { tempo?: number; metro?: number; downbeats: number[]; final?: number; final_claro?: boolean; tonalidad?: string }

/** Una palabra de la transcripción de un medio, en segundos de la fuente. `ini` y `fin`
 *  sirven para cortar (bordes generosos) e `ini_sub` y `fin_sub` para el subtítulo (ajustados a la voz).
 *  `oculta`, lo que suena y Whisper no escribió */
export interface PalabraT { id: string; t: string; ini: number; fin: number; ini_sub: number; fin_sub: number; oculta?: boolean; p?: number; /** lo que escribió Whisper, si el glosario lo corrigió */ g?: string }
export interface Transcripcion { esquema: 'montaxe.transcripcion@1'; idioma: string; duracion: number; palabras: PalabraT[] }

/** Una pista de subtítulos sacados de las palabras de la pista de voz `de`. Las claves de palabra son `recurso:palabra`.
 *  Los subtítulos no tienen tiempos propios (regla 4): salen de las palabras que suenan en la línea de tiempo */
export interface Subtitulos {
  pista: string;
  de: string;
  estilo: string;
  cambios?: Record<string, string>;     // texto corregido de una palabra
  enfasis?: string[];                   // palabras con el color de énfasis
  partir?: string[];                    // palabras que empiezan bloque
  unir?: string[];                      // palabras que nunca empiezan bloque
  quitar?: string[];                    // palabras que suenan pero no se escriben
  /** Dónde va el bloque en un formato que no es vertical (y, en % del alto), encima del estilo de
   *  el motor de antes, que está pensado para vertical. Lo pone la IA al montar en 16:9 o 1:1 (proyecto/ajuste_subtitulos.ts) */
  ajuste?: { y?: number };
}

export interface Proyecto {
  esquema: 'montaxe.proyecto@1';
  id: string;
  nombre: string;
  rev: number;
  creado: string;
  secuencias: SecuenciaP[];
  recursos: Record<string, RecursoP>;
  transcripciones?: Record<string, Transcripcion>;   // por recurso
  /** Secuencias borradas, con cuándo, para poder recuperarlas (entrega). La activa es siempre secuencias[0] */
  papeleraSecuencias?: (SecuenciaP & { borrada: string })[];
  /** Qué hacer con un vídeo de otra forma que la secuencia (horizontal en vertical o al revés). Sin él, se pregunta */
  encajeVideo?: 'encajar' | 'llenar';
  carpetas?: CarpetaM[];                            // pestaña Medios
  subclips?: Record<string, Subclip>;
  grupos?: Record<string, GrupoSync>;               // sincronizados por audio o por fecha
  /** kit de serie de las salidas (proyecto/salidas.ts). Va en las plantillas con el resto del proyecto */
  kit?: import('./salidas').KitSerie;
  /** El encargo, el último informe de la revisión y si quedó aprobado. Lo escribe
   *  servidor/ia_revision.py; sin él, un proyecto hecho a mano */
  ia?: { encargo?: string; informe?: string; estado?: 'aprobado' | 'sin_aprobar'; [k: string]: unknown };
}

/** Color de cada tipo de pista: fondo, borde y texto, pasteles distintos en claridad */
/** El color de cada clase de pista: fondo, borde y texto. Viven en estilos/base.css (--pista-*), así cambian con el tema */
export const COLOR: Record<string, [string, string, string]> = {
  principal: ['var(--pista-principal-f)', 'var(--pista-principal-b)', 'var(--pista-principal-t)'],
  video: ['var(--pista-video-f)', 'var(--pista-video-b)', 'var(--pista-video-t)'],
  texto: ['var(--pista-texto-f)', 'var(--pista-texto-b)', 'var(--pista-texto-t)'],
  subtitulos: ['var(--pista-subtitulos-f)', 'var(--pista-subtitulos-b)', 'var(--pista-subtitulos-t)'],
  voz: ['var(--pista-voz-f)', 'var(--pista-voz-b)', 'var(--pista-voz-t)'],
  musica: ['var(--pista-musica-f)', 'var(--pista-musica-b)', 'var(--pista-musica-t)'],
  efectos: ['var(--pista-efectos-f)', 'var(--pista-efectos-b)', 'var(--pista-efectos-t)'],
  ambiente: ['var(--pista-ambiente-f)', 'var(--pista-ambiente-b)', 'var(--pista-ambiente-t)'],
};
export const colorPista = (p: Pista) => (p.color && COLOR[p.color]) || (COLOR[p.principal ? 'principal' : p.tipo === 'audio' ? p.papel ?? 'efectos' : p.tipo] ?? COLOR.video);

let n = 0;
export const nuevoId = (pre: string) => `${pre}${Date.now().toString(36)}${(n++).toString(36)}`;

export function nuevoProyecto(nombre: string): Proyecto {
  return {
    esquema: 'montaxe.proyecto@1', id: nuevoId('p_'), nombre, rev: 0, creado: new Date().toISOString(), recursos: {},
    secuencias: [{
      id: 's1', nombre: 'Vertical', formato: { ancho: 1080, alto: 1920, fps: [30, 1], fondo: '#000000' },
      pistas: [
        { id: 'T1', tipo: 'texto', nombre: 'Rótulos' },
        { id: 'V1', tipo: 'video', nombre: 'Principal', principal: true },
        { id: 'A1', tipo: 'audio', nombre: 'Voz', papel: 'voz' },
        { id: 'A2', tipo: 'audio', nombre: 'Música', papel: 'musica' },
      ],
      clips: [], mezcla: { master: { lufs: -14, pico_dbtp: -1.5 } }, marcadores: [],
    }],
  };
}

export const fpsDe = (s: SecuenciaP) => s.formato.fps[0] / s.formato.fps[1];
export const segundosDesde = (c: Clip) => (c.desde ? c.desde[0] / c.desde[1] : 0);
export const velocidad = (c: Clip) => c.velocidad ?? 1;
export const duracionSecuencia = (s: SecuenciaP) => Math.max(0, ...s.clips.map((c) => c.en + c.dur));
