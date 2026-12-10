# Lua · copia de seguridad diaria de los proyectos (Proyecto). El diario protege de un corte de luz,
# no de una carpeta borrada o de un cambio que se guardó encima. Una vez al día (al arrancar y cada hora se mira si ya
# está la de hoy) se copian todas las carpetas .montaxe a «Copias de seguridad\AAAA-MM-DD», sin lo exportado, que se
# puede volver a sacar. Se guardan las últimas 7. Lo que no cambió desde la copia anterior no se copia otra vez: es un
# enlace duro al mismo archivo (NTFS), así siete copias de una grabación ocupan como una.
import os, re, json, time, shutil, secrets, threading
from pathlib import Path
from fastapi import APIRouter
from fastapi.responses import JSONResponse

rutas = APIRouter()
_m = None
_cerrojo = threading.Lock()
_estado = dict(haciendo=False, ultima=None, error=None)
DIA = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)
    if not os.environ.get("LUA_SIN_COPIAS"):
        threading.Thread(target=_reloj, daemon=True, name="copias").start()


def carpeta():
    import srv_preferencias as preferencias
    return preferencias.junto("Copias de seguridad")


def dias():
    """Las copias terminadas, de la más nueva a la más vieja"""
    c = carpeta()
    if not c.is_dir(): return []
    return sorted((d for d in c.iterdir() if d.is_dir() and DIA.match(d.name) and (d / "copia.json").exists()), key=lambda d: d.name, reverse=True)


def _reloj():
    time.sleep(float(os.environ.get("LUA_COPIAS_ESPERA", 90)))     # que arranque tranquilo
    while True:
        try:
            import srv_preferencias as preferencias
            if preferencias.leer()["copias"]: hacer()
        except Exception as e: _m.log("copia de seguridad", e)
        time.sleep(3600)


def _igual(a: Path, b: Path):
    try:
        x, y = a.stat(), b.stat()
        return x.st_size == y.st_size and int(x.st_mtime) == int(y.st_mtime)
    except OSError: return False


def _copiar_arbol(src: Path, dst: Path, antes: Path | None, cuenta):
    for raiz, dirs, archivos in os.walk(src):
        r = Path(raiz); rel = r.relative_to(src)
        dirs[:] = [x for x in dirs if not (rel == Path(".") and x == "exportado") and not x.startswith(".")]
        (dst / rel).mkdir(parents=True, exist_ok=True)
        for a in archivos:
            if a.endswith(".tmp") or a == ".abierto.json": continue
            s, t = r / a, dst / rel / a
            v = antes / rel / a if antes else None
            if v is not None and _igual(s, v):
                try: os.link(v, t); cuenta["enlaces"] += 1; continue
                except OSError: pass
            try: shutil.copy2(s, t); cuenta["bytes"] += t.stat().st_size
            except OSError as e: _m.log("copia, no he podido copiar", s, e)


