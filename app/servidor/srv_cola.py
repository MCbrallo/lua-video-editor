# Lua · preparar los medios detrás. Importar mide el medio, saca su huella y su miniatura y
# vuelve enseguida. El audio, el proxy y el maestro (si hace falta) se hacen aquí, en un solo hilo porque la GPU es una.
# Primero los audios de todo lo que espera, que son rápidos y sin ellos no suena nada. Después los proxies, uno a uno.
# Mientras tanto se edita con lo que haya: el visor lee el original si el navegador sabe leerlo y el audio se espera
# (lo pide el motor sin bloquear lo que se ve).
import os, time, threading
from pathlib import Path
from fastapi.responses import FileResponse, JSONResponse, Response

_m = None
_cv = threading.Condition()
_trabajos: dict[str, dict] = {}       # rid -> trabajo
_orden: list[str] = []                # por orden de llegada
_prioridad: set = set()               # lo que alguien está esperando ahora mismo
_hilo = None
# Cuánto pesa cada parte en la barra de un vídeo (el audio es mucho más rápido que el proxy)
PESO_AUDIO = 0.15


def registrar(app, principal):
    global _m
    _m = principal
    app.add_api_route("/api/importar/estado", estado, methods=["GET"])


def _m_():
    global _m
    if _m is None:
        import principal as p; _m = p
    return _m


def importar(ruta):
    """Lo rápido ahora y lo demás a la cola. Si el medio ya estaba preparado, vuelve tal cual."""
    m = _m_()
    if Path(ruta).suffix.lower() in m.EXT_IMAGEN: return m.preparar_imagen(str(Path(ruta).resolve()))
    # Si ya se preparó antes (una música de la biblioteca que se vuelve a poner), su recurso.json lo tiene todo y no
    # hace falta medirlo otra vez con ffprobe ni repasar su análisis. Soltarlo pasa de 1 s a lo que tarda leer un JSON
    ra = str(Path(ruta).resolve())
    try:
        rid = m.huella(ra); f = m.CACHE / rid / "recurso.json"
        if f.exists():
            import json
            v = json.loads(f.read_text(encoding="utf-8"))
            if v.get("version") == m.VERSION_PREPARAR and v.get("ruta") == ra and not v.get("pendiente") and listo(v):
                m.RECURSOS[rid] = v
                return v
    except (OSError, ValueError): pass
    rec = m.planear(ruta)
    if listo(rec): return m.guardar_recurso(rec)
    m.guardar_recurso(dict(rec, pendiente=True))     # provisional: dice dónde estarán las cosas
    m.miniatura(rec)
    poner(rec)
    return dict(rec, pendiente=True)


def listo(rec):
    """Están todos los archivos que necesita el motor"""
    return all(Path(rec[k]).exists() for k in ("audio", "proxy", "maestro") if rec.get(k))


def poner(rec):
    """A la cola, si no está ya. Devuelve el trabajo"""
    with _cv:
        t = _trabajos.get(rec["id"])
        if t and not t.get("error"): return t
        t = dict(rid=rec["id"], rec=rec, nombre=rec["nombre"], audio=bool(rec.get("audio")) and not Path(rec["audio"]).exists(),
                 video=rec["medidas"].get("tipo") == "video" and not listo(dict(rec, audio=None)), avance=0.0, fase="En cola", t=time.time())
        _trabajos[rec["id"]] = t
        if rec["id"] in _orden: _orden.remove(rec["id"])
        _orden.append(rec["id"])
        _arrancar()
        _cv.notify_all()
        return t


def _arrancar():
    global _hilo
    if _hilo is None or not _hilo.is_alive():
        _hilo = threading.Thread(target=_bucle, daemon=True, name="cola-preparar"); _hilo.start()


def _siguiente():
    """Primero el audio de lo que se espera, luego el de todo, luego el vídeo de lo que se espera y luego el resto"""
    vivos = [r for r in _orden if r in _trabajos and not _trabajos[r].get("error")]
    for parte in ("audio", "video"):
        for r in sorted(vivos, key=lambda r: r not in _prioridad):
            if _trabajos[r][parte]: return r, parte
    return None, None


