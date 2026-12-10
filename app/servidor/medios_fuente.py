# Lua · medios_fuente: lo que la pestaña Medios pide al sistema. Mostrar un medio en su carpeta, su señal de
# sonido ya bajada a 2 kHz para sincronizar por el sonido (el cálculo va en la página, sin numpy aquí) y su
# hora de grabación para cuando el sonido no basta.
import os, sys, json, subprocess
from datetime import datetime
from pathlib import Path
from fastapi import APIRouter
from fastapi.responses import JSONResponse, Response

rutas = APIRouter()
_m = None      # el módulo principal (RECURSOS, CACHE, ffprobe, log), se pone al registrar


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


def _recurso(rid):
    rec = _m.RECURSOS.get(rid)
    if rec: return rec
    f = _m.CACHE / rid / "recurso.json"
    if not f.exists(): return None
    rec = _m.RECURSOS[rid] = json.load(open(f, encoding="utf-8"))
    return rec


@rutas.post("/api/medio/{rid}/mostrar")
def mostrar(rid: str):
    """Abre el Explorador con el archivo original seleccionado. Solo rutas de medios importados, nunca una que mande la
    página"""
    rec = _recurso(rid)
    if not rec: return JSONResponse({"error": "No conozco ese medio"}, status_code=404)
    p = Path(rec["ruta"])
    if not p.exists(): return JSONResponse({"error": f"El archivo ya no está en {p.parent}"}, status_code=404)
    if os.name != "nt":
        _m.log("mostrar en la carpeta (fuera de Windows no se abre)", p)
        return {"ok": True, "abierto": False, "ruta": str(p)}
    subprocess.Popen(["explorer", "/select,", str(p)])
    return {"ok": True, "abierto": True, "ruta": str(p)}


@rutas.get("/api/medio/{rid}/senal")
def senal(rid: str, tasa: int = 2000, maximo: float = 7200):
    """El sonido del medio en mono, a `tasa` muestras por segundo, en float32 crudo. Del audio ya alineado con su vídeo
 si lo hay. Como mucho `maximo` segundos"""
    rec = _recurso(rid)
    if not rec: return Response(status_code=404)
    fuente = rec.get("audio") if rec.get("audio") and Path(rec["audio"]).exists() else rec["ruta"]
    if not Path(fuente).exists(): return Response(status_code=404)
    tasa = max(500, min(16000, int(tasa)))
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", f"file:{fuente}", "-t", f"{float(maximo):.0f}", "-vn", "-ac", "1", "-ar", str(tasa),
                        "-f", "f32le", "-"], capture_output=True)
    if r.returncode: return JSONResponse({"error": "ffmpeg no pudo leer el sonido. " + r.stderr.decode("utf-8", "replace")[-300:]}, status_code=500)
    return Response(r.stdout, media_type="application/octet-stream", headers={"x-tasa": str(tasa)})


def _fecha(etiquetas):
    for k in ("creation_time", "com.apple.quicktime.creationdate", "date"):
        v = (etiquetas or {}).get(k)
        if not v: continue
        try: return datetime.fromisoformat(v.replace("Z", "+00:00")).timestamp()
        except ValueError: continue
    return None


@rutas.get("/api/medio/{rid}/fecha")
def fecha(rid: str):
    """Cuándo se grabó, en segundos desde 1970. De los metadatos del archivo y si no, de su fecha de cambio en el disco,
    que en una tarjeta suele ser el final de la toma (se resta la duración)"""
    rec = _recurso(rid)
    if not rec: return JSONResponse({"error": "No conozco ese medio"}, status_code=404)
    p = Path(rec["ruta"])
    if not p.exists(): return JSONResponse({"t": None, "fuente": None})
    try:
        d = _m.ffprobe(str(p))
        t = _fecha(d.get("format", {}).get("tags")) or next((x for x in (_fecha(s.get("tags")) for s in d.get("streams", [])) if x), None)
        if t: return {"t": t, "fuente": "metadatos"}
    except Exception as e:
        _m.log("fecha de", p, e)
    return {"t": p.stat().st_mtime - float(rec["medidas"].get("duracion") or 0), "fuente": "archivo"}
