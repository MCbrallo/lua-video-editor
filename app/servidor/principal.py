# Lua · servidor local.
# Sirve la interfaz y la API en 127.0.0.1 con un token por sesión, como la mejora de voz. Prepara cada vídeo al importarlo
# (maestro solo si hace falta, proxy con NVENC y audio alineado) y guarda lo que el motor exporta.
import asyncio
import concurrent.futures
import os, re, sys, json, time, stat, shutil, secrets, hashlib, subprocess, threading
from pathlib import Path
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

# RAIZ, DATOS y el registro viven en rutas.py, que la ventana carga antes que todo esto
from rutas import RAIZ, _datos, DATOS, log
import codificadores as _cod
CACHE = DATOS / "cache"; BANCO = DATOS / "banco"; UI = Path(os.environ.get("LUA_UI") or RAIZ / "app" / "ui" / "dist")
SALIDAS = CACHE / "salidas"
from rutas import SONIDOS, al_dia
# Los estilos de los rótulos y sus fuentes van dentro de Lua (app\estilos). Antes se leían y en otro PC el editor no abría
ESTILOS = Path(__file__).resolve().parents[1] / "estilos"; FUENTES = ESTILOS / "fonts"
PROYECTOS = Path(os.environ.get("LUA_PROYECTOS") or DATOS / "Proyectos"); BIBLIOTECA = Path(os.environ.get("LUA_BIBLIOTECA") or DATOS / "Biblioteca")   # las pruebas usan otras carpetas
CARPETAS_BIBLIOTECA = ("Música", "Sonidos", "Imágenes", "Vídeos", "Pegatinas", "Fuentes", "Looks")
EXT = dict(video=(".mp4", ".mov", ".mkv", ".webm", ".m4v", ".avi"), audio=(".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg", ".opus"))
TOKEN = os.environ.get("LUA_TOKEN") or secrets.token_urlsafe(24)
for d in (CACHE, SALIDAS, PROYECTOS, *(BIBLIOTECA / c for c in CARPETAS_BIBLIOTECA)): d.mkdir(parents=True, exist_ok=True)

app = FastAPI()
# Starlette lee los archivos en trozos de 64 KB, cada uno con un salto a otro hilo y su paso por
# el middleware: el audio de un bruto de 6 min (69 MB) llegaba a la página en 1 s, unos 70 MB/s, y abrir un proyecto de
# 15 min tardaba 6 s en poder sonar. Con trozos de 1 MB va el mismo camino con 16 veces menos saltos
FileResponse.chunk_size = 1024 * 1024
RECURSOS: dict[str, dict] = {}
AL_TERMINAR = []          # funciones que la ventana registra para cerrarse cuando acaba una prueba
_cerrojo = threading.Lock()



@app.middleware("http")
async def guardia(req: Request, call_next):
    host = req.headers.get("host", "").rsplit(":", 1)[0]
    if host not in ("127.0.0.1", "localhost"):                  # exacto: «127.0.0.1.otro.com» no es este PC
        return JSONResponse({"error": "host"}, status_code=403)
    if req.url.path.startswith(("/api", "/media")):
        if (req.headers.get("x-token") or req.query_params.get("t")) != TOKEN:
            return JSONResponse({"error": "token"}, status_code=401)
    return await call_next(req)


# ------------------------------------------------------------------ medios
def ffprobe(ruta):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", f"file:{ruta}"],
                       capture_output=True, text=True, encoding="utf-8")
    if r.returncode: raise RuntimeError("ffprobe falló. " + r.stderr[-400:])
    return json.loads(r.stdout)


def fraccion(s):
    try:
        a, b = s.split("/"); return float(a) / float(b) if float(b) else 0.0
    except Exception:
        return 0.0


from color_camara import gamma_camara


def analizar(ruta):
    d = ffprobe(ruta)
    # La carátula de un MP3 o un FLAC es un flujo de vídeo de un fotograma. No cuenta como vídeo
    v = next((s for s in d["streams"] if s["codec_type"] == "video" and not s.get("disposition", {}).get("attached_pic")), None)
    a = next((s for s in d["streams"] if s["codec_type"] == "audio"), None)
    if not v and not a: raise RuntimeError("El archivo no tiene ni vídeo ni audio")
    if not v:
        return dict(tipo="audio", ancho=0, alto=0, fps=0, vfr=False, hdr=False, codec=a["codec_name"],
                    duracion=float(d["format"].get("duration") or a.get("duration") or 0), tiene_audio=True, desfase_audio=0.0)
    rot = 0
    for sd in v.get("side_data_list", []):
        if "rotation" in sd: rot = abs(int(sd["rotation"])) % 360
    if "rotate" in v.get("tags", {}): rot = abs(int(v["tags"]["rotate"])) % 360
    w, h = cw, ch = int(v["width"]), int(v["height"])
    if rot in (90, 270): w, h = h, w
    r_fps, avg_fps = fraccion(v.get("r_frame_rate", "0/1")), fraccion(v.get("avg_frame_rate", "0/1"))
    vfr = abs(r_fps - avg_fps) > 0.01
    # Un móvil graba a 30 o 60 nominales y baja la cadencia con poca luz. Con cadencia variable se elige la nominal,
    # nunca la media (el Android de charla_01 daba 23,654 de media y se grabó a 30)
    if vfr: fps = 60.0 if (avg_fps or r_fps) > 31 else 30.0
    else:
        base = avg_fps or r_fps
        # la estándar más cercana. Con «la primera a menos de 0,5 %», 30 justos salían 29,97
        cerca = min((23.976, 24, 25, 29.97, 30, 50, 59.94, 60), key=lambda e: abs(base - e) / e) if base else 0
        fps = float(cerca) if base and abs(base - cerca) / cerca < 0.005 else round(base, 3)
    hdr = v.get("color_transfer") in ("arib-std-b67", "smpte2084")
    v0 = float(v.get("start_time") or 0); a0 = float(a.get("start_time") or 0) if a else 0.0
    return dict(tipo="video", ancho=w, alto=h, fps=fps, fps_original=round(avg_fps, 3), vfr=vfr, hdr=hdr, codec=v["codec_name"],
                bits=int(v.get("bits_per_raw_sample") or (10 if "10" in v.get("pix_fmt", "") else 8)),
                duracion=float(d["format"].get("duration") or v.get("duration") or 0), tiene_audio=bool(a),
                desfase_audio=round(a0 - v0, 4) if a else 0.0, rotacion=rot, ancho_codificado=cw, alto_codificado=ch,
                transfer=v.get("color_transfer") or "bt709", **gamma_camara(ruta))   # S-Log3 de Sony (color_camara.py)


def huella(ruta):
    p = Path(ruta); n = p.stat().st_size; h = hashlib.sha1(str(n).encode())
    with open(p, "rb") as f:
        h.update(f.read(1 << 20)); f.seek(max(0, n - (1 << 20))); h.update(f.read(1 << 20))
    return h.hexdigest()[:16]


# Avance de lo que prepara la cola (cola.py). Si el hilo tiene un aviso puesto, ffmpeg dice por dónde va
_avance = threading.local()


def ffmpeg(args, etiqueta):
    t0 = time.time()
    aviso = getattr(_avance, "fn", None)
    if aviso is None:
        r = subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error"] + args, capture_output=True, text=True,
                           encoding="utf-8", errors="replace")
        # Una vez (mejora de voz de una prueba de 1 h) ffmpeg salió con error y sin decir nada, y a la segunda fue bien.
        # Sin mensaje no es un fallo del archivo sino de arrancar el proceso: se reintenta una vez y, si vuelve, se dice
        # el código de salida para saber qué fue
        if r.returncode and not r.stderr.strip():
            log(f"  {etiqueta}: ffmpeg salió con {r.returncode:#x} sin mensaje, otra vez")
            time.sleep(0.5)
            r = subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error"] + args, capture_output=True, text=True,
                               encoding="utf-8", errors="replace")
        if r.returncode: raise RuntimeError(f"ffmpeg ({etiqueta}) falló (código {r.returncode:#x}). " + r.stderr[-800:])
    else:
        import tempfile
        with tempfile.TemporaryFile("w+", encoding="utf-8", errors="replace") as err:
            pr = subprocess.Popen(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1"] + args,
                                  stdout=subprocess.PIPE, stderr=err, text=True, encoding="utf-8", errors="replace")
            for linea in pr.stdout:
                if linea.startswith("out_time_us="):
                    try: aviso(int(linea.split("=", 1)[1]) / 1e6)
                    except ValueError: pass
            if pr.wait():
                err.seek(0); raise RuntimeError(f"ffmpeg ({etiqueta}) falló. " + err.read()[-800:])
    log(f"  {etiqueta} en {time.time() - t0:.1f} s")


# Sube cuando cambia lo que hace preparar(). Un recurso de una versión anterior se vuelve a preparar al importarlo.
# 2. El HDR ya no se pasa a SDR con ffmpeg, que iba por CPU a 1,7 veces el tiempo real. Lo convierte el
# navegador al pintar, igual en la vista previa y en la exportación. Maestro y proxy salen por la GPU.
# 3. La cadencia variable ya no pide maestro. El motor lee el original del iPhone tal cual, cada fotograma en su
# marca de tiempo (motor/fuente.ts, el más cercano), y el proxy conserva esas mismas marcas para que la vista previa
# elija los mismos fotogramas que la exportación. Solo se rehacen los recursos con cadencia variable.
VERSION_PREPARAR = 3


