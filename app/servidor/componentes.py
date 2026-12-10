# Lua · los componentes, lo que se baja cuando hace falta. Los modelos de IA pesan y no todo el mundo los usa, así que no
# van en el instalador. La lista está en app\componentes.json, con la huella de cada archivo. Se bajan a app\modelos, que se borra
# al desinstalar. Reglas de una descarga.
#   Se mira antes si caben, con un margen. A medias se llama .parte y nunca se toma por hecha.
#   Si se corta la red se reintenta sola y sigue por donde iba. Si se para o se cierra Lua, lo bajado se queda y sigue después.
#   Al acabar se comprueba la huella. Si no es la que es, se tira y se dice.
import os, json, time, shutil, hashlib, threading, urllib.request, urllib.error
from pathlib import Path
from fastapi import APIRouter
from fastapi.responses import JSONResponse
import rutas as R, tarjetas
from disco import cambiar

rutas = APIRouter()
_m = None
_cv = threading.Lock()
_bajando: dict[str, dict] = {}
_LISTA = json.loads((R.RAIZ / "app" / "componentes.json").read_text(encoding="utf-8"))
SITIO = os.environ.get("LUA_COMPONENTES_SITIO") or _LISTA["sitio"]
COMPONENTES = {c["id"]: c for c in _LISTA["componentes"]}
MODELOS = Path(os.environ.get("LUA_MODELOS") or R.RAIZ / "app" / "modelos")
MARGEN = 500 << 20                                    # lo que tiene que quedar libre en el disco
FRENO = float(os.environ.get("LUA_COMPONENTES_FRENO") or 0)                    # bytes por segundo como mucho, para probar los cortes
ESPERAS = (1, 2, 4, 8, 15, 30, 30, 30, 60, 60, 60)    # segundos entre intentos con la red caída


class Parado(Exception): pass


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


def _hechos():
    """{archivo: huella comprobada}. Comprobar 100 MB cuesta medio segundo, así que se hace una vez"""
    try: return json.loads((MODELOS / "comprobados.json").read_text(encoding="utf-8"))
    except (OSError, ValueError): return {}


def _apuntar(archivo, huella):
    with _cv:
        d = _hechos(); d[archivo] = huella; f = MODELOS / "comprobados.json"; tmp = f.with_name(f.name + f".{os.urandom(3).hex()}.tmp")
        tmp.write_text(json.dumps(d, indent=1), encoding="utf-8"); cambiar(tmp, f)


def huella(f, sigue=lambda: True):
    h = hashlib.sha256()
    with open(f, "rb") as x:
        while (b := x.read(1 << 22)):
            if not sigue(): raise Parado
            h.update(b)
    return h.hexdigest()


def _bien(a):
    f = MODELOS / a["archivo"]
    try:
        if f.stat().st_size != a["bytes"]: return False
    except OSError: return False
    if _hechos().get(a["archivo"]) == a["sha256"]: return True
    if huella(f) != a["sha256"]: return False
    _apuntar(a["archivo"], a["sha256"]); return True


def puesto(cid): return cid in COMPONENTES and all(_bien(a) for a in COMPONENTES[cid]["archivos"])
def ruta(cid, n=0): return MODELOS / COMPONENTES[cid]["archivos"][n]["archivo"]
def pesa(cid): return sum(a["bytes"] for a in COMPONENTES[cid]["archivos"])


def falta(cid): return faltan([cid])


def faltan(L):
    """La respuesta cuando algo necesita componentes que no están. La interfaz ofrece bajarlos y el conector lo explica"""
    n = " y ".join(f"«{COMPONENTES[c]['nombre']}»" for c in L); mb = sum(map(pesa, L)) / 1e6
    return JSONResponse(dict(error=f"Falta el componente {n}, que ocupa {mb:.0f} MB." if len(L) == 1 else f"Faltan los componentes {n}, que ocupan {mb:.0f} MB.",
                             componente=L[0], componentes=L, codigo="FALTA_COMPONENTE"), status_code=409)


def _llevo(cid):
    n = 0
    for a in COMPONENTES[cid]["archivos"]:
        for f in (MODELOS / a["archivo"], MODELOS / (a["archivo"] + ".parte")):
            try: n += min(a["bytes"], f.stat().st_size); break
            except OSError: pass
    return n


# ------------------------------------------------------------ bajar
def _trozo(a, B):
    """Baja lo que falta de un archivo. Devuelve cuando está entero en .parte"""
    parte = MODELOS / (a["archivo"] + ".parte")
    ya = parte.stat().st_size if parte.exists() else 0
    if ya > a["bytes"]: parte.unlink(); ya = 0
    if ya == a["bytes"]: return
    q = urllib.request.Request(a.get("url") or SITIO + a["archivo"], headers={"User-Agent": "Lua", **({"Range": f"bytes={ya}-"} if ya else {})})
    with urllib.request.urlopen(q, timeout=30) as r:
        if ya and r.status != 206: ya = 0                                           # el sitio no sabe seguir: desde el principio
        base = B["bajado"] = B["antes"] + ya
        with open(parte, "ab" if ya else "wb") as f:
            t, n = time.time(), 0
            while (b := r.read(1 << 18)):
                if B["parar"]: raise Parado
                if FRENO: time.sleep(len(b) / FRENO)
                f.write(b); n += len(b); B["bajado"] = base + n; B["intento"] = 0
                if time.time() - t > 1: B["velocidad"] = n / (time.time() - B["desde"]) if n else 0; t = time.time()
    if parte.stat().st_size < a["bytes"]: raise ConnectionError("se ha cortado")


