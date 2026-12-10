import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Con LUA_MAPAS=1 deja los mapas de código aparte (sin enlazarlos), para leer los perfiles de
  // rendimiento. El código que sale es el mismo byte a byte
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 2000, sourcemap: process.env.LUA_MAPAS ? 'hidden' : false },
});
