# Lua · lo que la gente odia de otros editores y aquí se arregla.
# Comprobar antes de exportar: que están todos los medios y que cabe en el disco, para no quedarse en el 1 % sin saber
# por qué (CapCut). La caché a la vista: cuánto ocupa y liberar los proxies que ningún proyecto usa (en CapCut no hay
# botón y llega a comerse el disco). Nunca se tocan los originales ni nada fuera de la carpeta cache de Lua.
import os, json, shutil
from pathlib import Path
from fastapi import APIRouter
from fastapi.responses import JSONResponse

rutas = APIRouter()
_m = None


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


@rutas.get("/api/proyecto/{pid}/antes_de_exportar")
def antes_de_exportar(pid: str, segundos: float = 0, mbps: float = 20):
    """Lo que impediría exportar este proyecto. `faltan` son los medios cuyo archivo ya no está donde estaba."""
    d = _m.carpeta_proyecto(pid)
    if not d: return JSONResponse({"error": "No encuentro el proyecto"}, status_code=404)
    P = json.load(open(d / "proyecto.json", encoding="utf-8"))
    usados = {c.get("recurso") for s in P.get("secuencias", []) for c in s.get("clips", []) if c.get("recurso")}
    faltan = [dict(id=k, nombre=r.get("nombre"), ruta=r.get("ruta")) for k, r in P.get("recursos", {}).items()
              if k in usados and not Path(r.get("ruta", "")).exists()]
    try: libre = shutil.disk_usage(d).free
    except OSError: libre = None
    # el MP4 final y la copia de trabajo en salidas, con margen
    necesario = int(max(0.0, segundos) * mbps * 1e6 / 8 * 2.2) + 200 * 2 ** 20
    return dict(faltan=faltan, libre=libre, necesario=necesario, cabe=libre is None or libre > necesario)


def _tam(p: Path) -> int:
    t = 0
    for raiz, _, archivos in os.walk(p):
        for a in archivos:
            try: t += os.path.getsize(os.path.join(raiz, a))
            except OSError: pass
    return t


def _en_uso() -> set:
    """Las huellas de los recursos de todos los proyectos, los de la papelera incluidos (se pueden restaurar)."""
    uso = set()
    for base in (_m.PROYECTOS, _m.PROYECTOS / ".papelera"):
        for f in base.glob("*.montaxe/proyecto.json"):
            try: uso.update(json.load(open(f, encoding="utf-8")).get("recursos", {}).keys())
            except Exception: pass
    return uso


def _carpetas_recurso():
    """Las carpetas de la caché que son de un recurso (tienen recurso.json). Las demás (salidas, webview) no se tocan."""
    return [d for d in _m.CACHE.iterdir() if d.is_dir() and (d / "recurso.json").exists()]


@rutas.get("/api/cache")
def cache():
    uso, total, sobra, n = _en_uso(), 0, 0, 0
    for d in _carpetas_recurso():
        t = _tam(d); total += t
        if d.name not in uso: sobra += t; n += 1
    salidas = _tam(_m.SALIDAS) if _m.SALIDAS.exists() else 0
    import srv_preferencias as preferencias
    return dict(carpeta=str(_m.CACHE), recursos=total, liberable=sobra + salidas, sin_uso=n, salidas=salidas,
                tope_gb=preferencias.leer()["cache_tope_gb"])


@rutas.post("/api/cache/liberar")
def liberar():
    """Borra los proxies, maestros, audios y miniaturas de los medios que no usa ningún proyecto, y las salidas a
    medias. Si luego se vuelve a importar ese medio, se prepara otra vez."""
    uso, hecho, n = _en_uso(), 0, 0
    for d in _carpetas_recurso():
        if d.name in uso or d.parent != _m.CACHE: continue
        t = _tam(d)
        try: shutil.rmtree(d); hecho += t; n += 1; _m.RECURSOS.pop(d.name, None)
        except OSError as e: _m.log("no he podido liberar", d.name, e)
    if _m.SALIDAS.exists():
        for f in _m.SALIDAS.iterdir():
            if f.is_file() and f.parent == _m.SALIDAS:
                try: t = f.stat().st_size; f.unlink(); hecho += t
                except OSError: pass
    shutil.rmtree(_m.CACHE / "_faltan", ignore_errors=True)       # los grises de medios perdidos se rehacen solos
    _m.log("caché liberada", n, "medios", round(hecho / 2 ** 20), "MB")
    return dict(liberado=hecho, medios=n)


# ------------------------------------------------------------------ tope de la caché (Medios)
# Con documentales en 4K el disco se llena sin aviso. Por encima del tope (40 GB por defecto, en Preferencias) se borra
# lo preparado de los medios que lleven más tiempo sin usarse, nunca lo de un proyecto abierto ni lo que está en la
# cola. Al volver a abrir un proyecto viejo, lo que falta se prepara otra vez detrás (medios.py). Nunca se tocan los
# originales. Cuándo se usó cada medio lo dice la fecha de la marca .usado, que /media renueva como mucho cada hora.
import time as _time
_ultimo_uso: dict = {}
_podando = __import__("threading").Lock()


def usado(rid: str):
    ahora = _time.time()
    if ahora - _ultimo_uso.get(rid, 0) < 3600: return
    _ultimo_uso[rid] = ahora
    try: (_m.CACHE / rid / ".usado").touch()
    except OSError: pass


def _cuando(d: Path) -> float:
    for f in (d / ".usado", d / "recurso.json"):
        try: return f.stat().st_mtime
        except OSError: pass
    return 0.0


def _de_abiertos() -> set:
    import srv_cerrojo as cerrojo
    uso = set()
    for d in cerrojo.abiertos():
        try: uso.update(json.load(open(d / "proyecto.json", encoding="utf-8")).get("recursos", {}).keys())
        except Exception: pass
    return uso


def podar(tope_bytes: int | None = None):
    """Borra lo más viejo hasta quedar en el 90 % del tope. Devuelve cuánto y cuántos medios"""
    import srv_preferencias as preferencias, srv_cola as cola
    if tope_bytes is None:
        gb = preferencias.leer()["cache_tope_gb"]
        if not gb: return dict(liberado=0, medios=0)
        tope_bytes = int(gb * 1e9)
    if not _podando.acquire(blocking=False): return dict(liberado=0, medios=0)
    try:
        carpetas = [(d, _tam(d)) for d in _carpetas_recurso()]
        total = sum(t for _, t in carpetas)
        if total <= tope_bytes: return dict(liberado=0, medios=0)
        protegidos = _de_abiertos()
        hecho, n = 0, 0
        for d, t in sorted(carpetas, key=lambda x: _cuando(x[0])):
            if total - hecho <= tope_bytes * 0.9: break
            if d.name in protegidos or cola.pendiente(d.name) or d.parent != _m.CACHE: continue
            try: shutil.rmtree(d); hecho += t; n += 1; _m.RECURSOS.pop(d.name, None); _ultimo_uso.pop(d.name, None)
            except OSError as e: _m.log("no he podido podar", d.name, e)
        _m.log("caché por encima del tope", round(total / 1e9, 1), "GB. Borrados", n, "medios,", round(hecho / 1e9, 1), "GB")
        return dict(liberado=hecho, medios=n)
    finally:
        _podando.release()


@rutas.get("/api/cache/tope")
def tope():
    import srv_preferencias as preferencias
    return dict(tope_gb=preferencias.leer()["cache_tope_gb"], topes=list(preferencias.TOPES))
