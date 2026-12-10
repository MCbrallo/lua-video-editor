# Lua · las tarjetas gráficas de este PC, como las numera DirectX, que es como las pide DirectML. Solo
# ctypes: lo usan el motor y el servidor, que enseña en Preferencias qué tarjeta se usa.
import os, ctypes as C
from ctypes import wintypes as W

FABRICANTES = {0x10DE: "NVIDIA", 0x1002: "AMD", 0x1022: "AMD", 0x8086: "Intel", 0x5143: "Qualcomm"}


class _Desc(C.Structure):
    _fields_ = [("nombre", C.c_wchar * 128), ("fabricante", W.UINT), ("dispositivo", W.UINT), ("sub", W.UINT), ("rev", W.UINT),
                ("propia", C.c_size_t), ("sistema", C.c_size_t), ("compartida", C.c_size_t), ("luid", C.c_ubyte * 8), ("marcas", W.UINT)]


class _Memoria(C.Structure):
    _fields_ = [("tope", C.c_uint64), ("usada", C.c_uint64), ("reservable", C.c_uint64), ("reservada", C.c_uint64)]


def _guid(t):
    a, b, c, d, e = t.split("-")
    return (C.c_ubyte * 16)(*int(a, 16).to_bytes(4, "little"), *int(b, 16).to_bytes(2, "little"), *int(c, 16).to_bytes(2, "little"), *bytes.fromhex(d + e))


def _met(o, n, *tipos):
    """El método n de una interfaz COM"""
    tabla = C.cast(C.cast(o, C.POINTER(C.c_void_p))[0], C.POINTER(C.c_void_p))
    return C.WINFUNCTYPE(C.c_long, C.c_void_p, *tipos)(tabla[n])


def lista():
    """[{n, nombre, marca, propia_mb, libre_mb, integrada, driver}]. Sin las que son un programa (Microsoft Basic Render)"""
    if os.name != "nt" or os.environ.get("LUA_SIN_TARJETA"): return []
    try: return _lista()
    except Exception: return []


def _lista():
    f = C.c_void_p()
    if C.WinDLL("dxgi").CreateDXGIFactory1(C.byref(_guid("770aae78-f26f-4dba-a829-253c83d1b387")), C.byref(f)): return []
    out, vistas, i = [], set(), 0
    try:
        while True:
            a = C.c_void_p()
            if _met(f, 12, W.UINT, C.POINTER(C.c_void_p))(f, i, C.byref(a)): break
            try:
                d = _Desc(); _met(a, 10, C.POINTER(_Desc))(a, C.byref(d)); luid = bytes(d.luid)
                if d.marcas & 2 or d.fabricante == 0x1414 or luid in vistas: continue
                vistas.add(luid); v = C.c_int64(); m = _Memoria(); a3 = C.c_void_p()
                _met(a, 9, C.c_void_p, C.POINTER(C.c_int64))(a, _guid("54ec77fa-1377-44e6-8c32-88fd5f44c84c"), C.byref(v))     # la versión del controlador
                integrada = d.propia < 1 << 30
                if not _met(a, 0, C.c_void_p, C.POINTER(C.c_void_p))(a, _guid("645967a4-1392-4310-a798-8053ce3e93fd"), C.byref(a3)):   # IDXGIAdapter3
                    _met(a3, 14, W.UINT, W.UINT, C.POINTER(_Memoria))(a3, 0, 1 if integrada else 0, C.byref(m)); _met(a3, 2)(a3)
                out.append(dict(n=i, nombre=d.nombre.strip(), marca=FABRICANTES.get(d.fabricante, ""), propia_mb=d.propia >> 20, libre_mb=max(0, m.tope - m.usada) >> 20,
                                integrada=integrada, driver=".".join(str(v.value >> k & 0xFFFF) for k in (48, 32, 16, 0))))
            finally: _met(a, 2)(a); i += 1
    finally: _met(f, 2)(f)
    return out


def orden(elegida, mb, sin=()):
    """Las tarjetas en el orden en que se prueban para un modelo que pide `mb`. elegida es auto, cpu o el nombre de una. Lo que
    queda fuera es por este orden: el usuario quiere otra, ya falló con este modelo, o no tiene memoria"""
    if elegida == "cpu": return []
    L = [t for t in lista() if t["nombre"] not in sin]
    if elegida not in ("", "auto") and any(t["nombre"] == elegida for t in L): return [t for t in L if t["nombre"] == elegida]
    return sorted((t for t in L if t["integrada"] or not t["libre_mb"] or t["libre_mb"] >= mb), key=lambda t: (t["integrada"], -t["propia_mb"]))


if __name__ == "__main__":
    for x in lista(): print(x)
