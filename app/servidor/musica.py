# Lua · música de la biblioteca y YouTube (3.10 y 3.12).
#   YouTube. Buscar en YouTube, mirar un enlace y bajarlo siempre a Biblioteca\Música en FLAC, con su progreso y Parar.
#        Corre youtube_trabajo.py con el Python del sistema (el que lleva yt-dlp) y las opciones de la app YouTube.
#   Biblioteca. Lista la música con su análisis (tempo, compases, final real, tonalidad) y lo que falta se analiza
#        en segundo plano, de una en una (musica_analisis.py en music-env). Un vigilante mira la carpeta cada 15 s, así
#        que soltar un archivo en Música basta. Los análisis y las fichas van a la caché, nunca a la biblioteca.
#   Buscar por descripción con CLAP, escuchar, y mandar a la papelera de Windows.
# En la maqueta de pruebas no hay yt-dlp ni GPU: LUA_YOUTUBE_FALSO apunta a un audio que hace de descarga y
# LUA_ANALISIS_FALSO a un análisis que vale para cualquier pieza.
import functools, os, sys, json, time, shutil, hashlib, threading, subprocess
from pathlib import Path
from fastapi import APIRouter
from fastapi.responses import FileResponse, JSONResponse, Response

import funciones
rutas = APIRouter()
_m = None
from rutas import MUSIC_ENV as _ME
MUSICENV = str(_ME)   # Sin ruta escrita
EXT_AUDIO = {".mp3", ".m4a", ".wav", ".flac", ".ogg", ".opus", ".aac", ".aif", ".aiff", ".wma"}
_trabajos: dict = {}            # YouTube: id -> estado
_procesos: dict = {}
_pendientes: dict = {}          # análisis: huella -> ruta
_estado_an = dict(en_marcha=None, hechas=0, errores=0)
_cerrojo = threading.Lock()
_despierta = threading.Event()


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)
    threading.Thread(target=_vigilante, daemon=True).start()
    threading.Thread(target=_analista, daemon=True).start()


def D(): return _m.CACHE / "musica"
def MUSICA(): return _m.BIBLIOTECA / "Música"
def VIDEOS(): return _m.BIBLIOTECA / "Vídeos"   # YouTube en vídeo: recursos para Medios


def huella(p: Path):
    st = p.stat()
    return hashlib.sha1(f"{p.resolve()}|{st.st_size}|{st.st_mtime_ns}".encode("utf-8")).hexdigest()[:16]


def _origenes():
    f = D() / "origen.json"
    try: return json.load(open(f, encoding="utf-8"))
    except Exception: return {}


def _guardar_origenes(o):
    D().mkdir(parents=True, exist_ok=True); f = D() / "origen.json"
    json.dump(o, open(str(f) + ".tmp", "w", encoding="utf-8"), ensure_ascii=False, indent=0); os.replace(str(f) + ".tmp", f)


def dentro_de_biblioteca(ruta: str):
    try:
        p = Path(ruta).resolve(); b = _m.BIBLIOTECA.resolve()
        return p if p.is_file() and b in p.parents else None
    except Exception: return None


# ------------------------------------------------------------------ análisis en segundo plano
_memoria: dict = {}


def _analisis(h):
    """El análisis de una huella. Se guarda en memoria al leerlo: la pestaña pregunta cada pocos segundos."""
    if h in _memoria: return _memoria[h]
    f = D() / f"{h}.json"
    if not f.exists(): return None
    try: A = json.load(open(f, encoding="utf-8"))
    except Exception: return None
    _memoria[h] = A
    return A


def _vigilante():
    while True:
        try: listar(encolar=True)
        except Exception as e: _m.log("vigilante de música", e)
        time.sleep(15)


