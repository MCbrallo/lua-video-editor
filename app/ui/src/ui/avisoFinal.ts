// Lua · aviso al acabar de exportar (Preferencias, Edición). Un sonido corto y suave y, si la ventana no está
// delante, una notificación de Windows. Exportar un vídeo largo lleva minutos y el usuario se va a otra cosa.
import { pref } from './prefEdicion';

let ctx: AudioContext | null = null;

/** Dos notas suaves que suben si salió bien; una que baja si no */
function campana(bien: boolean) {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const notas = bien ? [880, 1318.5] : [440, 330];
    notas.forEach((hz, i) => {
      const o = ctx!.createOscillator(), g = ctx!.createGain(), t0 = ctx!.currentTime + i * 0.14;
      o.type = 'sine'; o.frequency.value = hz;
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.12, t0 + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.5);
      o.connect(g).connect(ctx!.destination); o.start(t0); o.stop(t0 + 0.55);
    });
  } catch { /* sin audio: no pasa nada */ }
}

export function avisarFinExportar(nombre: string, estado: string) {
  if (!pref().avisoExportar || estado === 'parado') return;
  const bien = estado === 'hecho';
  campana(bien);
  if (document.hasFocus() || typeof Notification === 'undefined') return;
  const mostrar = () => { try { new Notification(bien ? 'Vídeo exportado' : 'No se ha podido exportar', { body: nombre, silent: true }); } catch { /* sin notificaciones */ } };
  if (Notification.permission === 'granted') mostrar();
  else if (Notification.permission !== 'denied') void Notification.requestPermission().then((p) => { if (p === 'granted') mostrar(); });
}
