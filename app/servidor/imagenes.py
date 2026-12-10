# Lua · imágenes. Buscar en la web, elegir, revisar y guardar en
# Biblioteca\Imágenes. La búsqueda y la revisión son las (imagenes_trabajo.py en video-env). La revisión
# cuesta dinero (Claude mira las imágenes), así que la interfaz enseña el gasto antes y el usuario la pide a mano. Lo que
# no pasa se enseña con su motivo, no desaparece. De cada imagen guardada se apunta de dónde salió (para las
# licencias, que lleva el usuario) en la caché, nunca junto a la imagen.
# En la maqueta de pruebas no hay red: LUA_IMAGENES_FALSAS apunta a una carpeta de imágenes que hacen de
# resultados, y la revisión falsa deja fuera la última con un motivo.
import os, sys, json, time, shutil, threading, subprocess
from pathlib import Path
from fastapi import APIRouter
from fastapi.responses import FileResponse, JSONResponse, Response

import funciones
rutas = APIRouter()
_m = None
from rutas import VIDEO_ENV as _VE
VIDEO_ENV = str(_VE)   # Sin ruta escrita
EXT = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif", ".avif"}
_trabajos: dict = {}


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


def D(): return _m.CACHE / "imagenes"
def IMAGENES(): return _m.BIBLIOTECA / "Imágenes"


def _origenes():
    f = D() / "origenes.json"
    try: return json.load(open(f, encoding="utf-8"))
    except Exception: return {}


