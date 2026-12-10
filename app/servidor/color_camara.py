"""Lua · la curva de color con que grabó la cámara. Las Sony (A6700 y compañía) guardan dentro del MP4 un XML con
la curva y la gama (CaptureGammaEquation «s-log3-cine», CaptureColorPrimaries «S-Gamut3.Cine»), que ffprobe no enseña.
Se busca el texto al principio y al final del archivo, donde va ese XML, sin leerlo entero."""
from pathlib import Path

TROZO = 4 << 20   # 4 MB por cada lado


def gamma_camara(ruta):
    """{'gamma': 's-log3', 'primarias': 's-gamut3.cine'} si la cámara lo dice, o {} si no dice nada."""
    try:
        p = Path(ruta); n = p.stat().st_size
        with open(p, "rb") as f:
            datos = f.read(TROZO)
            if n > TROZO: f.seek(max(TROZO, n - TROZO)); datos += f.read(TROZO)
    except OSError:
        return {}
    t = datos.lower()
    if b"s-log3" not in t: return {}
    # S-Gamut3.Cine es lo normal en la A6700. «s-gamut3» a secas solo si no aparece el .cine
    prim = "s-gamut3.cine" if b"s-gamut3.cine" in t else "s-gamut3" if b"s-gamut3" in t else "s-gamut3.cine"
    return {"gamma": "s-log3", "primarias": prim}
