// los archivos que Vite sirve como dirección (la marca de Lua)
declare module '*.png' { const url: string; export default url; }
declare module '*.webp' { const url: string; export default url; }
