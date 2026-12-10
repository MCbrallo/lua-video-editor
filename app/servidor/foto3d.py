# Lua · foto en 3D. Saca la geometría de una foto (foto3d_trabajo.py, con MoGe-2 de Microsoft, licencia MIT) en
# su entorno, una vez por foto, y la sirve al motor, que mueve una cámara dentro de la foto
# (ui/src/motor/foto3d.ts). Se guarda en la caché por la huella del archivo, así dos clips de la misma foto la comparten.
# La GPU es una: de una foto en una. En la maqueta sin GPU, LUA_FOTO3D_PY puede apuntar a otro Python.
import os, json, time, threading, subprocess
from pathlib import Path
from fastapi import APIRouter
from fastapi.responses import FileResponse, JSONResponse, Response

import funciones
rutas = APIRouter()
_m = None
from rutas import FOTO3D_PY
PY = Path(os.environ.get("LUA_FOTO3D_PY") or FOTO3D_PY)
ARCHIVOS = ("prof.png", "fondo.jpg", "fondo_prof.png", "normales.png", "info.json")
_trabajos: dict = {}
_cola = threading.Lock()


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


def D(): return _m.CACHE / "foto3d"
def disponible(): return PY.exists()


def _info(h):
    f = D() / h / "info.json"
    try: return json.load(open(f, encoding="utf-8"))
    except Exception: return None


@rutas.get("/api/foto3d")
def api_estado(ruta: str = ""):
    if not ruta: return dict(disponible=disponible())
    p = Path(ruta)
    if not p.is_file(): return JSONResponse({"error": "No encuentro esa foto"}, status_code=404)
    h = _m.huella(str(p)); i = _info(h)
    vivo = next((t for t in _trabajos.values() if t["huella"] == h and t["estado"] in ("cola", "midiendo")), None)
    return dict(disponible=disponible(), huella=h, hecho=bool(i), info=i, trabajo=vivo)


@rutas.post("/api/foto3d/preparar")
def api_preparar(cuerpo: dict):
    p = Path(cuerpo.get("ruta") or "")
    if not p.is_file(): return JSONResponse({"error": "No encuentro esa foto"}, status_code=404)
    if not disponible(): return JSONResponse({"error": funciones.falta("foto3d")}, status_code=501)
    h = _m.huella(str(p)); i = _info(h)
    for t in _trabajos.values():
        if t["huella"] == h and t["estado"] in ("cola", "midiendo"): return t
    T = dict(id=f"f{int(time.time() * 1000)}", huella=h, ruta=str(p), estado="cola", pct=0, texto="En cola", info=None, error=None, t=time.time())
    if i: T.update(estado="hecho", pct=100, texto="Lista", info=i)
    else: threading.Thread(target=_medir, args=(T,), daemon=True).start()
    _trabajos[T["id"]] = T
    return T


def _medir(T):
    with _cola:
        T.update(estado="midiendo", texto="Arrancando")
        sal = D() / T["huella"]; tmp = D() / (T["huella"] + ".parcial")
        try:
            tmp.mkdir(parents=True, exist_ok=True)
            pr = subprocess.Popen([str(PY), "-X", "utf8", str(Path(__file__).parent / "foto3d_trabajo.py"), T["ruta"], str(tmp)],
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8",
                                  env=dict(os.environ, PYTHONIOENCODING="utf-8", HF_HUB_DISABLE_SYMLINKS_WARNING="1", HF_HUB_DISABLE_TELEMETRY="1"),
                                  creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            import srv_tuberia; errores = srv_tuberia.Errores(pr.stderr)
            fin = None
            for linea in pr.stdout:
                try: d = json.loads(linea)
                except ValueError: continue
                if d.get("tipo") == "paso": T.update(texto=d.get("texto") or T["texto"], pct=d.get("pct", T["pct"]))
                elif d.get("tipo") == "hecho": fin = d
                elif d.get("tipo") == "error": raise RuntimeError(d.get("error"))
            pr.wait()
            if not fin: raise RuntimeError(errores.texto()[-400:] or "sin respuesta")
            if sal.exists():
                import shutil; shutil.rmtree(sal, ignore_errors=True)
            os.replace(tmp, sal)
            T.update(estado="hecho", pct=100, texto="Lista", info=fin)
            _m.log("foto 3d", Path(T["ruta"]).name, fin.get("segundos"), "s")
        except Exception as e:
            T.update(estado="error", error=str(e)[-400:], texto="No se pudo medir la foto")
            _m.log("foto 3d falló", e)


@rutas.get("/api/foto3d/trabajos")
def api_trabajos():
    for k in [k for k, t in _trabajos.items() if t["estado"] in ("hecho", "error") and time.time() - t["t"] > 900]: _trabajos.pop(k, None)
    return dict(trabajos=sorted(_trabajos.values(), key=lambda t: -t["t"]))


@rutas.get("/media/foto3d/{h}/{archivo}")
def media_foto3d(h: str, archivo: str):
    if archivo not in ARCHIVOS or not h.replace("_", "").isalnum(): return Response(status_code=404)
    f = D() / h / archivo
    if not f.is_file(): return Response(status_code=404)
    return FileResponse(f, headers={"Cache-Control": "no-cache"})   # se revalida: si se vuelve a medir, cambia
