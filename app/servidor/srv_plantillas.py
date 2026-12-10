# Lua · plantillas de proyecto (Proyecto). Una plantilla es un proyecto de partida: formato, cadencia,
# pistas, estilos de los subtítulos y del máster, y si se quiere la música y los rótulos. Se guarda desde un proyecto
# del inicio y se empieza otro desde ella. Viven en «Plantillas», junto a los proyectos, un JSON por plantilla.
import re, json, time, copy
from pathlib import Path
from fastapi import APIRouter
from fastapi.responses import JSONResponse

rutas = APIRouter()
_m = None
QUE = ("formato", "musica")    # formato: sin clips. musica: también la música y los rótulos


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


def carpeta():
    import srv_preferencias as preferencias
    return preferencias.junto("Plantillas")


def de_proyecto(P, que):
    """La plantilla de un proyecto. Lo que depende de lo que se dijo (palabras, transcripciones, marcadores, rango) no
    pasa. Con `musica` pasan los clips de las pistas de música y de texto, con sus medios"""
    T = copy.deepcopy(P)
    T.pop("transcripciones", None)
    usados = set()
    for s in T.get("secuencias", []):
        tipo = {p["id"]: (p.get("tipo"), p.get("papel")) for p in s.get("pistas", [])}
        quedan = []
        if que == "musica":
            for c in s.get("clips", []):
                t, papel = tipo.get(c.get("pista"), (None, None))
                if (t == "audio" and papel == "musica") or (t == "texto" and c.get("texto") is not None):
                    c.pop("ancla", None); c.pop("enlace", None); c.pop("rider", None)
                    quedan.append(c)
                    if c.get("recurso"): usados.add(c["recurso"].split("@")[0].split("~")[0])
        s["clips"] = quedan
        s["marcadores"] = []; s.pop("rango", None)
        for st in s.get("subtitulos", []) or []:
            for k in ("cambios", "enfasis", "partir", "unir", "quitar"): st.pop(k, None)
        s["subtitulos"] = [st for st in s.get("subtitulos", []) or []]
        m = s.get("mezcla", {}).get("master", {}); m.pop("ganancia_db", None)
    T["recursos"] = {k: v for k, v in T.get("recursos", {}).items() if k in usados}
    return T


def _resumen(f: Path):
    x = _m.leer_json(f)
    P = x["proyecto"]; s = (P.get("secuencias") or [{}])[0]; fmt = s.get("formato", {}); q = fmt.get("fps") or [30, 1]
    return dict(id=f.stem, nombre=x.get("nombre") or f.stem, t=x.get("t"), que=x.get("que"), ancho=fmt.get("ancho"), alto=fmt.get("alto"),
                fps=round(q[0] / q[1], 3) if q[1] else 30, pistas=len(s.get("pistas", [])), clips=sum(len(z.get("clips", [])) for z in P.get("secuencias", [])))


@rutas.get("/api/plantillas")
def lista():
    c = carpeta(); out = []
    for f in sorted(c.glob("*.json")) if c.is_dir() else []:
        try: out.append(_resumen(f))
        except Exception as e: _m.log("plantilla ilegible", f.name, e)
    return dict(plantillas=sorted(out, key=lambda x: x["nombre"].lower()), carpeta=str(c))


@rutas.post("/api/plantillas")
def guardar(cuerpo: dict):
    d = _m.carpeta_proyecto(cuerpo.get("pid", ""))
    if not d: return JSONResponse({"error": "No encuentro el proyecto"}, status_code=404)
    nombre = _m.nombre_visible(cuerpo.get("nombre"))[:60]
    if not nombre: return JSONResponse({"error": "Ponle un nombre a la plantilla"}, status_code=400)
    que = cuerpo.get("que") if cuerpo.get("que") in QUE else "formato"
    c = carpeta(); c.mkdir(parents=True, exist_ok=True)
    base = re.sub(r"[^\w-]+", "_", nombre.lower()).strip("_")[:50] or "plantilla"
    # la misma plantilla con el mismo nombre se sustituye: guardar otra vez es actualizarla
    for f in c.glob("*.json"):
        try:
            if _m.leer_json(f).get("nombre", "").lower() == nombre.lower(): base = f.stem; break
        except Exception: pass
    T = de_proyecto(_m.leer_json(d / "proyecto.json"), que)
    _m.escribir_json(c / f"{base}.json", dict(esquema="montaxe.plantilla@1", nombre=nombre, t=time.time(), que=que, proyecto=T))
    _m.log("plantilla guardada", nombre, que)
    return _resumen(c / f"{base}.json")


@rutas.delete("/api/plantillas/{tid}")
def borrar(tid: str):
    f = carpeta() / f"{_m.limpiar_id(tid)}.json"
    if not f.exists(): return JSONResponse({"error": "No encuentro la plantilla"}, status_code=404)
    f.unlink(); return dict(ok=True)


@rutas.post("/api/plantillas/{tid}/nuevo")
def nuevo(tid: str, cuerpo: dict):
    """Un proyecto nuevo desde la plantilla, con su id, su nombre y la fecha de hoy. Se abre como cualquier otro"""
    f = carpeta() / f"{_m.limpiar_id(tid)}.json"
    if not f.exists(): return JSONResponse({"error": "No encuentro la plantilla"}, status_code=404)
    P = _m.leer_json(f)["proyecto"]
    P.update(id=_m.nuevo_id(), nombre=_m.nombre_visible(cuerpo.get("nombre")) or "Proyecto", rev=0, creado=time.strftime("%Y-%m-%dT%H:%M:%S"))
    r = _m.proyecto_nuevo(dict(proyecto=P, sesion=cuerpo.get("sesion")))
    return dict(id=P["id"], **r)