def cadencia(m):
    """A cadencia constante si el original lo es. Con cadencia variable cada fotograma conserva su marca de tiempo
    (el proxy tiene que caer en los mismos instantes que el original que lee la exportación)"""
    return ["-fps_mode", "passthrough"] if m.get("vfr") else ["-fps_mode", "cfr", "-r", str(m["fps"])]


def nvenc(entrada, salida, m, ancho, alto, calidad, gop, etiqueta, preset="p5"):
    """Recodifica por la GPU de principio a fin (decodificar, escalar y codificar). Conserva las marcas de tiempo del
    original (cadencia()), el giro como metadato y el color tal cual, HDR incluido (HEVC de 10 bits). Si la GPU no
    puede decodificar el original, repite por CPU."""
    hdr = m["hdr"]
    color = (["-color_primaries", "bt2020", "-color_trc", m["transfer"], "-colorspace", "bt2020nc"] if hdr else
             ["-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"])
    cod = (["-c:v", "hevc_nvenc", "-profile:v", "main10"] if hdr else ["-c:v", "h264_nvenc"])
    fin = ["-map", "0:v:0"] + cadencia(m) + cod + [
        "-preset", preset, "-tune", "hq", "-rc", "vbr", "-cq", str(calidad), "-b:v", "0", "-g", str(gop), "-bf", "0"] + color + ["-an", f"file:{salida}"]
    fmt = "p010le" if hdr else "nv12"
    def por_cpu():
        cpu = (_cod.diez_bits_codigo() + _cod.diez_bits_calidad(calidad) + ["-pix_fmt", "yuv420p10le"] if hdr else _cod.h264_cpu(calidad) + ["-pix_fmt", "yuv420p"])
        ffmpeg(["-noautorotate", "-i", f"file:{entrada}", "-vf", f"scale={ancho}:{alto}:flags=bicubic", "-map", "0:v:0"] + cadencia(m) + cpu
               + ["-g", str(gop), "-bf", "0"] + color + ["-an", f"file:{salida}"], etiqueta)
    if not _cod.hay_nvenc(): return por_cpu()   # Un PC sin NVIDIA
    try:
        ffmpeg(["-noautorotate", "-hwaccel", "cuda", "-hwaccel_output_format", "cuda", "-i", f"file:{entrada}",
                "-vf", f"scale_cuda={ancho}:{alto}:format={fmt}"] + fin, etiqueta)
    except RuntimeError as e:
        log(f"  {etiqueta} por GPU falló, repito descodificando por CPU. {str(e)[-200:]}")
        try: ffmpeg(["-noautorotate", "-i", f"file:{entrada}", "-vf", f"scale={ancho}:{alto}:flags=bicubic,format={'p010le' if hdr else 'yuv420p'}"] + fin, etiqueta)
        except RuntimeError as e2:
            log(f"  {etiqueta} tampoco así, todo por CPU. {str(e2)[-200:]}"); por_cpu()


def nvenc_dos(entrada, maestro, proxy, m, tm, tp, gop_m):
    """Maestro y proxy de una vez, con los mismos ajustes que nvenc() da a cada uno por separado"""
    hdr = m["hdr"]; fmt = "p010le" if hdr else "nv12"
    color = (["-color_primaries", "bt2020", "-color_trc", m["transfer"], "-colorspace", "bt2020nc"] if hdr else
             ["-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"])
    cod = (["-c:v", "hevc_nvenc", "-profile:v", "main10"] if hdr else ["-c:v", "h264_nvenc"])
    salida = lambda cal, gop, preset, f: cadencia(m) + cod + [
        "-preset", preset, "-tune", "hq", "-rc", "vbr", "-cq", str(cal), "-b:v", "0", "-g", str(gop), "-bf", "0"] + color + ["-an", f"file:{f}"]
    ffmpeg(["-noautorotate", "-hwaccel", "cuda", "-hwaccel_output_format", "cuda", "-i", f"file:{entrada}",
            "-filter_complex", f"[0:v:0]split=2[a][b];[a]scale_cuda={tm[0]}:{tm[1]}:format={fmt}[m];[b]scale_cuda={tp[0]}:{tp[1]}:format={fmt}[p]",
            "-map", "[m]"] + salida(17, gop_m, "p5", maestro) + ["-map", "[p]"] + salida(23 if not hdr else 24, 15, "p4", proxy), "maestro y proxy")


EXT_IMAGEN = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif", ".avif"}


