# Lua · transcribir un medio. Lanza voz_trabajo.py en otro proceso, uno cada vez, y devuelve cómo va y, al acabar, la
# transcripción. Vive en la caché del medio y el editor la copia en el proyecto.
# Todo dentro de Lua. El programa de voz va en app\voz, los modelos son componentes que se bajan y el tiempo de cada
# palabra sale de motor.py. Antes de empezar se dice lo que va a tardar, medido en este equipo la última vez.
# LUA_TRANSCRIPCION_FALSA apunta a una transcripción ya hecha que se sirve tal cual, para las pruebas de la interfaz.
import os, json, time, shutil, threading, subprocess
from pathlib import Path
from fastapi import APIRouter
from fastapi.responses import JSONResponse

import funciones, componentes
from disco import quitar
from rutas import RAIZ, MOTOR_PY
rutas = APIRouter()
_m = None
_cv = threading.Condition()
_cola: list[str] = []                   # los medios que esperan y el que está, en orden
_datos: dict[str, dict] = {}            # rid -> lo pedido, su proceso y si se ha parado
_hilo = None
VOZ = Path(os.environ.get("LUA_VOZ") or RAIZ / "app" / "voz")
TRABAJO = Path(__file__).resolve().parent / "voz_trabajo.py"
IDIOMAS = ("es", "en", "gl")
CALIDADES = ("mejor", "ligera")
QUIETO = 700                            # segundos sin avanzar antes de darlo por colgado. Una ventana en un procesador lento puede tardar un par de minutos
# qué escribe cada calidad. cabezas es de dónde saca whisper.cpp el tiempo de cada palabra en ese modelo
ESCRIBE = {"mejor": dict(es="voz_mejor", en="voz_mejor", gl="voz_gallego", cabezas="large-v3-turbo", haz=5, mb=1300),
           "ligera": dict(es="voz_ligera", en="voz_ligera", cabezas="small", haz=5, mb=700)}                     # en gallego se equivoca en una palabra de cada tres
CALIDADES_DE = dict(es=CALIDADES, en=CALIDADES, gl=("mejor",))
# segundos de trabajo por segundo de voz, hasta que este equipo tenga los suyos. (escribir, alinear, escondidas). Medido con diez minutos
# en una RTX 3060 de portátil, una Radeon integrada y un Ryzen 7 5800HS, con otro programa usando el equipo a la vez
TIPICO = {("mejor", "propia"): (0.12, 0.15, 0.05), ("mejor", "integrada"): (0.57, 0.33, 0.20), ("mejor", "cpu"): (2.2, 0.30, 0.80),
          ("ligera", "propia"): (0.08, 0.15, 0.04), ("ligera", "integrada"): (0.35, 0.30, 0.10), ("ligera", "cpu"): (0.48, 0.30, 0.24)}


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


def hay_voz(): return (VOZ / "escribir.exe").exists() or bool(os.environ.get("LUA_VOZ"))


def _rutas(rid):
    d = _m.CACHE / rid
    return d, d / "palabras", d / "transcripcion.json"


def _rid(rid): return "".join(c for c in rid if c.isalnum())


def _leer(f, si_no=None):
    try: return json.loads(Path(f).read_text(encoding="utf-8"))
    except (OSError, ValueError): return si_no


# ------------------------------------------------------------ qué se usa y cuánto tarda
def _tarjeta(mb):
    """Dónde iría ahora, (tipo, nombre)"""
    import tarjetas, srv_preferencias
    o = tarjetas.orden(srv_preferencias.leer()["tarjeta"], mb)
    return ("integrada" if o[0]["integrada"] else "propia", o[0]["nombre"]) if o else ("cpu", "el procesador")


def calidad_de(pedida=None):
    """La pedida, la de Preferencias o la que le conviene a este equipo"""
    import srv_preferencias
    c = pedida or srv_preferencias.leer()["voz_calidad"]
    if c in CALIDADES: return c
    return "ligera" if _tarjeta(1300)[0] == "cpu" else "mejor"          # en una integrada la mejor tarda la mitad más y se equivoca la mitad


