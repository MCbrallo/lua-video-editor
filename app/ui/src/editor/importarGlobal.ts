// Lua · importar desde cualquier sitio. El editor deja aquí su importar, el mismo de arrastrar archivos, para
// que un panel (ampliar una foto) pueda traer un medio nuevo sin pasar la función por todo el árbol
let f: ((rutas: string[]) => Promise<void>) | null = null;
export const ponerImportar = (g: typeof f) => { f = g; };
export const importarRutas = (rutas: string[]) => (f ? f(rutas) : Promise.reject(new Error('El editor no está listo para importar')));
