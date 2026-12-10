# Lua · escribir lo que se dice. Dos piezas.
#   habla()       dónde hay voz, con Silero (MIT), un modelo de 1 MB que va en el procesador. De ahí salen ventanas de hasta 28 s partidas en
#                 silencios. Whisper mira 30 s de una vez, y sin partir se inventa frases en los silencios largos y arrastra errores
#   Escribiente   el programa escribir.exe, que es whisper.cpp con Vulkan y va en NVIDIA, AMD, Intel o el procesador. Se queda abierto con
#                 el modelo cargado y contesta a cada ventana con sus palabras, el tiempo de cada una y lo seguro que está
import json, math, os, subprocess, threading
import numpy as np

SR = 16000
PASO = 512 / SR                                     # Silero mira 32 ms cada vez


def probabilidad(x, ruta):
    """De que haya voz, cada 32 ms"""
    import onnxruntime as ort
    so = ort.SessionOptions(); so.intra_op_num_threads = so.inter_op_num_threads = 1; so.log_severity_level = 4
    s = ort.InferenceSession(str(ruta), so, providers=["CPUExecutionProvider"])
    n = math.ceil(len(x) / 512); y = np.zeros((n, 512), np.float32); y.reshape(-1)[:len(x)] = x
    antes = np.zeros((n, 64), np.float32); antes[1:] = y[:-1, -64:]; y = np.concatenate([antes, y], 1)
    h = c = np.zeros((1, 1, 128), np.float32); out = []
    for i in range(0, n, 10000):
        o, h, c = s.run(None, {"input": y[i:i + 10000], "h": h, "c": c}); out.append(np.asarray(o).reshape(-1))
    return np.concatenate(out) if out else np.zeros(0, np.float32)


def habla(p, si=0.5, no=0.35, silencio=0.4, margen=0.4):
    """Los tramos con voz en segundos. Un silencio de menos de 0,4 s no parte. Cada tramo lleva 0,4 s de más por cada lado, o la mitad del hueco"""
    tr, a, callado = [], None, None
    for i, v in enumerate(p):
        if v >= si:
            if a is None: a = i
            callado = None
        elif a is not None and v < no:
            if callado is None: callado = i
            if (i - callado) * PASO >= silencio: tr.append([a, callado]); a = callado = None
    if a is not None: tr.append([a, callado or len(p)])
    tr = [[a * PASO, b * PASO] for a, b in tr]; fin = len(p) * PASO
    out = []
    for k, (a, b) in enumerate(tr):
        izq = min(margen, (a - tr[k - 1][1]) / 2) if k else margen; der = min(margen, (tr[k + 1][0] - b) / 2) if k + 1 < len(tr) else margen
        out.append((max(0.0, a - izq), min(fin, b + der)))
    return out


def ventanas(tr, p, maximo=28.0, hueco=4.0):
    """Los tramos juntos en ventanas de hasta 28 s. Uno más largo se parte donde menos voz hay de su último tercio"""
    solos = []
    for a, b in tr:
        while b - a > maximo:
            i0, i1 = int((a + maximo * 0.6) / PASO), int((a + maximo) / PASO); q = np.convolve(p[i0:i1], np.ones(5) / 5, "same")
            c = (i0 + int(np.argmin(q)) + 0.5) * PASO; solos.append((a, c)); a = c
        solos.append((a, b))
    out = []
    for a, b in solos:
        if out and b - out[-1][0] <= maximo and a - out[-1][1] <= hueco: out[-1] = (out[-1][0], b)
        else: out.append((a, b))
    return out


class Fallo(RuntimeError): pass


def _limpio(t): return " ".join(str(t).split())


RELLENO = 0.6                                       # segundos de silencio delante y detrás de todo. Sin ellos Whisper se come la primera palabra


def preparar(x, ruta): np.concatenate([np.zeros(int(RELLENO * SR), np.float32), x, np.zeros(int(RELLENO * SR), np.float32)]).tofile(ruta)