def plan(idioma, calidad=None, segundos=0.0):
    """Los componentes que pide, los que faltan y lo que va a tardar"""
    c = calidad_de(calidad); c = c if c in CALIDADES_DE[idioma] else CALIDADES_DE[idioma][0]; e = ESCRIBE[c]; pide = [e[idioma], f"tiempos_{idioma}"]; tipo, nombre = _tarjeta(e["mb"])
    v = (_leer(_m.CACHE / "voz_velocidad.json", {}) or {}).get(f"{e[idioma]}|{nombre}"); s = v or TIPICO[(c, tipo)]
    return dict(idioma=idioma, calidad=c, calidades=CALIDADES_DE[idioma], componentes=pide, faltan=[x for x in pide if not componentes.puesto(x)], donde=nombre, medido=bool(v),
                tarda=round(sum(s) * segundos + 8) if segundos else None, pesos=[0.03 * sum(s), *s, 0.02 * sum(s)])


def _apuntar_velocidad(W, compo):
    t = _leer(W / "tiempos.json")
    if not t or t.get("segundos", 0) < 30: return
    f = _m.CACHE / "voz_velocidad.json"; d = _leer(f, {}) or {}; k = f"{compo}|{t['donde']}"; viejo = d.get(k)
    n = [t.get(x) for x in ("escribir", "alinear", "escondidas")]
    if None in n: return
    d[k] = [round((a * 2 + b) / 3 if viejo else a, 4) for a, b in zip(n, viejo or n)]; _m.escribir_json(f, d)


# ------------------------------------------------------------ la cola
def _estado(rid):
    d, W, sal = _rutas(rid)
    e = _leer(W / "estado.json")
    with _cv: vivo = rid in _cola; primero = bool(_cola) and _cola[0] == rid; delante = _cola.index(rid) if vivo else 0
    if sal.exists(): return dict(hecho=True, paso=5, texto="Hecho")
    if vivo: return dict(hecho=False, en_marcha=True, **(e if e and primero and not e.get("error") else dict(paso=0, texto="Empezando" if primero else f"En cola, {delante} delante", avance=0)))
    if e and e.get("error"): return dict(hecho=False, en_marcha=False, **e)
    return dict(hecho=False, en_marcha=False, paso=None, texto="Sin transcribir")


def _bucle():
    while True:
        with _cv:
            while not _cola: _cv.wait()
            rid = _cola[0]; D = _datos[rid]
        try: _correr(rid, D)
        except Exception as e:
            _m.log("transcribir", rid, "falló", repr(e)[:400])
            if not D["parar"]: _m.escribir_json(_rutas(rid)[1] / "estado.json", dict(paso=-1, texto="No se ha podido transcribir", error=str(e)[-600:], t=time.time()))
        if D["parar"]: quitar(_rutas(rid)[1] / "estado.json")           # al matarlo puede haber dejado escrito un error. Se quita antes de salir de la cola
        with _cv: _cola.remove(rid); _datos.pop(rid, None); _cv.notify_all()


def _correr(rid, D):
    """Lanza el trabajo y, si se muere o se cuelga en una tarjeta, lo lanza otra vez sin ella. Lo ya escrito no se repite"""
    import srv_preferencias, tarjetas, motor
    d, W, sal = _rutas(rid); sin = []
    while not D["parar"]:
        _m.escribir_json(W / "pedido.json", D["pedido"]); quitar(W / "estado.json")
        env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUTF8="1", LUA_MOTOR_TARJETA=srv_preferencias.leer()["tarjeta"], LUA_MOTOR_APUNTES=str(_m.CACHE / "motor.json"), LUA_MOTOR_SIN="|".join(sin))
        with open(W / "registro.log", "a", encoding="utf-8") as log:
            p = D["proceso"] = subprocess.Popen([str(MOTOR_PY), "-X", "utf8", str(TRABAJO), str(W / "pedido.json")], stdout=subprocess.PIPE, stderr=log, text=True, encoding="utf-8", errors="replace",
                                                env=env, creationflags=0x08000000 if os.name == "nt" else 0)
            usa = [None, None]; t0 = time.time(); colgado = False

            def lee():
                for l in p.stdout:
                    try: x = json.loads(l); usa[:] = [x["tarjeta"], x.get("modelo")]
                    except (ValueError, KeyError, TypeError): continue
            threading.Thread(target=lee, daemon=True).start()
            while p.poll() is None:
                if D["parar"]: _matar(p); return
                if time.time() - max(t0, (_leer(W / "estado.json", {}) or {}).get("t") or 0) > QUIETO: colgado = True; _matar(p)
                time.sleep(0.5)
        if D["parar"]: return
        if sal.exists(): _apuntar_velocidad(W, D["componente"]); return
        e = _leer(W / "estado.json", {}) or {}
        if e.get("error"): raise RuntimeError(e["error"])
        if not usa[0] or usa[0] in sin: raise RuntimeError("El proceso se ha quedado colgado" if colgado else f"El proceso se ha cerrado solo ({p.returncode})")
        motor._APUNTES = _m.CACHE / "motor.json"
        for x in tarjetas.lista():
            if x["nombre"] == usa[0] and usa[1]: motor.apuntar(usa[1], x, "el proceso se ha cerrado solo")
        sin.append(usa[0]); _m.log("transcribir", usa[0], "no ha podido, sigo en otro sitio")


