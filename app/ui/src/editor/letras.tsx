// Lua · las letras en los desplegables. Por su papel, cada una escrita con su propia letra, para elegir
// mirando y no por el nombre. Con 40 letras una lista alfabética no se podía usar.
import { nombreFuente } from '../motor/texto';

export const nombreLetra = (ruta: string) => nombreFuente(ruta).replace(/[-_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');

const GRUPOS: [string, RegExp][] = [
  ['Subtítulos y ganchos', /^(tiktok|poppins|outfit|league.?spartan|montserrat|funnel|unbounded|syne|archivo.?negra|figtree|plus.?jakarta|rubik)/i],
  ['Estrechas de impacto', /^(oswald|barlow|big.?shoulders|league.?gothic|antonio|archivo.?estrecha|instrument|bebas|anton|teko)/i],
  ['Con serifa', /^(playfair|dm.?serif|fraunces|cormorant|bodoni|young.?serif|gloock|cinzel|im.?fell|lora|merriweather)/i],
  ['Técnicas', /^(jetbrains|space|ibm|roboto.?mono)/i],
  ['A mano', /^(caveat|kalam|permanent|marker)/i],
];
export const grupoLetra = (ruta: string) => GRUPOS.find(([, r]) => r.test(nombreFuente(ruta)))?.[0] ?? 'Otras';

/** Las <option> de las letras, en grupos y cada una con su letra */
export function OpcionesLetras({ letras }: { letras: string[] }) {
  const por = new Map<string, string[]>();
  for (const l of letras) { const g = grupoLetra(l); por.set(g, [...(por.get(g) ?? []), l]); }
  const orden = [...GRUPOS.map(([g]) => g), 'Otras'].filter((g) => por.has(g));
  return <>{orden.map((g) => (
    <optgroup key={g} label={g}>
      {por.get(g)!.sort((a, b) => nombreLetra(a).localeCompare(nombreLetra(b))).map((l) => (
        <option key={l} value={l}><span className="letra-muestra" style={{ fontFamily: `"${nombreFuente(l)}"` }}>{nombreLetra(l)}</span></option>
      ))}
    </optgroup>
  ))}</>;
}
