# Lua · mejorar la voz. Habla con un motor que corre en su propio proceso, una línea JSON por orden, con sus modos. Dónde
# está lo dice app\local.json (voz y voz_paquete). Sus datos van a la caché de Lua. La fuente es el audio del medio ya alineado a su
# vídeo (audio.wav, 48 kHz, misma duración), así la voz mejorada encaja fotograma a fotograma. Sale mono a 48 kHz y
# a -20 LUFS, que el máster de Lua lleva a -14 con todo lo demás. Se mejora el medio entero una vez por modo; los
# clips de ese medio suenan con la versión elegida (RecursoP.mejoraVoz), y quitarla vuelve al original sin perder nada.
# En la maqueta de pruebas no hay motor: LUA_VOZ_FALSA hace la mejora con un filtro de ffmpeg.
import os, json, time, shutil, threading, subprocess
from pathlib import Path
from fastapi import APIRouter
from fastapi.responses import JSONResponse

import funciones
rutas = APIRouter()
_m = None
from rutas import local, LOCAL
VL = local("voz"); PAQUETE = str(LOCAL.get("voz_paquete") or "motor_voz")
PY = VL / "runtime" / "Scripts" / "python.exe"; APP = VL / "app"
MODOS = ("natural", "estudio", "podcast", "rescate", "acabado")
_trabajos: dict = {}
_cola = threading.Lock()          # la GPU es una: de una en una


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


def falso(): return bool(os.environ.get("LUA_VOZ_FALSA"))
def disponible(): return falso() or (PY.exists() and (APP / PAQUETE).is_dir())
def DATOS(): return _m.CACHE / "mejora_voz"


def _entorno():
    DATOS().mkdir(parents=True, exist_ok=True)
    p = PAQUETE.upper()
    return dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUTF8="1", **{f"{p}_HOME": str(VL), f"{p}_DATA": str(DATOS())})


_modos_cache = None


def modos():
    """Los modos de la app con su nombre, resumen y aviso, leídos de su presets.py para no copiarlos aquí"""
    global _modos_cache
    if _modos_cache is not None: return _modos_cache
    if falso():
        _modos_cache = [dict(id=m, name=m.capitalize(), summary="Modo de prueba", params=dict(ai=dict(engine="none"), finishing={})) for m in MODOS]
        return _modos_cache
    r = subprocess.run([str(PY), "-c", f"import json; from {PAQUETE}.presets import BUILTIN; print(json.dumps(BUILTIN))"],
                       cwd=str(APP), env=_entorno(), capture_output=True, text=True, encoding="utf-8", timeout=60)
    if r.returncode: raise RuntimeError("No puedo leer los modos de la mejora de voz. " + r.stderr[-400:])
    _modos_cache = [m for m in json.loads(r.stdout) if m["id"] in MODOS]
    return _modos_cache


def _rec(rid):
    rec = _m.RECURSOS.get(rid)
    if not rec:
        f = _m.CACHE / str(rid) / "recurso.json"
        if f.exists(): rec = _m.RECURSOS[rid] = json.load(open(f, encoding="utf-8"))
    return rec


def salida(rec, modo): return _m.CACHE / rec["id"] / f"voz_{modo}.wav"


@rutas.get("/api/mejora_voz")
def api_modos(rid: str = ""):
    if not disponible(): return dict(disponible=False, modos=[], hechos=[])
    try: M = modos()
    except Exception as e: return dict(disponible=False, error=str(e)[-300:], modos=[], hechos=[])
    rec = _rec(rid) if rid else None
    hechos = [m["id"] for m in M if rec and salida(rec, m["id"]).exists()]
    return dict(disponible=True, hechos=hechos, modos=[dict(id=m["id"], nombre=m.get("name"), resumen=m.get("summary"), cuando=m.get("when"),
                                                           aviso=m.get("warning"), ia=m.get("ai_label")) for m in M])


@rutas.post("/api/mejora_voz/mejorar")
def api_mejorar(cuerpo: dict):
    rid, modo = cuerpo.get("rid"), cuerpo.get("modo") or "estudio"
    rec = _rec(rid)
    if not rec or not rec.get("audio"): return JSONResponse({"error": "Ese medio no tiene audio"}, status_code=404)
    if modo not in MODOS: return JSONResponse({"error": f"La mejora de voz no tiene el modo {modo}"}, status_code=400)
    if not disponible(): return JSONResponse({"error": funciones.falta("mejorar_voz")}, status_code=501)
    for t in _trabajos.values():
        if t["rid"] == rid and t["modo"] == modo and t["estado"] in ("cola", "mejorando"): return t
    tid = f"v{int(time.time() * 1000)}"
    T = dict(id=tid, rid=rid, modo=modo, nombre=rec.get("nombre"), estado="cola", pct=0, texto="En cola", error=None, t=time.time())
    if salida(rec, modo).exists(): T.update(estado="hecho", pct=100, texto="Ya estaba mejorada")
    else: threading.Thread(target=_mejorar, args=(T, rec), daemon=True).start()
    _trabajos[tid] = T
    return T