def preparar_imagen(ruta):
    """Una imagen fija. No se convierte nada, el navegador la lee tal cual. Solo sus medidas (con el giro EXIF ya
    puesto por el decodificador) y una miniatura para la línea de tiempo"""
    rid = huella(ruta); d = CACHE / rid; d.mkdir(exist_ok=True)
    v = next((x for x in ffprobe(ruta)["streams"] if x["codec_type"] == "video"), None)
    if not v: raise RuntimeError("No es una imagen que pueda leer")
    w, h = int(v["width"]), int(v["height"])
    rot = next((abs(int(sd.get("rotation", 0))) for sd in v.get("side_data_list", []) if "rotation" in sd), 0)
    if rot % 180 == 90: w, h = h, w
    m = dict(tipo="imagen", ancho=w, alto=h, fps=0, vfr=False, hdr=False, codec=v["codec_name"], duracion=0, tiene_audio=False, rotacion=0)
    mini = d / "miniatura.jpg"
    if not mini.exists():
        ffmpeg(["-i", f"file:{ruta}", "-frames:v", "1", "-vf", "scale=-2:180", "-q:v", "4", f"file:{mini}"], "miniatura")
    rec = dict(id=rid, ruta=ruta, nombre=Path(ruta).name, medidas=m, maestro=None, proxy=None, audio=None, maestro_propio=False, version=VERSION_PREPARAR)
    json.dump(rec, open(d / "recurso.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    RECURSOS[rid] = rec
    return rec


def planear(ruta):
    """Lo rápido de preparar un vídeo o un audio: medirlo, su huella y qué archivos hará falta hacer. No llama a
    ffmpeg. El recurso que sale ya dice dónde estarán el proxy, el maestro y el audio."""
    ruta = str(Path(ruta).resolve())
    m = analizar(ruta); rid = huella(ruta); d = CACHE / rid; d.mkdir(exist_ok=True)
    viejo = d / "recurso.json"
    if viejo.exists():
        try: v = json.load(open(viejo, encoding="utf-8")).get("version", 1)
        except ValueError: v = VERSION_PREPARAR          # uno a medias de un cierre a la fuerza
        if v < 2:
            for n in ("maestro.mp4", "proxy.mp4", "audio.wav"): (d / n).unlink(missing_ok=True)
            log("  recurso de una versión anterior, se prepara otra vez")
        elif v < 3 and m.get("vfr"):
            for n in ("maestro.mp4", "proxy.mp4"): (d / n).unlink(missing_ok=True)
            log("  cadencia variable de una versión anterior, sin maestro y con el proxy en las marcas del original")
    base = dict(id=rid, ruta=ruta, nombre=Path(ruta).name, medidas=m, bytes=Path(ruta).stat().st_size, version=VERSION_PREPARAR)
    if m["tipo"] == "audio":
        rec = dict(base, maestro=None, proxy=None, audio=str(d / "audio.wav"), maestro_propio=False)
        # la música de la biblioteca lleva su análisis (compases y final real) para el imán y para acabar con su final
        try:
            import musica
            A = musica.analisis_de(ruta)
            if A: rec["musica"] = A
        except Exception as e: log("análisis de música al importar", e)
        return rec
    # maestro solo para un códec que el navegador no lee (ProRes, MPEG-2...). La cadencia variable ya no (versión 3)
    necesita = m["codec"] not in ("h264", "hevc", "vp9", "av1")
    return dict(base, maestro=str(d / "maestro.mp4") if necesita else ruta, proxy=str(d / "proxy.mp4"),
                audio=str(d / "audio.wav") if m["tiene_audio"] else None, maestro_propio=necesita)


def hacer_audio(rec):
    """El WAV a 48 kHz que lee el motor. El de un vídeo va alineado al vídeo y dura lo mismo: el
    desfase del audio se arregla en el audio, no hace falta tocar el vídeo."""
    m, audio, ruta = rec["medidas"], rec.get("audio"), rec["ruta"]
    if not audio or Path(audio).exists(): return
    tmp = Path(audio).with_name("audio.tmp.wav")       # a medias nunca se confunde con hecho
    if m["tipo"] == "audio":
        ffmpeg(["-i", f"file:{ruta}", "-map", "0:a:0", "-af", "aresample=48000", "-ac", "2", "-c:a", "pcm_s16le", f"file:{tmp}"], "audio")
    else:
        off = m["desfase_audio"]
        af = (f"adelay={int(round(off * 1000))}:all=1," if off > 0 else f"atrim=start={-off:.4f},asetpts=PTS-STARTPTS," if off < 0 else "")
        ffmpeg(["-i", f"file:{ruta}", "-map", "0:a:0", "-af", af + "aresample=48000,apad", "-t", f"{m['duracion']:.4f}",
                "-ac", "2", "-c:a", "pcm_s16le", f"file:{tmp}"], "audio")
    os.replace(tmp, audio)


def hacer_video(rec):
    """Maestro solo si el navegador no lee el códec y proxy de 540 con un fotograma completo cada 15."""
    m, ruta = rec["medidas"], rec["ruta"]
    if m["tipo"] != "video": return
    fps = m["fps"]; cw, ch = m["ancho_codificado"], m["alto_codificado"]
    necesita = rec["maestro_propio"]; maestro = Path(rec["maestro"]); proxy = Path(rec["proxy"])
    if cw >= ch: pw, ph = int(round(540 * cw / ch / 2)) * 2, 540
    else: pw, ph = 540, int(round(540 * ch / cw / 2)) * 2
    # Si hacen falta los dos, en una sola pasada: el original se decodifica una vez y la GPU codifica las dos salidas
    # a la vez (con un vídeo del iPhone de 3 min 20 s, 27 s en vez de 32)
    if necesita and not maestro.exists() and not proxy.exists() and _cod.hay_nvenc():
        try: nvenc_dos(ruta, maestro, proxy, m, (cw, ch), (pw, ph), int(round(fps)))
        except RuntimeError as e:
            log(f"  maestro y proxy en una pasada falló, los hago por separado. {str(e)[-200:]}")
            for q in (maestro, proxy): q.unlink(missing_ok=True)
    if necesita and not maestro.exists():
        nvenc(ruta, maestro, m, cw, ch, 17, int(round(fps)), "maestro")
    if not proxy.exists():
        nvenc(ruta, proxy, m, pw, ph, 23 if not m["hdr"] else 24, 15, "proxy", preset="p4")


def guardar_recurso(rec):
    escribir_json(CACHE / rec["id"] / "recurso.json", rec)
    RECURSOS[rec["id"]] = rec
    return rec


def preparar(ruta):
    """Todo de una vez, dentro de la llamada. Importar desde el editor lo hace detrás (cola.py)."""
    if Path(ruta).suffix.lower() in EXT_IMAGEN: return preparar_imagen(str(Path(ruta).resolve()))
    rec = planear(ruta)
    hacer_video(rec); hacer_audio(rec)
    return guardar_recurso(rec)


def miniatura(rec):
    """Un fotograma pequeño para la biblioteca y los clips. Se hace la primera vez que se pide, del proxy si ya está y
    si no del original, así un medio recién importado ya tiene su miniatura"""
    p = CACHE / rec["id"] / "miniatura.jpg"
    if p.exists() or rec["medidas"].get("tipo") != "video": return p
    fuente = rec.get("proxy") if rec.get("proxy") and Path(rec["proxy"]).exists() else rec.get("ruta")
    if fuente and Path(fuente).exists():
        t = min(1.0, rec["medidas"]["duracion"] / 2)
        try: ffmpeg(["-ss", f"{t:.2f}", "-i", f"file:{fuente}", "-frames:v", "1",
                     "-vf", "scale=-2:180", "-q:v", "4", f"file:{p}"], "miniatura")
        except RuntimeError as e: log("miniatura", e)
    return p


@app.post("/api/importar")
def api_importar(cuerpo: dict):
    """Con `detras`, el medio vuelve enseguida con sus medidas y su miniatura, y el audio y el proxy se hacen en la cola
   . Sin él, todo dentro de la llamada, como antes."""
    ruta = cuerpo.get("ruta", "")
    if not Path(ruta).is_file(): return JSONResponse({"error": f"No encuentro {ruta}"}, status_code=404)
    log("importar", ruta, "(detrás)" if cuerpo.get("detras") else "")
    try:
        if cuerpo.get("detras"):
            import srv_cola as cola
            return cola.importar(ruta)
        with _cerrojo:          # uno a uno, la GPU es una
            return preparar(ruta)
    except Exception as e: return JSONResponse({"error": str(e)}, status_code=500)


_cerrojo_estirar = threading.Lock()


def estirar(rec, vel, fuente=None, nombre="audio"):
    """El audio a otra velocidad conservando el tono (atempo de ffmpeg, encadenado fuera de 0,5 a 2). Se hace una vez
    por velocidad y se queda en la caché del medio"""
    v = round(float(vel), 2)
    f = CACHE / rec["id"] / f"{nombre}_v{v:g}.wav"
    if not f.exists():
        cadena, x = [], v
        while x > 2: cadena.append("atempo=2"); x /= 2
        while x < 0.5: cadena.append("atempo=0.5"); x /= 0.5
        cadena.append(f"atempo={x:.6f}")
        tmp = f.with_suffix(".tmp.wav")
        ffmpeg(["-i", f"file:{fuente or rec['audio']}", "-af", ",".join(cadena), "-c:a", "pcm_s16le", f"file:{tmp}"], f"audio a {v:g}x")
        os.replace(tmp, f)
    return f


@app.get("/media/{rid}/{tipo}")
def media(rid: str, tipo: str, vel: float = 1.0, vl: str = ""):
    import srv_cola as cola, srv_perdidos as medios, mantenimiento
    if "~m." in rid:                       # variante o máscara de las funciones con modelos (modelos_srv.py)
        import modelos_srv; return modelos_srv.servir(rid, tipo)
    rec = RECURSOS.get(rid)
    if not rec:
        f = CACHE / rid / "recurso.json"
        # sin nada en la caché: un medio perdido de un proyecto abierto se sustituye por uno gris (medios.py)
        if not f.exists(): return medios.sin_cache(rid, tipo)
        rec = RECURSOS[rid] = json.load(open(f, encoding="utf-8"))
    mantenimiento.usado(rid)
    if tipo in ("proxy", "maestro", "audio"):
        r = cola.al_pedir(rec, tipo)           # lo que aún se prepara se espera, o se da otro archivo mientras
        if r is not None: return r
    if tipo == "miniatura":
        p = CACHE / rid / "miniatura.jpg" if rec["medidas"].get("tipo") == "imagen" else miniatura(rec); return FileResponse(p) if p.exists() else Response(status_code=404)
    if tipo == "audio" and vl:              # la voz mejorada (mejora_voz.py), a su velocidad si la lleva
        import mejora_voz
        f = mejora_voz.audio_mejorado(rec, vl)
        if not f: return Response(status_code=404)
        if abs(vel - 1) > 1e-3 and 0.1 <= vel <= 10:
            with _cerrojo_estirar: f = estirar(rec, vel, f, f"voz_{vl}")
        return FileResponse(f)
    if tipo == "audio" and rec.get("audio") and abs(vel - 1) > 1e-3 and 0.1 <= vel <= 10:
        with _cerrojo_estirar: return FileResponse(estirar(rec, vel))
    ruta = {"maestro": rec["maestro"], "proxy": rec["proxy"], "audio": rec["audio"], "original": rec["ruta"]}.get(tipo)
    if not ruta or not Path(ruta).exists(): return Response(status_code=404)
    return FileResponse(ruta)


FUENTES_LUA = RAIZ / "app" / "fuentes"          # las que trae Lua (OFL)
EXT_FUENTE = (".ttf", ".otf", ".woff2", ".woff")


@app.post("/api/arranque/listo")
def arranque_listo():
    """4/12: la interfaz avisa cuando la lista de proyectos ya se ve. Es el arranque de verdad, de abrir Lua a poder usarlo"""
    try:
        import ventana_sitio
        ventana_sitio.marca(sys.modules[__name__], "lista de proyectos a la vista")
    except Exception: pass
    return {"ok": True}


@app.get("/api/fuente/{nombre:path}")
def fuente(nombre: str):
    """Una fuente por su ruta. «montaxe/X» son las que trae Lua, «biblioteca/X» las de Biblioteca\\Fuentes y lo
    demás, de app\\estilos\\fonts por su ruta dentro de fonts (los estilos usan fonts/estudio y fonts directamente). Un
    nombre suelto se busca en estudio."""
    for pre, raiz in (("montaxe/", FUENTES_LUA), ("biblioteca/", BIBLIOTECA / "Fuentes")):
        if nombre.startswith(pre):
            p = (raiz / nombre[len(pre):]).resolve()
            return FileResponse(p) if raiz.resolve() in p.parents and p.is_file() else Response(status_code=404)
    for p in ((FUENTES / nombre).resolve(), (FUENTES / "estudio" / nombre).resolve()):
        if FUENTES in p.parents and p.is_file(): return FileResponse(p)
    return Response(status_code=404)


@app.get("/api/mapa/datos")
def mapa_datos():
    """Los datos del mapa de documental: Natural Earth simplificado (herramientas\\hacer_mapa.py), dominio
    público. Se piden una vez, la primera vez que sale un mapa"""
    p = RAIZ / "app" / "mapas" / "natural_earth.json"
    return FileResponse(p, media_type="application/json", headers={"Cache-Control": "max-age=86400"}) if p.is_file() else Response(status_code=404)


@app.get("/api/fuentes")
def fuentes_lista():
    """Las fuentes de Lua y las de Biblioteca\\Fuentes, por su ruta para /api/fuente. Las de los estilos
    llegan con los estilos."""
    out = []
    for pre, raiz in (("montaxe/", FUENTES_LUA), ("biblioteca/", BIBLIOTECA / "Fuentes")):
        if raiz.is_dir(): out += [pre + f.name for f in sorted(raiz.iterdir()) if f.suffix.lower() in EXT_FUENTE]
    return out


# ------------------------------------------------------------------ salidas
# Sin espacio en el disco. Cualquier escritura que se quede sin sitio contesta con un aviso claro (507) en vez de
# un error 500 sin texto que la página no sabía leer. Lo guardado antes no se pierde: el proyecto se escribe aparte y se
# cambia de golpe (escribir_json) y el diario solo añade. LUA_SIMULAR_DISCO_LLENO=<bytes> lo prueba sin llenar el
# disco de verdad: a partir de esos bytes escritos, el servidor responde como si no quedara sitio
import errno
_DISCO = {"queda": int(os.environ["LUA_SIMULAR_DISCO_LLENO"]) if os.environ.get("LUA_SIMULAR_DISCO_LLENO") else None}


def gastar_disco(n):
    if _DISCO["queda"] is None: return
    _DISCO["queda"] -= n
    if _DISCO["queda"] < 0: raise OSError(errno.ENOSPC, "No queda espacio en el disco (simulado)")


@app.exception_handler(OSError)
async def sin_disco(req: Request, e: OSError):
    if getattr(e, "errno", None) == errno.ENOSPC or getattr(e, "winerror", None) in (39, 112):
        log("sin espacio en el disco", req.url.path)
        return JSONResponse({"error": "No queda espacio en el disco. Libera sitio y vuelve a intentarlo. Lo que ya estaba guardado no se ha perdido",
                             "sin_disco": True}, status_code=507)
    raise e


@app.exception_handler(Exception)
async def fallo_interno(req: Request, e: Exception):
    """4/12: tres guardados del 3/12 fallaron con un 500 de texto plano («Internal Server Error») y no quedó ni la causa ni
    un JSON que la página pudiera leer. Ahora la pila va al registro y la página recibe un JSON con un aviso claro."""
    import traceback
    log("fallo interno", req.method, req.url.path, "".join(traceback.format_exception(type(e), e, e.__traceback__))[-1800:])
    return JSONResponse({"error": "El servidor tuvo un fallo al hacerlo. Queda apuntado en el registro"}, status_code=500)


def nombre_seguro(n):
    n = "".join(c for c in n if c.isalnum() or c in "._-")[:80]
    if not n or n.startswith("."): raise ValueError("nombre")
    return SALIDAS / n


@app.post("/api/salida/{nombre}")
async def salida_trozo(nombre: str, req: Request, pos: int = 0, nuevo: int = 0):
    p = nombre_seguro(nombre); datos = await req.body()
    def escribir():
        gastar_disco(len(datos))
        with open(p, "wb" if nuevo else "r+b" if p.exists() else "wb") as f:
            f.seek(pos); f.write(datos)
    # el disco en otro hilo: el mismo servidor da los fotogramas que la exportación está leyendo, y una escritura de
    # 8 MB en el bucle principal los hacía esperar
    await asyncio.to_thread(escribir)
    return {"ok": True}


@app.post("/api/salida/{nombre}/terminar")
def salida_terminar(nombre: str):
    """Entrega final. El motor ya dejó los píxeles en rango de vídeo (Pintor.aRangoVideo). Aquí, sin recodificar, se
    marca el H.264 como BT.709 de rango de vídeo y se pone el índice (moov) delante para que empiece a sonar sin bajarlo
    entero. Es lo que espera el QC C1 (CONT)."""
    p = nombre_seguro(nombre); tmp = p.with_suffix(".tmp.mp4")
    ffmpeg(["-i", f"file:{p}", "-map", "0", "-c", "copy",
            "-bsf:v", "h264_metadata=video_full_range_flag=0:colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1",
            "-color_range", "tv", "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
            "-movflags", "+faststart", f"file:{tmp}"], "terminar")
    os.replace(tmp, p)
    return {"ok": True}


@app.get("/api/salida/{nombre}/comprobar")
def salida_comprobar(nombre: str):
    """Lo mínimo del QC C1 sobre lo exportado. Que se decodifica entero sin errores y las duraciones de
    vídeo y audio."""
    p = nombre_seguro(nombre)
    # Decodificar el vídeo entero y medir la sonoridad (solo audio) son dos lecturas que no se esperan una a otra.
    # A la vez tardan lo que la más larga, que en un vídeo de 15 min es la del vídeo
    t0 = time.time()
    with concurrent.futures.ThreadPoolExecutor(2) as ex:
        fr = ex.submit(decodificar_entero, p)
        fs = ex.submit(sonoridad, p)
        d = ffprobe(str(p)); r = fr.result(); son = fs.result()
    log(f"  comprobar en {time.time() - t0:.1f} s")
    pistas = [dict(tipo=s["codec_type"], codec=s["codec_name"], inicio=float(s.get("start_time") or 0),
                   duracion=float(s.get("duration") or 0), ancho=s.get("width"), alto=s.get("height"),
                   fotogramas=int(s.get("nb_frames") or 0)) for s in d["streams"]]
    return dict(ruta=str(p), bytes=p.stat().st_size, pistas=pistas, errores_decodificado=r.stderr.strip()[-600:],
                sonoridad=son if any(x["tipo"] == "audio" for x in pistas) else None)


def decodificar_entero(p):
    """Que lo exportado se lee entero sin errores, con un decodificador que no es el del navegador. Primero
    con la gráfica (NVDEC): 15 min a 1080x1920 en 55 s en lugar de 112 por el procesador. Si
    la gráfica no puede o algo falla, otra vez por el procesador, que es el que da el error que se enseña"""
    base = ["ffmpeg", "-v", "error"]; resto = ["-i", f"file:{p}", "-map", "0:v:0", "-f", "null", "-"]
    kw = dict(capture_output=True, text=True, encoding="utf-8", errors="replace")
    r = subprocess.run(base + ["-hwaccel", "cuda", "-hwaccel_output_format", "cuda"] + resto, **kw)
    if r.returncode == 0 and not r.stderr.strip(): return r
    log("  comprobar: la gráfica no decodificó limpio, otra vez por el procesador", r.stderr.strip()[-200:])
    return subprocess.run(base + resto, **kw)


def sonoridad(p):
    """Sonoridad integrada, rango y pico real de lo exportado, medidos por ffmpeg (EBU R128), para el final del diálogo
    de exportar. Solo lee el audio, tarda poco."""
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", f"file:{p}", "-map", "0:a:0", "-af", "ebur128=peak=true",
                        "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    s = r.stderr.rsplit("Summary:", 1)
    if len(s) < 2: return None
    num = lambda patron: (lambda m: None if not m or "inf" in m.group(1) else float(m.group(1)))(re.search(patron, s[1]))
    return dict(lufs=num(r"I:\s+(-?[\d.]+|-?inf) LUFS"), lra=num(r"LRA:\s+(-?[\d.]+|-?inf) LU"), pico_dbtp=num(r"Peak:\s+(-?[\d.]+|-?inf) dBFS"))


@app.get("/api/salida/{nombre}/independiente")
def salida_independiente(nombre: str, ref: str, f: int):
    """Lo que vería un reproductor que no es el navegador. ffmpeg decodifica el fotograma f de lo exportado
    respetando sus marcas de color y lo compara con ese mismo fotograma tal como se pintó antes de codificarlo
    (`ref`, un PNG que deja la prueba en salidas). Detecta un rango, una matriz o un giro mal marcados, que en la
    paridad del navegador no se ven porque el mismo navegador escribe y lee."""
    p = nombre_seguro(nombre); q = nombre_seguro(ref)
    filtro = (f"[0:v]trim=start_frame={f}:end_frame={f + 1},setpts=PTS-STARTPTS,settb=1/30,format=gbrp[a];"
              f"[1:v]setpts=PTS-STARTPTS,settb=1/30,format=gbrp[b];[a][b]psnr")
    r = subprocess.run(["ffmpeg", "-hide_banner", "-i", f"file:{p}", "-i", f"file:{q}", "-filter_complex", filtro,
                        "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    m = re.search(r"average:([\d.]+|inf)", r.stderr)
    v = next(s for s in ffprobe(str(p))["streams"] if s["codec_type"] == "video")
    marcas = {k: v.get(k) for k in ("pix_fmt", "color_range", "color_space", "color_transfer", "color_primaries")}
    return dict(psnr=(99.0 if m and m.group(1) == "inf" else float(m.group(1)) if m else None), marcas=marcas,
                error=None if m else r.stderr[-400:])


@app.delete("/api/salida/{nombre}")
def salida_borrar(nombre: str):
    """Lo que dejó una exportación parada a medias. Solo dentro de salidas (nombre_seguro)."""
    p = nombre_seguro(nombre)
    for q in (p, p.with_suffix(".tmp.mp4")): q.unlink(missing_ok=True)
    return {"ok": True}


@app.get("/api/salida/{nombre}/archivo")
def salida_archivo(nombre: str):
    p = nombre_seguro(nombre)
    return FileResponse(p) if p.exists() else Response(status_code=404)


# ------------------------------------------------------------------ estilos de texto (los, solo lectura)
@app.get("/api/estilos")
def estilos():
    """Los y, detrás, los propios de Biblioteca\\Estilos (las letras de cada serie, Laika's
    Company y las asociaciones de Lugo). Mismo formato que los; sus fuentes van por /api/fuente
    («montaxe/Outfit-Media.ttf»). Un propio con el id de uno no lo pisa"""
    out, ids = [], set()
    for carpeta, propio in ((ESTILOS, False), (BIBLIOTECA / "Estilos", True)):
        for f in sorted(carpeta.glob("*.json")) if carpeta.is_dir() else []:
            if f.stem in ids: log("estilo repetido", f.name); continue
            try:
                E = json.load(open(f, encoding="utf-8-sig")); E["id"] = f.stem
                if propio: E["propio"] = True
                out.append(E); ids.add(f.stem)
            except Exception as e: log("estilo roto", f.name, e)
    return out


# ------------------------------------------------------------------ biblioteca fija
@app.get("/api/biblioteca/{carpeta}")
def biblioteca(carpeta: str):
    if carpeta not in CARPETAS_BIBLIOTECA: return JSONResponse({"error": "carpeta"}, status_code=404)
    base = BIBLIOTECA / carpeta; ext = EXT["audio"] if carpeta in ("Música", "Sonidos") else EXT["video"]
    out = [dict(nombre=p.stem, ruta=str(p), bytes=p.stat().st_size) for p in sorted(base.rglob("*")) if p.suffix.lower() in ext]
    return dict(carpeta=str(base), archivos=out)


# ------------------------------------------------------------------ proyectos
# Cada proyecto es una carpeta <nombre>.montaxe dentro de PROYECTOS con proyecto.json, diario.jsonl, exportado y lo
# demás. Borrar lo lleva a la papelera de Lua (PROYECTOS/.papelera) con la fecha, y de ahí se restaura o se borra
# para siempre. Lo que se escribe es atómico (temporal y reemplazo) y una carpeta nunca pisa a otra.
PAPELERA = PROYECTOS / ".papelera"
# Windows no deja crear estas carpetas aunque lleven extensión
RESERVADOS = {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))}


def limpiar_id(pid):
    return "".join(c for c in str(pid) if c.isalnum() or c in "_-")


def nuevo_id():
    n, s = int(time.time() * 1000), ""
    while n: n, r = divmod(n, 36); s = "0123456789abcdefghijklmnopqrstuvwxyz"[r] + s
    return f"p_{s}{secrets.token_hex(2)}"


def nombre_visible(n):
    """El nombre que se ve. Sin espacios de más y con un largo razonable."""
    return " ".join(str(n or "").split())[:120]


def base_carpeta(nombre):
    """El nombre de la carpeta de un proyecto. Letras, números, espacio, _ y -, sin espacios ni puntos al final y sin
    los nombres que Windows reserva."""
    b = "".join(c for c in nombre if c.isalnum() or c in " _-").strip()[:80].rstrip(" .") or "proyecto"
    return b + "_" if b.upper() in RESERVADOS else b


def carpeta_libre(dentro, base, salvo=None):
    """Una carpeta <base>.montaxe que no exista en `dentro`. Compara sin mayúsculas, como Windows. `salvo` es la
    carpeta del propio proyecto, que no cuenta como ocupada."""
    ocupadas = {p.name.lower() for p in dentro.iterdir()} if dentro.exists() else set()
    if salvo is not None: ocupadas.discard(salvo.name.lower())
    n, k = f"{base}.montaxe", 2
    while n.lower() in ocupadas: n = f"{base}_{k}.montaxe"; k += 1
    return dentro / n


def leer_json(f):
    """Un JSON de Lua, con los nombres de antes puestos al día (rutas.al_dia)"""
    with cerrojo_de(f), open(f, encoding="utf-8-sig") as h: t = h.read()
    return json.loads(al_dia(t))


_CERROJOS, _CERROJO = {}, threading.Lock()


def cerrojo_de(f):
    """Uno por archivo, para que dos guardados a la vez vayan uno detrás de otro"""
    with _CERROJO: return _CERROJOS.setdefault(os.path.normcase(str(f)), threading.RLock())


from disco import cambiar


def escribir_json(f, datos):
    with cerrojo_de(f): _escribir_json(f, datos)


def _escribir_json(f, datos):
    # Con sangría, Python escribe el JSON con su codificador lento (un proyecto de 1 h, 1,5 MB, tardaba
    # casi un segundo en cada guardado). Sin sangría usa el rápido. Lo pequeño se sigue escribiendo legible
    # Cada guardado con su temporal. Con el mismo nombre, dos a la vez escribían uno encima de otro y el proyecto quedaba roto
    #
    tmp = f.with_name(f"{f.name}.{os.urandom(4).hex()}.tmp")
    texto = json.dumps(datos, ensure_ascii=False, separators=(",", ":"))
    # El límite baja de 256.000 a 64.000. Un proyecto de 172 KB (300 clips) tardaba 35 ms con sangría y 4 ms sin ella
    if len(texto) < 64_000: texto = json.dumps(datos, ensure_ascii=False, indent=1)
    try:
        gastar_disco(len(texto))
        with open(tmp, "w", encoding="utf-8") as h: h.write(texto)
    except OSError:
        try: tmp.unlink(missing_ok=True)       # sin sitio: el proyecto de antes se queda entero y sin restos
        except OSError: pass
        raise
    try: cambiar(tmp, f)
    except OSError:
        tmp.unlink(missing_ok=True); raise


def apuntar_diario(d, linea):
    with open(d / "diario.jsonl", "a", encoding="utf-8") as f: f.write(json.dumps(linea, ensure_ascii=False) + "\n")


_CARPETAS = {}      # (carpeta de proyectos, id) -> carpeta del proyecto, lo último que se vio


def _id_rapido(f):
    """El id de un proyecto leyendo solo su principio (va arriba, tras el esquema). Si no está ahí, el archivo entero"""
    try:
        with open(f, encoding="utf-8") as h: cab = h.read(4096)
    except OSError: return None
    arriba = cab[:cab.find("{", 1)] if cab.find("{", 1) > 0 else cab
    m = re.search(r'"id"\s*:\s*"([^"]+)"', arriba)
    if m: return m.group(1)
    try: return leer_json(f).get("id")
    except Exception: return None


def buscar(dentro, pid):
    # Antes leía entero el proyecto.json de cada proyecto hasta dar con el suyo, en cada guardado y en
    # cada petición. Con 42 proyectos y uno de 1 h (2,4 MB) eso eran cientos de ms por guardado. Ahora recuerda dónde
    # estaba cada id y lo comprueba leyendo el principio del archivo; si no cuadra, busca como antes
    pid = limpiar_id(pid)
    if not pid or not dentro.exists(): return None
    d = _CARPETAS.get((str(dentro), pid))
    if d is not None and (d / "proyecto.json").exists() and _id_rapido(d / "proyecto.json") == pid: return d
    for d in dentro.glob("*.montaxe"):
        f = d / "proyecto.json"
        if d.is_dir() and f.exists():
            i = _id_rapido(f)
            if i: _CARPETAS[(str(dentro), i)] = d
            if i == pid: return d
    return None


def carpeta_proyecto(pid):
    return buscar(PROYECTOS, pid)


def tamano(d):
    t = 0
    for raiz, _, archivos in os.walk(d):
        for a in archivos:
            try: t += os.path.getsize(os.path.join(raiz, a))
            except OSError: pass
    return t


# La lista del inicio leía y analizaba los 74 proyectos.json en cada llamada (unos 0,9 s, la mitad en el
# JSON). Lo que sale del JSON se guarda por proyecto con la fecha y el tamaño del archivo, en memoria y en
# cache\resumenes.json, así que solo se vuelve a leer el proyecto que cambió. Lo que depende de otras carpetas (la fecha, las
# exportaciones, si la miniatura existe, el tamaño) se calcula en cada llamada, como antes.
_RESUMENES: dict[str, list] = {}
_RESUMENES_ARCHIVO = CACHE / "resumenes.json"
_resumenes_estado = {"cargado": False, "sucio": False}


def _resumenes_cargar():
    if _resumenes_estado["cargado"]: return
    _resumenes_estado["cargado"] = True
    try: _RESUMENES.update(json.loads(_RESUMENES_ARCHIVO.read_text(encoding="utf-8")))
    except (OSError, ValueError): pass


def _resumenes_guardar(dentro, vivos):
    """Guarda lo nuevo y olvida los proyectos de esa carpeta que ya no están. Un fallo aquí no rompe nada: la lista se rehace sola"""
    pref = str(dentro) + os.sep
    viejos = [k for k in _RESUMENES if k.startswith(pref) and k not in vivos]
    if not _resumenes_estado["sucio"] and not viejos: return
    for k in viejos: del _RESUMENES[k]
    try:
        tmp = _RESUMENES_ARCHIVO.with_name("resumenes.json.tmp")
        tmp.write_text(json.dumps(_RESUMENES, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        os.replace(tmp, _RESUMENES_ARCHIVO); _resumenes_estado["sucio"] = False
    except OSError as e: log("no pude guardar resumenes.json", e)


def _resumen_base(d, f, st):
    """Lo que sale del JSON del proyecto, de la caché si no cambió"""
    k = str(f); h = _RESUMENES.get(k)
    if h and h[0] == st.st_mtime_ns and h[1] == st.st_size: return h[2]
    P = leer_json(f)
    sec = (P.get("secuencias") or [{}])[0]; fmt = sec.get("formato", {}); clips = sec.get("clips", [])
    q = fmt.get("fps") or [30, 1]; fps = q[0] / q[1] if q[1] else 30.0
    rec = P.get("recursos", {})
    tipo = {p.get("id"): p.get("tipo") for p in sec.get("pistas", [])}
    orden = {p.get("id"): i for i, p in enumerate(sec.get("pistas", []))}
    vids = sorted((c for c in clips if c.get("recurso") and rec.get(c["recurso"], {}).get("tipo") == "video"
                   and tipo.get(c.get("pista"), "video") in ("video", "imagen")),
                  key=lambda c: (c.get("en", 0), orden.get(c.get("pista"), 99)))
    mini = vids[0]["recurso"] if vids else next((k2 for k2, r in rec.items() if r.get("tipo") == "video"), None)
    fin = max([c.get("en", 0) + c.get("dur", 0) for c in clips] or [0])
    base = dict(id=P.get("id"), nombre=P.get("nombre"), creado=P.get("creado"), duracion=round(fin / fps, 3), fps=round(fps, 3),
                ancho=fmt.get("ancho"), alto=fmt.get("alto"), clips=len(clips), recursos=len(rec), mini=mini)
    _RESUMENES[k] = [st.st_mtime_ns, st.st_size, base]; _resumenes_estado["sucio"] = True
    return base


def resumen(d, con_tamano=False):
    """Lo que el inicio enseña de un proyecto. La miniatura es la del recurso del primer clip de vídeo de la secuencia
    (la misma de la biblioteca), o la del primer vídeo importado si aún no hay clips."""
    f = d / "proyecto.json"; st = f.stat()
    b = _resumen_base(d, f, st)
    mini = b["mini"]
    if mini and not (CACHE / limpiar_id(mini) / "recurso.json").exists(): mini = None
    exp = d / "exportado"
    out = dict(id=b["id"], nombre=b["nombre"] or d.stem, carpeta=str(d), cambiado=st.st_mtime,
               creado=b["creado"], duracion=b["duracion"], fps=b["fps"], ancho=b["ancho"],
               alto=b["alto"], formato=f"{b['ancho']}×{b['alto']}", clips=b["clips"],
               recursos=b["recursos"], exportados=sum(1 for _ in exp.glob("*.mp4")) if exp.is_dir() else 0, miniatura=mini)
    if con_tamano: out["bytes"] = tamano(d)
    return out


def listar(dentro, con_tamano=False):
    out = []
    if not dentro.exists(): return out
    _resumenes_cargar(); vivos = set()
    for d in dentro.glob("*.montaxe"):
        if not (d.is_dir() and (d / "proyecto.json").exists()): continue
        try: out.append(resumen(d, con_tamano)); vivos.add(str(d / "proyecto.json"))
        except Exception as e: log("proyecto ilegible", d.name, e)
    _resumenes_guardar(dentro, vivos)
    return out


def mal(texto, codigo=400):
    return JSONResponse({"error": texto}, status_code=codigo)


@app.post("/api/proyecto/{pid}/grabacion")
async def grabacion(pid: str, req: Request):
    """Una voz grabada en la ventana (WAV de 48 kHz). Va a la carpeta del proyecto, en Grabaciones, con la fecha en el
    nombre. Nunca se sobrescribe otra"""
    d = carpeta_proyecto(pid)
    if not d: return JSONResponse({"error": "No encuentro el proyecto"}, status_code=404)
    datos = await req.body()
    if len(datos) < 1000 or datos[:4] != b"RIFF": return JSONResponse({"error": "La grabación llegó vacía"}, status_code=400)
    g = Path(d) / "Grabaciones"; g.mkdir(exist_ok=True)
    base = time.strftime("Voz %Y-%m-%d %H.%M.%S"); f = g / f"{base}.wav"; k = 2
    while f.exists(): f = g / f"{base} ({k}).wav"; k += 1
    f.write_bytes(datos)
    log("grabación", f, f"{len(datos) / 96000:.1f} s")
    return dict(ruta=str(f))


@app.get("/api/proyectos")
def proyectos():
    return sorted(listar(PROYECTOS), key=lambda x: -x["cambiado"])


@app.post("/api/proyecto")
def proyecto_nuevo(cuerpo: dict):
    P = cuerpo["proyecto"]; P["nombre"] = nombre_visible(P.get("nombre")) or "Proyecto"
    d = carpeta_libre(PROYECTOS, base_carpeta(P["nombre"]))
    for sub in ("versiones", "ia", "recursos", "exportado"): (d / sub).mkdir(parents=True, exist_ok=True)
    escribir_proyecto(d, P, "crear")
    import srv_cerrojo as cerrojo
    cerrojo.tomar(d, cuerpo.get("sesion"))
    log("proyecto nuevo", d.name)
    return dict(carpeta=str(d))


def escribir_proyecto(d, P, etiqueta, diario=None):
    """Escritura atómica (archivo temporal y reemplazo). El diario va antes que el proyecto: si Lua se cierra entre
    los dos, al abrir se aplica lo que el diario tenga por delante (almacen.recuperar)."""
    with cerrojo_de(d / "proyecto.json"):
        if diario:
            with open(d / "diario.jsonl", "a", encoding="utf-8") as f:
                for e in diario: f.write(json.dumps(e, ensure_ascii=False) + "\n")
        escribir_json(d / "proyecto.json", P)
        apuntar_diario(d, dict(t=time.time(), rev=P.get("rev"), etiqueta=etiqueta))


@app.get("/api/proyecto/{pid}")
def proyecto_leer(pid: str, sesion: str = ""):
    d = carpeta_proyecto(pid)
    if not d: return mal("No encuentro el proyecto", 404)
    import srv_cerrojo as cerrojo        # con sesión, abrir es quedarse con el proyecto (no se abre dos veces a la vez)
    if cerrojo.tomar(d, sesion): return mal(cerrojo.AVISO, 423)
    return dict(proyecto=leer_json(d / "proyecto.json"), carpeta=str(d))


@app.get("/api/proyecto/{pid}/diario")
def proyecto_diario(pid: str):
    """Las transacciones del diario (las líneas con `k`), para rehacer el historial de deshacer al abrir."""
    d = carpeta_proyecto(pid)
    if not d: return mal("No encuentro el proyecto", 404)
    out = []
    if (d / "diario.jsonl").exists():
        with open(d / "diario.jsonl", encoding="utf-8") as f:
            for l in f:
                try: e = json.loads(al_dia(l))
                except ValueError: continue          # una línea a medias de un cierre a la fuerza
                if isinstance(e, dict) and e.get("k") in ("tx", "des", "re"): out.append(e)
    return dict(diario=out)


@app.put("/api/proyecto/{pid}")
def proyecto_guardar(pid: str, cuerpo: dict, sesion: str = ""):
    d = carpeta_proyecto(pid)
    if not d: return mal("No encuentro el proyecto", 404)
    import srv_cerrojo as cerrojo
    if not cerrojo.es_mio(d, sesion): return mal("Este proyecto está abierto en otra ventana. Aquí ya no se guarda", 423)
    P = cuerpo["proyecto"]
    escribir_proyecto(d, P, cuerpo.get("etiqueta", ""), cuerpo.get("diario"))
    seguir_nombre(d, P.get("nombre"))
    return {"ok": True, "rev": P.get("rev")}


def seguir_nombre(d, nombre):
    """Si el proyecto cambió de nombre en el editor, su carpeta lo sigue. Sin pisar otra y sin quejarse si Windows no
    deja (algún archivo abierto): se intenta en el siguiente guardado."""
    base = base_carpeta(nombre_visible(nombre) or "proyecto")
    if re.fullmatch(re.escape(base.lower()) + r"(_\d+)?", d.stem.lower()): return d
    nueva = carpeta_libre(PROYECTOS, base, salvo=d)
    try: os.replace(d, nueva); log("carpeta del proyecto", d.name, "→", nueva.name); return nueva
    except OSError as e: log("no he podido renombrar", d.name, e); return d


@app.post("/api/proyecto/{pid}/descartar")
def proyecto_descartar(pid: str):
    """Al volver al inicio desde un proyecto que se abrió con Editar y no se tocó (revisión 0, sin clips ni medios), se
    borra: no hay nada que perder y así el inicio no se llena de proyectos vacíos. Cualquier otro se queda."""
    d = carpeta_proyecto(pid)
    if not d: return dict(ok=True, descartado=False)
    P = leer_json(d / "proyecto.json"); sec = (P.get("secuencias") or [{}])[0]
    if P.get("rev") or P.get("recursos") or sec.get("clips") or any((d / "exportado").glob("*")):
        return dict(ok=True, descartado=False)
    r = d.resolve()
    if d.is_symlink() or r.parent != PROYECTOS.resolve() or not r.name.endswith(".montaxe"): return mal("ruta", 403)
    shutil.rmtree(r, **({"onexc": _sin_solo_lectura} if sys.version_info >= (3, 12) else {"onerror": _sin_solo_lectura}))
    log("descartado vacío", r.name)
    return dict(ok=True, descartado=True)


@app.post("/api/proyecto/{pid}/renombrar")
def proyecto_renombrar(pid: str, cuerpo: dict):
    d = carpeta_proyecto(pid)
    if not d: return mal("No encuentro el proyecto", 404)
    nombre = nombre_visible(cuerpo.get("nombre"))
    if not nombre: return mal("El nombre no puede quedar vacío")
    otros = [x for x in listar(PROYECTOS) if x["id"] != limpiar_id(pid)]
    if any(x["nombre"].lower() == nombre.lower() for x in otros): return mal(f"Ya hay otro proyecto que se llama {nombre}", 409)
    nueva = carpeta_libre(PROYECTOS, base_carpeta(nombre), salvo=d)
    if nueva.name != d.name:
        try: os.replace(d, nueva)
        except OSError as e: return mal(f"No he podido renombrar la carpeta. Puede que algún archivo del proyecto esté abierto en otro programa ({e.strerror})", 409)
        d = nueva
    P = leer_json(d / "proyecto.json"); antes = P.get("nombre"); P["nombre"] = nombre
    t = (d / "proyecto.json").stat().st_mtime
    escribir_json(d / "proyecto.json", P)
    os.utime(d / "proyecto.json", (t, t))        # renombrar no es editar: no sube en «Recientes»
    apuntar_diario(d, dict(t=time.time(), rev=P.get("rev"), etiqueta=f"Renombrar. {antes} → {nombre}"))
    log("renombrar", antes, "→", nombre, d.name)
    return resumen(d)


@app.post("/api/proyecto/{pid}/duplicar")
def proyecto_duplicar(pid: str):
    """Una copia con id y nombre nuevos. Se copia todo menos los vídeos exportados y el diario (el historial de deshacer
    es del original). Se arma en una carpeta oculta y se le pone el nombre al final, así nunca queda media copia."""
    d = carpeta_proyecto(pid)
    if not d: return mal("No encuentro el proyecto", 404)
    P = leer_json(d / "proyecto.json")
    nombres = {x["nombre"].lower() for x in listar(PROYECTOS)}
    raiz = nombre_visible(re.sub(r"\s+copia(\s+\d+)?$", "", P.get("nombre") or "Proyecto"))
    nombre, k = f"{raiz} copia", 2
    while nombre.lower() in nombres: nombre = f"{raiz} copia {k}"; k += 1
    tmp = PROYECTOS / f".duplicando_{secrets.token_hex(4)}"
    try:
        shutil.copytree(d, tmp, ignore=lambda c, ns: [n for n in ns if (Path(c) == d and n in ("exportado", "diario.jsonl", ".abierto.json")) or n.endswith(".tmp")])
        (tmp / "exportado").mkdir(exist_ok=True)
        P.update(id=nuevo_id(), nombre=nombre, creado=time.strftime("%Y-%m-%dT%H:%M:%S"))
        escribir_json(tmp / "proyecto.json", P)
        apuntar_diario(tmp, dict(t=time.time(), rev=P.get("rev"), etiqueta=f"Duplicado de {raiz}"))
        nueva = carpeta_libre(PROYECTOS, base_carpeta(nombre))
        os.replace(tmp, nueva)
    except OSError as e:
        shutil.rmtree(tmp, ignore_errors=True)
        return mal(f"No he podido duplicar el proyecto ({e.strerror or e})", 500)
    log("duplicar", d.name, "→", nueva.name)
    return resumen(nueva)


@app.post("/api/proyecto/{pid}/exportado")
def proyecto_exportado(pid: str, cuerpo: dict):
    """Lleva un vídeo de salidas a la carpeta exportado del proyecto, con nombre propio y sin pisar otro."""
    d = carpeta_proyecto(pid)
    if not d: return mal("No encuentro el proyecto", 404)
    src = nombre_seguro(cuerpo["salida"]); base = "".join(c for c in cuerpo["nombre"] if c.isalnum() or c in " _-").strip()
    dst = d / "exportado" / f"{base}.mp4"; k = 2
    while dst.exists(): dst = d / "exportado" / f"{base}_{k}.mp4"; k += 1
    (d / "exportado").mkdir(exist_ok=True)
    os.replace(src, dst)
    return dict(ruta=str(dst))


# --- entrega: lo que va junto al vídeo exportado (capítulos y créditos) y de dónde salió cada medio
@app.post("/api/proyecto/{pid}/exportado_texto")
def proyecto_exportado_texto(pid: str, cuerpo: dict):
    """Un .txt junto a un vídeo de la carpeta exportado: <nombre del vídeo>_<sufijo>.txt. Solo dentro de esa carpeta."""
    d = carpeta_proyecto(pid)
    if not d: return mal("No encuentro el proyecto", 404)
    exp = (d / "exportado").resolve(); v = Path(cuerpo["video"]).resolve()
    sufijo = "".join(c for c in str(cuerpo.get("sufijo", "")) if c.isalnum() or c in "_-")[:20]
    if v.parent != exp or v.suffix.lower() != ".mp4" or not sufijo: return mal("Ese vídeo no está en la carpeta exportado", 400)
    dst = exp / f"{v.stem}_{sufijo}.txt"
    # utf-8 con BOM: el Bloc de notas de Windows lo abre bien con tildes y eñes
    dst.write_text(str(cuerpo.get("texto", "")).replace("\r\n", "\n").replace("\n", "\r\n"), encoding="utf-8-sig")
    return dict(ruta=str(dst))


@app.post("/api/creditos")
def salida_creditos(cuerpo: dict):
    """De dónde salió cada medio, por su ruta: la música de YouTube (título, canal y enlace), las imágenes buscadas
    (página de origen) y los sonidos del banco (pack y licencia). Lo que no se sabe sale como propio."""
    import musica as _mu, imagenes as _im, sonidos as _so
    clave = lambda r: os.path.normcase(os.path.abspath(r))
    mus = {clave(k): v for k, v in (_mu._origenes() or {}).items()}
    img = {clave(k): v for k, v in (_im._origenes() or {}).items()}
    son = {}
    for x in _so.catalogo():
        r = x["ruta"] if os.path.isabs(x["ruta"]) else str(SONIDOS / x["ruta"])
        son[clave(r)] = x
    out = []
    for r in cuerpo.get("rutas", []):
        k = clave(r)
        if k in mus: o = mus[k]; out.append(dict(ruta=r, tipo="musica", titulo=o.get("titulo"), autor=o.get("autor"), url=o.get("url")))
        elif k in img: o = img[k]; out.append(dict(ruta=r, tipo="imagen", url=o.get("pagina") or o.get("url"), nota=o.get("consulta")))
        elif k in son: o = son[k]; out.append(dict(ruta=r, tipo="sonido", titulo=o.get("nombre"), licencia=o.get("licencia"), pack=o.get("pack")))
        else: out.append(dict(ruta=r, tipo="propio"))
    return dict(origenes=out)


def _fotogramas_tc(tc, fps):
    """Fotogramas desde 00:00:00:00 de un código de tiempo HH:MM:SS:FF (o con ; si es de fotogramas eliminados, el de
    29,97 y 59,94). Resolve enlaza los clips de una línea de tiempo por el código de tiempo de cada medio."""
    m = re.match(r"^(\d+):(\d+):(\d+)([:;.,])(\d+)$", tc.strip())
    if not m: return None
    h, mi, s, sep, f = int(m[1]), int(m[2]), int(m[3]), m[4], int(m[5])
    base = round(fps)
    n = ((h * 60 + mi) * 60 + s) * base + f
    if sep in ";," and base in (30, 60):
        quita = 2 if base == 30 else 4   # cada minuto se saltan estos números, salvo cada diez
        minutos = h * 60 + mi
        n -= quita * (minutos - minutos // 10)
    return n


@app.post("/api/codigos_tiempo")
def codigos_tiempo(cuerpo: dict):
    """El código de tiempo con el que empieza cada medio (las cámaras y el iPhone lo graban), en fotogramas de su
    cadencia. Sin él, 0. Para la línea de tiempo de DaVinci Resolve (entrega)."""
    out = []
    for r in cuerpo.get("rutas", []):
        try:
            d = ffprobe(r); tc = (d.get("format", {}).get("tags") or {}).get("timecode")
            v = next((x for x in d["streams"] if x.get("codec_type") == "video"), None)
            for x in d["streams"]: tc = tc or (x.get("tags") or {}).get("timecode")
            fps = fraccion(v.get("r_frame_rate", "0/1")) if v else 0
            out.append(dict(ruta=r, tc=tc, fotogramas=_fotogramas_tc(tc, fps) if tc and fps else None))
        except Exception as e:
            out.append(dict(ruta=r, tc=None, fotogramas=None, error=str(e)[-200:]))
    return dict(codigos=out)


@app.post("/api/proyecto/{pid}/exportado_resolve")
def proyecto_exportado_resolve(pid: str, cuerpo: dict):
    """La línea de tiempo para DaVinci Resolve (.fcpxml) y sus notas (.txt) en la carpeta exportado, sin pisar nada."""
    d = carpeta_proyecto(pid)
    if not d: return mal("No encuentro el proyecto", 404)
    base = "".join(c for c in str(cuerpo.get("nombre", "")) if c.isalnum() or c in " _-").strip() or "linea_de_tiempo"
    exp = d / "exportado"; exp.mkdir(exist_ok=True)
    dst = exp / f"{base}.fcpxml"; k = 2
    while dst.exists(): dst = exp / f"{base}_{k}.fcpxml"; k += 1
    dst.write_text(str(cuerpo["fcpxml"]), encoding="utf-8")
    notas = dst.with_name(f"{dst.stem}_notas.txt")
    notas.write_text(str(cuerpo.get("notas", "")).replace("\r\n", "\n").replace("\n", "\r\n"), encoding="utf-8-sig")
    return dict(ruta=str(dst), notas=str(notas))


# ------------------------------------------------------------------ papelera de Lua
def en_papelera(d):
    """Comprobación estricta antes de mover o borrar nada de la papelera. Solo una carpeta <algo>.montaxe que cuelga
    directamente de PROYECTOS/.papelera, que no es un enlace ni una unión de Windows."""
    d = Path(d)
    if d.is_symlink() or (hasattr(d, "is_junction") and d.is_junction()): raise ValueError("enlace en la papelera")
    base, r = PAPELERA.resolve(), d.resolve()
    if r.parent != base or r == base or not r.name.endswith(".montaxe") or not r.is_dir(): raise ValueError(f"fuera de la papelera. {r}")
    return r


def _sin_solo_lectura(fn, p, *_):
    """Windows no borra un archivo de solo lectura. Se le quita la marca y se intenta otra vez."""
    os.chmod(p, stat.S_IWRITE); fn(p)


def borrar_para_siempre(d):
    r = en_papelera(d)
    # primero se le quita el nombre (oculta y dentro de la papelera), así un borrado a medias nunca deja medio proyecto
    tmp = r.with_name(f".borrando_{secrets.token_hex(4)}")
    os.replace(r, tmp)
    shutil.rmtree(tmp, **({"onexc": _sin_solo_lectura} if sys.version_info >= (3, 12) else {"onerror": _sin_solo_lectura}))
    log("borrado para siempre", r.name)


def info_papelera(d):
    try: return leer_json(d / "papelera.json")
    except Exception: return dict(borrado=d.stat().st_mtime, carpeta=d.name)


@app.post("/api/proyecto/{pid}/papelera")
def a_papelera(pid: str):
    d = carpeta_proyecto(pid)
    if not d: return mal("No encuentro el proyecto", 404)
    PAPELERA.mkdir(exist_ok=True)
    dst = carpeta_libre(PAPELERA, d.stem)
    try: os.replace(d, dst)
    except OSError as e: return mal(f"No he podido moverlo a la papelera. Puede que algún archivo del proyecto esté abierto en otro programa ({e.strerror})", 409)
    escribir_json(dst / "papelera.json", dict(borrado=time.time(), carpeta=d.name))
    log("a la papelera", d.name)
    return dict(ok=True, id=limpiar_id(pid))


@app.get("/api/papelera")
def papelera():
    out = []
    for x in listar(PAPELERA, con_tamano=True):
        x["borrado"] = info_papelera(Path(x["carpeta"])).get("borrado"); out.append(x)
    return dict(carpeta=str(PAPELERA), proyectos=sorted(out, key=lambda x: -(x["borrado"] or 0)))


@app.post("/api/papelera/{pid}/restaurar")
def papelera_restaurar(pid: str):
    d = buscar(PAPELERA, pid)
    if not d: return mal("No encuentro el proyecto en la papelera", 404)
    try: r = en_papelera(d)
    except ValueError as e: return mal(str(e), 403)
    viejo = Path(str(info_papelera(r).get("carpeta") or r.name)).name
    dst = carpeta_libre(PROYECTOS, base_carpeta(viejo[:-len(".montaxe")] if viejo.endswith(".montaxe") else viejo))
    try: os.replace(r, dst)
    except OSError as e: return mal(f"No he podido restaurarlo ({e.strerror})", 409)
    (dst / "papelera.json").unlink(missing_ok=True)
    log("restaurado", dst.name)
    return resumen(dst)


@app.delete("/api/papelera/{pid}")
def papelera_borrar(pid: str):
    d = buscar(PAPELERA, pid)
    if not d: return mal("No encuentro el proyecto en la papelera", 404)
    try: borrar_para_siempre(d)
    except ValueError as e: return mal(str(e), 403)
    except OSError as e: return mal(f"No he podido borrarlo del todo ({e.strerror})", 409)
    return dict(ok=True)


@app.delete("/api/papelera")
def papelera_vaciar():
    if not PAPELERA.exists(): return dict(ok=True, borrados=0)
    n, fallos = 0, []
    for d in list(PAPELERA.iterdir()):
        if d.name.startswith(".borrando_") and d.is_dir() and not d.is_symlink() and d.resolve().parent == PAPELERA.resolve():
            shutil.rmtree(d, ignore_errors=True); continue      # restos de un borrado que no terminó
        if not d.name.endswith(".montaxe"): continue
        try: borrar_para_siempre(d); n += 1
        except (ValueError, OSError) as e: fallos.append(f"{d.name} ({e})")
    if fallos: return mal("No he podido borrar " + ", ".join(fallos), 409)
    return dict(ok=True, borrados=n)


# ------------------------------------------------------------------ preferencias (solo lo que es verdad)
_FFMPEG = None


@app.get("/api/ajustes")
def ajustes():
    global _FFMPEG
    if _FFMPEG is None:
        try: _FFMPEG = subprocess.run(["ffmpeg", "-version"], capture_output=True, text=True, encoding="utf-8", errors="replace").stdout.split("\n")[0].split(" ")[2]
        except Exception: _FFMPEG = ""
    try: version = leer_json(RAIZ / "app" / "ui" / "package.json").get("version", "")
    except Exception: version = ""
    try: libre = shutil.disk_usage(PROYECTOS).free
    except OSError: libre = None
    return dict(proyectos=str(PROYECTOS), biblioteca=str(BIBLIOTECA), papelera=str(PAPELERA), version=version,
                ffmpeg=_FFMPEG, python=sys.version.split(" ")[0], libre=libre)


# ------------------------------------------------------------------ pruebas
@app.post("/api/prueba")
def api_prueba(cuerpo: dict):
    sub = "".join(c for c in cuerpo.get("banco", "etapa0") if c.isalnum() or c == "_") or "etapa0"
    (BANCO / sub).mkdir(parents=True, exist_ok=True)
    nombre = time.strftime("%Y%m%d_%H%M%S")
    json.dump(cuerpo, open(BANCO / sub / f"{nombre}.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    log("prueba guardada", nombre, "fin" if cuerpo.get("fin") else "")
    if cuerpo.get("fin"):
        for f in AL_TERMINAR: threading.Timer(1.0, f).start()
    return {"ok": True, "archivo": nombre}


@app.post("/api/registro")
def api_registro(cuerpo: dict):
    log("ui", cuerpo.get("texto", ""))
    return {"ok": True}


# versiones con nombre (Ctrl+S), en su módulo
import versiones
versiones.registrar(app, sys.modules[__name__])
import mantenimiento
mantenimiento.registrar(app, sys.modules[__name__])
import transcripcion
transcripcion.registrar(app, sys.modules[__name__])
import musica
musica.registrar(app, sys.modules[__name__])
import sonidos
sonidos.registrar(app, sys.modules[__name__])
import imagenes
imagenes.registrar(app, sys.modules[__name__])
import mejora_voz
mejora_voz.registrar(app, sys.modules[__name__])
import efectos_caras
efectos_caras.registrar(app, sys.modules[__name__])
# Ampliar fotos pequeñas con Real-ESRGAN (servidor/ampliar.py)
import ampliar
ampliar.registrar(app, sys.modules[__name__])
# Foto en 3D, la cámara se mueve dentro de una foto (servidor/foto3d.py, MoGe-2 con licencia MIT)
import foto3d
foto3d.registrar(app, sys.modules[__name__])
# Cola de preparar, medios perdidos, cerrojo, copias, plantillas y preferencias del servidor
import srv_cola, srv_perdidos, srv_cerrojo, srv_copias, srv_plantillas, srv_preferencias, srv_conector, srv_puerta
for _mod in (srv_cola, srv_perdidos, srv_cerrojo, srv_copias, srv_plantillas, srv_preferencias, srv_conector, srv_puerta): _mod.registrar(app, sys.modules[__name__])
# Mostrar en la carpeta, señal para sincronizar por el sonido y hora de grabación
import medios_fuente
medios_fuente.registrar(app, sys.modules[__name__])
# Invertir un tramo, separar escenas y seguir a la persona
import tiempo_srv
tiempo_srv.registrar(app, sys.modules[__name__])
import salidas_srv; salidas_srv.registrar(app, sys.modules[__name__])   # GIF, audio, HEVC, MOV, portada, kits
import voces_separar; voces_separar.registrar(app, sys.modules[__name__])   # Aislar y quitar la voz con Demucs
import color_luts; color_luts.registrar(app, sys.modules[__name__])   # LUT .cube y preajustes de color
import componentes; componentes.registrar(app, sys.modules[__name__])   # Los modelos que se bajan cuando hacen falta
import modelos_srv; modelos_srv.registrar(app, sys.modules[__name__])   # Fondo, seguir, estabilizar, limpiar, RIFE, color
import srv_texto; srv_texto.registrar(app, sys.modules[__name__])   # Plantillas de texto propias
import movil_notas; movil_notas.registrar(app, sys.modules[__name__])   # Revisión en Drive y notas del móvil
import srv_glosario; srv_glosario.registrar(app, sys.modules[__name__])   # Fase 2: el glosario de correcciones
import srv_dicho; srv_dicho.registrar(app, sys.modules[__name__])   # Fase 3: buscar por lo que se dice desde Inicio

if UI.exists():
    app.mount("/", StaticFiles(directory=UI, html=True), name="ui")
