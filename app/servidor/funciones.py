# Lua · qué funciones hay en este PC. Una sola lista. La leen la interfaz, que no enseña lo que no puede
# hacer, el servidor, que lo dice con una frase, y el conector, que no ofrece a la IA lo que no hay. No carga nada pesado.
import os
from pathlib import Path
import rutas as R

_cv = lambda: R.hay_motor() or any(p and Path(p).exists() for p in (os.environ.get("LUA_PY_CV"), str(R.VIDEO_ENV)))
_torch = lambda: any(p and Path(p).exists() for p in (os.environ.get("LUA_PY_TORCH"), str(R.MUSIC_ENV)))
_env = lambda k: bool(os.environ.get(k))

# id, cómo se llama y si la hay
FUNCIONES = {
    "transcribir": ("Transcribir la voz", lambda: _env("LUA_TRANSCRIPCION_FALSA") or (R.hay_motor() and (_env("LUA_VOZ") or (R.RAIZ / "app" / "voz" / "escribir.exe").exists()))),
    "mejorar_voz": ("Mejorar la voz", lambda: _env("LUA_VOZ_FALSA") or (R.local("voz") / "runtime" / "Scripts" / "python.exe").exists()),
    "separar_voz": ("Separar la voz de la música", lambda: _env("LUA_VOCES_FALSO") or _env("LUA_PY_DEMUCS") or R.MUSIC_ENV.exists()),
    "quitar_fondo": ("Quitar el fondo", R.hay_motor),
    "seguir": ("Seguir una zona", _cv),
    "estabilizar": ("Estabilizar", _cv),
    "igualar_color": ("Igualar el color", _cv),
    "caras": ("Seguir a la persona", _cv),
    "camara_lenta": ("La cámara lenta suave", _torch),
    "ampliar": ("Ampliar una foto", _cv),
    "foto3d": ("La foto en 3D", lambda: Path(os.environ.get("LUA_FOTO3D_PY") or R.FOTO3D_PY).exists()),
    "analizar_musica": ("Analizar la música", lambda: _env("LUA_ANALISIS_FALSO") or (R.MUSIC_ENV.exists() and (R.MOTOR / "musica").is_dir())),
    "describir_musica": ("Buscar música por cómo suena", lambda: R.MUSIC_ENV.exists() and (R.MOTOR / "musica").is_dir()),
    "buscar_imagenes": ("Buscar imágenes en la web", lambda: _env("LUA_IMAGENES_FALSAS") or (R.VIDEO_ENV.exists() and (R.MOTOR / "imagenes").is_dir())),
    "youtube": ("Bajar de YouTube", lambda: _env("LUA_YOUTUBE_FALSO") or R.YOUTUBE.exists()),
}


def hay(f):
    try: return bool(FUNCIONES[f][1]())
    except OSError: return False


def lista(): return {k: hay(k) for k in FUNCIONES}


def falta(f): return f"{FUNCIONES[f][0]} no está en esta versión de Lua."
