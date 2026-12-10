# Lua · el glosario de correcciones. Lo que el usuario corrige una vez en una
# transcripción (un nombre, un término en gallego, «Laika's») se apunta aquí, junto a los proyectos, y se corrige solo en
# las transcripciones que se abren después. Dos usos:
#   1. Al entregar una transcripción (GET /api/recurso/<rid>/transcripcion) cada palabra se compara sin mayúsculas ni
#      signos con lo apuntado y se cambia su texto. Los signos de alrededor se conservan y la palabra lleva `g` con lo
#      que escribió Whisper, para marcarla en la pestaña. Los tiempos no se tocan, así que SUB.TODAS no cambia.
#   2. Lo apuntado se le pasa a Whisper como pista (`palabras.py --vocabulario`), para que lo escriba bien a la primera.
# Solo palabras sueltas. Una corrección de dos palabras en una («laikas company» → una sola) dejaría una palabra que
# suena sin texto, y toda palabra que suena tiene que salir escrita.
import os, json, re, time, threading
from fastapi import APIRouter
from fastapi.responses import JSONResponse

rutas = APIRouter()
_m = None
_cerrojo = threading.Lock()
SIGNOS = re.compile(r"^([^\w]*)(.*?)([^\w]*)$", re.UNICODE)


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


def limpiar(t):
    """Como `limpiar` de palabras.ts: minúsculas, sin signos, con letras de cualquier idioma y números"""
    return re.sub(r"[^\w ]", "", str(t).lower(), flags=re.UNICODE).replace("_", "").strip()


def _archivo():
    import srv_preferencias
    return srv_preferencias.junto("glosario.json")


def leer():
    try:
        with open(_archivo(), encoding="utf-8") as f: x = json.load(f)
        e = [d for d in x.get("entradas", []) if isinstance(d, dict) and d.get("de") and d.get("a")]
    except (OSError, ValueError, AttributeError): e = []
    return e


def _guardar(entradas):
    f = _archivo(); tmp = f.with_name(f"{f.name}.{os.urandom(4).hex()}.tmp")
    with open(tmp, "w", encoding="utf-8") as h: json.dump(dict(entradas=entradas), h, ensure_ascii=False, indent=1)
    tmp.replace(f)


def apuntar(de, a, veces=1):
    """Apunta o actualiza una corrección. Devuelve la entrada, o None si no vale (vacía, igual o de varias palabras)"""
    k, a = limpiar(de), str(a or "").strip()
    core = SIGNOS.match(a).group(2) if a else ""
    if not k or not core or " " in k or core == SIGNOS.match(str(de).strip()).group(2): return None
    with _cerrojo:
        E = [d for d in leer() if d["de"] != k]
        n = dict(de=k, a=core, veces=veces + next((d.get("veces", 0) for d in leer() if d["de"] == k and d["a"] == core), 0), t=time.time())
        E.append(n); E.sort(key=lambda d: d["de"]); _guardar(E)
    return n


def aplicar(T, entradas=None):
    """La transcripción con lo del glosario ya corregido. Devuelve cuántas palabras cambió"""
    D = {d["de"]: d["a"] for d in (entradas if entradas is not None else leer())}
    n = 0
    if not D: return 0
    for w in T.get("palabras", []):
        t = w.get("t") or ""
        m = SIGNOS.match(t); a = D.get(limpiar(m.group(2)))
        if a is None or a == m.group(2): continue
        w.setdefault("g", t); w["t"] = m.group(1) + a + m.group(3); n += 1
    if n: T["glosario"] = n
    return n


def vocabulario(maximo=40):
    """Lo apuntado, para dárselo a Whisper como pista. Lo más usado primero"""
    E = sorted(leer(), key=lambda d: -d.get("veces", 1))
    vistos, out = set(), []
    for d in E:
        if d["a"].lower() in vistos: continue
        vistos.add(d["a"].lower()); out.append(d["a"])
        if len(out) >= maximo: break
    return out


@rutas.get("/api/glosario")
def lista():
    return dict(entradas=leer())


@rutas.post("/api/glosario")
def poner(cuerpo: dict):
    """Una corrección: {de, a}. La pestaña la manda al corregir una palabra y Preferencias al añadir a mano"""
    n = apuntar(cuerpo.get("de", ""), cuerpo.get("a", ""))
    if not n: return JSONResponse({"error": "Escribe una sola palabra en «de» y lo que debe poner en «a», distinto de lo que había"}, status_code=400)
    return dict(entrada=n, entradas=leer())


@rutas.post("/api/glosario/quitar")
def quitar(cuerpo: dict):
    k = limpiar(cuerpo.get("de", ""))
    with _cerrojo:
        E = [d for d in leer() if d["de"] != k]; _guardar(E)
    return dict(entradas=E)
