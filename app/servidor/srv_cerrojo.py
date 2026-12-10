# Lua · un proyecto abierto en un solo sitio (Proyecto). Dos ventanas guardando el mismo proyecto se
# pisan. Al abrir, la ventana se queda con el proyecto escribiendo .abierto.json en su carpeta, y lo mantiene con un
# latido cada 15 s. Otra ventana, de este mismo servidor o de otro Lua abierto a la vez, ve el cerrojo y avisa.
# Si la ventana que lo tenía se cerró de golpe, el cerrojo caduca solo a los 45 s sin latido. Nunca se mira si un
# proceso sigue vivo por su número: en Windows os.kill(pid, 0) lo mataría.
import os, json, time, socket, secrets, threading
from pathlib import Path
from fastapi import APIRouter
from fastapi.responses import JSONResponse

rutas = APIRouter()
_m = None
_cerrojo = threading.Lock()
SERVIDOR = secrets.token_hex(6)
VIDA = 45.0
NOMBRE = ".abierto.json"
AVISO = "Este proyecto ya está abierto en otra ventana de Lua. Ciérralo allí para abrirlo aquí."


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


def _leer(d):
    try:
        with open(Path(d) / NOMBRE, encoding="utf-8") as f: return json.load(f)
    except (OSError, ValueError): return None


def _escribir(d, sesion):
    f = Path(d) / NOMBRE; tmp = f.with_name(f.name + f".{secrets.token_hex(3)}.tmp")
    with open(tmp, "w", encoding="utf-8") as h:
        json.dump(dict(sesion=sesion, servidor=SERVIDOR, equipo=socket.gethostname(), t=time.time()), h)
    os.replace(tmp, f)


def vivo(x):
    return bool(x) and time.time() - float(x.get("t") or 0) < VIDA


def tomar(d, sesion):
    """None si el proyecto queda para esta sesión. Si no, quién lo tiene"""
    if not sesion: return None                 # una llamada sin sesión (pruebas, scripts) no toma nada
    with _cerrojo:
        x = _leer(d)
        if x and x.get("sesion") != sesion and vivo(x): return x
        try: _escribir(d, sesion)
        except OSError as e: _m.log("cerrojo", d, e)
        return None


def es_mio(d, sesion):
    """Puede guardar: el cerrojo es suyo, está caducado o no hay"""
    x = _leer(d)
    return not (x and vivo(x) and sesion and x.get("sesion") != sesion)


def abiertos():
    """Las carpetas de los proyectos abiertos ahora en cualquier ventana"""
    out = []
    for f in _m.PROYECTOS.glob(f"*.montaxe/{NOMBRE}"):
        if vivo(_leer(f.parent)): out.append(f.parent)
    return out


@rutas.post("/api/proyecto/{pid}/latido")
def latido(pid: str, cuerpo: dict):
    d = _m.carpeta_proyecto(pid)
    if not d: return JSONResponse({"error": "No encuentro el proyecto"}, status_code=404)
    otro = tomar(d, (cuerpo or {}).get("sesion"))
    if otro: return JSONResponse({"error": "Este proyecto se ha abierto en otra ventana. Aquí ya no se guardan los cambios.", "perdido": True}, status_code=423)
    return dict(ok=True)


@rutas.post("/api/proyecto/{pid}/soltar")
def soltar(pid: str, sesion: str = "", cuerpo: dict = None):
    """Al volver al inicio o cerrar la ventana (con sendBeacon, que manda la sesión en la dirección)"""
    sesion = sesion or (cuerpo or {}).get("sesion", "")
    d = _m.carpeta_proyecto(pid)
    if not d or not sesion: return dict(ok=True)
    with _cerrojo:
        x = _leer(d)
        if x and x.get("sesion") == sesion: (d / NOMBRE).unlink(missing_ok=True)
    return dict(ok=True)
