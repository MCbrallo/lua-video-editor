# Lua · la puerta de la IA. El conector (app\mcp\lua_mcp.py) entra por aquí y no por el puerto de
# depuración de WebView2, que no tiene contraseña. Tres condiciones para pasar.
#   1. El usuario ha encendido «Dejar que una IA trabaje en Lua». De serie está apagado y solo se enciende desde la pantalla.
#   2. Quien llama trae el código de esta sesión. Está en un archivo de la carpeta privada del usuario en Windows, que otro
#      usuario del PC no puede leer, y cambia cada vez que se abre Lua o se vuelve a encender.
#   3. Lua no corre como administrador aparte. Si no, un programa sin permisos mandaría en uno que los tiene.
# Lo que no impide. Un programa que ya corre con la cuenta del usuario puede leer ese archivo, igual que sus demás archivos.
# Lo que pide la IA lo hace la página (ui\src\editor\puertaIA.ts), con las mismas operaciones que la interfaz y con deshacer.
import os, json, time, asyncio, hmac, itertools, secrets
from pathlib import Path
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
import permisos, rutas as R
import srv_preferencias as pref

rutas = APIRouter()
_m = None
PUERTO = None
_codigo = ""
_cliente = None
_n = itertools.count(1)
_cola: list[dict] = []
_esperan: dict[str, asyncio.Future] = {}
_hay: asyncio.Event | None = None
_pagina = 0.0                                   # la última vez que la página preguntó
SIN_PERMISO = dict(codigo="IA_SIN_PERMISO", mensaje="Lua no deja entrar a ninguna IA ahora mismo",
                   arreglo="Pide al usuario que encienda «Dejar que una IA trabaje en Lua». Está en Lua, en Conecta cualquier IA. No lo puede encender la IA")


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


def motivo():
    """Por qué no se puede abrir aunque se quiera, o None"""
    if permisos.administrador_aparte(): return "Lua está abierto como administrador. Ciérralo y ábrelo normal para conectar una IA."
    return None


def permitido(): return bool(pref.leer()["ia"]) and not motivo()


def abrir(puerto=None):
    """Escribe el archivo con el puerto y un código nuevo si hay permiso, o lo quita si no"""
    global PUERTO, _codigo
    if puerto: PUERTO = puerto
    if os.environ.get("LUA_SIN_PUERTA") or not PUERTO: return
    if not permitido(): cerrar(); return
    _codigo = secrets.token_urlsafe(32)
    f = permisos.archivo_puerta(R.DATOS); f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_name(f.name + ".tmp")
    tmp.write_text(json.dumps(dict(puerto=PUERTO, codigo=_codigo, pid=os.getpid())), encoding="utf-8"); os.replace(tmp, f)


def cerrar():
    """Quita el archivo, si es de este Lua, y responde a lo que esté esperando"""
    global _codigo
    _codigo = ""; _cola.clear()
    for q in list(_esperan.values()):
        if not q.done(): q.set_result(dict(ok=False, error=SIN_PERMISO))
    f = permisos.archivo_puerta(R.DATOS)
    try:
        if json.loads(f.read_text(encoding="utf-8")).get("pid") == os.getpid(): f.unlink()
    except (OSError, ValueError): pass


# ------------------------------------------------------------ la página (con el token de la ventana)
def _estado(): return dict(si=permitido() and bool(_codigo), motivo=motivo(), cliente=_cliente)


@rutas.get("/api/puerta")
async def ver(): return _estado()


@rutas.post("/api/puerta")
async def cambiar(cuerpo: dict):
    si = bool(cuerpo.get("si"))
    pref.poner_ia(si)
    abrir() if si else cerrar()
    if _hay: _hay.set()
    _m.log("la IA", "puede entrar" if _estado()["si"] else "no puede entrar")
    return _estado()


@rutas.get("/api/puerta/siguiente")
async def siguiente():
    """Los encargos que hay, o ninguno si en 20 s no llega nada"""
    global _hay, _pagina
    _pagina = time.time()
    if _hay is None: _hay = asyncio.Event()
    if not _cola:
        _hay.clear()
        try: await asyncio.wait_for(_hay.wait(), 20)
        except asyncio.TimeoutError: pass
    out = list(_cola); _cola.clear(); _pagina = time.time()
    return dict(encargos=out, si=_estado()["si"])


@rutas.post("/api/puerta/respuesta")
async def respuesta(cuerpo: dict):
    q = _esperan.get(str(cuerpo.get("id")))
    if q and not q.done(): q.set_result(cuerpo.get("r") or dict(ok=False, error=dict(codigo="ERROR", mensaje="Lua no ha contestado")))
    return dict(ok=True)


# ------------------------------------------------------------ la IA (con el código de la puerta)
def _pasa(req: Request):
    if not permitido() or not _codigo: return JSONResponse(dict(ok=False, error=SIN_PERMISO), status_code=403)
    # una página web no puede mandar esta cabecera a otro sitio sin permiso, pero si lo intenta tampoco entra
    if req.headers.get("origin") or not hmac.compare_digest(req.headers.get("x-lua-codigo", ""), _codigo):
        return JSONResponse(dict(ok=False, error=dict(codigo="CODIGO_MAL", mensaje="Ese código no es el de este Lua")), status_code=401)
    return None


@rutas.get("/ia/estado")
async def ia_estado(req: Request):
    if (x := _pasa(req)): return x
    return dict(ok=True, pagina=time.time() - _pagina < 30)


@rutas.post("/ia/pedir")
async def ia_pedir(req: Request, cuerpo: dict):
    global _cliente, _hay
    if (x := _pasa(req)): return x
    _cliente = str(cuerpo.get("cliente") or "")[:40] or None
    i = f"e{next(_n)}"; q = asyncio.get_running_loop().create_future(); _esperan[i] = q
    if _hay is None: _hay = asyncio.Event()
    _cola.append(dict(id=i, cuerpo=str(cuerpo.get("cuerpo") or ""), editor=bool(cuerpo.get("editor", True)), cliente=_cliente or "")); _hay.set()
    try: return await asyncio.wait_for(q, min(3600.0, float(cuerpo.get("espera") or 600)))
    except asyncio.TimeoutError:
        _cola[:] = [e for e in _cola if e["id"] != i]
        return dict(ok=False, error=dict(codigo="TARDA", mensaje="Lua no ha contestado a tiempo", arreglo="Mira con lua_trabajos si sigue trabajando antes de repetirlo"))
    finally: _esperan.pop(i, None)
