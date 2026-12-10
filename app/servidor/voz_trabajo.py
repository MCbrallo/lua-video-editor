# Lua · transcribir un medio entero. Corre en otro proceso, con el Python de Lua, y lo lanza transcripcion.py.
#   python voz_trabajo.py <pedido.json>
# Pasos, uno detrás de otro. Cada uno apunta su avance en <trabajo>/estado.json para que la interfaz lo enseñe.
#   0 la voz a 16 kHz y dónde habla alguien (voz_escribir.habla)
#   1 escribir, ventana a ventana (voz_escribir.Escribiente)
#   2 el tiempo de cada palabra (voz_alinear)
#   3 lo que suena y no está escrito (voz_escondidas)
#   4 los bordes para los subtítulos y para cortar (voz_bordes), y sale transcripcion.json y energia.json
# Lo escrito en cada ventana se guarda. Si el proceso se muere a medias, al lanzarlo otra vez sigue por donde iba.
import json, os, subprocess, sys, time
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent))          # el Python de Lua no mira la carpeta del programa que corre
import motor, tarjetas, voz_alinear, voz_bordes, voz_escondidas, voz_escribir
from disco import cambiar

# La pista que se le da a Whisper para que escriba las muletillas en vez de saltárselas
PISTAS = dict(es="Eh, este, pues, o sea, bueno, en plan, vale, ¿sabes?, la verdad, no sé qué más.",
              en="Um, uh, so, like, you know, I mean, kind of, basically, right?",
              gl="Eh, este, pois, e logo, bueno, ou sexa, non sei, digo, vale, sabes?, home, mira, a ver.")
SR = 16000


def leer(audio):
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(audio), "-vn", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, creationflags=0x08000000 if os.name == "nt" else 0)
    if r.returncode or not r.stdout: raise RuntimeError("No se ha podido leer el sonido de este medio. " + r.stderr.decode("utf-8", "replace")[-300:])
    return np.frombuffer(r.stdout, np.float32)


def guardar(ruta, d, da_igual=False, **k):
    tmp = Path(f"{ruta}.{os.getpid()}.tmp"); tmp.write_text(json.dumps(d, ensure_ascii=False, **k), encoding="utf-8"); cambiar(tmp, ruta, da_igual)


class Estado:
    """El avance de todo el trabajo, de 0 a 1, y lo que queda. Cada paso ocupa lo que suele tardar"""

    def __init__(s, W, pesos): s.W = W; s.t0 = time.time(); s.pesos = pesos; s.paso = 0; s.texto = ""; s.ult = 0

    def pon(s, paso, texto, v=0.0):
        s.paso, s.texto = paso, texto; s.ult = 0; s.va(v)

    def va(s, v):
        if time.time() - s.ult < 0.4 and 0 < v < 1: return
        s.ult = time.time(); total = sum(s.pesos); hecho = min(1.0, (sum(s.pesos[:s.paso]) + s.pesos[min(s.paso, len(s.pesos) - 1)] * min(1.0, v)) / total)
        pas = time.time() - s.t0; queda = pas * (1 - hecho) / hecho if hecho > 0.06 and pas > 5 else None
        guardar(s.W / "estado.json", dict(paso=s.paso, texto=s.texto, avance=round(hecho, 3), queda=round(queda) if queda is not None else None, donde=s.__dict__.get("donde"), error=None, t=time.time()), True)


