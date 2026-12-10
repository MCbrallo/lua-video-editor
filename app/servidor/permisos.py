# Lua · con qué permisos corre Lua y dónde se deja el código de la puerta de la IA. Lo usan la ventana, el servidor y el conector, así
# que no carga nada pesado.
import os, hashlib
from pathlib import Path


def administrador_aparte():
    """Cierto si Lua se abrió con «Ejecutar como administrador» en un Windows con el control de cuentas puesto. Con el
    control de cuentas apagado todo corre igual y no cuenta"""
    if os.name != "nt": return False
    try:
        import ctypes
        from ctypes import wintypes as w
        k, v = ctypes.WinDLL("kernel32"), ctypes.WinDLL("advapi32")
        k.GetCurrentProcess.restype = w.HANDLE; v.OpenProcessToken.argtypes = [w.HANDLE, w.DWORD, ctypes.POINTER(w.HANDLE)]
        v.GetTokenInformation.argtypes = [w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD, ctypes.POINTER(w.DWORD)]; k.CloseHandle.argtypes = [w.HANDLE]
        t, n, tipo = w.HANDLE(), w.DWORD(), w.DWORD()
        if not v.OpenProcessToken(k.GetCurrentProcess(), 8, ctypes.byref(t)): return True
        bien = v.GetTokenInformation(t, 18, ctypes.byref(tipo), 4, ctypes.byref(n)); k.CloseHandle(t)   # 18, TokenElevationType
        return not bien or tipo.value == 2                                                              # 2, TokenElevationTypeFull
    except Exception:
        return True


def archivo_puerta(datos):
    """En la carpeta privada del usuario en Windows, uno por cada carpeta de datos (la copia de trabajo y la instalada no se pisan)"""
    base = Path(os.environ.get("LOCALAPPDATA") or Path.home() / ".local" / "share") / "Lua"
    return base / f"puerta_{hashlib.sha1(os.path.normcase(str(datos)).encode()).hexdigest()[:10]}.json"
