# Lua · la ventana como una app normal. Recuerda su tamaño y su sitio entre sesiones, lleva el
# icono de Lua en la barra de tareas y apunta cuánto tarda en arrancar.
# El sitio se guarda y se pone con GetWindowPlacement y SetWindowPlacement de Windows, no con las medidas de pywebview:
# pywebview multiplica la posición por la escala de la pantalla pero no el tamaño, y a 200 % (la pantalla del usuario)
# la ventana volvería el doble de grande o en otro sitio. Las dos funciones de Windows hablan en los mismos píxeles,
# así lo que se guarda es exactamente lo que se pone, también maximizada (se recuerda el tamaño de antes de maximizar).
import os, sys, json, time, ctypes
from pathlib import Path

T0 = time.time()                       # ventana.py lo importa lo primero: es el principio del arranque
ID_APP = "Lua.Editor"                  # el mismo que lleva el acceso directo (Lua.iss y acceso_escritorio.ps1)
ICONO = Path(__file__).resolve().parents[1] / "lua.ico"   # la Luna de Lua
_es_win = os.name == "nt"
_u = None


def _user32():
    """user32 propio con sus tipos de 64 bits (ventanas, iconos y mensajes), sin tocar el que usan pywebview y ventana.py"""
    global _u
    if _u is None:
        from ctypes import wintypes as W
        _u = ctypes.WinDLL("user32")
        _u.MonitorFromRect.restype = W.HANDLE; _u.MonitorFromRect.argtypes = [ctypes.c_void_p, W.DWORD]
        _u.GetWindowPlacement.argtypes = [W.HWND, ctypes.c_void_p]; _u.SetWindowPlacement.argtypes = [W.HWND, ctypes.c_void_p]
        _u.LoadImageW.restype = W.HANDLE; _u.LoadImageW.argtypes = [W.HINSTANCE, W.LPCWSTR, W.UINT, ctypes.c_int, ctypes.c_int, W.UINT]
        _u.SendMessageW.restype = ctypes.c_ssize_t; _u.SendMessageW.argtypes = [W.HWND, W.UINT, W.WPARAM, W.LPARAM]
    return _u


class _RECT(ctypes.Structure):
    _fields_ = [("l", ctypes.c_long), ("t", ctypes.c_long), ("r", ctypes.c_long), ("b", ctypes.c_long)]


class _POINT(ctypes.Structure):
    _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]


class _WP(ctypes.Structure):
    _fields_ = [("length", ctypes.c_uint), ("flags", ctypes.c_uint), ("showCmd", ctypes.c_uint),
                ("ptMin", _POINT), ("ptMax", _POINT), ("rc", _RECT)]


def id_de_app():
    """Antes de crear la ventana. Windows agrupa la ventana con el acceso directo de Lua y enseña su icono en la
    barra de tareas, en vez del de Python, y anclarla ancla Lua y no pythonw"""
    if not _es_win: return
    try: ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(ID_APP)
    except Exception: pass


def _archivo(principal) -> Path: return principal.CACHE / "ventana.json"


def leer(principal) -> dict | None:
    try:
        x = json.loads(_archivo(principal).read_text(encoding="utf-8"))
        r = x["rc"]
        if r[2] - r[0] >= 400 and r[3] - r[1] >= 300: return x
    except (OSError, ValueError, KeyError, TypeError, IndexError): pass
    return None


def _visible(rc) -> bool:
    """El sitio guardado cae en alguna pantalla (si se desconectó la segunda, no se abre fuera de la vista)"""
    try:
        r = _RECT(*rc)
        return bool(_user32().MonitorFromRect(ctypes.byref(r), 0))     # MONITOR_DEFAULTTONULL
    except Exception: return False


def opciones(principal) -> dict:
    """Lo que se pasa a create_window para que abra ya casi en su sitio: maximizada si lo estaba y, si no, con su
    tamaño en las unidades de pywebview. El sitio exacto lo pone al_mostrar"""
    x = leer(principal) if _es_win else None
    if not x or not _visible(x["rc"]): return dict(width=1440, height=900, maximized=True)
    if x.get("max"): return dict(width=1440, height=900, maximized=True)
    try: k = ctypes.windll.shcore.GetScaleFactorForDevice(0) / 100 or 1
    except Exception: k = 1
    l, t, r, b = x["rc"]
    return dict(width=int((r - l) / k), height=int((b - t) / k), x=int(l / k), y=int(t / k), maximized=False)


def _hwnd(w) -> int: return int(w.native.Handle.ToInt64())


def al_mostrar(w, principal):
    """Pone el sitio guardado y el icono. Va en el evento shown, en otro hilo: SetWindowPlacement manda mensajes a la
    ventana y el hilo de la ventana está libre para atenderlos"""
    if not _es_win: return
    try:
        h = _hwnd(w); u = _user32()
        x = leer(principal)
        if x and _visible(x["rc"]):
            wp = _WP(); wp.length = ctypes.sizeof(_WP)
            u.GetWindowPlacement(h, ctypes.byref(wp))
            wp.rc = _RECT(*x["rc"]); wp.flags = 0
            wp.showCmd = 3 if x.get("max") else 1                               # SW_SHOWMAXIMIZED o SW_SHOWNORMAL
            u.SetWindowPlacement(h, ctypes.byref(wp))
        if ICONO.exists():
            # el icono de la ventana (Alt+Tab y la esquina): pywebview pone el del ejecutable, que es el de Python
            for cual, lado in ((1, 0), (0, 16)):                               # ICON_BIG con el tamaño del sistema, ICON_SMALL 16
                med = lado or ctypes.windll.user32.GetSystemMetrics(11)                            # SM_CXICON
                hi = u.LoadImageW(None, str(ICONO), 1, med, med, 0x10)          # IMAGE_ICON, LR_LOADFROMFILE
                if hi: u.SendMessageW(h, 0x80, cual, hi)                        # WM_SETICON
    except Exception as e:
        principal.log("ventana: no he podido poner su sitio o su icono", e)
    principal.log(f"arranque: ventana a la vista a los {time.time() - T0:.2f} s")


def al_cerrar(w, principal):
    """Guarda el sitio al cerrar (en el hilo de la ventana, antes de destruirla). Minimizada se guarda como estaba antes"""
    if not _es_win: return
    try:
        wp = _WP(); wp.length = ctypes.sizeof(_WP)
        if not _user32().GetWindowPlacement(_hwnd(w), ctypes.byref(wp)): return
        r = wp.rc
        maxim = wp.showCmd == 3 or (wp.showCmd == 2 and bool(wp.flags & 2))     # WPF_RESTORETOMAXIMIZED
        f = _archivo(principal); tmp = f.with_name(f.name + ".tmp")
        tmp.write_text(json.dumps(dict(rc=[r.l, r.t, r.r, r.b], max=maxim)), encoding="utf-8")
        os.replace(tmp, f)
    except Exception as e:
        principal.log("ventana: no he podido guardar su sitio", e)


def marca(principal, que):
    """Cuánto tarda cada paso del arranque, al registro (medir antes de optimizar)"""
    principal.log(f"arranque: {que} a los {time.time() - T0:.2f} s")
