// Lua · tipos del motor. Es la lista ya resuelta de lo que se pinta y suena, que sale de compilar el proyecto
// (proyecto/compilar.ts). El motor no sabe de pistas ni de selección.
// Tiempos de la secuencia en fotogramas enteros. Fotogramas clave [f, valor, curva] relativos al inicio del clip.

export type Curva = 'lineal' | 'mantener' | 'ease_in' | 'ease_out' | 'ease_in_out' | 'ease_out_cubic' | 'ease_in_cubic' | 'ease_out_back'
  | 'ease_in_out_cubic' | 'ease_out_expo' | 'ease_out_elastic' | 'ease_out_bounce' | 'resorte'
  // curvas cúbicas con nombre (Bézier, como en CSS y After Effects): suave, salida rápida, entrada y salida
  | 'suave' | 'salida_rapida' | 'entrada_salida'
  // tiempo: Bézier a mano del editor de curvas, «b:x1,y1,x2,y2» como cubic-bezier() de CSS
  | `b:${string}`;
import type { Animacion } from './animaciones';
import type { EntradaColor } from './color';
import type { Mascara } from './mascaras';
import type { Croma } from './croma';
import type { ClipAjuste, Correccion } from './colorClip';
import type { AnimTexto } from './textoAnim';
import type { ClipForma } from './formas';
export type Clave = [number, number] | [number, number, Curva];
/** Parámetros con nombre de un efecto o una transición (motor/efectosParams.ts): cada uno con sus claves. Una sola
 *  clave es un valor fijo. Los tiempos van desde el principio del clip (efectos) o de la transición */
export type ValoresParam = Record<string, Clave[]>;

export interface Transform {
  escala?: Clave[];
  x?: Clave[];            // centro en fracción del ancho del lienzo
  y?: Clave[];
  rot?: Clave[];          // grados
  opacidad?: Clave[];
  /** estirado a lo ancho sobre la escala (1 sin estirar) */
  ancho?: Clave[];
  /** tráiler: inclinación en perspectiva, en grados. rx vuelca hacia atrás (arriba se aleja), ry gira a un lado
   *  (la derecha se aleja). Con las dos a cero la capa se pinta plana, como siempre (Pintor.capa) */
  rx?: Clave[];
  ry?: Clave[];
}

export interface Recurso {
  id: string;
  nombre: string;
  medidas: { ancho: number; alto: number; fps: number; duracion: number; tiene_audio: boolean };
}

export interface ClipVideo {
  id: string;
  recurso: string;
  en: number;             // fotograma de la secuencia donde empieza
  dur: number;            // fotogramas
  desde: number;          // segundo de la fuente donde empieza
  vel?: number;           // velocidad: cada segundo de la secuencia lee vel segundos de la fuente (0, congelado)
  transform?: Transform;
  z?: number;             // orden de la capa, de abajo arriba
  /** recorte en fracción de cada lado del fotograma: izquierda, arriba, derecha, abajo */
  recorte?: [number, number, number, number];
  voltear?: { h?: boolean; v?: boolean };
  /** transición con el clip de antes (entra) o con el de después (sale), centrada en el corte, en fotogramas */
  entra?: { tipo: TipoTransicion; dur: number; p?: ValoresParam };
  sale?: { tipo: TipoTransicion; dur: number; p?: ValoresParam };
  /** último segundo de la fuente que se puede leer (si una transición pide más, se queda en el último fotograma) */
  fuenteMax?: number;
  /** tiempo: velocidad en curva, los segundos de la fuente leídos en cada fotograma del clip (motor/tiempo_curva.ts) */
  tabla?: number[];
  /** efectos de imagen en orden (motor/efectos.ts) */
  efectos?: { tipo: string; intensidad: number; p?: ValoresParam }[];
  /** animación de entrada, salida y durante (motor/animaciones.ts) */
  animacion?: Animacion;
  /** entrada de color de la cámara (S-Log3), que pasa a Rec. 709 antes de los efectos (motor/color.ts) */
  color?: { entrada: EntradaColor; intensidad: number };
  /** máscaras, modo de fusión y croma (motor/mascaras.ts, fusion.ts y croma.ts) */
  mascaras?: Mascara[]; fusion?: string; croma?: Croma;
  /** corrección de color del clip, después de la entrada de la cámara y antes de los efectos (motor/colorClip.ts) */
  correccion?: Correccion;
}

export type TipoBasico = 'fundido' | 'negro' | 'blanco' | 'izquierda' | 'derecha' | 'arriba' | 'abajo' | 'zoom' | 'giro';
/** Una de las básicas o el id de una de transicionesGL */
export type TipoTransicion = TipoBasico | (string & {});

