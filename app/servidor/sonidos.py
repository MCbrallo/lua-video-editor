# Lua · sonidos. Los 420 sonidos del banco (kit de
# Wyzowl y Kenney, CC0, en recursos\catalogo.json, solo lectura) y los que el usuario suelte en Biblioteca\Sonidos. Cada
# uno con su punto de sincronía (sync_s, donde el sonido «pega») y su nivel (lufs y bajo_voz_db del kit), para que al
# ponerlo sobre un corte pegue justo en el corte y suene a su nivel bajo la voz.
import os, json, subprocess
from pathlib import Path
from fastapi import APIRouter
from fastapi.responses import FileResponse, JSONResponse, Response

rutas = APIRouter()
_m = None
_cache = {}
EXT = {".wav", ".mp3", ".flac", ".ogg", ".m4a", ".aif", ".aiff", ".opus"}

# las 28 categorías del kit en cinco familias, con nombre en español
FAMILIAS = {
    "transiciones": ("Transiciones", {"whooshes", "reverse-whooshes", "swishes-and-zips", "swipes", "risers-and-fallers"}),
    "golpes": ("Golpes", {"impacts", "cinematic-hits", "booms-and-bass", "logo-stings"}),
    "brillos": ("Pops y brillos", {"pops", "shimmers", "appear-and-vanish", "bounce-spin-zoom", "shape-changes", "celebration"}),
    "interfaz": ("Interfaz", {"interface", "notifications", "digital", "data", "tones", None}),
    "objetos": ("Objetos", {"keyboard", "mechanical", "foley", "everyday-props", "writing-and-drawing", "money", "phone", "time"}),
}
CATEGORIA = {"whooshes": "Whoosh", "reverse-whooshes": "Whoosh al revés", "swishes-and-zips": "Silbidos y cremalleras", "swipes": "Barridos",
             "risers-and-fallers": "Subidas y caídas", "impacts": "Impactos", "cinematic-hits": "Golpes de cine", "booms-and-bass": "Graves",
             "logo-stings": "Firmas", "pops": "Pops", "shimmers": "Brillos", "appear-and-vanish": "Aparecer y desaparecer",
             "bounce-spin-zoom": "Rebotes y giros", "shape-changes": "Cambios de forma", "celebration": "Celebración", "interface": "Interfaz",
             "notifications": "Avisos", "digital": "Digital", "data": "Datos", "tones": "Tonos", None: "Interfaz (Kenney)", "keyboard": "Teclado",
             "mechanical": "Mecánico", "foley": "Foley", "everyday-props": "Objetos", "writing-and-drawing": "Escribir y dibujar", "money": "Dinero",
             "phone": "Teléfono", "time": "Tiempo", "propios": "Tuyos"}


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


def _familia(cat):
    for k, (_, cats) in FAMILIAS.items():
        if cat in cats: return k
    return "propios"


def catalogo():
    """El banco más Biblioteca\\Sonidos. Se relee si cambia el catálogo o la carpeta."""
    f = _m.SONIDOS / "recursos" / "catalogo.json"
    propia = _m.BIBLIOTECA / "Sonidos"
    clave = (f.stat().st_mtime if f.exists() else 0, tuple(sorted((p.name, p.stat().st_mtime) for p in propia.rglob("*") if p.suffix.lower() in EXT)) if propia.exists() else ())
    if _cache.get("clave") == clave: return _cache["lista"]
    out = []
    if f.exists():
        for x in json.load(open(f, encoding="utf-8"))["recursos"]:
            if x.get("tipo") != "sonido": continue
            cat = x.get("categoria")
            out.append(dict(id=x["id"], ruta=x["ruta"], nombre=x.get("nombre") or x["id"].split("/")[-1], descripcion=x.get("descripcion"),
                            etiquetas=x.get("etiquetas") or [], usar_para=x.get("usar_para") or [], evitar=x.get("evitar") or [],
                            categoria=CATEGORIA.get(cat, cat), cat_kit=cat, familia=_familia(cat), duracion=x.get("duracion"), sync=x.get("sync_s") or 0.0,
                            lufs=x.get("lufs"), rms_db=x.get("rms_db"), bajo_voz=x.get("bajo_voz_db"), pack=x.get("pack"), licencia=x.get("licencia")))
    if propia.exists():
        for p in sorted(propia.rglob("*")):
            if p.suffix.lower() not in EXT or not p.is_file(): continue
            out.append(dict(id=f"propio/{p.relative_to(propia).as_posix()}", ruta=str(p), nombre=p.stem, descripcion=None, etiquetas=[],
                            usar_para=[], evitar=[], categoria="Tuyos", familia="propios", duracion=None, sync=0.0, lufs=None, rms_db=None,
                            bajo_voz=None, pack="propio", licencia=None))
    _cache.update(clave=clave, lista=out)
    return out


def volumen(x):
    """El volumen del clip para que suene al nivel del kit. La voz queda a −14 LUFS tras el máster, y el kit dice
    cuántos dB por debajo de ella va cada sonido (bajo_voz_db, −6 si no lo dice). Sin LUFS medidos, con su RMS."""
    nivel = x.get("lufs") if x.get("lufs") is not None else ((x.get("rms_db") or -20) + 3)
    return round(max(-30.0, min(6.0, -14 + (x.get("bajo_voz") if x.get("bajo_voz") is not None else -6) - nivel)), 1)


@rutas.get("/api/sonidos")
def api_sonidos():
    L = catalogo()
    fam = [dict(id=k, nombre=n, n=sum(1 for x in L if x["familia"] == k)) for k, (n, _) in FAMILIAS.items()]
    if any(x["familia"] == "propios" for x in L): fam.append(dict(id="propios", nombre="Tuyos", n=sum(1 for x in L if x["familia"] == "propios")))
    import sonidos_es as E
    grupos = E.agrupar([dict(x, volumen=volumen(x)) for x in L])
    for g in grupos:
        g["variantes"] = [dict(id=v["id"], ruta=v["ruta"], etiqueta=v["etiqueta"], claves=v["claves"], duracion=v.get("duracion"), sync=v["sync"], volumen=v["volumen"],
                               buscar=" ".join([v["nombre"], *(v.get("etiquetas") or [])]).lower()) for v in g["variantes"]]
    usos = [dict(id=u, nombre=n, explica=e, n=sum(1 for g in grupos if g["uso"] == u)) for u, n, e in E.USOS]
    if any(g["uso"] == "tuyos" for g in grupos): usos.append(dict(id="tuyos", nombre="Tuyos", explica="Lo que hay en Biblioteca\\Sonidos", n=sum(1 for g in grupos if g["uso"] == "tuyos")))
    return dict(usos=usos, grupos=grupos, archivos=len(L), carpeta=str(_m.BIBLIOTECA / "Sonidos"))


@rutas.get("/media/sonido")
def escuchar(id: str):
    x = next((s for s in catalogo() if s["id"] == id), None)
    return FileResponse(x["ruta"]) if x and Path(x["ruta"]).exists() else Response(status_code=404)