def _analista():
    """De una en una tanda, con el modelo cargado una vez por tanda. Espera si la GPU está transcribiendo."""
    while True:
        _despierta.wait(20); _despierta.clear()
        try:
            import transcripcion as T
            while T._cola: time.sleep(2)
        except Exception: pass
        with _cerrojo:
            tanda = list(_pendientes.items())[:12]
        if not tanda: continue
        D().mkdir(parents=True, exist_ok=True)
        falso = os.environ.get("LUA_ANALISIS_FALSO")
        if falso:
            base = json.load(open(falso, encoding="utf-8"))
            for h, ruta in tanda:
                _estado_an["en_marcha"] = ruta
                r = dict(base, ruta=ruta, falso=True)
                try:
                    d = float(json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_format", "-of", "json", ruta], capture_output=True, text=True).stdout)["format"]["duration"])
                    k = d / base["duracion"]
                    r.update(duracion=round(d, 3), final=round(min(d, base["final"] * k), 3),
                             beats=[round(t * k, 3) for t in base.get("beats", [])], downbeats=[round(t * k, 3) for t in base.get("downbeats", [])])
                except Exception: pass
                json.dump(r, open(D() / f"{h}.json", "w", encoding="utf-8"), ensure_ascii=False)
                with _cerrojo: _pendientes.pop(h, None)
                _estado_an["hechas"] += 1
            _estado_an["en_marcha"] = None
            continue
        if not Path(MUSICENV).exists():
            _m.log("sin music-env, no se analiza la música"); time.sleep(60); continue
        args = [MUSICENV, "-X", "utf8", str(Path(__file__).parent / "musica_analisis.py"), str(D())] + [f"{r}|{h}" for h, r in tanda]
        try:
            p = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8",
                                 env=dict(os.environ, PYTHONIOENCODING="utf-8"))
            for linea in p.stdout:
                try: d = json.loads(linea)
                except Exception: continue
                if d.get("tipo") == "empieza": _estado_an["en_marcha"] = d.get("ruta")
                elif d.get("tipo") in ("hecho", "error"):
                    with _cerrojo: _pendientes.pop(d.get("huella"), None)
                    _estado_an["hechas" if d["tipo"] == "hecho" else "errores"] += 1
                    if d["tipo"] == "error": _m.log("análisis de música", d.get("error", "")[-300:])
            p.wait()
        finally:
            _estado_an["en_marcha"] = None
            with _cerrojo:
                for h, _ in tanda:
                    if not (D() / f"{h}.json").exists(): _pendientes.pop(h, None)   # sin salida: no se reintenta en bucle


def resumen(p: Path, A, origen):
    """Lo que la pestaña Música enseña de una pieza."""
    r = dict(nombre=p.stem, ruta=str(p), bytes=p.stat().st_size, carpeta=str(p.parent.relative_to(MUSICA())) if p.parent != MUSICA() else "")
    if origen:
        r["origen"] = {k: origen.get(k) for k in ("url", "titulo", "autor")}
        pid = origen.get("portada")
        if pid and any((D() / "portadas" / f"{pid}.{e}").exists() for e in ("webp", "jpg", "png")): r["origen"]["portada"] = pid
    if A is None and not funciones.hay("analizar_musica"): r["analisis"] = "no"; r["duracion"] = _dura(str(p), p.stat().st_mtime)
    elif A is None: r["analisis"] = "pendiente"
    elif A.get("error"): r["analisis"] = "error"; r["error"] = A["error"][-200:]
    else:
        r["analisis"] = "hecho"
        r.update({k: A.get(k) for k in ("duracion", "tempo", "metro", "tonalidad", "final", "final_claro", "energia_db")})
    return r


@functools.lru_cache(maxsize=4000)
def _dura(ruta, _mtime):
    """Cuánto dura una pieza cuando no hay con qué analizarla"""
    try: return round(float(_m.ffprobe(ruta)["format"]["duration"]), 2)
    except Exception: return None


def listar(encolar=True):
    encolar = encolar and funciones.hay("analizar_musica")
    base = MUSICA(); orig = _origenes(); out = []
    for p in sorted(base.rglob("*"), key=lambda x: str(x).lower()):
        if p.suffix.lower() not in EXT_AUDIO or not p.is_file() or ".part" in p.name: continue
        h = huella(p); A = _analisis(h)
        if A is None and encolar:
            with _cerrojo:
                if h not in _pendientes: _pendientes[h] = str(p); _despierta.set()
        out.append(resumen(p, A, orig.get(str(p))) | dict(huella=h))
    return out


