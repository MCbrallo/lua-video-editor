# Lua · el motor de los modelos. Uno solo para todo, onnxruntime con DirectML, dentro del Python de Lua. Va en
# NVIDIA, AMD e Intel y, sin tarjeta, en el procesador. Corre en el proceso que lanza el servidor para cada trabajo (modelos_srv.py),
# así un fallo de la tarjeta no se lleva la ventana por delante.
#   s = motor.Sesion(ruta, mb=3500); salida = s.correr({"imagen": x})[0]; s.donde
# Se elige tarjeta, se prueba con el primer dato y, si falla, se sigue en la siguiente y al final en el procesador. Lo que
# falla se apunta con la versión del controlador, para no tropezar cada vez, y se vuelve a probar cuando el controlador cambia.
import os, json, time
from pathlib import Path
import tarjetas
from disco import cambiar

_APUNTES = Path(os.environ["LUA_MOTOR_APUNTES"]) if os.environ.get("LUA_MOTOR_APUNTES") else None


def _leer():
    try: return json.loads(_APUNTES.read_text(encoding="utf-8")) if _APUNTES else {}
    except (OSError, ValueError): return {}


def apuntar(modelo, tarjeta, por):
    """Que este modelo no puede con esta tarjeta y este controlador"""
    if not _APUNTES: return
    d = _leer(); d.setdefault(modelo, {})[tarjeta["nombre"]] = dict(driver=tarjeta["driver"], por=str(por)[:300], t=time.time())
    tmp = _APUNTES.with_name(f"{_APUNTES.name}.{os.urandom(3).hex()}.tmp")
    _APUNTES.parent.mkdir(parents=True, exist_ok=True); tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8"); cambiar(tmp, _APUNTES, True)


def vetadas(modelo):
    d = _leer().get(modelo) or {}
    return {t["nombre"] for t in tarjetas.lista() if (d.get(t["nombre"]) or {}).get("driver") == t["driver"]} | {x for x in os.environ.get("LUA_MOTOR_SIN", "").split("|") if x}


def con_lua(antes=None):
    """Que este proceso se cierre si se cierra Lua. Sin esto un trabajo largo seguía solo, ocupando la tarjeta con el programa ya cerrado"""
    if os.name != "nt": return
    import ctypes, threading
    k = ctypes.WinDLL("kernel32"); k.OpenProcess.restype = ctypes.c_void_p; k.WaitForSingleObject.argtypes = [ctypes.c_void_p, ctypes.c_uint32]; h = k.OpenProcess(0x00100000, False, os.getppid())
    if not h: return

    def espera():
        k.WaitForSingleObject(h, 0xFFFFFFFF)
        try:
            if antes: antes()
        finally: os._exit(9)
    threading.Thread(target=espera, daemon=True, name="con-lua").start()


class Sesion:
    """Un modelo abierto donde mejor va. mb es la memoria de tarjeta que pide. aviso(texto) cuenta los cambios de sitio"""

    def __init__(s, ruta, mb=500, aviso=None, elegida=None):
        import onnxruntime as ort
        ort.set_default_logger_severity(4)
        ort.disable_telemetry_events()                                      # el de Microsoft viene mandando datos de uso a Windows. En Lua no
        s.ort, s.ruta, s.mb, s.aviso = ort, Path(ruta), mb, aviso or (lambda t: None)
        s.sitios = tarjetas.orden(elegida if elegida is not None else os.environ.get("LUA_MOTOR_TARJETA", "auto"), mb, vetadas(s.ruta.name)) + [None]
        s.probada = False; s._abrir()

    def _abrir(s):
        ort = s.ort
        while True:
            s.tarjeta = t = s.sitios[0]
            so = ort.SessionOptions()
            if t is None: prov = ["CPUExecutionProvider"]
            else:                                                       # lo que pide DirectML: sin patrón de memoria y en serie
                so.enable_mem_pattern = False; so.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
                prov = [("DmlExecutionProvider", dict(device_id=t["n"])), "CPUExecutionProvider"]
            s.probada = False
            try:
                if t is not None and "DmlExecutionProvider" not in ort.get_available_providers(): raise RuntimeError("sin DirectML")
                print(json.dumps(dict(tarjeta=t["nombre"] if t else None, modelo=s.ruta.name)), flush=True)      # el servidor sabe dónde estaba si el proceso muere
                s.s = ort.InferenceSession(str(s.ruta), so, providers=prov); s.entradas = s.s.get_inputs(); break
            except Exception as e:
                if t is None: raise
                s._fallo(t, e)
        s.donde = t["nombre"] if t else "el procesador"
        s.en_tarjeta = t is not None

    def _fallo(s, t, e):
        # con Windows en español onnxruntime da sus errores en una codificación que Python no lee, y llega un UnicodeDecodeError
        apuntar(s.ruta.name, t, e); s.sitios.pop(0)
        s.aviso(f"{t['nombre']} no ha podido con este modelo. Sigo en {s.sitios[0]['nombre'] if s.sitios[0] else 'el procesador, más despacio'}")

    def correr(s, entradas, salidas=None):
        import numpy as np
        while True:
            if os.environ.get("LUA_PRUEBA_MORIR") == s.donde: os._exit(3)           # para probar qué pasa si el controlador se lleva el proceso
            try:
                if os.environ.get("LUA_PRUEBA_FALLAR") == s.donde: raise RuntimeError("fallo de prueba")
                r = s.s.run(salidas, entradas)
                if not s.probada and s.tarjeta is not None and not all(np.isfinite(x).all() for x in r if np.issubdtype(x.dtype, np.floating)): raise RuntimeError("la tarjeta devuelve valores rotos")
                s.probada = True; return r
            except Exception as e:
                if s.tarjeta is None: raise
                t = s.tarjeta; s.s = None; s._fallo(t, e); s._abrir()
