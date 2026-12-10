// Lua · lo que el usuario fija a mano (antes en ia_chat_gusto.ts e ia_chat_ops.ts). Cuando el usuario cambia algo
// que puso una IA, ese clip queda fijado y la IA ya no lo toca salvo que se le pida. El almacén llama a notarMano dentro
// de la misma transacción, así deshacer quita también el fijado. No se apunta ni se manda nada a ningún sitio.
import type { Clip, Proyecto } from './modelo';

export const esFijado = (c?: Clip) => !!c?.por && (c.por as { fijado?: boolean }).fijado === true;

/** Deja fijados los clips de la IA que una transacción del usuario cambió. Cambia `nuevo` */
export function notarMano(antes: Proyecto, nuevo: Proyecto) {
  const sa = antes.secuencias[0], sn = nuevo.secuencias[0];
  if (!sa || !sn || sa.id !== sn.id || !sa.clips.some((c) => c.por?.autor === 'ia')) return;
  const N = new Map(sn.clips.map((c) => [c.id, c]));
  const fijar = (c: Clip) => { c.por = { ...(c.por ?? { autor: 'ia' }), fijado: true } as Clip['por']; };
  // mover de sitio también cuenta. Lo que solo corrió porque se quitó algo delante (varios clips a la vez cambian solo
  // de sitio) no cuenta como tocado
  const sinSitio = (c: Clip) => JSON.stringify({ ...c, en: 0, ancla: undefined, por: undefined });
  const movidos: Clip[] = [];
  for (const a of sa.clips) {
    const n = N.get(a.id); if (!n || a.por?.autor !== 'ia' || n.por?.fijado) continue;
    if (sinSitio(a) !== sinSitio(n)) {
      fijar(n);
      const e = n.enlace ? N.get(n.enlace) : undefined;
      if (e && e.por?.autor === 'ia') fijar(e);
    } else if (a.en !== n.en) movidos.push(n);
  }
  if (movidos.length && movidos.length <= 2) movidos.forEach(fijar);
}