@rutas.get("/api/musica")
def api_musica():
    return dict(carpeta=str(MUSICA()), piezas=listar(), analizando=_estado_an["en_marcha"], pendientes=len(_pendientes))


@rutas.get("/api/musica/analisis")
def api_analisis(ruta: str):
    p = dentro_de_biblioteca(ruta)
    if not p: return JSONResponse({"error": "Esa pieza no está en la biblioteca"}, status_code=404)
    A = _analisis(huella(p))
    if A is None: return JSONResponse({"error": "Todavía sin analizar"}, status_code=404)
    return A


def analisis_de(ruta: str):
    """Para el servidor al importar: el análisis de una pieza de la biblioteca, si lo tiene."""
    p = dentro_de_biblioteca(ruta)
    if not p: return None
    A = _analisis(huella(p))
    if not A or A.get("error"): return None
    return dict(tempo=A.get("tempo"), metro=A.get("metro"), beats=A.get("beats") or [], downbeats=A.get("downbeats") or [],
                final=A.get("final"), final_claro=A.get("final_claro"), tonalidad=A.get("tonalidad"))


@rutas.get("/api/musica/salto")
def salto(ruta: str):
    """Dónde repetir un tramo de la pieza para alargarla sin que se note: al llegar a `b` sigue en `a`, los dos en
    primer tiempo de compás y con armonía, energía y pulso parecidos (remontaje.mejor_salto). Se calcula una
    vez y se guarda junto al análisis"""
    p = dentro_de_biblioteca(ruta)
    if not p: return JSONResponse({"error": "Solo se alarga la música de la biblioteca"}, status_code=404)
    h = huella(p); f = D() / f"{h}_salto.json"
    if f.exists(): return json.load(open(f, encoding="utf-8"))
    A = _analisis(h)
    if not A or A.get("error"): return JSONResponse({"error": "La pieza todavía no está analizada"}, status_code=409)
    falso = os.environ.get("LUA_ANALISIS_FALSO")
    if falso:
        db = A.get("downbeats") or []
        r = dict(salto=dict(a=db[4], b=db[12], puntos=1.0) if len(db) > 14 else None)
    else:
        if not funciones.hay("analizar_musica"): return JSONResponse({"error": funciones.falta("analizar_musica")}, status_code=501)
        pr = subprocess.run([MUSICENV, "-X", "utf8", str(Path(__file__).parent / "musica_analisis.py"), "--salto", str(p), str(D() / f"{h}.json")],
                            capture_output=True, text=True, encoding="utf-8", env=dict(os.environ, PYTHONIOENCODING="utf-8"), timeout=300)
        lin = [json.loads(x) for x in pr.stdout.splitlines() if x.startswith("{")]
        if not lin: return JSONResponse({"error": "No se pudo buscar el salto", "detalle": pr.stderr[-300:]}, status_code=500)
        r = dict(salto=lin[-1]["salto"])
    json.dump(r, open(f, "w", encoding="utf-8"))
    return r


@rutas.get("/media/musica")
def escuchar(ruta: str):
    p = dentro_de_biblioteca(ruta)
    return FileResponse(p) if p else Response(status_code=404)


@rutas.get("/media/portada")
def portada(id: str):
    id = "".join(c for c in id if c.isalnum() or c in "-_")
    for ext in ("webp", "jpg", "png"):
        f = D() / "portadas" / f"{id}.{ext}"
        if f.exists(): return FileResponse(f)
    return Response(status_code=404)