class Escribiente:
    """El audio es el archivo que deja preparar(). Los tiempos que entran y salen son los de la voz, sin el relleno. tarjeta es el número que le da el programa (ver tarjetas()), o -1 para el procesador"""

    def __init__(s, programa, audio=None):
        s.p = subprocess.Popen([str(programa)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, cwd=os.path.dirname(str(programa)),
                               creationflags=0x08000000 if os.name == "nt" else 0)
        if audio: s.pide("audio", audio, espera=60)

    def pide(s, *partes, espera=300):
        """Una orden y su respuesta. Si el programa se queda colgado o se muere, Fallo"""
        if s.p.poll() is not None: raise Fallo(f"El programa de voz se ha cerrado ({s.p.returncode})")
        reloj = threading.Timer(espera, s.p.kill); reloj.start()
        try:
            s.p.stdin.write(("\t".join(str(x) for x in partes) + "\n").encode()); s.p.stdin.flush(); l = s.p.stdout.readline()
        except OSError: l = b""
        finally: reloj.cancel()
        if not l: s.p.wait(10); raise Fallo(f"El programa de voz se ha cerrado ({s.p.returncode})")
        r = json.loads(l)
        if r.get("error"): raise Fallo(r["error"].encode("latin-1", "replace").decode("utf-8", "replace"))
        return r

    def tarjetas(s): return [dict(t, nombre=t["nombre"].encode("latin-1").decode("utf-8", "replace")) for t in s.pide("tarjetas", espera=60)["tarjetas"]]

    def modelo(s, ruta, tarjeta=-1, hilos=4, cabezas=""): s.pide("modelo", ruta, tarjeta, hilos, cabezas or "-", espera=240)

    def trozo(s, a, b, idioma, haz=5, pista="", espera=600, contexto=0):
        """[{word, start, end, p}] de la voz entre a y b"""
        a0 = a - RELLENO if a < 0.5 else a; r = s.pide("trozo", f"{a0 + RELLENO:.4f}", f"{b + RELLENO:.4f}", idioma, haz, _limpio(pista), *([contexto] if contexto else []), espera=espera)
        return [dict(w, start=max(0.0, round(w["start"] - RELLENO, 3)), end=round(w["end"] - RELLENO, 3)) for w in palabras(r["piezas"], a0 + RELLENO, b + RELLENO)]

    def cerrar(s):
        try: s.p.stdin.close(); s.p.wait(10)
        except Exception: s.p.kill()


SUELTA = set("¿¡\"'“‘«([{-–—.,;:!?…”’»)]}%")


def palabras(piezas, a, b):
    """Junta las piezas de Whisper en palabras. La pieza que empieza con un espacio empieza palabra. El tiempo que da Whisper a una pieza es
    el momento en que acaba, así que una palabra empieza donde acaba la pieza de antes. Los signos no cuentan: el punto final se lleva el
    silencio que viene detrás, y la palabra parecería durar un segundo más"""
    out, antes = [], None
    for t, p, t0, t1, d in piezas:
        c = t.encode("latin-1"); fin = d if d >= 0 else t1; ini = antes if antes is not None else (a if d >= 0 else t0); antes = fin
        signo = bool(c.strip()) and all(x in SUELTA for x in c.decode("utf-8", "replace").strip())
        if c[:1] == b" " or not out: out.append(dict(b=c, start=ini, end=fin, ps=[p], vacia=signo)); continue
        w = out[-1]; w["b"] += c
        if signo: continue
        if w["vacia"]: w.update(start=ini, vacia=False, ps=[])                                   # «¿» delante de la palabra
        w["end"] = max(w["end"], fin); w["ps"].append(p)
    res = []
    for w in out:
        t = w["b"].decode("utf-8", "replace").replace("\ufffd", "").strip()
        if not t: continue
        if not any(c.isalnum() for c in t) and t not in "%€$&":                                  # puntuación suelta, se pega a la de antes
            if res and t not in ("-", "–", "—", "...", "…"): res[-1]["word"] += t
            continue
        res.append(dict(word=t, start=round(min(w["start"], b), 3), end=round(min(max(w["end"], w["start"] + 0.02), b), 3), p=round(float(np.mean(w["ps"])), 3)))
    return res