def _matar(p):
    """El proceso y el programa de voz que cuelga de él"""
    try:
        if os.name == "nt": subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], capture_output=True, creationflags=0x08000000)
        else: p.kill()
        p.wait(10)
    except Exception: pass


@rutas.get("/api/voz/plan")
def ver_plan(idioma: str = "es", calidad: str = "", segundos: float = 0):
    if idioma not in IDIOMAS: return JSONResponse({"error": "Idioma no disponible"}, status_code=400)
    r = plan(idioma, calidad if calidad in CALIDADES else None, max(0.0, segundos)); r.pop("pesos"); return r


@rutas.get("/api/voz/trabajos")
def trabajos():
    """Lo que se está transcribiendo y lo que espera"""
    with _cv: L = list(_cola)
    return dict(trabajos=[dict(rid=r, nombre=(_leer(_m.CACHE / r / "recurso.json", {}) or {}).get("nombre"), **{k: v for k, v in _estado(r).items() if k in ("texto", "avance", "queda", "donde")}) for r in L])


@rutas.post("/api/recurso/{rid}/transcribir")
def transcribir(rid: str, cuerpo: dict = None):
    global _hilo
    rid = _rid(rid); c = cuerpo or {}
    d, W, sal = _rutas(rid)
    rec = d / "recurso.json"
    if not rec.exists(): return JSONResponse({"error": "No encuentro ese medio"}, status_code=404)
    R = json.load(open(rec, encoding="utf-8"))
    if R.get("audio") and not Path(R["audio"]).exists():     # recién importado: su audio está en la cola (srv_cola.py)
        import srv_cola
        if srv_cola.pendiente(rid): srv_cola.esperar(rid, "audio", 600)
    if not R.get("audio") or not Path(R["audio"]).exists(): return JSONResponse({"error": "Este medio no tiene audio"}, status_code=400)
    idioma = c.get("idioma", "es")
    if idioma not in IDIOMAS: return JSONResponse({"error": "Idioma no disponible"}, status_code=400)
    falsa = os.environ.get("LUA_TRANSCRIPCION_FALSA")
    if falsa:
        shutil.copy(falsa, sal); return _estado(rid)
    with _cv:
        if c.get("otra_vez") and sal.exists(): _cv.wait_for(lambda: rid not in _cola, 5)       # acaba de terminar y aún no ha salido de la cola
        vivo = rid in _cola
    if vivo or (sal.exists() and not c.get("otra_vez")): return _estado(rid)
    if not funciones.hay("transcribir"): return JSONResponse({"error": funciones.falta("transcribir")}, status_code=501)
    dur = float((R.get("medidas") or {}).get("duracion") or R.get("duracion") or 0); p = plan(idioma, c.get("calidad"), dur)
    if p["faltan"]: return componentes.faltan(p["faltan"])
    if c.get("otra_vez"): quitar(sal, False); shutil.rmtree(W, ignore_errors=True)
    W.mkdir(parents=True, exist_ok=True); quitar(W / "estado.json")
    import srv_glosario                                                        # el glosario como pista para Whisper, y los nombres que trae quien pide
    voc = list(dict.fromkeys([*srv_glosario.vocabulario(), *[str(x)[:40] for x in (c.get("vocabulario") or []) if isinstance(x, str)][:20]]))
    e = ESCRIBE[p["calidad"]]; escribe, tiempos = p["componentes"]
    pedido = dict(audio=R["audio"], trabajo=str(W), salida=str(sal), idioma=idioma, programa=str(VOZ / "escribir.exe"), silero=str(VOZ / "silero_vad.onnx"), vocabulario=", ".join(voc), pesos=p["pesos"],
                  modelo=str(componentes.ruta(escribe)), nombre_modelo=escribe, cabezas=e["cabezas"], haz=e["haz"], mb=e["mb"], alineador=str(componentes.ruta(tiempos)), letras=str(VOZ / f"letras_{idioma}.json"), nombre_alineador=tiempos)
    with _cv:
        if rid not in _cola: _datos[rid] = dict(pedido=pedido, componente=escribe, proceso=None, parar=False); _cola.append(rid)
        if _hilo is None or not _hilo.is_alive(): _hilo = threading.Thread(target=_bucle, daemon=True, name="cola-voz"); _hilo.start()
        _cv.notify_all()
    _m.log("transcribir", R.get("nombre"), idioma, escribe, p["donde"])
    return dict(_estado(rid), tarda=p["tarda"])


