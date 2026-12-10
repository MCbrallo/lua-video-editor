# Lua · conectar una IA de fuera. Dice con qué orden se arranca el conector de este Lua (app\mcp\lua_mcp.py con
# el Python que lleva dentro), para que la pantalla «Conecta cualquier IA» dé el texto ya hecho para cada app. Lua no llama a
# ninguna IA ni guarda claves: la IA es la del usuario y entra por el conector (MCP).
from pathlib import Path
from fastapi import APIRouter

rutas = APIRouter()
_m = None


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


def python():
    """El Python del conector. En la copia de trabajo manda app\\entorno; instalado, el que Lua lleva en app\\python"""
    a = Path(_m.RAIZ) / "app"
    for p in (a / "entorno" / "Scripts" / "python.exe", a / "python" / "python.exe"):
        if p.exists(): return p
    return None


@rutas.get("/api/funciones")
def que_hay():
    """Las funciones que hay en este PC (funciones.py)"""
    import funciones
    return funciones.lista()


@rutas.get("/api/conector")
def conector():
    a = Path(_m.RAIZ) / "app"; py = python(); guion = a / "mcp" / "lua_mcp.py"
    ext = next((p for p in (a / "mcp" / "Lua.mcpb", Path(_m.RAIZ) / "conectores" / "Lua.mcpb") if p.exists()), None)
    return dict(listo=bool(py and guion.exists()), orden=str(py or a / "python" / "python.exe"), argumentos=["-X", "utf8", str(guion)], extension=str(ext) if ext else None)
