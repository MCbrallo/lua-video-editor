// Lua · errores que enseñan. Un error para una IA o un guion no es solo «no vale»: lleva un código fijo para
// reconocerlo, la frase de qué pasó y la forma más probable de arreglarlo, con los valores que sí valen. Lo copiamos
// de CutAgent y de la investigación de EditDuet, donde el fallo más común de un agente era inventarse nombres y
// valores.

export class ErrorLua extends Error {
  readonly codigo: string;
  readonly arreglo?: string;
  readonly contexto?: Record<string, unknown>;
  constructor(codigo: string, mensaje: string, arreglo?: string, contexto?: Record<string, unknown>) {
    super(mensaje);
    this.name = 'ErrorLua';
    this.codigo = codigo;
    if (arreglo) this.arreglo = arreglo;
    if (contexto) this.contexto = contexto;
  }
  aJSON() { return { codigo: this.codigo, mensaje: this.message, ...(this.arreglo ? { arreglo: this.arreglo } : {}), ...(this.contexto ? { contexto: this.contexto } : {}) }; }
}

/** Cualquier error como objeto plano para devolverlo por la API */
export function errorPlano(e: unknown) {
  if (e instanceof ErrorLua) return e.aJSON();
  if ((e as { codigo?: string })?.codigo === 'NO_ESTA') return { codigo: 'NO_ESTA', mensaje: (e as Error).message, arreglo: 'Hazlo de otra forma o dile al usuario que esta versión de Lua no lo tiene' };
  if ((e as { codigo?: string })?.codigo === 'FALTA_COMPONENTE') return { codigo: 'FALTA_COMPONENTE', mensaje: (e as Error).message, arreglo: 'Dile al usuario que lo baje en Lua, en Preferencias, Componentes. Después vuelve a pedirlo' };
  return { codigo: 'ERROR', mensaje: e instanceof Error ? e.message : String(e) };
}

/** Distancia de edición, para proponer el nombre que se quiso decir */
function distancia(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

/** El nombre de la lista más parecido, si se parece algo */
export function parecido(x: string, lista: string[]): string | undefined {
  const n = x.toLowerCase();
  let mejor: string | undefined, dm = Infinity;
  for (const y of lista) { const k = distancia(n, y.toLowerCase()); if (k < dm) { dm = k; mejor = y; } }
  return mejor !== undefined && dm <= Math.max(2, Math.floor(x.length / 3)) ? mejor : undefined;
}

/** «¿Querías decir X?» o la lista de lo que vale */
export function proponer(x: string, lista: string[]): string {
  const p = parecido(x, lista);
  return p ? `¿Querías decir «${p}»? Valen ${lista.join(', ')}` : `Valen ${lista.join(', ')}`;
}