/** Una imagen fija (Biblioteca\Imágenes) como capa: cubre el lienzo como un vídeo, con su transformación */
export interface ClipImagen { id: string; url: string; en: number; dur: number; /** foto en 3D (motor/foto3d.ts) */ foto3d?: import('./foto3d').Foto3D; transform?: Transform; z?: number; mascaras?: Mascara[]; fusion?: string; croma?: Croma; efectos?: { tipo: string; intensidad: number; p?: ValoresParam }[]; animacion?: Animacion; correccion?: Correccion }

export interface ClipTexto {
  id: string;
  en: number;
  dur: number;
  texto: string;
  estilo: EstiloRotulo | EstiloTexto;
  z?: number;
  /** posición, escala, giro y opacidad. x e y mueven el bloque desde donde lo pone el estilo (0,5 es no moverlo) */
  transform?: Transform;
  /** lo cambiado encima del estilo */
  ajustes?: AjustesRotulo;
  /** animación de entrada y salida propia del texto (motor/textoAnim.ts). Sustituye a la del estilo */
  anim?: AnimTexto;
}

/** Lo que se cambia de un rótulo encima de su estilo. `tam` multiplica el alto de letra del estilo */
export interface AjustesRotulo {
  color?: string;
  fuente?: string;
  tam?: number;
  alinear?: 'izquierda' | 'centro' | 'derecha';
  caja?: { color: string; opacidad: number };
  /** texto: la última línea con otro tamaño (sobre el de las demás), color o letra, para
   *  nombre y cargo, dato y fuente o cita y autor. Solo cuenta con dos líneas o más */
  ultima?: { tam?: number; color?: string; fuente?: string; degradado?: string; inclinar?: number; espaciado?: number; contorno?: { px: number; color: string };
    contorno2?: { px: number; color: string }; extrusion?: { px: number; angulo: number; color: string; degradado?: string }; sombra?: { dx: number; dy: number; blur: number; alpha: number; color: string } };
  /** aire entre líneas en fracción del alto de la siguiente. Sin él, se solapan un 30 % */
  separacion?: number;
  /** con alinear a un lado, ese borde se queda quieto y el texto crece hacia el otro (rótulos de nombre) */
  anclar?: boolean;
  /** smash: el aspecto de la letra encima del estilo. degradado es el color de abajo (arriba va el color),
   *  inclinar en grados (positivo, hacia la derecha), espaciado entre letras en fracción del alto de la letra,
   *  contorno y sombra en píxeles con 1080 de alto */
  degradado?: string;
  inclinar?: number;
  espaciado?: number;
  contorno?: { px: number; color: string };
  sombra?: { dx: number; dy: number; blur: number; alpha: number; color: string };
  /** arte de palabra. Un segundo contorno por fuera del primero, y una
   *  extrusión, la letra repetida hacia un ángulo hasta px (con 1080 de alto), que hace de sombra larga o de bloque 3D */
  contorno2?: { px: number; color: string };
  extrusion?: { px: number; angulo: number; color: string; degradado?: string };
  /** ancho máximo del bloque en fracción del ancho del lienzo: si no cabe, la letra encoge (nombres largos) */
  anchoMax?: number;
  /** tráiler: palabras en otro color dentro del mismo rótulo. Las palabras se cuentan desde 0 en todo el texto,
   *  como en el subrayado y el resaltador (motor/textoAnim.ts) */
  acento?: { palabras: number[]; color: string };
}

export interface ClipAudio {
  id: string;
  recurso: string;
  en: number;
  dur: number;
  desde: number;
  volumen_db?: number;
  /** Volumen que cambia (Ajustar bajo la voz, o a mano): claves en fotogramas desde el principio del clip, en dB.
   *  Con una sola clave vale volumen_db */
  volumen?: Clave[];
  fundidos?: [number, number];   // fotogramas
  eq?: Ecualizador;
  /** Velocidad a la que suena el búfer (cambia el tono, como una cinta). La velocidad que conserva el tono no pasa por
   *  aquí: el clip apunta a un búfer ya estirado («rid@1.5») y suena a 1 */
  vel?: number;
  /** audio: pista y bus por donde suena (voz, musica, efectos, ambiente), qué canales usa y si los huecos se
   *  rellenan con su ruido de fondo (motor/audio.ts) */
  pista?: string;
  bus?: string;
  canales?: Canales;
  tono?: boolean;
  /** tiempo: velocidad en curva, la misma tabla del vídeo; suena con el tono cambiado (motor/tiempo_curva.ts) */
  curva?: number[];
  /** voces: voz de teléfono o de radio (motor/voces.ts) */
  filtroVoz?: FiltroVoz;
}
/** voces: un filtro de voz sin modelo, con su intensidad de 0 a 1 */
export type TipoFiltroVoz = 'telefono' | 'radio';
export interface FiltroVoz { tipo: TipoFiltroVoz; intensidad: number }

/** Qué canal suena de un audio: los dos, solo uno en su lado, o uno pasado a los dos lados (micrófonos inalámbricos
 *  de dos personas, cada una en un lado) */
