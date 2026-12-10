# Lua · aislar la voz y quitar la voz. Separa el audio de un medio en voz y fondo con
# Demucs (Meta, MIT el código y los pesos), el que ya usa el motor de antes. Los RoFormer separan algo mejor la voz cantada, pero
# sus pesos no dicen licencia, y aquí solo entra lo libre para uso comercial. htdemucs_ft (cuatro modelos afinados,
# unos 320 MB la primera vez) para medios de hasta 15 min; htdemucs (unos 80 MB, cuatro veces más rápido) para los más
# largos. Cabe de sobra en los 6 GB de la RTX 3060: se separa por bloques de 5 min con solape.
# Se separa el medio entero una vez y se guarda en la caché del medio como voz_sepvoz.wav y voz_sepfondo.wav (48 kHz,
# mismo largo que audio.wav). Así los sirve la ruta de la mejora de voz (/media/<rid>/audio?vl=sepvoz, también a otra
# velocidad) y el motor los lee como «rid~sepvoz». El fondo es la mezcla menos la voz: voz y fondo a la vez suenan
# igual que el original. La mezcla entre los dos es de cada clip (proyecto/voces.ts).
# El servidor de la ventana no importa torch ni numpy: la separación corre en otro proceso con el music-env
# (torch con CUDA y demucs; el video-env no los lleva, comprobado en el PC). Comparte la cola de la
# GPU con la mejora de voz, de uno en uno. En la maqueta, LUA_VOZ_FALSA (o
# LUA_VOCES_FALSO) separa con un filtro de ffmpeg.
#   python voces_separar.py --separar <audio.wav> <voz.wav> <fondo.wav> <modelo> <duración>     (lo que lanza el servidor)
import os, sys, json, time, shutil, threading, subprocess
from pathlib import Path

# el mismo music-env que usa musica.py (MUSICENV); se copia aquí porque el proceso de Demucs no puede importar musica
from rutas import MUSIC_ENV   # Sin ruta escrita
LARGO_FT = 15 * 60                # hasta aquí, htdemucs_ft
TAMANO = {"htdemucs_ft": 320, "htdemucs": 80}
# los pesos de cada modelo en la caché de torch hub (demucs/remote/files.txt y htdemucs*.yaml)
PESOS = {"htdemucs_ft": ["f7e0c4bc-ba3fe64a.th", "d12395a8-e57c48e6.th", "92cfc3b6-ef3bcb9c.th", "04573f0d-f3cf25b2.th"],
         "htdemucs": ["955717e8-8726e21a.th"]}
_m = None
_trabajos: dict = {}
_cola_propia = threading.Lock()
_python_ok = None


def decir(**d):
    sys.stdout.write(json.dumps(d, ensure_ascii=False) + "\n"); sys.stdout.flush()


