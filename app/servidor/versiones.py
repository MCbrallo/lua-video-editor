# Lua · versiones con nombre de un proyecto (Ctrl+S). Una versión es una copia de
# proyecto.json en la carpeta versiones del proyecto. Se puede abrir como un proyecto nuevo, nunca pisa el actual.
import os, re, json, time, shutil
from pathlib import Path
from fastapi import APIRouter
from fastapi.responses import JSONResponse

rutas = APIRouter()
_principal = None      # el módulo principal, para carpeta_proyecto y PROYECTOS (se pone al registrar)


def registrar(app, principal):
    global _principal
    _principal = principal
    app.include_router(rutas)


def _limpio(t):
    return re.sub(r"[^\w áéíóúñüÁÉÍÓÚÑÜ.,_-]", "", t or "").strip()[:60]


@rutas.post("/api/proyecto/{pid}/version")
def guardar_version(pid: str, cuerpo: dict):
    d = _principal.carpeta_proyecto(pid)
    if not d: return JSONResponse({"error": "No encuentro el proyecto"}, status_code=404)
    P = cuerpo.get("proyecto") or _principal.leer_json(d / "proyecto.json")
    nombre = _limpio(cuerpo.get("nombre")) or time.strftime("Versión del %d-%m a las %H.%M")
    (d / "versiones").mkdir(exist_ok=True)
    archivo = d / "versiones" / f"{time.strftime('%Y%m%d_%H%M%S')} {nombre}.json"
    tmp = archivo.with_name(f"{archivo.stem}.{os.urandom(4).hex()}.tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(dict(nombre=nombre, t=time.time(), rev=P.get("rev"), proyecto=P), f, ensure_ascii=False, indent=1)
    os.replace(tmp, archivo)
    _principal.log("versión guardada", d.name, nombre)
    return dict(archivo=archivo.name, nombre=nombre)


@rutas.get("/api/proyecto/{pid}/versiones")
def listar_versiones(pid: str):
    d = _principal.carpeta_proyecto(pid)
    if not d: return JSONResponse({"error": "No encuentro el proyecto"}, status_code=404)
    out = []
    for f in sorted((d / "versiones").glob("*.json"), reverse=True):
        try:
            v = _principal.leer_json(f)
            clips = sum(len(sec.get("clips", [])) for sec in v["proyecto"]["secuencias"])
            out.append(dict(archivo=f.name, nombre=v.get("nombre", f.stem), t=v.get("t", f.stat().st_mtime), rev=v.get("rev"), clips=clips))
        except Exception:
            continue
    return dict(versiones=out)


@rutas.post("/api/proyecto/{pid}/versiones/{archivo}/abrir")
def abrir_version(pid: str, archivo: str):
    """Crea un proyecto nuevo con la versión (nombre «<proyecto> (versión)»). El original no se toca."""
    d = _principal.carpeta_proyecto(pid)
    if not d: return JSONResponse({"error": "No encuentro el proyecto"}, status_code=404)
    f = (d / "versiones" / Path(archivo).name)
    if not f.exists() or f.parent != d / "versiones": return JSONResponse({"error": "No encuentro esa versión"}, status_code=404)
    v = _principal.leer_json(f)
    P = v["proyecto"]
    P["id"] = "p_" + os.urandom(6).hex()
    P["nombre"] = f"{P.get('nombre', 'Proyecto')} ({v.get('nombre', 'versión')})"[:80]
    P["rev"] = 0
    r = _principal.proyecto_nuevo(dict(proyecto=P))
    return dict(id=P["id"], **(r if isinstance(r, dict) else {}))


# Ver una versión para volver a ella en el mismo proyecto (se puede deshacer) y borrarla
def _archivo(pid, archivo):
    d = _principal.carpeta_proyecto(pid)
    if not d: return None, JSONResponse({"error": "No encuentro el proyecto"}, status_code=404)
    f = d / "versiones" / Path(archivo).name
    if not f.exists() or f.suffix != ".json": return None, JSONResponse({"error": "No encuentro esa versión"}, status_code=404)
    return f, None


@rutas.get("/api/proyecto/{pid}/versiones/{archivo}")
def leer_version(pid: str, archivo: str):
    f, mal = _archivo(pid, archivo)
    if mal: return mal
    v = _principal.leer_json(f)
    return dict(nombre=v.get("nombre"), t=v.get("t"), proyecto=v["proyecto"])


@rutas.delete("/api/proyecto/{pid}/versiones/{archivo}")
def borrar_version(pid: str, archivo: str):
    f, mal = _archivo(pid, archivo)
    if mal: return mal
    f.unlink(); _principal.log("versión borrada", f.name)
    return dict(ok=True)