export type Canales = 'ambos' | 'izq' | 'der' | 'izq2' | 'der2';
/** Volumen, silencio y compresor (id de dinamica.ts) de un bus o de una pista */
export interface MezclaBus { db?: number; silencio?: boolean; dinamica?: string }

/** Ecualizador de un clip de audio. Ganancias en dB de tres bandas (graves en estantería a 150 Hz, medios en campana
 *  a 2,5 kHz, agudos en estantería a 7 kHz) y un filtro de paso alto opcional para quitar el retumbe */
export interface Ecualizador { graves: number; medios: number; agudos: number; paso_alto?: number }

export interface EstiloTexto {
  fuente: string;          // nombre de familia ya cargada con FontFace
  alto_pct: number;        // alto de la letra en % del alto del lienzo
  color: string;
  contorno_px: number;     // a 1080 de ancho
  contorno_color: string;
  sombra_blur: number;
  sombra_dy: number;
  sombra_alpha: number;
  y_pct: number;           // centro vertical
  max_ancho_pct: number;
  mayusculas: boolean;
}

/** Un estilo tal cual está en app\estilos\*.json. Los rótulos se dibujan como `Rotulo` del
 *  compositor (texto.ts lo copia), así que el mismo estilo sale igual en los dos. */
export interface EstiloRotulo {
  id: string;
  rotulo: true;
  fuente: string;                  // fonts/estudio/Montserrat-Black.ttf
  fuente_activa?: string;
  fuente_inactiva?: string;
  alto_pct: number;
  mayusculas?: boolean;
  minusculas?: boolean;
  sin_puntuacion?: boolean;
  color: string;
  opacidad?: number;
  contorno?: { px: number; color?: string };
  sombra?: { blur?: number; dy?: number; dx?: number; alpha?: number; color?: string };
  max_ancho_pct?: number;
  interlinea?: number;
  espacio?: number;
  posicion_y_pct?: number;
  ajustar_ancho?: boolean;
  ancho_pct?: number;
  alto_max_pct?: number;
  una_linea?: boolean;
  escala_segunda?: number;
  entrada?: { tipo?: string; ms?: number; de?: number; pico?: number };
  // subtítulos (mayusculas y compañía)
  modo?: 'palabra_activa' | 'revelado' | 'frase';
  color_activo?: string; color_inactivo?: string; color_enfasis?: string; opacidad_inactiva?: number;
  escala_activa?: number; escala_enfasis?: number; transicion_ms?: number; posicion_x_pct?: number;
  caja_activa?: { pad?: [number, number]; radio?: number; color: string; opacidad?: number };
  anticipo_ms?: number;
  agrupar?: { max_palabras?: number; max_car?: number; pausa_corte_ms?: number; min_ms?: number; cola_ms?: number; cortar_en_coma?: boolean; enfasis_abre?: boolean };
  salida?: { ms?: number };
  descripcion?: string;
  /** smash: vienen de AjustesRotulo (conAjustes), no de los estilos */
  degradado?: string; inclinar?: number; espaciado?: number;
  /** arte de palabra: segundo contorno por fuera del primero y extrusión (sombra larga y sólida) */
  contorno2?: { px: number; color: string }; extrusion?: { px: number; angulo: number; color: string; degradado?: string };
}

export interface Secuencia {
  ancho: number;
  alto: number;
  fps: number;
  duracion_f: number;
  video: ClipVideo[];      // de abajo arriba
  /** color del lienzo donde el vídeo no llega (#rrggbb). Negro si no lo dice */
  fondo?: string;
  /** fotogramas del fundido a negro del final, imagen y sonido (SecuenciaP.cierre) */
  cierre?: number;
  imagenes?: ClipImagen[];
  textos: ClipTexto[];
  audio: ClipAudio[];
  master_db?: number;
  /** buses (voz, musica, efectos, ambiente) y compresores por pista. Sin él, todo a 0 dB y sin compresor */
  mezcla?: { buses?: Record<string, MezclaBus>; pistas?: Record<string, MezclaBus> };
  subtitulos?: CapaSubtitulos[];
  /** capas de ajuste: color y efectos sobre lo que tienen debajo (motor/colorClip.ts) */
  ajustes?: ClipAjuste[];
  /** formas para explicar (flecha, línea, rectángulo, elipse) de las pistas de rótulos (motor/formas.ts) */
  formas?: ClipForma[];
  /** cabos: clips compuestos que se pintan aparte y se ponen como una capa (motor/compuestos.ts) */
  grupos?: import('./compuestos').ClipGrupo[];
}

/** Palabra de un subtítulo ya puesta en el tiempo de la secuencia, en segundos */
export interface PalabraSub { t: string; start: number; end: number; clave?: string }
export interface BloqueSub { i: number[]; f0: number; f1: number }
/** Una pista de subtítulos compilada: sus palabras y sus bloques (subtitulos.ts) */
export interface CapaSubtitulos { id: string; estilo: EstiloRotulo; palabras: PalabraSub[]; bloques: BloqueSub[]; enfasis: number[]; z?: number }