@rutas.post("/api/musica/papelera")
def papelera(cuerpo: dict):
    """A la papelera de Windows, de donde el usuario la puede sacar. Nunca se borra del todo."""
    p = dentro_de_biblioteca(cuerpo.get("ruta", ""))
    if not p: return JSONResponse({"error": "Esa pieza no está en la biblioteca"}, status_code=404)
    if os.name != "nt": return JSONResponse({"error": "La papelera es la de Windows"}, status_code=400)
    ps = ("Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:LUA_A_PAPELERA, "
          "'OnlyErrorDialogs', 'SendToRecycleBin')")
    r = subprocess.run(["powershell", "-NoProfile", "-Command", ps], env=dict(os.environ, LUA_A_PAPELERA=str(p)), capture_output=True, text=True)
    if r.returncode or p.exists(): return JSONResponse({"error": "No se pudo mandar a la papelera", "detalle": r.stderr[-300:]}, status_code=500)
    _m.log("música a la papelera", p.name)
    return dict(ok=True)


# ------------------------------------------------------------------ buscar por descripción (CLAP)
@rutas.post("/api/musica/describir")
def describir(cuerpo: dict):
    """Las piezas ordenadas por parecido CLAP con una frase. El cálculo va en music-env (el entorno de la ventana no
    lleva numpy). CLAP entiende mejor el inglés, pero con frases cortas en español también ordena con sentido."""
    q = (cuerpo.get("texto") or "").strip()
    if not q: return dict(orden=[])
    if not funciones.hay("describir_musica"): return JSONResponse({"error": funciones.falta("describir_musica")}, status_code=501)
    L = [x for x in listar(encolar=False) if (D() / f"{x['huella']}_clap.npy").exists()]
    if not L: return dict(orden=[])
    r = subprocess.run([MUSICENV, "-X", "utf8", str(Path(__file__).parent / "musica_analisis.py"), "--ordenar", q, str(D())] + [x["huella"] for x in L],
                       capture_output=True, text=True, encoding="utf-8", env=dict(os.environ, PYTHONIOENCODING="utf-8"), timeout=240)
    lin = [json.loads(x) for x in r.stdout.splitlines() if x.startswith("{")]
    if not lin: return JSONResponse({"error": "CLAP no respondió", "detalle": r.stderr[-300:]}, status_code=500)
    par = lin[-1]["parecidos"]
    out = sorted(((par[x["huella"]], x["ruta"]) for x in L if x["huella"] in par), reverse=True)
    return dict(orden=[dict(ruta=ru, parecido=p) for p, ru in out])


# ------------------------------------------------------------------ YouTube
def _py312():
    return ["py", "-3.12", "-X", "utf8"] if os.name == "nt" else [sys.executable]


def _correr_youtube(args, timeout=60):
    falsa = os.environ.get("LUA_YOUTUBE_FALSO")
    if falsa:
        if args[0] == "buscar":
            return [dict(tipo="resultados", resultados=[dict(id=f"falso{i}", titulo=f"{args[1]} {i + 1}", autor="Canal de prueba", duracion=95 + 10 * i,
                                                              url=f"https://www.youtube.com/watch?v=falso{i}", miniatura=None) for i in range(5)])]
        return [dict(tipo="info", lista=False, n=1, id="falso0", titulo="Pieza de prueba", autor="Canal de prueba", duracion=40, url=args[1])]
    r = subprocess.run(_py312() + [str(Path(__file__).parent / "youtube_trabajo.py")] + args, capture_output=True, text=True,
                       encoding="utf-8", timeout=timeout, env=dict(os.environ, PYTHONIOENCODING="utf-8"))
    return [json.loads(x) for x in r.stdout.splitlines() if x.startswith("{")]


def _sin_youtube(): return None if funciones.hay("youtube") else JSONResponse({"error": funciones.falta("youtube")}, status_code=501)


@rutas.post("/api/youtube/buscar")
def youtube_buscar(cuerpo: dict):
    if (x := _sin_youtube()): return x
    q = (cuerpo.get("texto") or "").strip()
    if not q: return dict(resultados=[])
    try: lin = _correr_youtube(["buscar", q, "-n", str(int(cuerpo.get("n") or 8))])
    except subprocess.TimeoutExpired: return JSONResponse({"error": "YouTube no responde"}, status_code=504)
    for d in lin:
        if d["tipo"] == "resultados": return dict(resultados=d["resultados"])
        if d["tipo"] == "error": return JSONResponse({"error": d["error"]}, status_code=400)
    return JSONResponse({"error": "YouTube no respondió"}, status_code=500)