def _bajar(cid, B):
    c = COMPONENTES[cid]; rotos = 0
    try:
        MODELOS.mkdir(parents=True, exist_ok=True)
        falta_ = pesa(cid) - _llevo(cid); libre = shutil.disk_usage(MODELOS).free
        if libre < falta_ + MARGEN: raise OSError(28, f"No cabe. Hacen falta {(falta_ + MARGEN) / 1e6:.0f} MB libres en el disco y hay {libre / 1e6:.0f}")
        for a in c["archivos"]:
            if _bien(a): B["antes"] += a["bytes"]; continue
            parte = MODELOS / (a["archivo"] + ".parte")
            while True:
                try:
                    B.update(texto="Bajando", desde=time.time()); _trozo(a, B)
                    B["texto"] = "Comprobando"
                    if huella(parte, lambda: not B["parar"]) == a["sha256"]: break
                    parte.unlink(); rotos += 1
                    if rotos > 1: raise ValueError("Lo que ha llegado no es el archivo bueno. Vuelve a probar más tarde")
                except urllib.error.HTTPError as e:
                    if e.code == 416: parte.unlink(missing_ok=True); continue        # lo que había no casa con el archivo del sitio
                    if e.code in (403, 404, 410): raise ValueError(f"El archivo no está en su sitio ({e.code}). Busca una versión nueva de Lua")
                    _esperar(B, e)
                except (urllib.error.URLError, ConnectionError, TimeoutError) as e:
                    _esperar(B, e)
            cambiar(parte, MODELOS / a["archivo"]); _apuntar(a["archivo"], a["sha256"]); B["antes"] += a["bytes"]
        B.update(estado="puesto", bajado=pesa(cid), texto=""); _m.log("componente", cid, "bajado")
    except Parado: B.update(estado="parado", texto="")
    except Exception as e:
        B.update(estado="error", error=(e.strerror if isinstance(e, OSError) and e.strerror else str(e)) or e.__class__.__name__); _m.log("componente", cid, "falló", repr(e)[:300])


def _esperar(B, e):
    """La red no va. Se espera y se vuelve a probar, cada vez más despacio. Pasados unos minutos se para sin perder lo bajado"""
    if B["intento"] >= len(ESPERAS): raise OSError(0, "No hay conexión. Lo bajado se queda y sigue cuando pulses Seguir")
    s = ESPERAS[B["intento"]]; B["intento"] += 1; B.update(texto="Sin conexión. Sigo solo en cuanto vuelva", velocidad=0)
    for _ in range(int(s * 10)):
        if B["parar"]: raise Parado
        time.sleep(0.1)


# ------------------------------------------------------------ rutas
def _ver(cid):
    c, B = COMPONENTES[cid], _bajando.get(cid)
    v = dict(id=cid, nombre=c["nombre"], para=c["para"], licencia=c["licencia"], funcion=c["funcion"], bytes=pesa(cid))
    if B and B["estado"] == "bajando": return dict(v, estado="bajando", bajado=B["bajado"], texto=B["texto"], velocidad=B["velocidad"])
    if puesto(cid): return dict(v, estado="puesto", bajado=pesa(cid))
    if B and B["estado"] == "error": return dict(v, estado="error", bajado=_llevo(cid), error=B["error"])
    n = _llevo(cid); return dict(v, estado="parado" if n else "falta", bajado=n)


@rutas.get("/api/componentes")
def ver():
    import srv_preferencias as P
    MODELOS.mkdir(parents=True, exist_ok=True)
    L = tarjetas.lista(); e = P.leer()["tarjeta"]; o = tarjetas.orden(e, 0)
    return dict(componentes=[_ver(c) for c in COMPONENTES], libre=shutil.disk_usage(MODELOS).free, tarjeta=e,
                tarjetas=[dict(nombre=t["nombre"], integrada=t["integrada"]) for t in L], usa=o[0]["nombre"] if o else None)


@rutas.post("/api/componentes/{cid}/bajar")
def bajar(cid: str):
    if cid not in COMPONENTES: return JSONResponse({"error": "No hay ese componente"}, status_code=404)
    with _cv: hay = (_bajando.get(cid) or {}).get("estado") == "bajando"
    if not hay and not puesto(cid):
        B = dict(estado="bajando", bajado=_llevo(cid), antes=0, velocidad=0, texto="Empezando", error=None, parar=False, intento=0, desde=time.time())
        with _cv: _bajando[cid] = B
        threading.Thread(target=_bajar, args=(cid, B), daemon=True, name=f"bajar-{cid}").start()
    return _ver(cid)


@rutas.post("/api/componentes/{cid}/parar")
def parar(cid: str):
    if cid not in COMPONENTES: return JSONResponse({"error": "No hay ese componente"}, status_code=404)
    B = _bajando.get(cid)
    if B and B["estado"] == "bajando":
        B["parar"] = True
        for _ in range(100):
            if B["estado"] != "bajando": break
            time.sleep(0.05)
    return _ver(cid)


@rutas.delete("/api/componentes/{cid}")
def borrar(cid: str):
    if cid not in COMPONENTES: return JSONResponse({"error": "No hay ese componente"}, status_code=404)
    parar(cid)
    for a in COMPONENTES[cid]["archivos"]:
        for f in (MODELOS / a["archivo"], MODELOS / (a["archivo"] + ".parte")):
            try: f.unlink(missing_ok=True)
            except OSError: return JSONResponse({"error": "Lo está usando un trabajo. Espera a que acabe y bórralo después"}, status_code=409)
    _bajando.pop(cid, None); _m.log("componente", cid, "borrado")
    return _ver(cid)