# ------------------------------------------------------------------ la separación, en el music-env
def separar(entrada, sal_voz, sal_fondo, modelo, duracion):
    import numpy as np, torch
    from demucs.pretrained import get_model
    from demucs.apply import apply_model
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    decir(fase="modelo", texto="Cargando Demucs", dispositivo=torch.cuda.get_device_name(0) if dev == "cuda" else "la CPU")
    m = get_model(modelo); m.eval()
    sr, iv = m.samplerate, m.sources.index("vocals")
    crudo = subprocess.run(["ffmpeg", "-v", "error", "-i", entrada, "-f", "f32le", "-ac", "2", "-ar", str(sr), "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(crudo, np.float32).reshape(-1, 2).T.copy()
    n = x.shape[1]
    # bloques de 5 min con 2 s de solape a cada lado, unidos con rampas: la memoria no crece con el largo del medio
    # (bloques iguales, para que el último no se quede en unos segundos más cortos que las rampas)
    S = 2 * sr; nb = max(1, round(n / (300 * sr))); B = -(-n // nb)
    acc = np.zeros_like(x); peso = np.zeros(n, np.float32)
    inicios = list(range(0, n, B))
    for k, a in enumerate(inicios):
        a0, b0 = max(0, a - S), min(n, a + B + S)
        trozo = torch.from_numpy(x[:, a0:b0])
        ref = trozo.mean(0); mu, sd = ref.mean(), ref.std() + 1e-8
        with torch.no_grad():
            try: out = apply_model(m, ((trozo - mu) / sd)[None], device=dev, shifts=1, split=True, overlap=0.25, progress=False)[0]
            except RuntimeError as e:
                if dev != "cuda" or "out of memory" not in str(e): raise
                torch.cuda.empty_cache(); dev = "cpu"      # sin memoria en la GPU, se sigue en la CPU
                decir(fase="cpu", texto="Sin memoria en la GPU, sigo en la CPU")
                out = apply_model(m, ((trozo - mu) / sd)[None], device=dev, shifts=1, split=True, overlap=0.25, progress=False)[0]
        v = (out[iv] * sd + mu).cpu().numpy()
        w = np.ones(b0 - a0, np.float32)
        if a0 > 0: w[:2 * S] = np.linspace(0, 1, 2 * S, dtype=np.float32)
        if b0 < n: w[-2 * S:] = np.minimum(w[-2 * S:], np.linspace(1, 0, 2 * S, dtype=np.float32))
        acc[:, a0:b0] += v * w; peso[a0:b0] += w
        decir(fase="separando", pct=round(100 * (k + 1) / len(inicios)), texto=f"Separando {round(100 * (k + 1) / len(inicios))} %")
    voz = acc / np.maximum(peso, 1e-6)
    for datos, sal in ((voz, sal_voz), (x - voz, sal_fondo)):
        tmp = sal + ".tmp.wav"
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", str(sr), "-ac", "2", "-i", "-", "-af", "aresample=48000,apad", "-t", f"{duracion:.4f}",
                        "-c:a", "pcm_s16le", tmp], input=np.ascontiguousarray(datos.T).astype(np.float32).tobytes(), check=True, capture_output=True)
        os.replace(tmp, sal)
    decir(fase="hecho", dispositivo=dev)


# ------------------------------------------------------------------ el servidor
def falso(): return bool(os.environ.get("LUA_VOCES_FALSO") or (os.environ.get("LUA_VOZ_FALSA") and not MUSIC_ENV.exists()))


def _python():
    for p in (os.environ.get("LUA_PY_DEMUCS"), str(MUSIC_ENV)):
        if p and Path(p).exists(): return p
    return None


def disponible():
    """Hay separación si hay un Python con Demucs. Se mira una vez (importar demucs tarda un par de segundos)"""
    global _python_ok
    if falso(): return True
    if _python_ok is None:
        py = _python()
        try: _python_ok = bool(py) and subprocess.run([py, "-c", "import demucs, torch"], capture_output=True, timeout=120).returncode == 0
        except Exception: _python_ok = False
    return _python_ok


def modelo_para(dur):
    return os.environ.get("LUA_VOCES_MODELO") or ("htdemucs_ft" if dur <= LARGO_FT else "htdemucs")


def pesos_bajados(modelo):
    casa = Path(os.environ.get("TORCH_HOME") or Path.home() / ".cache" / "torch") / "hub" / "checkpoints"
    return all((casa / f).exists() for f in PESOS.get(modelo, []))


def salidas(rec):
    d = _m.CACHE / rec["id"]
    return d / "voz_sepvoz.wav", d / "voz_sepfondo.wav"


def _rec(rid):
    rec = _m.RECURSOS.get(rid)
    if not rec:
        f = _m.CACHE / str(rid) / "recurso.json"
        if f.exists(): rec = _m.RECURSOS[rid] = json.load(open(f, encoding="utf-8"))
    return rec


def _cola():
    """La de la mejora de voz si está: la GPU es una y los dos modelos juntos no caben en 6 GB"""
    try:
        import mejora_voz
        return mejora_voz._cola
    except Exception: return _cola_propia


def _separar(T, rec):
    with _cola():
        T.update(estado="separando", texto="Arrancando la separación")
        voz, fondo = salidas(rec); t0 = time.time()
        try:
            dur = float(_m.ffprobe(rec["audio"])["format"]["duration"])
            if falso():
                for k in range(1, 5): T.update(pct=k * 25, texto=f"Separando {k * 25} %"); time.sleep(0.2)
                # la maqueta no tiene Demucs: el centro con la banda de la voz hace de voz, y lo que queda de fondo
                for sal, af in ((voz, "pan=stereo|c0=0.5*c0+0.5*c1|c1=0.5*c0+0.5*c1,highpass=f=150,lowpass=f=5000"),
                                (fondo, "pan=stereo|c0=0.5*c0-0.5*c1|c1=0.5*c1-0.5*c0")):
                    tmp = sal.with_suffix(".tmp.wav")
                    _m.ffmpeg(["-i", f"file:{rec['audio']}", "-af", af, "-ar", "48000", "-c:a", "pcm_s16le", f"file:{tmp}"], "voces falso")
                    os.replace(tmp, sal)
                T.update(estado="hecho", pct=100, texto="Separada", modelo="falso", segundos=round(time.time() - t0, 1)); return
            pr = subprocess.Popen([_python(), "-X", "utf8", os.path.abspath(__file__), "--separar", str(Path(rec["audio"]).resolve()), str(voz), str(fondo),
                                   T["modelo"], f"{dur:.4f}"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8",
                                  env=dict(os.environ, PYTHONIOENCODING="utf-8"))
            hecho = False
            import srv_tuberia; errores = srv_tuberia.Errores(pr.stderr)
            for linea in pr.stdout:
                try: ev = json.loads(linea)
                except ValueError: continue
                if ev.get("fase") == "modelo": T["texto"] = f"Demucs en {ev.get('dispositivo')}"
                elif ev.get("fase") == "separando": T.update(pct=ev.get("pct", 0), texto=ev.get("texto") or "Separando")
                elif ev.get("fase") == "cpu": T["texto"] = ev.get("texto")
                elif ev.get("fase") == "hecho": hecho = True
            pr.wait(timeout=60)
            err = errores.texto()[-600:]
            if not hecho or not voz.exists() or not fondo.exists(): raise RuntimeError(err or "Demucs no dejó el audio")
            T.update(estado="hecho", pct=100, texto="Separada", segundos=round(time.time() - t0, 1))
            _m.log("voces", rec.get("nombre"), T["modelo"], T["segundos"], "s")
        except Exception as e:
            for f in (voz, fondo): f.unlink(missing_ok=True)
            T.update(estado="error", error=str(e)[-400:], texto="No se pudo separar")
            _m.log("voces falló", e)


def registrar(app, principal):
    global _m
    _m = principal
    import funciones
    from fastapi import APIRouter
    from fastapi.responses import JSONResponse
    rutas = APIRouter()

    @rutas.get("/api/voces/separar")
    def api_estado(rid: str):
        """Si este medio ya está separado y, si no, con qué modelo se haría y si hay que bajarlo"""
        rec = _rec(rid)
        if not rec or not rec.get("audio"): return dict(disponible=False, hecho=False, motivo="Ese medio no tiene audio")
        if not disponible(): return dict(disponible=False, hecho=False, motivo=funciones.falta("separar_voz"))
        voz, fondo = salidas(rec)
        dur = float(rec.get("medidas", {}).get("duracion") or 0); mod = "falso" if falso() else modelo_para(dur)
        bajar = 0 if falso() or pesos_bajados(mod) else TAMANO.get(mod, 0)
        return dict(disponible=True, hecho=voz.exists() and fondo.exists(), modelo=mod, bajar_mb=bajar)

    @rutas.post("/api/voces/separar")
    def api_separar(cuerpo: dict):
        rid = cuerpo.get("rid"); rec = _rec(rid)
        if not rec or not rec.get("audio"): return JSONResponse({"error": "Ese medio no tiene audio"}, status_code=404)
        if not disponible(): return JSONResponse({"error": funciones.falta("separar_voz")}, status_code=501)
        for t in _trabajos.values():
            if t["rid"] == rid and t["estado"] in ("cola", "separando"): return t
        dur = float(rec.get("medidas", {}).get("duracion") or 0)
        T = dict(id=f"s{int(time.time() * 1000)}", rid=rid, nombre=rec.get("nombre"), modelo="falso" if falso() else modelo_para(dur),
                 estado="cola", pct=0, texto="En cola", error=None, t=time.time())
        voz, fondo = salidas(rec)
        if voz.exists() and fondo.exists(): T.update(estado="hecho", pct=100, texto="Ya estaba separada")
        else: threading.Thread(target=_separar, args=(T, rec), daemon=True).start()
        _trabajos[T["id"]] = T
        return T

    @rutas.get("/api/voces/trabajos")
    def api_trabajos():
        for k in [k for k, t in _trabajos.items() if t["estado"] in ("hecho", "error") and time.time() - t["t"] > 900]: _trabajos.pop(k, None)
        return dict(trabajos=sorted(_trabajos.values(), key=lambda t: -t["t"]))

    app.include_router(rutas)


if __name__ == "__main__" and len(sys.argv) > 6 and sys.argv[1] == "--separar":
    separar(sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5], float(sys.argv[6]))
