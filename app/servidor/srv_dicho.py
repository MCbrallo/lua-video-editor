# Lua · buscar por lo que se dice en todos los proyectos. Medios ya busca dentro
# del proyecto abierto (proyecto/medios.ts, buscarDicho). Esto es lo mismo para Inicio: lee las transcripciones que
# guarda cada proyecto (ya con el glosario y las correcciones de Whisper), con caché por la fecha del archivo, y
# devuelve cada frase con su proyecto, su medio, el momento y unas palabras de contexto. Misma normalización que en la
# interfaz: sin tildes ni mayúsculas, y la última palabra puede ir a medias.
import re, time, unicodedata
from bisect import bisect_right
from fastapi import APIRouter

rutas = APIRouter()
_m = None
_cache = {}          # carpeta del proyecto -> (mtime, resumen)


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


# las cifras en palabras para buscar, igual que enLetra en proyecto/medios.ts (Whisper escribe «4», se busca «cuatro»)
UNO = ["cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "trece", "catorce", "quince",
       "dieciseis", "diecisiete", "dieciocho", "diecinueve", "veinte", "veintiuno", "veintidos", "veintitres", "veinticuatro", "veinticinco", "veintiseis",
       "veintisiete", "veintiocho", "veintinueve"]
DIEZ = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"]
CIEN = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos", "ochocientos", "novecientos"]


def _hasta999(n):
    if n < 30: return UNO[n]
    if n < 100: return DIEZ[n // 10] + (f" y {UNO[n % 10]}" if n % 10 else "")
    if n == 100: return "cien"
    return CIEN[n // 100] + (f" {_hasta999(n % 100)}" if n % 100 else "")


def en_letra(s: str) -> str:
    def uno(m):
        d = m.group(0)
        if len(d) > 6: return d
        n = int(d)
        if n < 1000: return _hasta999(n)
        a, r = divmod(n, 1000)
        return ("mil" if a == 1 else f"{_hasta999(a)} mil") + (f" {_hasta999(r)}" if r else "")
    return re.sub(r"\d+", uno, re.sub(r"(\d)[.](?=\d{3}\b)", r"\1", s))


def plano(s: str) -> str:
    s = en_letra(s)
    s = "".join(c for c in unicodedata.normalize("NFD", s) if not ("̀" <= c <= "ͯ")).lower()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9ñç' ]+", " ", s)).strip()


def _proyecto(d):
    """Lo que hace falta para buscar en un proyecto: por cada medio transcrito, sus palabras y su texto plano"""
    f = d / "proyecto.json"
    try: mt = f.stat().st_mtime
    except OSError: return None
    c = _cache.get(d)
    if c and c[0] == mt: return c[1]
    try: P = _m.leer_json(f)
    except Exception: return None
    medios = []
    for rid, T in (P.get("transcripciones") or {}).items():
        r = (P.get("recursos") or {}).get(rid)
        if not r: continue
        ws = [w for w in T.get("palabras", []) if not w.get("oculta")]
        txt, ini = [], []; k = 0
        for w in ws:
            p = plano(w.get("t", "")) + " "
            ini.append(k); txt.append(p); k += len(p)
        medios.append(dict(rid=rid, nombre=r.get("nombre", rid), ws=ws, txt="".join(txt), ini=ini))
    res = dict(pid=P.get("id"), nombre=P.get("nombre", d.stem), mt=mt, medios=medios)
    _cache[d] = (mt, res)
    return res


def buscar(q: str, maximo=40):
    pq = plano(q)
    if len(pq) < 2: return []
    out = []
    pros = [x for x in (_proyecto(d) for d in _m.PROYECTOS.glob("*.montaxe") if d.is_dir()) if x]
    for P in sorted(pros, key=lambda x: -x["mt"]):
        for M in P["medios"]:
            txt, ini, ws = M["txt"], M["ini"], M["ws"]
            k = txt.find(pq)
            while k >= 0 and len(out) < maximo:
                if k == 0 or txt[k - 1] == " ":
                    a, b = bisect_right(ini, k) - 1, bisect_right(ini, k + len(pq) - 1) - 1
                    tx = lambda i, j: " ".join(w["t"] for w in ws[max(0, i):max(0, j)])
                    out.append(dict(pid=P["pid"], proyecto=P["nombre"], rid=M["rid"], medio=M["nombre"], t=ws[a]["ini"], fin=ws[b]["fin"],
                                    antes=tx(a - 5, a), dicho=tx(a, b + 1), despues=tx(b + 1, b + 7)))
                k = txt.find(pq, k + 1)
            if len(out) >= maximo: return out
    return out


@rutas.get("/api/dicho")
def api_dicho(q: str = ""):
    t0 = time.perf_counter()
    r = buscar(q)
    return dict(resultados=r, ms=round((time.perf_counter() - t0) * 1000, 1))
