// Lua · importar un SRT desde la interfaz: elegir el archivo con el selector del
// navegador, aplicarlo en un paso de deshacer y decir qué hizo. Lo usan la pestaña Transcripción y el panel Subtítulos
import type { EstiloRotulo } from '../motor/tipos';
import type { Proyecto, SecuenciaP } from '../proyecto/modelo';
import { importarSrt, leerSrt, type ResultadoSrt } from '../proyecto/srt';

type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void) => unknown;

/** El texto de un .srt o .vtt elegido en el diálogo de archivos, o null si se cancela */
export function elegirSrt(): Promise<{ nombre: string; texto: string } | null> {
  return new Promise((listo) => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = '.srt,.vtt,text/vtt,application/x-subrip';
    i.onchange = () => { const f = i.files?.[0]; if (!f) { listo(null); return; } f.text().then((texto) => listo({ nombre: f.name, texto }), () => listo(null)); };
    i.addEventListener('cancel', () => listo(null));
    i.click();
  });
}

/** Los estilos que usa: el de los subtítulos de siempre y, sin transcripción, uno de frase */
export function estilosSrt(estilos: Map<string, EstiloRotulo>) {
  const sub = estilos.has('mayusculas') ? 'mayusculas' : [...estilos.values()].find((E) => E.agrupar)?.id ?? 'mayusculas';
  const frase = estilos.has('frase') ? 'frase' : [...estilos.values()].find((E) => !E.agrupar)?.id ?? 'frase';
  return { estiloSub: sub, estiloFrase: frase };
}

/** Aplica el texto de un SRT. `voz`, la pista de voz transcrita si la hay */
export function aplicarSrt(texto: string, nombre: string, hacer: Hacer, voz: string | undefined, estilos: Map<string, EstiloRotulo>, avisar: (t: string) => void): ResultadoSrt | null {
  const cues = leerSrt(texto);
  if (!cues.length) { avisar(`«${nombre}» no tiene subtítulos que se puedan leer`); return null; }
  let r: ResultadoSrt | null = null;
  hacer(`Importar ${nombre}`, (sq, PP) => { r = importarSrt(sq, PP, cues, { voz, ...estilosSrt(estilos) }); });
  const x = r as ResultadoSrt | null;
  if (!x) return null;
  avisar(x.modo === 'palabras'
    ? `${x.bloques} bloques casados con lo que se dice${x.cambiadas ? `, ${x.cambiadas} ${x.cambiadas === 1 ? 'palabra corregida' : 'palabras corregidas'}` : ''}${x.sinVoz ? `. ${x.sinVoz} sin voz debajo se dejaron fuera` : ''}`
    : `${x.bloques} frases puestas en su pista. Sin transcripción no siguen a los cortes: transcribe la voz para que lo hagan`);
  return x;
}
