# Lua · el servidor en su propio proceso. La ventana lo lanza con `Lua.exe servidor.py --puerto P --padre PID`
# y sigue con lo suyo (pywebview, .NET y WebView2 tardan unos 4 s) mientras aquí se cargan FastAPI y sus 50 módulos
# (2 a 3 s). Con hilos en el mismo Python no se ganaba nada porque pelean por el mismo intérprete.
# Si la ventana se cierra o se cae, este proceso se acaba solo. ventana.py --prueba y --render siguen llevando el
# servidor dentro, porque cierran la ventana desde el servidor (principal.AL_TERMINAR).
import os, sys, time, argparse, threading, ctypes

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ventana_sitio                      # los tiempos del arranque cuentan desde que arrancó la ventana, no este proceso
if os.environ.get("LUA_T0"):
    try: ventana_sitio.T0 = float(os.environ["LUA_T0"])
    except ValueError: pass
import uvicorn
import principal


def esperar_al_padre(pid):
    """Bloquea hasta que el proceso de la ventana acaba (SYNCHRONIZE sobre su handle). Sin pid, no vigila"""
    if not pid: threading.Event().wait()
    k = ctypes.windll.kernel32
    h = k.OpenProcess(0x00100000, False, int(pid))       # SYNCHRONIZE
    if not h: return                                      # la ventana ya no está
    k.WaitForSingleObject(h, 0xFFFFFFFF)


def calentar():
    """Lo que paga la primera petición: la tabla de tipos de archivo (mimetypes.init tarda de 0,7 a 1,3 s la primera vez)"""
    try:
        import mimetypes
        mimetypes.init(); mimetypes.guess_type("calentar.mp4")
    except Exception:
        pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--puerto", type=int, required=True); ap.add_argument("--padre", type=int, default=0)
    a = ap.parse_args()
    srv = uvicorn.Server(uvicorn.Config(principal.app, host="127.0.0.1", port=a.puerto, log_level="warning"))
    hilo = threading.Thread(target=srv.run, daemon=True); hilo.start()
    while not srv.started:
        if not hilo.is_alive(): principal.log("servidor: uvicorn se ha parado antes de arrancar (puerto ocupado?)"); sys.exit(1)
        time.sleep(0.05)
    principal.srv_puerta.abrir(a.puerto)                  # la puerta de la IA, si el usuario la tiene encendida
    ventana_sitio.marca(principal, "servidor listo")
    threading.Thread(target=calentar, daemon=True, name="calentar").start()
    esperar_al_padre(a.padre)
    principal.log("servidor: la ventana se ha cerrado, termino")
    principal.srv_puerta.cerrar()
    os._exit(0)


if __name__ == "__main__":
    main()