@rutas.post("/api/recurso/{rid}/transcribir/parar")
def parar(rid: str):
    """Lo deja. Lo ya escrito se guarda, y si se vuelve a pedir sigue por ahí"""
    rid = _rid(rid)
    with _cv:
        D = _datos.get(rid)
        if D: D["parar"] = True
        if D and _cola and _cola[0] != rid: _cola.remove(rid); _datos.pop(rid, None)       # solo esperaba
    for _ in range(200):
        with _cv:
            if rid not in _cola: break
        time.sleep(0.05)
    quitar(_rutas(rid)[1] / "estado.json")
    return _estado(rid)


@rutas.get("/api/recurso/{rid}/transcripcion")
def transcripcion(rid: str):
    rid = _rid(rid)
    d, W, sal = _rutas(rid)
    e = _estado(rid)
    if e.get("hecho"):
        try: e["transcripcion"] = json.load(open(sal, encoding="utf-8"))
        except Exception as x: return JSONResponse({"error": f"La transcripción no se puede leer. {x}"}, status_code=500)
        # el glosario: lo que el usuario ya corrigió alguna vez llega corregido. El archivo de la caché no se toca
        import srv_glosario; srv_glosario.aplicar(e["transcripcion"])
    return e


@rutas.delete("/api/recurso/{rid}/transcripcion")
def olvidar(rid: str):
    """Para empezar de cero, con otro idioma u otra calidad. La copia que esté en un proyecto no se toca"""
    rid = _rid(rid)
    if rid in _cola: parar(rid)
    d, W, sal = _rutas(rid); quitar(sal, False); shutil.rmtree(W, ignore_errors=True)
    return _estado(rid)


@rutas.get("/api/srt")
def leer_srt(ruta: str):
    """El texto de un .srt o .vtt del disco, para importarlo desde la API de las IA. Solo esas
    extensiones y hasta 5 MB"""
    f = Path(ruta)
    if f.suffix.lower() not in (".srt", ".vtt") or not f.is_file(): return JSONResponse({"error": "No encuentro ese .srt o .vtt"}, status_code=404)
    if f.stat().st_size > 5 * 2 ** 20: return JSONResponse({"error": "El archivo pasa de 5 MB"}, status_code=400)
    b = f.read_bytes()
    for cod in ("utf-8-sig", "cp1252", "latin-1"):
        try: return dict(texto=b.decode(cod), nombre=f.name)
        except UnicodeDecodeError: continue


@rutas.get("/api/recurso/{rid}/energia")
def energia(rid: str):
    """La energía de la voz cada 10 ms, para cortar en silencios de verdad. Sale al transcribir. Si falta se mide aquí, que es un momento"""
    rid = _rid(rid); d, W, sal = _rutas(rid); ruta = d / "energia.json"
    falsa = os.environ.get("LUA_TRANSCRIPCION_FALSA")
    if falsa and not ruta.exists():
        f = Path(falsa).with_name(Path(falsa).stem + "_energia.json")
        if f.exists(): shutil.copy(f, ruta)
    R = _leer(d / "recurso.json", {}) or {}
    if not ruta.exists() and sal.exists() and R.get("audio") and Path(R["audio"]).exists() and MOTOR_PY.exists():
        r = subprocess.run([str(MOTOR_PY), "-X", "utf8", str(TRABAJO), "--energia", R["audio"], str(ruta)], capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=0x08000000 if os.name == "nt" else 0)
        if r.returncode: return JSONResponse({"error": "No se pudo medir la energía", "detalle": (r.stdout + r.stderr)[-400:]}, status_code=500)
    if not ruta.exists(): return JSONResponse({"error": "Sin energía todavía"}, status_code=404)
    return json.load(open(ruta))
