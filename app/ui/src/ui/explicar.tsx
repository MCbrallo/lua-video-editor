// Lua · errores explicados (HOJA_DE_RUTA 0.7). Un error que no se entiende no deja hacer nada, y llegaban crudos
// y a veces en inglés («This specific encoder configuration… is not supported», «moov atom not found»). explicar()
// traduce los casos conocidos a una frase y qué hacer, con una sola voz («No se ha podido…»), y deja el detalle
// técnico en el registro del servidor y plegado en «Ver detalles».
//   avisar(textoError(e, 'importar prueba.mp4'))          en un aviso corto
//   <ErrorExplicado e={e} contexto="exportar" />          en un panel o un diálogo, con el detalle plegado
import { useMemo, useState } from 'react';
import { registro } from '../api';

export interface Explicado {
  /** «No se ha podido importar prueba.mp4.» */
  titulo: string;
  /** la causa en palabras de montador, si se sabe */
  causa: string | null;
  /** qué hacer ahora */
  hacer: string;
  /** el mensaje original, para el registro y «Ver detalles» */
  detalle: string;
}

/** Los casos conocidos. El primero que encaja gana, así que lo más concreto va antes */
const CASOS: [RegExp, string, string][] = [
  [/NotAllowedError|Permission denied by system|micr[oó]fono.*(permiso|deja)/i, 'Windows no deja usar el micrófono.', 'Actívalo en Configuración, Privacidad y seguridad, Micrófono.'],
  [/NotFoundError.*(device|dispositivo)|Requested device not found|ningún micr/i, 'No hay ningún micrófono conectado.', 'Conecta uno y prueba otra vez.'],
  [/moov atom|Invalid data found|could not find codec parameters|corrupt|truncated|End of file|EBML header|invalid NAL|archivo dañado/i,
    'El archivo está dañado o se copió a medias.', 'Cópialo otra vez desde el móvil o la cámara e impórtalo de nuevo.'],
  [/encoder|mp4a\.|avc1\.|hvc1\.|configuration .*not supported|isConfigSupported|EncodingError/i,
    'Este equipo no puede crear el vídeo con estos ajustes.', 'Prueba con otro destino. Si sigue, actualiza Windows para que tenga los códecs al día.'],
  [/Unsupported codec|no decoder|Decoder (failure|error)|codec not (supported|found)|DecodingError|unknown codec|no se puede leer/i,
    'Lua no sabe leer este tipo de archivo.', 'Conviértelo a MP4 (H.264) o a WAV e impórtalo otra vez.'],
  [/No space left|ENOSPC|disk full|disco lleno|There is not enough space|WinError 112/i,
    'El disco está lleno.', 'Libera espacio, por ejemplo con Liberar caché en Preferencias, y prueba otra vez.'],
  [/Permission ?Error|Permission denied|EACCES|EPERM|WinError 5\b|WinError 32|Acceso denegado|being used by another process/i,
    'Windows no deja leer o escribir ese archivo.', 'Cierra el programa que lo tenga abierto o prueba con otra carpeta.'],
  [/No such file|FileNotFound|WinError [23]\b|ENOENT|no existe|not found on disk|cannot find the (file|path)/i,
    'El archivo ya no está donde estaba.', 'Comprueba que el disco está conectado o impórtalo otra vez desde su sitio.'],
  [/Failed to fetch|NetworkError|Load failed|ECONNREFUSED|ERR_CONNECTION/i,
    'Lua ha perdido el contacto con su servidor.', 'Cierra la ventana y ábrela otra vez. Tu trabajo está guardado.'],
  [/Video unavailable|Private video|HTTP Error 4\d\d|Sign in to confirm|yt-dlp|This video is/i,
    'YouTube no deja bajar esa pieza.', 'Prueba con otro enlace o busca otra versión.'],
  [/AudioContext|reloj de audio|resume\(\)|was not allowed to start/i,
    'El sonido no ha arrancado.', 'Pulsa reproducir otra vez.'],
  [/timed? ?out|tard[oó] demasiado|TimeoutError/i,
    'Ha tardado demasiado.', 'Prueba otra vez en un momento.'],
  [/out of memory|OOM|memoria/i,
    'Se ha quedado sin memoria.', 'Cierra otros programas y prueba otra vez.'],
];

/** ¿Es un mensaje propio, ya en español y para personas? El servidor escribe así los suyos */
const propio = (m: string) => m.length < 180 && /[áéíóúñ¿]|\b(el|la|los|no|hay|ese|esta|este|con|para|del)\b/i.test(m)
  && !/\b(the|is|not|error|failed|cannot|unable|invalid|errno|traceback|exception|undefined|null)\b/i.test(m);

const conPunto = (s: string) => { s = s.trim(); return /[.!?…]$/.test(s) ? s : s + '.'; };

/** Traduce un error. contexto es lo que se intentaba, en infinitivo: «importar prueba.mp4», «exportar» */
export function explicar(e: unknown, contexto: string): Explicado {
  const err = e as { name?: string; message?: string } | null;
  const detalle = String((err && (err.message || err.name)) || e || 'Error sin descripción').trim();
  const texto = `${err?.name ?? ''} ${detalle}`;
  const titulo = `No se ha podido ${contexto}.`;
  registro(`error al ${contexto}: ${detalle}`);
  const caso = CASOS.find(([re]) => re.test(texto));
  if (caso) return { titulo, causa: caso[1], hacer: caso[2], detalle };
  if (propio(detalle)) return { titulo, causa: conPunto(detalle), hacer: '', detalle };
  return { titulo, causa: null, hacer: 'Prueba otra vez. Si se repite, el detalle queda en el registro.', detalle };
}

/** El error en una o dos frases, para un aviso corto */
export function textoError(e: unknown, contexto: string): string {
  const x = explicar(e, contexto);
  return [x.titulo, x.causa, x.hacer].filter(Boolean).join(' ');
}

/** El error en un panel o un diálogo: la frase, qué hacer y el detalle técnico plegado */
export function ErrorExplicado({ e, contexto, x, accion, className }: { e?: unknown; contexto?: string; x?: Explicado; accion?: React.ReactNode; className?: string }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ex = useMemo(() => x ?? explicar(e, contexto ?? 'hacerlo'), [e, contexto, x]);
  const [ver, setVer] = useState(false);
  const repetido = ex.causa && ex.detalle && conPunto(ex.detalle) === ex.causa;
  return (
    <div className={`aviso-mal error-exp ${className ?? ''}`} role="alert" data-prueba="error-explicado">
      <span><b>{ex.titulo}</b>{ex.causa ? ` ${ex.causa}` : ''}</span>
      {ex.hacer && <span>{ex.hacer}</span>}
      {(accion || (!repetido && ex.detalle)) && (
        <span className="error-exp-pie">
          {accion}
          {!repetido && ex.detalle && <button type="button" className="error-exp-ver" aria-expanded={ver} onClick={() => setVer(!ver)}>{ver ? 'Ocultar detalles' : 'Ver detalles'}</button>}
        </span>
      )}
      {ver && <code className="error-exp-det">{ex.detalle}</code>}
    </div>
  );
}

/** Un error guardado en el estado de un panel: un texto propio («YouTube no da nada») o un error explicado */
export type ErrorPanel = string | Explicado | null;
export function MostrarError({ v, className }: { v: ErrorPanel; className?: string }) {
  if (!v) return null;
  if (typeof v === 'string') return <div className={`aviso-mal ${className ?? ''}`} role="alert">{v}</div>;
  return <ErrorExplicado x={v} className={className} />;
}