@rutas.post("/api/youtube/info")
def youtube_info(cuerpo: dict):
    if (x := _sin_youtube()): return x
    url = (cuerpo.get("url") or "").strip()
    try: lin = _correr_youtube(["info", url])
    except subprocess.TimeoutExpired: return JSONResponse({"error": "YouTube no responde"}, status_code=504)
    for d in lin:
        if d["tipo"] == "info": return d
        if d["tipo"] == "error": return JSONResponse({"error": d["error"]}, status_code=400)
    return JSONResponse({"error": "YouTube no respondió"}, status_code=500)


@rutas.post("/api/youtube/bajar")
def youtube_bajar(cuerpo: dict):
    if (x := _sin_youtube()): return x
    url = (cuerpo.get("url") or "").strip()
    if not url.startswith(("http://", "https://")): return JSONResponse({"error": "Pega un enlace que empiece por https://"}, status_code=400)
    for t in _trabajos.values():
        if t["url"] == url and t.get("video") == bool(cuerpo.get("video")) and t["estado"] in ("cola", "bajando"): return t
    tid = f"b{int(time.time() * 1000)}"
    T = dict(id=tid, url=url, titulo=cuerpo.get("titulo") or url, estado="cola", pct=0, texto="En cola", archivos=[], error=None,
             desde=cuerpo.get("desde"), hasta=cuerpo.get("hasta"), lista=bool(cuerpo.get("lista")), video=bool(cuerpo.get("video")), t=time.time())
    _trabajos[tid] = T
    threading.Thread(target=_bajar, args=(T,), daemon=True).start()
    _m.log("bajar de YouTube", url)
    return T


def _a_la_biblioteca(archivo: str, provisional: Path, raiz: Path | None = None):
    """Lleva un FLAC terminado de la carpeta provisional a Música, con la subcarpeta de su lista si la tiene. Así la
    biblioteca nunca ve archivos a medias (el .temp.flac y la portada de EmbedThumbnail). Si ya hay uno con ese
    nombre, se añade (2), (3)..."""
    a = Path(archivo); rel = a.relative_to(provisional) if provisional in a.parents else Path(a.name)
    dst = (raiz or MUSICA()) / rel; dst.parent.mkdir(parents=True, exist_ok=True); k = 2
    while dst.exists(): dst = dst.with_name(f"{a.stem} ({k}){a.suffix}"); k += 1
    try: os.replace(a, dst)
    except OSError: shutil.move(str(a), str(dst))
    return str(dst)


