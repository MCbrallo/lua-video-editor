// Lua · lienzos que ya no cambian. Quien dibuja un lienzo una vez y no lo vuelve a tocar (un
// rótulo ya hecho, un color liso) lo apunta aquí, y el pintor sube su textura a la gráfica una sola vez (pintor.ts).
// Los ImageBitmap no hace falta apuntarlos: no se pueden cambiar. Un lienzo apuntado que se vacía (soltarLienzo, ancho 0)
// deja de valer solo
export const lienzosFijos = new WeakSet<object>();
