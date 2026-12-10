// Lua · importar subtítulos de un SRT o un VTT. Dos caminos:
//   Con la voz transcrita, el SRT no trae tiempos propios para nada: cada bloque se casa por tiempo con las palabras
//   que suenan en él, su texto se alinea palabra a palabra con lo transcrito y lo que cambia queda como corrección de
//   esa palabra (cambios). Cada bloque del SRT empieza un bloque. Así los subtítulos siguen atados a las palabras y a
//   los cortes y toda palabra que suena sigue saliendo escrita.
//   Sin transcripción, cada bloque va como una frase suelta en una pista de texto propia, en sus tiempos.
// Los tiempos del SRT pueden ser los de la secuencia (un SRT exportado de un montaje) o los de la grabación (uno hecho
// sobre el archivo original). Con transcripción se prueban los dos y se queda el que más palabras casa.
import { fpsDe, type Proyecto, type SecuenciaP } from './modelo';
import * as op from './ops';
import * as W from './palabras';

export interface Cue { a: number; b: number; t: string }

const hms = (x: string) => {
  const m = x.trim().replace(',', '.').match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : NaN;
};

/** Los bloques de un SRT o un VTT, en segundos, con el texto en una línea y sin etiquetas (<i>, {\an8}) */
export function leerSrt(texto: string): Cue[] {
  const out: Cue[] = [];
  const partes = texto.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n\s*\n/);
  for (const p of partes) {
    const L = p.split('\n').map((x) => x.trim()).filter(Boolean);
    const i = L.findIndex((x) => x.includes('-->'));
    if (i < 0) continue;
    const [a, b] = L[i].split('-->').map((x) => hms(x.split(/\s+/).filter(Boolean)[0] ?? ''));
    const t = L.slice(i + 1).join(' ').replace(/<[^>]*>/g, '').replace(/\{[^}]*\}/g, '').replace(/\s+/g, ' ').trim();
    if (!isFinite(a) || !isFinite(b) || b <= a || !t) continue;
    out.push({ a, b, t });
  }
  return out.sort((x, y) => x.a - y.a);
}

/** Parte una frase en líneas de largo parecido, sin pasar de `max` letras si se puede (una palabra larga va sola) */
export function partirLineas(t: string, max: number): string {
  const ps = t.split(' ').filter(Boolean);
  if (t.length <= max || ps.length < 2) return t;
  const n = Math.ceil(t.length / max), meta = t.length / n;
  const out: string[] = []; let cur = '';
  for (const w of ps) {
    const con = cur ? `${cur} ${w}` : w;
    if (cur && out.length < n - 1 && (con.length > max || con.length - meta > meta - cur.length)) { out.push(cur); cur = w; } else cur = con;
  }
  if (cur) out.push(cur);
  return out.join('\n');
}

/** Alinea dos listas de palabras por su forma limpia (como diff): pares [i de A, j de B], con -1 donde falta una */
function alinear(A: string[], B: string[]): [number, number][] {
  const n = A.length, m = B.length, D = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = 0; i <= n; i++) D[i][0] = i;
  for (let j = 0; j <= m; j++) D[0][j] = j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++)
    D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
  const out: [number, number][] = [];
  let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && D[i][j] === D[i - 1][j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1)) { out.push([i - 1, j - 1]); i--; j--; }
    else if (i > 0 && D[i][j] === D[i - 1][j] + 1) { out.push([i - 1, -1]); i--; }
    else { out.push([-1, j - 1]); j--; }
  }
  return out.reverse();
}

export interface ResultadoSrt { modo: 'palabras' | 'frases'; bloques: number; cambiadas: number; sinVoz: number; pista: string; tiempos?: 'secuencia' | 'grabacion' }