def _guardar_origenes(o):
    D().mkdir(parents=True, exist_ok=True)
    json.dump(o, open(D() / "origenes.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)


def coste(n):
    """Dólares de una revisión de n imágenes con Sonnet 5.5 (2 y 10 $ por millón). Cada imagen va a 512 px, unos 350
    tokens de entrada, y su veredicto ronda los 120 de salida. El sistema y el esquema, unos 700. Se redondea hacia
    arriba: mejor avisar de más"""
    return round((700 + 350 * n) * 2e-6 + (60 + 120 * n) * 10e-6, 3) if n else 0.0


@rutas.get("/api/imagenes")
def listar():
    I = IMAGENES(); I.mkdir(parents=True, exist_ok=True); O = _origenes(); out = []
    for p in sorted(I.rglob("*"), key=lambda x: -x.stat().st_mtime if x.exists() else 0):
        if p.suffix.lower() not in EXT or not p.is_file() or p.name.startswith("."): continue
        o = O.get(str(p), {})
        out.append(dict(ruta=str(p), nombre=p.stem.replace("_", " "), carpeta=p.parent.name if p.parent != I else "",
                        consulta=o.get("consulta"), pagina=o.get("pagina"), nota=o.get("nota"), ancho=o.get("ancho"), alto=o.get("alto")))
    return dict(imagenes=out, carpeta=str(I))


def _permitida(ruta: str):
    p = Path(ruta).resolve()
    for base in (IMAGENES(), D(), Path(os.environ.get("LUA_IMAGENES_FALSAS") or "/nada")):
        try:
            if base.exists() and (p == base.resolve() or base.resolve() in p.parents): return p
        except Exception: pass
    # una imagen importada en un proyecto puede estar en cualquier carpeta: vale si es un recurso conocido
    if any(str(p) == str(Path(r.get("ruta", "")).resolve()) for r in _m.RECURSOS.values()): return p
    return None


@rutas.get("/media/imagen")
def media_imagen(ruta: str, min: int = 0):
    p = _permitida(ruta)
    if not p or not p.is_file(): return Response(status_code=404)
    if min:
        m = D() / "miniaturas" / (_m.huella(str(p)) + ".jpg")
        if not m.exists():
            m.parent.mkdir(parents=True, exist_ok=True)
            try: _m.ffmpeg(["-i", f"file:{p}", "-frames:v", "1", "-vf", "scale='min(320,iw)':-2", "-q:v", "4", f"file:{m}"], "miniatura de imagen")
            except Exception: return FileResponse(p)
        return FileResponse(m)
    return FileResponse(p)


def _correr(args, timeout=120):
    r = subprocess.run([VIDEO_ENV, "-X", "utf8", str(Path(__file__).parent / "imagenes_trabajo.py")] + args, capture_output=True, text=True,
                       encoding="utf-8", timeout=timeout, env=dict(os.environ, PYTHONIOENCODING="utf-8"))
    return [json.loads(x) for x in r.stdout.splitlines() if x.startswith("{")], r.stderr


def _falsos(q):
    F = Path(os.environ["LUA_IMAGENES_FALSAS"])
    out = []
    for i, p in enumerate(sorted(x for x in F.iterdir() if x.suffix.lower() in EXT)):
        out.append(dict(cid=f"f{i}", titulo=f"{q} {i + 1}", url=f"https://ejemplo.org/{p.name}", pagina="https://ejemplo.org/", ancho=1600, alto=1067,
                        dominio="ejemplo.org", miniatura=str(p), clase="foto", local=str(p)))
    return out


@rutas.post("/api/imagenes/buscar")
def buscar(cuerpo: dict):
    q = (cuerpo.get("texto") or "").strip()
    if not q: return dict(candidatos=[], coste_por=coste(1))
    if os.environ.get("LUA_IMAGENES_FALSAS"): time.sleep(0.3); return dict(candidatos=_falsos(q), avisos=[], consulta=q)
    if not funciones.hay("buscar_imagenes"): return JSONResponse({"error": funciones.falta("buscar_imagenes")}, status_code=501)
    try: lin, err = _correr(["buscar", q, str(D()), "--formato", cuerpo.get("formato") or "vertical"])
    except subprocess.TimeoutExpired: return JSONResponse({"error": "La búsqueda tarda demasiado. Prueba otra vez"}, status_code=504)
    for d in lin:
        if d["tipo"] == "resultados": return dict(candidatos=d["candidatos"], avisos=d.get("avisos") or [], consulta=q)
        if d["tipo"] == "error": return JSONResponse({"error": d["error"]}, status_code=400)
    _m.log("imágenes, buscar sin respuesta", err[-400:])
    return JSONResponse({"error": "La búsqueda no respondió"}, status_code=500)


@rutas.get("/api/imagenes/coste")
def api_coste(n: int):
    return dict(usd=coste(n))


@rutas.post("/api/imagenes/revisar")
def revisar(cuerpo: dict):
    if not funciones.hay("buscar_imagenes"): return JSONResponse({"error": funciones.falta("buscar_imagenes")}, status_code=501)
    ims = cuerpo.get("imagenes") or []
    if not ims: return JSONResponse({"error": "Elige alguna imagen"}, status_code=400)
    if len(ims) > 12: return JSONResponse({"error": "Doce como mucho en cada revisión"}, status_code=400)
    tid = f"i{int(time.time() * 1000)}"
    T = dict(id=tid, consulta=cuerpo.get("consulta") or "", n=len(ims), estado="revisando", texto="Empezando", buenas=[], fuera=[],
             usd_previsto=coste(len(ims)), usd=None, error=None, t=time.time())
    _trabajos[tid] = T
    threading.Thread(target=_revisar, args=(T, ims, cuerpo.get("contexto") or ""), daemon=True).start()
    _m.log("imágenes, revisar", len(ims), T["consulta"])
    return T


def _gasto():
    f = D() / "plan" / "gasto.json"
    try: return json.load(open(f, encoding="utf-8"))
    except Exception: return []


def _revisar(T, ims, contexto):
    try:
        if os.environ.get("LUA_IMAGENES_FALSAS"):
            for k in range(len(ims)): T["texto"] = f"Bajando {k + 1} de {len(ims)}"; time.sleep(0.15)
            T["texto"] = f"Claude revisa {len(ims)}"; time.sleep(0.5)
            carpeta = IMAGENES() / (T["consulta"].replace(" ", "_") or "imagenes"); carpeta.mkdir(parents=True, exist_ok=True)
            buenas, fuera = [], []
            for k, im in enumerate(ims):
                if k == len(ims) - 1 and len(ims) > 1: fuera.append(dict(im, motivos=["marca de agua"], nota="Lleva un sello en la esquina")); continue
                dst = carpeta / f"{T['consulta'].replace(' ', '_')}_{k + 1}{Path(im['local']).suffix}"
                shutil.copy(im["local"], dst)
                buenas.append(dict(ruta=str(dst), url=im["url"], pagina=im.get("pagina"), titulo=im.get("titulo"), consulta=T["consulta"],
                                   ancho=im.get("ancho"), alto=im.get("alto"), calidad=4, nota="Clara y bien encuadrada"))
            fin = dict(buenas=buenas, fuera=fuera); usd = coste(len(ims))
        else:
            ped = D() / "pedidos"; ped.mkdir(parents=True, exist_ok=True); f = ped / f"{T['id']}.json"
            json.dump(dict(consulta=T["consulta"], contexto=contexto, imagenes=ims), open(f, "w", encoding="utf-8"), ensure_ascii=False)
            antes = len(_gasto())
            p = subprocess.Popen([VIDEO_ENV, "-X", "utf8", str(Path(__file__).parent / "imagenes_trabajo.py"), "revisar", str(f), str(IMAGENES()), str(D())],
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", env=dict(os.environ, PYTHONIOENCODING="utf-8"))
            fin = None; err = None
            import srv_tuberia; errores = srv_tuberia.Errores(p.stderr)
            for linea in p.stdout:
                try: d = json.loads(linea)
                except Exception: continue
                if d["tipo"] == "paso": T["texto"] = d["texto"]
                elif d["tipo"] == "hecho": fin = d
                elif d["tipo"] == "error": err = d["error"]
            p.wait()
            if not fin: T.update(estado="error", error=err or errores.texto()[-300:], texto="No se pudo revisar"); return
            G = _gasto(); usd = round(sum(g.get("usd") or 0 for g in G[antes:]), 4)
        O = _origenes()
        for b in fin["buenas"]:
            O[b["ruta"]] = dict(url=b.get("url"), pagina=b.get("pagina"), consulta=b.get("consulta"), nota=b.get("nota"), calidad=b.get("calidad"),
                                ancho=b.get("ancho"), alto=b.get("alto"), guardada=time.strftime("%Y-%m-%d %H:%M"))
        _guardar_origenes(O)
        n = len(fin["buenas"])
        T.update(estado="hecho", buenas=fin["buenas"], fuera=fin["fuera"], usd=usd,
                 texto=f"{n} {'guardada' if n == 1 else 'guardadas'}" + (f", {len(fin['fuera'])} fuera" if fin["fuera"] else ""))
    except Exception as e:
        T.update(estado="error", error=str(e)[-300:], texto="No se pudo revisar")


@rutas.get("/api/imagenes/trabajos")
def trabajos():
    for k in [k for k, t in _trabajos.items() if t["estado"] != "revisando" and time.time() - t["t"] > 900]: _trabajos.pop(k, None)
    return dict(trabajos=sorted(_trabajos.values(), key=lambda t: -t["t"]))
