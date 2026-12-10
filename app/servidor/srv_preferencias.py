# Lua · lo que se elige en Preferencias y vive en el servidor: la IA, la carpeta de las revisiones, el tope de la caché, las copias de seguridad y
# la calidad al escribir la voz. Un JSON junto a los proyectos. Lo que no está toma su valor por defecto, así un
# archivo viejo o roto nunca impide arrancar.
import os, json, threading
from pathlib import Path
from fastapi import APIRouter
from fastapi.responses import JSONResponse
import disco

rutas = APIRouter()
_m = None
_cerrojo = threading.Lock()
DEFECTO = dict(cache_tope_gb=40, copias=True, copias_n=7, voz_calidad="auto", ocultos=[], ia=False, carpeta_revision="", tarjeta="auto")   # ocultos: lo quitado de la galería
TOPES = (10, 20, 40, 80, 160, 0)          # 0 es sin tope
VOZ = ("auto", "mejor", "ligera")         # con qué se escribe la voz (transcripcion.py)


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


def junto(nombre):
    """Una carpeta o archivo de Lua junto a los proyectos. En el PC, en la carpeta de datos (principal.DATOS). Las pruebas, que usan
    su propia carpeta de proyectos, tienen también las suyas al lado, así nunca tocan las del usuario"""
    env = os.environ.get("LUA_" + nombre.upper().replace(" ", "_").replace(".", "_"))
    if env: return Path(env)
    if os.environ.get("LUA_PROYECTOS"): return _m.PROYECTOS.with_name(f"{_m.PROYECTOS.name}_{nombre}")
    return _m.DATOS / nombre


def archivo(): return junto("ajustes.json")


def leer():
    try:
        with open(archivo(), encoding="utf-8") as f: x = json.load(f)
        if not isinstance(x, dict): x = {}
    except (OSError, ValueError): x = {}
    out = dict(DEFECTO)
    for k, v in x.items():
        if k in DEFECTO and isinstance(v, type(DEFECTO[k])): out[k] = v
    return out


def poner_ia(si: bool):
    """El permiso de la IA. Aparte de poner(), porque solo lo cambia la pantalla de Lua (srv_puerta.py)"""
    with _cerrojo: _escribir(dict(leer(), ia=bool(si)))


def _escribir(a):
    f = archivo(); f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_name(f"{f.name}.{os.urandom(4).hex()}.tmp")
    with open(tmp, "w", encoding="utf-8") as h: json.dump(a, h, ensure_ascii=False, indent=1)
    disco.cambiar(tmp, f)


def poner(cambios: dict):
    with _cerrojo:
        a = leer()
        for k, v in cambios.items():
            if k not in DEFECTO: continue
            if k == "cache_tope_gb" and v not in TOPES: continue
            if k == "copias_n" and not (isinstance(v, int) and 1 <= v <= 30): continue
            if k == "voz_calidad" and v not in VOZ: continue
            if k == "ia": continue                     # solo desde la pantalla de Lua (srv_puerta.py)
            if k == "tarjeta":
                import tarjetas
                if v not in ("auto", "cpu", *(t["nombre"] for t in tarjetas.lista())): continue
            if k == "carpeta_revision" and v and not (isinstance(v, str) and Path(v).is_dir()): continue
            if k == "ocultos":
                if not isinstance(v, list): continue
                v = sorted({str(x)[:120] for x in v if isinstance(x, str) and x})[:2000]
            if isinstance(v, type(DEFECTO[k])): a[k] = v
        _escribir(a)
        return a


@rutas.get("/api/preferencias")
def ver():
    return dict(leer(), topes=list(TOPES))


@rutas.put("/api/preferencias")
def cambiar(cuerpo: dict):
    a = poner(cuerpo or {})
    if "cache_tope_gb" in (cuerpo or {}):
        import mantenimiento
        threading.Thread(target=mantenimiento.podar, daemon=True).start()
    return dict(a, topes=list(TOPES))
