# Lua · funciones con modelos, la parte del servidor. Pone en cola los trabajos, lanza
# modelos_trabajo.py en otro proceso con el Python de Lua (aquí no se importa numpy ni OpenCV), lee
# su avance y sirve lo que sale como si fuera otro medio:
#   /media/<rid>~m.<clave>/proxy y /maestro   la variante (estabilizada, limpia, a cámara lenta) o la máscara de persona
# Lo que sale vive en cache/<rid>/modelos/<clave>/ con info.json. Si la caché se poda, el editor lo pide otra vez con
# los mismos ajustes (la clave sale de ellos) y mientras tanto el clip se ve sin el arreglo, nunca con otro fotograma.
# Un trabajo a la vez y con el cerrojo de la GPU (el mismo que preparar los medios).
import os, sys, json, time, hashlib, threading, subprocess
from pathlib import Path
from fastapi import APIRouter
from fastapi.responses import FileResponse, JSONResponse, Response

import funciones
rutas = APIRouter()
_m = None
TRABAJO = Path(__file__).resolve().parent / "modelos_trabajo.py"
from rutas import MUSIC_ENV, MOTOR_PY, python_cv
import componentes
# OpenCV y onnxruntime van en el Python de Lua (motor.py). torch, que ya solo lo usa la cámara lenta, en el music-env de este PC
_cv = threading.Condition()
_trabajos: dict[str, dict] = {}
_orden: list[str] = []
_procesos: dict[str, subprocess.Popen] = {}
_hilo = None
_sonda = None
TIPOS = ("variante", "fondo", "seguir")
NOMBRES = dict(variante="Preparando el clip", fondo="Quitando el fondo", seguir="Siguiendo la zona")


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


FONDO = {"rapida": "fondo_rapido", "fina": "fondo_fino"}        # qué componente pide cada calidad


def _python(torch=False):
    """El Python de cada tarea. Con OpenCV y onnxruntime, el de Lua. Con torch (RIFE), LUA_PY_TORCH o el music-env"""
    if not torch: return python_cv()
    for p in (os.environ.get("LUA_PY_TORCH"), str(MUSIC_ENV)):
        if p and Path(p).exists(): return p
    return sys.executable


def _rec(rid):
    rec = _m.RECURSOS.get(rid)
    if not rec:
        f = _m.CACHE / rid / "recurso.json"
        if f.exists(): rec = _m.RECURSOS[rid] = json.load(open(f, encoding="utf-8"))
    return rec


def carpeta(rid, clave): return _m.CACHE / rid / "modelos" / clave


def listo(rid, clave):
    d = carpeta(rid, clave)
    if not (d / "info.json").exists(): return False
    info = json.load(open(d / "info.json", encoding="utf-8"))
    return info.get("tipo") == "seguir" or all((d / n).exists() for n in ("maestro.mp4", "proxy.mp4"))


