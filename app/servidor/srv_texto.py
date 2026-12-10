# Lua · plantillas de texto propias. Las que el usuario guarda desde un rótulo o una forma: texto, estilo,
# aspecto, posición, animación y duración. Valen para todos los proyectos, así que viven en un JSON junto a los
# proyectos (como las preferencias del servidor). Las de serie van en la interfaz y no se guardan aquí.
import os, json, threading
from fastapi import APIRouter
from fastapi.responses import JSONResponse

rutas = APIRouter()
_m = None
_cerrojo = threading.Lock()
TOPE = 200


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


def archivo():
    import srv_preferencias as preferencias
    return preferencias.junto("plantillas_texto.json")


def leer():
    try:
        x = _m.leer_json(archivo())
    except (OSError, ValueError): return []
    return [p for p in x if isinstance(p, dict) and isinstance(p.get("id"), str) and isinstance(p.get("nombre"), str)] if isinstance(x, list) else []


@rutas.get("/api/plantillas_texto")
def ver():
    return {"plantillas": leer()}


@rutas.put("/api/plantillas_texto")
def guardar(cuerpo: dict):
    lista = (cuerpo or {}).get("plantillas")
    if not isinstance(lista, list) or len(lista) > TOPE or not all(isinstance(p, dict) and isinstance(p.get("id"), str) and isinstance(p.get("nombre"), str) for p in lista):
        return JSONResponse({"error": "Las plantillas no tienen la forma esperada"}, status_code=400)
    with _cerrojo:
        f = archivo(); f.parent.mkdir(parents=True, exist_ok=True)
        tmp = f.with_name(f"{f.name}.{os.urandom(4).hex()}.tmp")
        with open(tmp, "w", encoding="utf-8") as h: json.dump(lista, h, ensure_ascii=False, indent=1)
        os.replace(tmp, f)
    return {"plantillas": lista}