/** Importa los bloques en la secuencia. `voz`, la pista de voz transcrita; sin ella, frases sueltas con `estiloFrase` */
export function importarSrt(s: SecuenciaP, P: Proyecto, cues: Cue[], o: { voz?: string; estiloSub: string; estiloFrase: string }): ResultadoSrt {
  const fps = fpsDe(s);
  const L = o.voz ? W.palabrasEn(s, P, o.voz) : [];
  if (!o.voz || !L.length) {
    // sin transcripción: una pista de texto nueva, encima de todo, con una frase por bloque en sus tiempos
    const T = op.anadirPista(s, 'texto'); T.nombre = 'Subtítulos del SRT';
    // en líneas que quepan: unas 20 letras en vertical y 38 en horizontal, y si aun así no cabe, la letra encoge. Con
    // aire entre líneas: el solape del 30 % es para títulos en mayúsculas, aquí la «g» pisaría la línea de abajo
    const r = s.formato.ancho / s.formato.alto, max = r < 0.8 ? 20 : r < 1.2 ? 26 : 38;
    for (const c of cues) {
      const id = op.ponerTexto(s, o.estiloFrase, partirLineas(c.t, max), Math.round(c.a * fps), fps, T.id);
      const x = op.clip(s, id); if (x) { x.en = Math.round(c.a * fps); x.dur = Math.max(1, Math.round(c.b * fps) - x.en); x.rotulo = { ...(x.rotulo ?? {}), anchoMax: 0.88, separacion: 0.08 }; }
    }
    return { modo: 'frases', bloques: cues.length, cambiadas: 0, sinVoz: 0, pista: T.id };
  }
  const pista = W.crearSubtitulos(s, o.voz, o.estiloSub);
  const cfg = s.subtitulos!.find((x) => x.pista === pista)!;
  // un SRT puede estar hecho sobre la grabación (de otro programa, con sus tiempos) o sobre el vídeo ya montado. Se
  // casa de las dos maneras y se queda la que más palabras acierta. La grabación solo si la voz es de un medio
  const rids = new Set(L.map((x) => x.rid));
  const bases: ['secuencia' | 'grabacion', (x: W.PalabraEnLinea) => number][] = [['secuencia', (x) => (x.start + x.end) / 2]];
  if (rids.size === 1) bases.push(['grabacion', (x) => ((x.w.ini_sub ?? x.w.ini) + (x.w.fin_sub ?? x.w.fin)) / 2]);
  const casar = (centro: (x: W.PalabraEnLinea) => number) => {
    const cambios = { ...(cfg.cambios ?? {}) }, partir = new Set(cfg.partir ?? []);
    let cambiadas = 0, sinVoz = 0, aciertos = 0;
    const poner = (k: string, t: string, original: string) => {
      if (t === original) { if (cambios[k] !== undefined) { delete cambios[k]; cambiadas++; } return; }
      if (cambios[k] !== t) { cambios[k] = t; cambiadas++; }
    };
    for (const c of cues) {
      // las palabras cuyo centro cae dentro del bloque
      const Ws = L.filter((x) => { const m = centro(x); return m >= c.a && m < c.b; });
      if (!Ws.length) { sinVoz++; continue; }
      const toks = c.t.split(' ').filter(Boolean);
      const A = Ws.map((x) => W.limpiar(x.w.t)), B = toks.map((t) => W.limpiar(t));
      const pares = alinear(A, B);
      // lo que el SRT tiene de más va pegado a la palabra de delante (o a la primera si va al principio)
      const extra = new Map<number, { antes: string[]; despues: string[] }>();
      let ultima = -1;
      const pend: string[] = [];
      for (const [i, j] of pares) {
        if (i >= 0 && j >= 0 && A[i] === B[j]) aciertos++;
        if (i >= 0) {
          const e = extra.get(i) ?? { antes: [], despues: [] };
          if (pend.length) { e.antes.push(...pend); pend.length = 0; }
          if (j >= 0) e.despues.push(toks[j]);
          extra.set(i, e); ultima = i;
        } else if (j >= 0) {
          if (ultima >= 0) extra.get(ultima)!.despues.push(toks[j]); else pend.push(toks[j]);
        }
      }
      Ws.forEach((x, i) => {
        const e = extra.get(i);
        // una palabra que suena y el SRT no trae se queda como la transcribió Whisper: nunca sin texto
        if (!e || (!e.antes.length && !e.despues.length)) return;
        poner(x.clave, [...e.antes, ...e.despues].join(' '), x.w.t);
      });
      Ws.forEach((x, i) => (i ? partir.delete(x.clave) : partir.add(x.clave)));
    }
    return { cambios, partir, cambiadas, sinVoz, aciertos };
  };
  const intentos = bases.map(([nombre, f]) => ({ nombre, ...casar(f) }));
  const mejor = intentos.reduce((a, b) => (b.aciertos > a.aciertos ? b : a));
  const { cambios, partir, cambiadas, sinVoz } = mejor;
  if (Object.keys(cambios).length) cfg.cambios = cambios; else delete cfg.cambios;
  if (partir.size) cfg.partir = [...partir];
  return { modo: 'palabras', bloques: cues.length - sinVoz, cambiadas, sinVoz, pista, tiempos: mejor.nombre };
}