def hacer(forzar=False):
    """La copia de hoy, si no está ya (o otra vez con forzar). Se arma en una carpeta oculta y se le pone el nombre al
    final: nunca queda una copia a medias con nombre de copia"""
    import srv_preferencias as preferencias
    with _cerrojo:
        if _estado["haciendo"]: return dict(ok=False, error="Ya se está haciendo una copia")
        _estado["haciendo"] = True
    try:
        hoy = time.strftime("%Y-%m-%d"); c = carpeta(); c.mkdir(parents=True, exist_ok=True)
        final = c / hoy
        if final.exists() and (final / "copia.json").exists() and not forzar: return dict(ok=True, dia=hoy, ya=True)
        previas = [d for d in dias() if d.name != hoy]
        antes = previas[0] if previas else (final if final.exists() else None)
        tmp = c / f".haciendo_{hoy}_{secrets.token_hex(3)}"
        cuenta = dict(bytes=0, enlaces=0, proyectos=0)
        t0 = time.time()
        for d in sorted(_m.PROYECTOS.glob("*.montaxe")):
            if not (d / "proyecto.json").exists(): continue
            _copiar_arbol(d, tmp / d.name, (antes / d.name) if antes and (antes / d.name).exists() else None, cuenta)
            cuenta["proyectos"] += 1
        _m.escribir_json(tmp / "copia.json", dict(t=time.time(), **cuenta))
        if final.exists():
            viejo = c / f".borrando_{secrets.token_hex(3)}"; os.replace(final, viejo); shutil.rmtree(viejo, ignore_errors=True)
        os.replace(tmp, final)
        n = preferencias.leer()["copias_n"]
        for d in dias()[n:]:
            viejo = c / f".borrando_{secrets.token_hex(3)}"
            try: os.replace(d, viejo); shutil.rmtree(viejo, ignore_errors=True)
            except OSError as e: _m.log("copia, no he podido borrar la vieja", d, e)
        for d in c.glob(".haciendo_*"):                 # restos de una copia que no terminó (apagón)
            if d != tmp and time.time() - d.stat().st_mtime > 3600: shutil.rmtree(d, ignore_errors=True)
        _estado.update(ultima=time.time(), error=None)
        _m.log("copia de seguridad", hoy, cuenta["proyectos"], "proyectos", round(cuenta["bytes"] / 2 ** 20), "MB nuevos", f"{time.time() - t0:.1f} s")
        return dict(ok=True, dia=hoy, **cuenta)
    except Exception as e:
        _estado["error"] = str(e); _m.log("copia de seguridad falló", e)
        return dict(ok=False, error=f"No he podido hacer la copia ({getattr(e, 'strerror', None) or e})")
    finally:
        _estado["haciendo"] = False


def _resumen_de(f: Path):
    P = _m.leer_json(f)
    clips = sum(len(s.get("clips", [])) for s in P.get("secuencias", []))
    return P, dict(rev=P.get("rev"), clips=clips, nombre=P.get("nombre"), t=f.stat().st_mtime)


@rutas.get("/api/copias")
def lista():
    import srv_preferencias as preferencias
    out = []
    for d in dias():
        try: info = _m.leer_json(d / "copia.json")
        except Exception: info = {}
        out.append(dict(dia=d.name, t=info.get("t"), proyectos=info.get("proyectos"), bytes=info.get("bytes")))
    a = preferencias.leer()
    return dict(carpeta=str(carpeta()), copias=out, activas=a["copias"], guardar=a["copias_n"], haciendo=_estado["haciendo"], error=_estado["error"])


@rutas.post("/api/copias/ahora")
def ahora():
    r = hacer(forzar=True)
    return r if r.get("ok") else JSONResponse(r, status_code=409)


@rutas.get("/api/proyecto/{pid}/copias")
def del_proyecto(pid: str):
    """Las copias de seguridad que tienen este proyecto, de la más nueva a la más vieja"""
    pid = _m.limpiar_id(pid); out = []
    for d in dias():
        for f in d.glob("*.montaxe/proyecto.json"):
            try: P, r = _resumen_de(f)
            except Exception: continue
            if P.get("id") == pid: out.append(dict(dia=d.name, **r)); break
    return dict(copias=out)


@rutas.get("/api/proyecto/{pid}/copias/{dia}")
def leer_copia(pid: str, dia: str):
    """El proyecto tal como estaba en la copia de ese día, para volver a él desde el historial"""
    pid = _m.limpiar_id(pid)
    if not DIA.match(dia): return JSONResponse({"error": "Día no válido"}, status_code=400)
    d = carpeta() / dia
    for f in d.glob("*.montaxe/proyecto.json"):
        try: P = _m.leer_json(f)
        except Exception: continue
        if P.get("id") == pid: return dict(proyecto=P)
    return JSONResponse({"error": "Esa copia no tiene este proyecto"}, status_code=404)


@rutas.post("/api/proyecto/{pid}/copias/{dia}/abrir")
def abrir_copia(pid: str, dia: str):
    """La copia de ese día como un proyecto aparte, «<nombre> (copia del 29-11)». El de ahora no se toca"""
    r = leer_copia(pid, dia)
    if not isinstance(r, dict): return r
    P = r["proyecto"]
    P.update(id=_m.nuevo_id(), rev=0, nombre=f"{P.get('nombre', 'Proyecto')} (copia del {dia[8:10]}-{dia[5:7]})"[:100])
    _m.proyecto_nuevo(dict(proyecto=P))
    return dict(id=P["id"])
