# Lua · color. Da a la interfaz el texto de los LUT .cube del disco (el motor los lee y los pasa a una
# textura 3D, así el servidor no hace cálculo), la lista de los que hay en Biblioteca\Looks y los
# preajustes de color del usuario, que valen para todos los proyectos y se guardan junto a ellos.
import json, os
from pathlib import Path
from fastapi import APIRouter
from fastapi.responses import JSONResponse

rutas = APIRouter()
_m = None
MAX_LUT = 64 * 1024 * 1024   # un .cube de 65 puntos ronda los 8 MB


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


def looks():
    return _m.BIBLIOTECA / "Looks"


@rutas.get("/api/color/luts")
def lista_luts():
    """Los .cube de Biblioteca\\Looks, también en subcarpetas, por nombre"""
    base = looks()
    out = []
    if base.is_dir():
        for p in sorted(base.rglob("*")):
            if p.is_file() and p.suffix.lower() == ".cube":
                rel = p.relative_to(base)
                out.append({"nombre": " / ".join(rel.with_suffix("").parts), "ruta": str(p)})
    return {"carpeta": str(base), "luts": out}


@rutas.get("/api/color/lut")
def leer_lut(ruta: str):
    p = Path(ruta)
    if p.suffix.lower() != ".cube":
        return JSONResponse({"error": "Solo se leen LUT .cube"}, status_code=400)
    if not p.is_file():
        return JSONResponse({"error": f"No se encuentra {p.name}. ¿Se movió o se borró?"}, status_code=404)
    if p.stat().st_size > MAX_LUT:
        return JSONResponse({"error": f"{p.name} es demasiado grande para un LUT"}, status_code=400)
    # utf-8-sig: los .cube hechos en Windows pueden llevar la marca BOM
    return {"texto": p.read_text(encoding="utf-8-sig", errors="replace")}


def archivo_preajustes():
    import srv_preferencias as preferencias
    return Path(preferencias.junto("Color")) / "preajustes.json"


@rutas.get("/api/color/preajustes")
def ver_preajustes():
    a = archivo_preajustes()
    if not a.is_file():
        return {"preajustes": []}
    try:
        return {"preajustes": json.loads(a.read_text(encoding="utf-8-sig")).get("preajustes", [])}
    except Exception:
        return {"preajustes": []}


@rutas.post("/api/color/preajustes")
def guardar_preajustes(cuerpo: dict):
    lista = cuerpo.get("preajustes")
    if not isinstance(lista, list):
        return JSONResponse({"error": "preajustes"}, status_code=400)
    a = archivo_preajustes()
    a.parent.mkdir(parents=True, exist_ok=True)
    tmp = a.with_suffix(".tmp")
    tmp.write_text(json.dumps({"esquema": "montaxe.preajustes_color@1", "preajustes": lista}, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, a)
    return {"ok": True}