def _bucle():
    m = _m_()
    while True:
        with _cv:
            rid, parte = _siguiente()
            while rid is None:
                _cv.wait(30)
                rid, parte = _siguiente()
            t = _trabajos[rid]
            t["fase"] = "Preparando el audio" if parte == "audio" else "Preparando la vista ligera"
        rec, dur = t["rec"], max(0.1, float(t["rec"]["medidas"].get("duracion") or 0.1))
        if parte == "audio": base, peso = 0.0, (PESO_AUDIO if t["video"] or rec["medidas"].get("tipo") == "video" else 1.0)
        else: base = PESO_AUDIO if rec.get("audio") else 0.0; peso = 1.0 - base

        def aviso(seg, base=base, peso=peso):
            t["avance"] = round(min(0.99, base + peso * min(1.0, seg / dur)), 3)
        m._avance.fn = aviso
        acabado = False
        try:
            with m._cerrojo:                 # la GPU y el disco, uno a uno, también con lo que se importa sin cola
                (m.hacer_audio if parte == "audio" else m.hacer_video)(rec)
            with _cv:
                t[parte] = False; t["avance"] = round(base + peso, 3)
                if not t["audio"] and not t["video"]:
                    m.guardar_recurso({k: v for k, v in rec.items() if k != "pendiente"})
                    t.update(hecho=True, fase="Listo", avance=1.0); acabado = True
                    _trabajos.pop(rid, None); _prioridad.discard(rid)
                    if rid in _orden: _orden.remove(rid)
                _cv.notify_all()
            if acabado:
                m.log("preparado detrás", rec["nombre"])
                try:
                    import mantenimiento; mantenimiento.podar()
                except Exception as e: m.log("podar la caché", e)
        except Exception as e:
            m.log("no he podido preparar", rec["nombre"], e)
            with _cv:
                t.update(error=str(e)[-400:], fase="No se ha podido preparar"); _prioridad.discard(rid); _cv.notify_all()
        finally:
            m._avance.fn = None


def pendiente(rid):
    with _cv:
        if rid in _trabajos and not _trabajos[rid].get("error"): return True
        return any(e["rid"] == rid and not e.get("hecho") for e in _externos.values())   # un trabajo de modelos_srv


def esperar(rid, parte, max_s=600):
    """Espera a que esté hecha una parte ('audio' o 'video') de un medio de la cola, y la adelanta a las demás"""
    fin = time.time() + max_s
    with _cv:
        _prioridad.add(rid); _cv.notify_all()
        while True:
            t = _trabajos.get(rid)
            if not t or t.get("error") or not t.get(parte): return not (t and t.get("error"))
            restan = fin - time.time()
            if restan <= 0: return False
            _cv.wait(min(1.0, restan))


def al_pedir(rec, tipo):
    """Lo que sirve /media cuando aún no está el archivo de `tipo`. None si el de siempre ya vale."""
    m = _m_()
    ruta = rec.get(tipo)
    if not ruta or Path(ruta).exists(): return None
    original = Path(rec.get("ruta") or "")
    if not pendiente(rec["id"]):
        # falta en la caché lo que debería estar (borrado a mano o a medias): se prepara otra vez si está el original
        if not original.exists():
            import srv_perdidos as medios
            return medios.sustituto(rec, tipo)
        poner({k: v for k, v in rec.items() if k != "pendiente"})
    if tipo == "proxy" and not rec.get("maestro_propio") and original.exists():
        return FileResponse(original)        # el navegador lee el original. Pesa más, pero se ve ya
    esperar(rec["id"], "audio" if tipo == "audio" else "video")
    if Path(ruta).exists(): return FileResponse(ruta)
    return Response(status_code=404)


def estado(ids: str = ""):
    """El avance de cada medio pedido (ids separados por comas). `hecho` si ya no está en la cola"""
    out = {}
    with _cv:
        for rid in [x for x in ids.split(",") if x]:
            t = _trabajos.get(rid)
            if t: out[rid] = dict(avance=t["avance"], fase=t["fase"], error=t.get("error"), hecho=False)
            else: out[rid] = dict(avance=1.0, fase="Listo", hecho=True, error=None)
    with _cv: ext = [dict(id=k, **v) for k, v in _externos.items()]
    return dict(medios=out, cola=len(_trabajos) + sum(not e.get("hecho") for e in ext), externos=ext)


# Trabajos de otros módulos (las funciones con modelos, modelos_srv.py) que se enseñan con la cola: su avance y su fase.
# Los hechos se quedan un rato para que la interfaz vea que acabaron
_externos: dict[str, dict] = {}


def externo(clave, datos):
    with _cv:
        _externos[clave] = dict(datos, t=time.time())
        for k in [k for k, v in _externos.items() if v.get("hecho") and time.time() - v["t"] > 120]: _externos.pop(k, None)
