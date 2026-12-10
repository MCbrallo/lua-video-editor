// Lua · los estilos de texto  y sus fuentes, cargados una vez al abrir.
import { api, urlFuente } from '../api';
import type { EstiloRotulo } from '../motor/tipos';
import { nombreFuente } from '../motor/texto';

let cargados: Promise<Map<string, EstiloRotulo>> | null = null;
/** Las fuentes de Lua y de la biblioteca ya cargadas, por su ruta («montaxe/Archivo-Estrecha-Negra.ttf») */
export const FUENTES_EXTRA: string[] = [];

/** Los id de los estilos cargados, para comprobar lo que manda una IA sin esperar */
export const IDS_ESTILOS = new Set<string>();
/** Las fuentes de los estilos que no se pudieron leer, para avisar */
export const FUENTES_QUE_FALTAN: string[] = [];

export function cargarEstilos(): Promise<Map<string, EstiloRotulo>> {
  if (!cargados) cargados = (async () => {
    const lista = await api<EstiloRotulo[]>('/api/estilos');
    const fuentes = new Set<string>();
    for (const E of lista) for (const f of [E.fuente, E.fuente_activa, E.fuente_inactiva]) if (f) fuentes.add(f);
    fuentes.add('fonts/estudio/Montserrat-Black.ttf');
    // la ruta dentro de fonts, que unos estilos usan fonts\estudio y otros fonts (editorial_serif)
    const fallos: string[] = [];
    await Promise.all([...fuentes].map(async (f) => {
      const rel = f.replace(/\\/g, '/').replace(/^fonts\//, '');
      try { document.fonts.add(await new FontFace(nombreFuente(f), `url(${urlFuente(rel)})`).load()); }
      catch { fallos.push(f); }
    }));
    // Una fuente que falta no impide editar. El rótulo que la usa sale con la letra de reserva y se avisa una vez
    if (fallos.length) FUENTES_QUE_FALTAN.push(...fallos);
    // Las fuentes que trae Lua (app\fuentes) y las de Biblioteca\Fuentes. Una que falla se salta: no la
    // usa ningún estilo, solo los rótulos que la eligen
    try {
      const extra = await api<string[]>('/api/fuentes');
      await Promise.all(extra.map(async (f) => {
        try { document.fonts.add(await new FontFace(nombreFuente(f), `url(${urlFuente(f)})`).load()); FUENTES_EXTRA.push(f); } catch { /* */ }
      }));
      FUENTES_EXTRA.sort();
    } catch { /* un servidor viejo no tiene /api/fuentes */ }
    // nombre antiguo de la Montserrat Black
    try { document.fonts.add(await new FontFace('Montserrat Black', `url(${urlFuente('Montserrat-Black.ttf')})`).load()); } catch { /* */ }
    // el orden: primero los que sirven de rótulo
    const orden = ['gigante', 'gigante_serif', 'capitulo', 'anton_impacto', 'revelado_bebas', 'editorial_serif', 'mayusculas', 'mayusculas_fuertes', 'frase', 'dinamico_grande', 'caja_resalte', 'minusculas_cine', 'minusculas', 'etiqueta'];
    lista.sort((a, b) => (orden.indexOf(a.id) + 100) % 100 - (orden.indexOf(b.id) + 100) % 100);
    // los propios de Biblioteca\Estilos traen su nombre para la interfaz
    for (const E of lista as (EstiloRotulo & { nombre?: string })[]) if (E.nombre && !NOMBRES[E.id]) NOMBRES[E.id] = E.nombre;
    for (const E of lista) IDS_ESTILOS.add(E.id);
    return new Map(lista.map((E) => [E.id, { ...E, rotulo: true as const }]));
  })();
  return cargados;
}

// nombres para la interfaz: antes salía el id con espacios («anton impacto», «mayus f...»), que se leía a
// código.
const NOMBRES: Record<string, string> = {
  gigante: 'Gigante', gigante_serif: 'Con serifa', capitulo: 'Capítulo', anton_impacto: 'Impacto', revelado_bebas: 'Revelado',
  editorial_serif: 'Editorial', mayusculas: 'Mayúsculas', mayusculas_fuertes: 'Mayúsculas fuertes', frase: 'Frase',
  dinamico_grande: 'Dinámico', caja_resalte: 'Caja resaltada', minusculas_cine: 'Minúsculas de cine', minusculas: 'Minúsculas', etiqueta: 'Etiqueta',
};
export function nombreEstilo(id: string): string {
  if (NOMBRES[id]) return NOMBRES[id];
  const t = id.replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}