def _mejorar(T, rec):
    with _cola:
        T.update(estado="mejorando", texto="Arrancando la mejora de voz")
        modo = T["modo"]; dst = salida(rec, modo); t0 = time.time()
        try:
            if falso():
                for k in range(1, 5): T.update(pct=k * 25, texto=f"Mejorando {k * 25} %"); time.sleep(0.25)
                _m.ffmpeg(["-i", f"file:{rec['audio']}", "-af", "highpass=f=80,acompressor,loudnorm=I=-20:TP=-2", "-ac", "1", "-ar", "48000",
                           "-c:a", "pcm_s16le", f"file:{dst}"], "mejora de voz falsa")
                T.update(estado="hecho", pct=100, texto="Lista", segundos=round(time.time() - t0, 1)); return
            p = next(m for m in modos() if m["id"] == modo)["params"]
            trabajo = DATOS() / "trabajo" / T["id"]; trabajo.mkdir(parents=True, exist_ok=True)
            fin = dict(p["finishing"], loud_on=True, loud_lufs=-20.0, loud_tp=-2.0)
            job = dict(kind="full", source=str(Path(rec["audio"]).resolve()), ai=p["ai"], finishing=fin, channels="mono", device="auto",
                       allow_cpu_fallback=True, release_after=True, output=dict(format="wav24", sr=48000, dir=str(trabajo), name="voz", video=False))
            pr = subprocess.Popen([str(PY), "-m", f"{PAQUETE}.engine_proc"], cwd=str(APP), env=_entorno(), stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8")
            res, err = None, None
            import srv_tuberia; errores = srv_tuberia.Errores(pr.stderr)
            try:
                for linea in pr.stdout:
                    try: ev = json.loads(linea)
                    except ValueError: continue
                    if ev.get("ev") == "ready":
                        cuda = ev.get("cuda", {})
                        T["texto"] = f"Mejorando en {cuda.get('name', 'la CPU') if cuda.get('available') else 'la CPU'}"
                        pr.stdin.write(json.dumps(dict(cmd="run", id="lua", job=job, work=str(trabajo))) + "\n"); pr.stdin.flush()
                    elif ev.get("ev") == "progress":
                        T.update(pct=round(100 * float(ev.get("progress", 0))), texto=ev.get("message") or "Mejorando")
                    elif ev.get("ev") == "done": res = ev.get("result") or ev; break
                    elif ev.get("ev") == "error": err = ev.get("error") or ev.get("message") or str(ev); break
            finally:
                try: pr.stdin.write(json.dumps(dict(cmd="quit")) + "\n"); pr.stdin.flush()
                except OSError: pass
                try: pr.wait(timeout=30)
                except subprocess.TimeoutExpired: pr.kill()
            if err or res is None: raise RuntimeError(err or (errores.texto()[-600:] or "sin respuesta"))
            hecho = (res.get("exported") or {}).get("audio")
            if not hecho or not os.path.exists(hecho): raise RuntimeError("La mejora de voz no dejó el audio")
            # a 48 kHz en 16 bits, como el resto de audios del motor, y del mismo largo que el original
            dur = float(_m.ffprobe(rec["audio"])["format"]["duration"])
            tmp = dst.with_suffix(".tmp.wav")
            _m.ffmpeg(["-i", f"file:{hecho}", "-af", "apad", "-t", f"{dur:.4f}", "-ac", "1", "-ar", "48000", "-c:a", "pcm_s16le", f"file:{tmp}"], "voz mejorada")
            _m.cambiar(tmp, dst)
            shutil.rmtree(trabajo, ignore_errors=True)
            T.update(estado="hecho", pct=100, texto="Lista", pasos=res.get("steps"), avisos=res.get("notices"), segundos=round(time.time() - t0, 1))
            _m.log("mejora de voz", rec.get("nombre"), modo, T["segundos"], "s")
        except Exception as e:
            T.update(estado="error", error=str(e)[-400:], texto="No se pudo mejorar")
            _m.log("la mejora de voz falló", e)


@rutas.get("/api/mejora_voz/trabajos")
def api_trabajos():
    for k in [k for k, t in _trabajos.items() if t["estado"] in ("hecho", "error") and time.time() - t["t"] > 900]: _trabajos.pop(k, None)
    return dict(trabajos=sorted(_trabajos.values(), key=lambda t: -t["t"]))


def audio_mejorado(rec, modo):
    """Para /media/<rid>/audio?vl=<modo>"""
    f = salida(rec, modo)
    return f if f.exists() else None
