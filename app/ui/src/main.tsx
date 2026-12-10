import { createRoot } from 'react-dom/client';
// Onest (OFL): de ojo grande, se lee bien a 11 y 12 px y trae cifras tabulares para los tiempos. Una sola familia
import '@fontsource-variable/onest';
import '@fontsource-variable/archivo/standard-italic.css';
import './estilos/base.css';
import './estilos/temas.css';
import './estilos/lua.css';
import './estilos/inicio.css';
import './estilos/editor.css';
import './estilos/linea.css';
import './estilos/servidor.css';
import './estilos/conexion.css';   // conectar una IA de fuera y ver lo que hace
import './estilos/lua_forma.css';   // la forma de Lua, después de todo lo que cambia
import './estilos/desplazar.css';   // sin barras: el borde que sigue se desvanece
import App from './App';
import { aplicar } from './ui/apariencia';
aplicar();
import Etiquetas from './ui/Etiquetas';
import { CapaConfirmar } from './ui/Confirmar';
import { lazy, Suspense } from 'react';
import { Barrera, vigilarFallos } from './ui/Barrera';

// los fallos de la página van al registro del servidor
vigilarFallos();

// Archivos del Explorador soltados en cualquier parte. La página los recoge ella misma, sin el puente de eventos de
// pywebview, que convertía cada dragover a JSON y hacía lento cualquier arrastre (ventana.py, soltar). Lo que se arrastra
// dentro de Lua no lleva archivos y no pasa por aquí
document.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
document.addEventListener('drop', (e) => {
  const fs = e.dataTransfer?.files;
  if (!fs || !fs.length) return;
  e.preventDefault();
  const w = window as unknown as { chrome?: { webview?: { postMessageWithAdditionalObjects?: (m: string, o: FileList) => void } };
    pywebview?: { api?: { rutas_soltadas?: (n: string[]) => Promise<string[]> } }; luaSoltar?: (r: string[], colocar?: boolean) => void };
  const api = w.pywebview?.api;
  if (!w.chrome?.webview?.postMessageWithAdditionalObjects || !api?.rutas_soltadas) return;
  w.chrome.webview.postMessageWithAdditionalObjects('FilesDropped', fs);
  void api.rutas_soltadas([...fs].map((f) => f.name)).then((rutas) => { if (rutas?.length) w.luaSoltar?.(rutas, true); });
});

// ?muestrario=iconos o ?muestrario=piezas abre la hoja de revisión del sistema visual en lugar de la app
const muestra = new URLSearchParams(location.search).get('muestrario');
const Muestrario = lazy(() => import('./ui/Muestrario'));

createRoot(document.getElementById('raiz')!).render(
  <>
    {/* la última red: si falla todo, un aviso y volver a cargar, que abre el inicio con todo guardado */}
    <Barrera donde="Lua" clase="barrera-pantalla" textoVolver="Volver a cargar" volver={() => location.reload()}>
      {muestra ? <Suspense fallback={null}><Muestrario que={muestra} /></Suspense> : <App />}
    </Barrera>
    <Etiquetas />
    <CapaConfirmar />
  </>,
);