class Voz:
    """El programa de voz en la tarjeta que mejor le va. Si se muere, se cuelga o no puede, sigue en la siguiente y al final en el procesador"""

    viva = None

    def __init__(s, p, aviso):
        Voz.viva = s; s.p, s.aviso, s.e = p, aviso, None; s.nombre = Path(p["modelo"]).name
        s.sitios = tarjetas.orden(os.environ.get("LUA_MOTOR_TARJETA", "auto"), p.get("mb", 1300), motor.vetadas(s.nombre)) + [None]; s._abrir()

    def _abrir(s):
        while True:
            t = s.sitios[0]
            try:
                s.e = voz_escribir.Escribiente(s.p["programa"], s.p["f32"]); n = -1
                if t is not None:
                    n = next((v["n"] for v in s.e.tarjetas() if v["nombre"].strip() == t["nombre"]), None)
                    if n is None: raise voz_escribir.Fallo("Vulkan no ve esta tarjeta")
                    if os.environ.get("LUA_PRUEBA_FALLAR") == t["nombre"]: raise voz_escribir.Fallo("fallo de prueba")
                s.e.modelo(s.p["modelo"], n, max(2, min(8, (os.cpu_count() or 4) // 2)), s.p.get("cabezas", "")); s.donde = t["nombre"] if t else "el procesador"; return
            except (voz_escribir.Fallo, OSError) as e: s._fallo(e)

    def _fallo(s, e):
        t = s.sitios[0]; s.cerrar()
        if t is None: raise RuntimeError(f"No se ha podido escribir la voz ni en el procesador. {e}")
        motor.apuntar(s.nombre, t, e); s.sitios.pop(0); s.aviso(f"{t['nombre']} no ha podido con la voz. Sigo en {s.sitios[0]['nombre'] if s.sitios[0] else 'el procesador, más despacio'}")

    def trozo(s, *a, **k):
        while True:
            try:
                if os.environ.get("LUA_PRUEBA_MORIR") == s.donde: s.e.p.kill(); s.e.p.wait()
                return s.e.trozo(*a, **k)
            except voz_escribir.Fallo as e: s._fallo(e); s._abrir()

    def cerrar(s):
        if s.e: s.e.cerrar(); s.e = None


def main(p):
    W = Path(p["trabajo"]); W.mkdir(parents=True, exist_ok=True); sal = Path(p["salida"]); idi = p["idioma"]; avisos = []; t0 = time.time()
    es = Estado(W, p.get("pesos") or [2, 50, 20, 25, 1]); es.pon(0, "Preparando la voz")
    x = leer(p["audio"]); f32 = W / "voz.f32"; voz_escribir.preparar(x, f32); p["f32"] = str(f32)
    prob = voz_escribir.probabilidad(x, p["silero"]); ve = voz_escribir.ventanas(voz_escribir.habla(prob), prob); es.va(1)
    pista = PISTAS.get(idi, "") + (f" {p['vocabulario']}." if p.get("vocabulario") else "")
    tiempos = {}; P = []; v = None
    if ve:
        def aviso(t): avisos.append(t); es.pon(es.paso, t)
        hechas_f = W / "ventanas.json"; firma = [p["modelo"], idi, pista, p.get("haz", 5), len(ve), round(len(x) / SR, 2)]
        try: g = json.loads(hechas_f.read_text(encoding="utf-8")); hechas = g["ventanas"] if g["firma"] == firma else {}
        except (OSError, ValueError, KeyError): hechas = {}
        es.pon(1, "Escribiendo lo que se dice"); v = Voz(p, aviso); es.donde = v.donde; t = time.time(); habla = sum(b - a for a, b in ve); va = nuevo = 0.0
        try:
            for a, b in ve:
                k = f"{a:.2f}"
                if k not in hechas: hechas[k] = v.trozo(a, b, idi, p.get("haz", 5), pista); nuevo += b - a; guardar(hechas_f, dict(firma=firma, ventanas=hechas))
                es.donde = v.donde; P += hechas[k]; va += b - a; es.va(va / habla)
            if nuevo > 20: tiempos["escribir"] = (time.time() - t) / nuevo
            # una frase entera repetida muchas veces seguidas es Whisper atascado en un ruido
            P = sin_atascos(P)
            es.pon(2, "Afinando el tiempo de cada palabra"); t = time.time(); n = 0; marcas = suena = None
            if p.get("alineador") and P:
                letras = json.loads(Path(p["letras"]).read_text(encoding="utf-8")); s = motor.Sesion(p["alineador"], mb=900, aviso=avisos.append)
                oir = lambda y: s.correr({"voz": y[None]})[0][0]; marcas = []; n = voz_alinear.alinear(P, x, oir, letras, es.va, marcas); tiempos["alinear"] = (time.time() - t) / (len(x) / SR)
                suena = lambda w, a, b: voz_alinear.suena(w, a, b, x, oir, letras)
            es.pon(3, "Buscando lo que suena y no está escrito"); t = time.time(); esc = None
            if P and p.get("escondidas", True):
                P, esc = voz_escondidas.buscar(P, x, lambda a, b: v.trozo(a, b, idi, p.get("haz_escondidas", 5), pista), idi, es.va, None if p.get("todas") else marcas, suena); tiempos["escondidas"] = (time.time() - t) / (len(x) / SR)
        finally: v.cerrar()
    es.pon(4, "Ajustando los subtítulos a la voz")
    T, E = voz_bordes.montar(P, x, idi, p["nombre_modelo"], alineado=dict(modelo=p.get("nombre_alineador"), palabras=n) if P and p.get("alineador") else None, escondidas=esc if P else None, avisos=list(dict.fromkeys(avisos)))
    guardar(sal.with_name("energia.json"), E, separators=(",", ":")); guardar(sal, T, indent=0)
    if tiempos: guardar(W / "tiempos.json", dict(tiempos, donde=v.donde, segundos=len(x) / SR, total=time.time() - t0))
    f32.unlink(missing_ok=True); es.pon(5, f"Hecho en {time.time() - t0:.0f} s", 1.0)


def sin_atascos(P, veces=4):
    """Sin las repeticiones de la misma palabra o frase corta más de 4 veces seguidas"""
    k = voz_escondidas.norm; out = list(P)
    for n in (1, 2, 3, 4, 5, 6):
        i = 0
        while i + n * veces < len(out):
            f = [k(w["word"]) for w in out[i:i + n]]; j = i + n
            while j + n <= len(out) and [k(w["word"]) for w in out[j:j + n]] == f: j += n
            if (j - i) // n > veces: del out[i + n * 2:j]
            i += 1
    return out


if __name__ == "__main__" and sys.argv[1] == "--energia":
    guardar(sys.argv[3], voz_bordes.montar([], leer(sys.argv[2]), "", "")[1], separators=(",", ":"))
elif __name__ == "__main__":
    motor.con_lua(lambda: Voz.viva and Voz.viva.e and Voz.viva.e.p.kill())
    p = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    try: main(p)
    except Exception as e:
        guardar(Path(p["trabajo"]) / "estado.json", dict(paso=-1, texto="No se ha podido transcribir", avance=None, error=str(e)[-800:], t=time.time()))
        raise