def clave_de(p):
    """Los mismos ajustes dan siempre la misma clave: pedir otra vez lo que ya está no hace nada"""
    k = {x: p.get(x) for x in ("tipo", "rid", "a", "b", "params", "base")}
    return "m." + hashlib.sha1(json.dumps(k, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:12]


def servir(rid_var, tipo):
    """/media de una variante o una máscara. Lo que no está da 404: el editor solo la pide si /listos dijo que estaba"""
    rid, _, var = rid_var.partition("~")
    if not var.startswith("m."): return Response(status_code=404)
    try:
        import mantenimiento; mantenimiento.usado(rid)
    except Exception: pass
    f = carpeta(rid, var) / f"{'maestro' if tipo in ('maestro', 'original') else 'proxy'}.mp4"
    return FileResponse(f) if f.exists() else Response(status_code=404)


def ocupado(rid):
    """Hay un trabajo vivo de este medio (la poda de la caché no lo toca)"""
    with _cv: return any(t["rid"] == rid and t["estado"] in ("cola", "trabajando") for t in _trabajos.values())


# ------------------------------------------------------------------ la cola
def _publico(t):
    return {k: v for k, v in t.items() if not k.startswith("_")}


def _arrancar():
    global _hilo
    if _hilo is None or not _hilo.is_alive():
        _hilo = threading.Thread(target=_bucle, daemon=True, name="cola-modelos"); _hilo.start()


def _bucle():
    while True:
        with _cv:
            while not any(_trabajos[i]["estado"] == "cola" for i in _orden if i in _trabajos): _cv.wait(30)
            tid = next(i for i in _orden if i in _trabajos and _trabajos[i]["estado"] == "cola")
            t = _trabajos[tid]; t.update(estado="trabajando", fase="Empezando", t0=time.time())
        try:
            if t["tipo"] in ("variante", "fondo"):
                with _m._cerrojo: _correr(t)          # la GPU es una, también con lo que se importa
            else: _correr(t)
        except Exception as e:
            with _cv: t.update(estado="error", error=str(e)[-500:])
        finally:
            _externo(t)
            with _cv:
                _procesos.pop(tid, None)
                if tid in _orden: _orden.remove(tid)
                _cv.notify_all()


QUIETO = 240          # segundos sin decir nada antes de dar el proceso por colgado. El primer fotograma compila el modelo en la tarjeta


def _ejecutar(t, python, orden, pedido, d, desde=0.0, hasta=1.0):
    """Lanza modelos_trabajo.py y, si se muere o se cuelga en una tarjeta, lo vuelve a lanzar sin ella (motor.py ya cambia de
    tarjeta con los fallos que sabe ver). Lo que ya estaba hecho por trozos no se repite"""
    sin = []
    while True:
        try: return _una(t, python, orden, pedido, d, desde, hasta, sin)
        except Muerto as e:
            if not e.tarjeta or e.tarjeta in sin or t.get("cancelar"): raise RuntimeError(str(e))
            import tarjetas, motor
            motor._APUNTES = _m.CACHE / "motor.json"
            for x in tarjetas.lista():
                if x["nombre"] == e.tarjeta and e.modelo: motor.apuntar(e.modelo, x, e)
            sin.append(e.tarjeta); _m.log("modelos", t["tipo"], e.tarjeta, "no ha podido, sigo en otro sitio.", str(e)[:200])
            with _cv: t.update(fase=f"{e.tarjeta} no ha podido. Sigo en otro sitio")


class Muerto(Exception):
    """El proceso se ha muerto o se ha colgado sin explicarse mientras usaba una tarjeta"""
    def __init__(s, texto, tarjeta, modelo): super().__init__(texto); s.tarjeta, s.modelo = tarjeta, modelo


def _una(t, python, orden, pedido, d, desde, hasta, sin):
    import srv_preferencias, srv_tuberia
    d.mkdir(parents=True, exist_ok=True)
    (d / "pedido.json").write_text(json.dumps(dict(pedido, salida=str(d)), ensure_ascii=False), encoding="utf-8")
    if t.get("cancelar"): raise RuntimeError("Cancelado")
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUTF8="1", LUA_MOTOR_TARJETA=srv_preferencias.leer()["tarjeta"],
               LUA_MOTOR_APUNTES=str(_m.CACHE / "motor.json"), LUA_MOTOR_SIN="|".join(sin))
    p = subprocess.Popen([python, "-X", "utf8", str(TRABAJO), orden, str(d / "pedido.json")], stdout=subprocess.PIPE,
                         stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace", env=env)
    with _cv: _procesos[t["id"]] = p
    # La salida de error se vacía aparte. Antes se leía al final, y un proceso que escribe muchos avisos llenaba la tubería y
    # se quedaba parado para siempre en el 0 %. Se guardan las últimas líneas para el error
    errores = srv_tuberia.Errores(p.stderr)
    fin = err = tarjeta = modelo = None; visto = [time.time()]; colgado = [False]

    def vigila():
        while p.poll() is None:
            if tarjeta and time.time() - visto[0] > QUIETO: colgado[0] = True; p.kill(); return
            time.sleep(2)
    threading.Thread(target=vigila, daemon=True, name="vigila-modelos").start()
    for linea in p.stdout:
        visto[0] = time.time()
        try: x = json.loads(linea)
        except ValueError: continue
        if "tarjeta" in x: tarjeta, modelo = x["tarjeta"], x.get("modelo"); continue
        with _cv:
            if "avance" in x: t.update(avance=round(desde + (hasta - desde) * x["avance"], 4), fase=x.get("fase") or t["fase"])
            if x.get("vista"): t["vista"] = int(time.time() * 1000)
            if x.get("motor"): t["motor"] = x["motor"]
            if "fin" in x: fin = x["fin"]
            if "error" in x: err = x["error"]; _m.log("modelos", t["tipo"], x.get("detalle", "")[-800:])
        _externo(t)
    codigo = p.wait()
    resto = errores.texto()
    if t.get("cancelar"): raise RuntimeError("Cancelado")
    if codigo or fin is None:
        if not err: raise Muerto("El proceso se ha quedado colgado" if colgado[0] else f"El proceso se ha cerrado solo ({codigo}). {resto[-300:]}", tarjeta, modelo)
        if "No module named" in err: err = f"Falta un paquete en {python}. {err}"
        raise RuntimeError(err)
    return fin


def _correr(t):
    d = carpeta(t["rid"], t["clave"]); pedido = t["_pedido"]
    lenta = int(pedido.get("lenta") or 1)
    if t["tipo"] == "variante" and lenta > 1:
        # RIFE va con torch (music-env) y lo demás con OpenCV y ffmpeg (video-env): si hay de los dos, en dos pasos,
        # primero los arreglos a una variante intermedia y luego los fotogramas nuevos sobre ella
        otros = {k: v for k, v in pedido.items() if k not in ("lenta",)}
        fuente, a, b = pedido["fuente"], pedido["a"], pedido["b"]
        if any(otros.get(k) for k in ("parpadeo", "ruido", "estabilizar")):
            _ejecutar(t, _python(), "variante", otros, d / "base", 0.0, 0.4)
            fuente, a, b = str(d / "base" / "maestro.mp4"), 0.0, b - a
            fin = _ejecutar(t, _python(torch=True), "variante", dict(lenta=lenta, fuente=fuente, a=a, b=b, fps=pedido["fps"]), d, 0.4, 1.0)
            import shutil; shutil.rmtree(d / "base", ignore_errors=True)
        else: fin = _ejecutar(t, _python(torch=True), "variante", pedido, d)
    else:
        fin = _ejecutar(t, str(MOTOR_PY) if t["tipo"] == "fondo" else _python(), t["tipo"], pedido, d)
    if t.get("_desfase") and fin.get("puntos"):      # los tiempos del seguimiento, otra vez en segundos de la fuente
        fin["puntos"] = [[round(p[0] + t["_desfase"], 4), *p[1:]] for p in fin["puntos"]]
    info = dict(clave=t["clave"], tipo=t["tipo"], rid=t["rid"], a=t["a"], b=t["b"], params=t["params"], base=t.get("base"),
                creado=time.strftime("%Y-%m-%d %H:%M:%S"), **{k: v for k, v in fin.items() if k not in ("a", "b")})
    _m.escribir_json(d / "info.json", info)
    with _cv: t.update(estado="hecho", avance=1.0, fase="Listo", resultado=_resultado(info))
    _m.log("modelos", t["tipo"], t["rid"], t["clave"], f"en {time.time() - t['t0']:.1f} s", fin.get("motor", ""))


def _resultado(info):
    """Lo que necesita el editor de un trabajo hecho (el seguimiento lleva sus puntos)"""
    r = dict(clave=info["clave"], a=info["a"], b=info["b"], fps=info.get("fps"), motor=info.get("motor"), base=info.get("base"))
    if info["tipo"] == "seguir": r.update(puntos=info.get("puntos"), rastreador=info.get("rastreador"))
    if info["tipo"] == "variante": r.update(vidstab=info.get("vidstab"))
    return r


def _externo(t):
    """El avance también en la cola del servidor (srv_cola.estado), junto a lo que se prepara al importar"""
    try:
        import srv_cola
        srv_cola.externo(t["id"], dict(rid=t["rid"], nombre=NOMBRES.get(t["tipo"], t["tipo"]), avance=t.get("avance", 0), fase=t.get("fase"),
                                       hecho=t["estado"] in ("hecho", "error"), error=t.get("error")))
    except Exception: pass


# ------------------------------------------------------------------ rutas
@rutas.get("/api/modelos/estado")
def estado(otra: int = 0):
    """Qué hay en los dos Python de los modelos: el de OpenCV y onnxruntime (lo de arriba) y el de torch (`torch`)"""
    global _sonda
    if _sonda is None or otra:
        def sonda(py):
            r = subprocess.run([py, "-X", "utf8", str(TRABAJO), "sonda"], capture_output=True, text=True, encoding="utf-8", timeout=120)
            return json.loads(r.stdout.strip().splitlines()[-1]).get("fin") or {}
        try: s = sonda(_python())
        except Exception as e: return {"error": f"No puedo usar el entorno de vídeo. {e}"}
        try: s["torch_env"] = sonda(_python(torch=True)) if _python(torch=True) != _python() else dict(s)
        except Exception as e: s["torch_env"] = {"error": str(e)}
        _sonda = s
    return _sonda


@rutas.post("/api/modelos/trabajo")
def poner(cuerpo: dict):
    """{tipo, rid, a, b, params, base?}. a y b en segundos de la fuente. `base`: la clave de una variante sobre la que se
    trabaja (la máscara de un clip estabilizado se calcula sobre lo estabilizado)"""
    tipo, rid = cuerpo.get("tipo"), cuerpo.get("rid")
    if tipo not in TIPOS: return JSONResponse({"error": "No sé hacer eso"}, status_code=400)
    q = cuerpo.get("params") or {}
    for f, hace_falta in (("quitar_fondo", tipo == "fondo"), ("seguir", tipo == "seguir"), ("estabilizar", bool(q.get("estabilizar"))), ("camara_lenta", bool(q.get("lenta")))):
        if hace_falta and not funciones.hay(f): return JSONResponse({"error": funciones.falta(f)}, status_code=501)
    if tipo == "fondo" and not componentes.puesto(c := FONDO["fina" if q.get("calidad") == "fina" else "rapida"]) and not os.environ.get("LUA_MODELOS_FALSO"): return componentes.falta(c)
    rec = _rec(rid or "")
    if not rec: return JSONResponse({"error": "No encuentro el medio"}, status_code=404)
    m = rec["medidas"]; params = cuerpo.get("params") or {}
    a = max(0.0, round(float(cuerpo.get("a") or 0), 3)); b = round(min(float(m.get("duracion") or 0), float(cuerpo.get("b") or 0)), 3)
    if b - a < 0.1: return JSONResponse({"error": "El tramo es demasiado corto"}, status_code=400)
    base = cuerpo.get("base") or None
    p = dict(tipo=tipo, rid=rid, a=a, b=b, params=params, base=base)
    clave = clave_de(p)
    with _cv:
        t = _trabajos.get(clave)
        if t and t["estado"] in ("cola", "trabajando"): return _publico(t)
    if listo(rid, clave):
        info = json.load(open(carpeta(rid, clave) / "info.json", encoding="utf-8"))
        return dict(id=clave, clave=clave, tipo=tipo, rid=rid, a=a, b=b, estado="hecho", avance=1.0, fase="Listo", resultado=_resultado(info))
    # de dónde se lee: el maestro si el navegador no lee el original (ProRes), si no el original. Sobre una variante,
    # su maestro, que empieza en a
    fuente = rec.get("maestro") if rec.get("maestro_propio") and Path(rec.get("maestro") or "").exists() else rec.get("ruta")
    pa, pb, fps = a, b, float(m.get("fps") or 30)
    if base:
        if not listo(rid, base): return JSONResponse({"error": "Prepara antes el clip"}, status_code=409)
        bi = json.load(open(carpeta(rid, base) / "info.json", encoding="utf-8"))
        fuente = str(carpeta(rid, base) / "maestro.mp4"); pa, pb = 0.0, bi["b"] - bi["a"]; fps = float(bi.get("fps") or fps)
        a, b = bi["a"], bi["b"]
    if not fuente or not Path(fuente).exists(): return JSONResponse({"error": "No encuentro el archivo original"}, status_code=404)
    pedido = dict(params, fuente=fuente, a=pa, b=pb, fps=fps)
    if tipo == "fondo": pedido["modelo"] = str(componentes.ruta(FONDO["fina" if q.get("calidad") == "fina" else "rapida"]))
    desfase = a if base else 0.0          # sobre una variante, su tiempo 0 es el segundo a de la fuente
    if tipo == "seguir" and base: pedido["t0"] = float(params.get("t0") or 0) - desfase
    t = dict(id=clave, clave=clave, tipo=tipo, rid=rid, nombre=rec.get("nombre"), a=a, b=b, params=params, base=base, estado="cola",
             avance=0.0, fase="En cola", t=time.time(), _pedido=pedido, _desfase=desfase)
    with _cv:
        _trabajos[clave] = t
        if clave in _orden: _orden.remove(clave)
        _orden.append(clave)
        _arrancar(); _cv.notify_all()
    _externo(t)
    return _publico(t)


@rutas.get("/api/modelos/trabajos")
def trabajos(ids: str = ""):
    quiero = {x for x in ids.split(",") if x}
    with _cv:
        return {"trabajos": [_publico(t) for t in _trabajos.values() if not quiero or t["id"] in quiero]}


@rutas.post("/api/modelos/cancelar")
def cancelar(cuerpo: dict):
    tid = cuerpo.get("id")
    with _cv:
        t = _trabajos.get(tid)
        if not t: return {"ok": False}
        t["cancelar"] = True
        if t["estado"] == "cola": t.update(estado="error", error="Cancelado")
        p = _procesos.get(tid)
    if p and p.poll() is None: p.kill()
    _externo(t)
    return {"ok": True}


@rutas.get("/api/modelos/vista/{tid}")
def vista(tid: str):
    with _cv: t = _trabajos.get(tid)
    if not t: return Response(status_code=404)
    f = carpeta(t["rid"], t["clave"]) / "avance.jpg"
    return FileResponse(f, headers={"Cache-Control": "no-store"}) if f.exists() else Response(status_code=404)


@rutas.get("/api/modelos/listos")
def listos(claves: str = ""):
    """De las variantes y máscaras pedidas (rid~m.clave), las que están en la caché"""
    out = []
    for x in [c for c in claves.split(",") if "~m." in c]:
        rid, _, k = x.partition("~")
        if listo(rid, k): out.append(x)
    return {"listos": out}


@rutas.post("/api/modelos/color")
def color(cuerpo: dict):
    """{clips: [{rid, a, b}]} -> la estadística de color de cada uno (modelos_trabajo.color). No usa la gráfica"""
    if not funciones.hay("igualar_color"): return JSONResponse({"error": funciones.falta("igualar_color")}, status_code=501)
    clips = []
    for c in cuerpo.get("clips") or []:
        rec = _rec(c.get("rid") or "")
        if not rec or not Path(rec.get("ruta") or "").exists(): clips.append(None); continue
        fuente = rec.get("maestro") if rec.get("maestro_propio") and Path(rec.get("maestro") or "").exists() else rec["ruta"]
        clips.append(dict(fuente=fuente, a=float(c.get("a") or 0), b=float(c.get("b") or 1)))
    vivos = [c for c in clips if c]
    if not vivos: return JSONResponse({"error": "No encuentro los archivos de los clips"}, status_code=404)
    import tempfile
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as f:
        json.dump(dict(clips=vivos), f); ruta = f.name
    try:
        r = subprocess.run([_python(), "-X", "utf8", str(TRABAJO), "color", ruta], capture_output=True, text=True, encoding="utf-8", timeout=180)
        fin = None
        for linea in r.stdout.splitlines():
            try: x = json.loads(linea)
            except ValueError: continue
            if "fin" in x: fin = x["fin"]
            if "error" in x: return JSONResponse({"error": "No pude medir el color. " + x["error"]}, status_code=500)
        if not fin: return JSONResponse({"error": "No pude medir el color. " + r.stderr[-300:]}, status_code=500)
        it = iter(fin["clips"])
        return {"clips": [next(it) if c else None for c in clips]}
    finally:
        os.unlink(ruta)
