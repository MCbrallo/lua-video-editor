# Lua · dónde vive cada cosa y el registro, sin nada pesado. Lo separa de principal.py para que la ventana pueda
# abrirse antes de cargar el servidor: importar principal (FastAPI y sus 50 módulos) tarda 2 a 3 s, y la ventana solo
# necesita saber dónde está la caché y poder apuntar en el registro. principal.py toma de aquí lo mismo.
import os, re, sys, json, time
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]                      # el programa (app\ cuelga de aquí)
# Un ffmpeg propio en app\ffmpeg\bin gana al que haya en el PC. Hoy Lua no lo lleva (se usa el de winget, GPL, que
# Lua no reparte). Si algún día se reparte uno, que sea LGPL y aquí basta con dejarlo en esa carpeta
_FF = RAIZ / "app" / "ffmpeg" / "bin"
if (_FF / "ffmpeg.exe").exists(): os.environ["PATH"] = str(_FF) + os.pathsep + os.environ.get("PATH", "")


# Lo que aún vive fuera de Lua (los motores de palabras, voz, imagen y música) solo está en el PC donde se hace. Sus
# carpetas van en app\local.json, que no se reparte ni se sube. Sin ese archivo Lua no tiene ninguna, y cada función dice que le
# falta (funciones.py). LUA_LOCAL apunta a otro archivo; «no» hace de PC de un comprador, para las pruebas
def _local():
    f = os.environ.get("LUA_LOCAL") or str(RAIZ / "app" / "local.json")
    try:
        with open(f, encoding="utf-8-sig") as h: x = json.load(h)
        return x if isinstance(x, dict) else {}
    except (OSError, ValueError): return {}


LOCAL = _local()


def local(clave):
    """Una carpeta o un archivo de app\\local.json. Si no está, un sitio que no existe, para que el que mire lo vea vacío"""
    return Path(str(LOCAL[clave])) if LOCAL.get(clave) else RAIZ / "app" / "no_esta" / clave


TOOLS = local("herramientas")
VIDEO_ENV = Path(os.environ.get("LUA_ENV_VIDEO") or TOOLS / "video-env" / "Scripts" / "python.exe")
MUSIC_ENV = Path(os.environ.get("LUA_ENV_MUSICA") or TOOLS / "music-env" / "Scripts" / "python.exe")
MOTOR = local("motor")                 # alinear, bordes, escondidas, compases y buscar imágenes
SONIDOS = local("sonidos")             # la carpeta de recursos\\catalogo.json
YOUTUBE = local("youtube")
FOTO3D_PY = local("foto3d")
# El motor de los modelos va en el Python que lleva Lua (app\python), con onnxruntime, DirectML y OpenCV. El mismo en la
# copia de trabajo y en lo instalado. LUA_PY_MODELOS apunta a otro, para las pruebas
MOTOR_PY = Path(os.environ.get("LUA_PY_MODELOS") or RAIZ / "app" / "python" / "python.exe")


def hay_motor(): return bool(os.environ.get("LUA_PY_MODELOS")) or (RAIZ / "app" / "python" / "Lib" / "site-packages" / "onnxruntime").is_dir()


def python_cv():
    """El Python con OpenCV y onnxruntime"""
    for p in (os.environ.get("LUA_PY_CV"), str(MOTOR_PY) if hay_motor() else None, str(VIDEO_ENV)):
        if p and Path(p).exists(): return p
    return sys.executable

# Nombres que cambiaron dentro de los proyectos (estilos de letra, la mejora de voz, quién hizo cada cosa). Se ponen al día al
# leer, así un proyecto o una copia de antes se abre igual. La lista también está en app\local.json, porque solo hay
# proyectos de antes en ese PC
_ANTIGUOS = [(re.compile(a), b) for a, b in LOCAL.get("nombres_antiguos", [])]


def al_dia(texto):
    for a, b in _ANTIGUOS: texto = a.sub(b, texto)
    return texto


def _datos():
    """Dónde viven proyectos, biblioteca, caché, copias y ajustes. En la copia de trabajo es la misma carpeta del programa
    (Lua). Instalado, la que eligió el instalador (app\\instalacion.json), siempre fuera de la
    carpeta del programa: así desinstalar no puede llevarse nada del usuario"""
    if os.environ.get("LUA_DATOS"): return Path(os.environ["LUA_DATOS"])
    try:
        with open(RAIZ / "app" / "instalacion.json", encoding="utf-8-sig") as f: d = json.load(f).get("datos")
        if d: return Path(os.path.expandvars(d))
    except (OSError, ValueError, AttributeError): pass
    return RAIZ


DATOS = _datos()
CACHE = DATOS / "cache"
CACHE.mkdir(parents=True, exist_ok=True)


def log(*a):
    """A la consola si la hay y siempre a cache\\registro.log (abierto con Lua.exe no hay consola)."""
    linea = " ".join([time.strftime("%H:%M:%S"), *map(str, a)])
    # una consola que no es UTF-8 no puede tumbar lo que se registra (un «：» en un nombre daba un 500 al importar)
    if sys.stdout:
        try: print(linea, flush=True)
        except (UnicodeEncodeError, OSError, ValueError):
            try: print(linea.encode("ascii", "replace").decode(), flush=True)
            except (OSError, ValueError): pass
    try:
        with open(CACHE / "registro.log", "a", encoding="utf-8") as f: f.write(time.strftime("%Y-%m-%d ") + linea + "\n")
    except OSError: pass