def _bajar(T):
    meta = D() / "portadas"; meta.mkdir(parents=True, exist_ok=True)
    provisional = D() / "bajando" / T["id"]; provisional.mkdir(parents=True, exist_ok=True)
    falsa = os.environ.get("LUA_YOUTUBE_FALSO")
    T["estado"] = "bajando"; T["texto"] = "Empezando"
    try:
        if T.get("video"): falsa = os.environ.get("LUA_YOUTUBE_FALSO_VIDEO")
        if falsa:
            for k in range(1, 6): T["pct"] = k * 20; T["texto"] = f"Descargando {k * 20} %"; time.sleep(0.4)
            nombre = (T["titulo"] if T["titulo"] != T["url"] else "Pieza de prueba").replace(":", "：").replace("/", "-")
            dst = provisional / f"{nombre}{Path(falsa).suffix}"; shutil.copy(falsa, dst)
            lin = [dict(tipo="hecho", archivos=[str(dst)], piezas=[dict(id="falso0", titulo=nombre, autor="Canal de prueba", url=T["url"])])]
        else:
            args = _py312() + [str(Path(__file__).parent / "youtube_trabajo.py"), "bajar", T["url"], "--carpeta", str(provisional), "--meta", str(meta)]
            if T.get("desde"): args += ["--desde", str(T["desde"])]
            if T.get("hasta"): args += ["--hasta", str(T["hasta"])]
            if T.get("lista"): args += ["--lista"]
            if T.get("video"): args += ["--video"]
            p = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8",
                                 env=dict(os.environ, PYTHONIOENCODING="utf-8"))
            _procesos[T["id"]] = p; lin = []
            import srv_tuberia; errores = srv_tuberia.Errores(p.stderr)
            for linea in p.stdout:
                try: d = json.loads(linea)
                except Exception: continue
                lin.append(d)
                if d["tipo"] == "progreso":
                    if d.get("titulo"): T["titulo"] = d["titulo"]
                    if d.get("pct") is not None: T["pct"] = d["pct"]
                    partes = [d.get("texto") or "Descargando"]
                    if d.get("indice") and d.get("de"): partes.insert(0, f"{d['indice']} de {d['de']}")
                    if d.get("pct") is not None and not d.get("texto"): partes.append(f"{d['pct']:.0f} %")
                    T["texto"] = " · ".join(partes)
                elif d["tipo"] == "paso": T["texto"] = d.get("texto") or T["texto"]
            p.wait(); err = errores.texto()
            if T["estado"] == "parado": T["texto"] = "Parado"; return
            if p.returncode and not any(d["tipo"] == "hecho" for d in lin):
                e = next((d.get("error") for d in lin if d["tipo"] == "error"), None) or err[-300:]
                T.update(estado="error", error=e, texto="No se pudo bajar"); return
        fin = next(d for d in lin if d["tipo"] == "hecho")
        orig = _origenes(); finales = []
        for i, a0 in enumerate(fin["archivos"]):
            pz = fin["piezas"][i] if i < len(fin["piezas"]) else (fin["piezas"][-1] if fin["piezas"] else {})
            # la portada, si se quedó junto al audio, pasa a la caché con el id del vídeo
            for e in ("webp", "jpg", "png"):
                f = Path(a0).with_suffix("." + e)
                if f.exists() and pz.get("id") and not (meta / f"{pz['id']}.{e}").exists(): os.replace(f, meta / f"{pz['id']}.{e}")
            a = _a_la_biblioteca(a0, provisional, VIDEOS() if T.get("video") else None); finales.append(a)
            orig[a] = dict(url=pz.get("url") or T["url"], titulo=pz.get("titulo"), autor=pz.get("autor"), id=pz.get("id"),
                           portada=pz.get("id"), bajado=time.strftime("%Y-%m-%d %H:%M"))
        _guardar_origenes(orig)
        if T.get("video"): T.update(estado="hecho", pct=100, archivos=finales, texto="En Biblioteca\\Vídeos")
        else:
            T.update(estado="hecho", pct=100, archivos=finales, texto="En la biblioteca. Analizando")
            listar(encolar=True)
    except Exception as e:
        T.update(estado="error", error=str(e)[-300:], texto="No se pudo bajar")
    finally:
        _procesos.pop(T["id"], None)
        shutil.rmtree(provisional, ignore_errors=True)    # lo que quede (partes de una descarga parada), en la caché


@rutas.get("/api/youtube/trabajos")
def youtube_trabajos():
    # lo terminado hace más de 10 min deja de salir
    viejos = [k for k, t in _trabajos.items() if t["estado"] in ("hecho", "error", "parado") and time.time() - t["t"] > 600]
    for k in viejos: _trabajos.pop(k, None)
    for t in _trabajos.values():
        if t["estado"] == "hecho" and t["archivos"] and not t.get("video"):
            listas = [_analisis(huella(Path(a))) if Path(a).exists() else None for a in t["archivos"]]
            if all(listas): t["texto"] = "En la biblioteca"
    return dict(trabajos=sorted(_trabajos.values(), key=lambda t: -t["t"]))


@rutas.post("/api/youtube/parar/{tid}")
def youtube_parar(tid: str):
    T = _trabajos.get(tid)
    if not T: return JSONResponse({"error": "No hay esa descarga"}, status_code=404)
    p = _procesos.get(tid)
    T["estado"] = "parado"; T["texto"] = "Parado"
    if p and p.poll() is None:
        if os.name == "nt": subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
        else: p.kill()
    return T
