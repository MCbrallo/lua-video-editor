# Lua · la salida de error de un proceso, vaciada en un hilo aparte. Si el servidor lee la salida normal
# hasta el final y solo después la de error, un proceso que escribe muchos avisos (onnxruntime con CUDA, la barra de
# progreso de Demucs, yt-dlp) llena esa tubería, se queda parado al escribir y el trabajo no avanza nunca. Se guardan
# las últimas líneas para enseñarlas si algo falla.
import collections, threading


class Errores:
    def __init__(self, flujo, lineas=400):
        self._d = collections.deque(maxlen=lineas)
        self._h = threading.Thread(target=self._leer, args=(flujo,), daemon=True, name="stderr")
        self._h.start()

    def _leer(self, flujo):
        try:
            for linea in flujo: self._d.append(linea)
        except (OSError, ValueError): pass

    def texto(self, espera=10.0):
        """Lo que escribió el proceso por la salida de error, esperando como mucho `espera` s a que acabe de escribir"""
        self._h.join(timeout=espera)
        return "".join(self._d)
