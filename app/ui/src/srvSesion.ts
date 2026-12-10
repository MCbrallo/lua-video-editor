// Lua · la sesión de esta ventana, para el cerrojo de proyectos (servidor/srv_cerrojo.py). Cada ventana tiene la
// suya y la conserva al recargar (sessionStorage), así recargar no choca con su propio cerrojo.
import { useEffect, useState } from 'react';
import { api } from './api';

let mia = '';
export function sesion(): string {
  if (mia) return mia;
  try { mia = sessionStorage.getItem('montaxe.sesion') ?? ''; } catch { /* sin almacenamiento */ }
  if (!mia) {
    mia = `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    try { sessionStorage.setItem('montaxe.sesion', mia); } catch { /* sin almacenamiento */ }
  }
  return mia;
}

const token = () => new URLSearchParams(location.hash.slice(1)).get('t') ?? '';

/** Suelta el proyecto. Con la ventana cerrándose solo vale sendBeacon, que no lleva cabeceras: todo en la dirección */
export function soltarProyecto(pid: string, cerrando = false) {
  const url = `/api/proyecto/${encodeURIComponent(pid)}/soltar?sesion=${encodeURIComponent(sesion())}&t=${encodeURIComponent(token())}`;
  if (cerrando && navigator.sendBeacon) navigator.sendBeacon(url);
  else void fetch(url, { method: 'POST' }).catch(() => {});
}

/** Mantiene el cerrojo mientras el editor está abierto. Devuelve el aviso si otra ventana se quedó con el proyecto */
export function useCerrojo(pid: string): string | null {
  const [perdido, setPerdido] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    const latir = () => api(`/api/proyecto/${pid}/latido`, { sesion: sesion() })
      .then(() => vivo && setPerdido(null))
      .catch((e: any) => { if (vivo && /otra ventana/.test(String(e?.message))) setPerdido(String(e.message)); });
    void latir();
    const t = window.setInterval(latir, 15000);
    const fuera = () => soltarProyecto(pid, true);
    window.addEventListener('pagehide', fuera);
    return () => { vivo = false; clearInterval(t); window.removeEventListener('pagehide', fuera); soltarProyecto(pid); };
  }, [pid]);
  return perdido;
}
