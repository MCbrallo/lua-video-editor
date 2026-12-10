# Lua · salidas. Todo sale del MP4 que hace el motor y que ya pasó por /terminar, así
# lo que se ve es lo que sale: aquí solo se cambia de códec (HEVC o una tasa a medida, con NVENC y por CPU si no hay
# tarjeta), de contenedor (MOV), se hace el GIF con su paleta y el audio en MP3 o AAC desde el WAV de la mezcla. Además
# se dejan los archivos en la carpeta exportado (portadas, subtítulos) y se guardan los kits de serie.
import os, re, json, time
import codificadores as _cod
from pathlib import Path
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

rutas = APIRouter()
_m = None
COLOR = ["-color_range", "tv", "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"]
EXT_VIDEO = {".mp4", ".mov", ".gif", ".wav", ".mp3", ".m4a", ".jpg", ".png"}


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


def _mal(t, c=400): return JSONResponse({"error": t}, status_code=c)


def _base(n): return "".join(c for c in str(n or "") if c.isalnum() or c in " _-").strip()[:120]


def _unico(carpeta: Path, base: str, ext: str) -> Path:
    dst = carpeta / f"{base}{ext}"; k = 2
    while dst.exists(): dst = carpeta / f"{base}_{k}{ext}"; k += 1
    return dst


def _exportado(pid):
    d = _m.carpeta_proyecto(pid)
    if not d: return None
    e = d / "exportado"; e.mkdir(exist_ok=True)
    return e


def _gpu(): return _cod.hay_nvenc()


def _codificar(src, dst, codec, q, mbps, fmt):
    """Vídeo a H.264 o HEVC. Primero por la tarjeta (NVENC). Si no hay o falla, por CPU, que tarda más pero sale igual"""
    tasa = (lambda b: ["-b:v", f"{b:.2f}M", "-maxrate", f"{b * 1.5:.2f}M", "-bufsize", f"{b * 2:.2f}M"])(float(mbps)) if mbps else None
    comun = ["-map", "0:v:0", "-map", "0:a?", "-c:a", "copy", "-pix_fmt", "yuv420p"] + COLOR + (["-tag:v", "hvc1"] if codec == "hevc" else []) \
        + ["-movflags", "+faststart", "-f", fmt, f"file:{dst}"]
    intentos = []
    if _gpu():
        nv = ["-c:v", "hevc_nvenc" if codec == "hevc" else "h264_nvenc", "-preset", "p5", "-rc", "vbr"]
        intentos.append(nv + (tasa if tasa else ["-cq", str(q), "-b:v", "0"]) + (["-profile:v", "high"] if codec == "h264" else []))
    if codec == "hevc":
        intentos.append(["-c:v", "libx265", "-preset", "medium"] + (tasa if tasa else ["-crf", str(q)]) + ["-x265-params", "log-level=error"])
    else: intentos.append(_cod.h264_cpu(q, "medium", tasa=bool(tasa)) + (tasa or []))
    err = None
    for cod in intentos:
        try: _m.ffmpeg(["-i", f"file:{src}"] + cod + comun, f"salida {codec}"); return
        except RuntimeError as e: err = e; _m.log("  salida: probando otro codificador", str(e)[-200:])
    raise err


@rutas.get("/api/salidas/hevc")
def puede_hevc():
    """¿Sabe el servidor hacer HEVC aquí? Sin NVIDIA y con el ffmpeg de la instalación, no"""
    return dict(puede=_gpu() or _cod.tiene("libx265"))


@rutas.post("/api/salidas/derivar")
def derivar(cuerpo: dict):
    """Otra salida desde lo que dejó el motor en salidas. Devuelve el nombre nuevo, también en salidas, y borra el de
    partida. tipo: video (códec, calidad o tasa, contenedor), hevc (marcar el HEVC de WebCodecs), gif o audio"""
    try: src = _m.nombre_seguro(cuerpo["salida"])
    except (ValueError, KeyError): return _mal("Nombre de salida no válido")
    if not src.exists(): return _mal("No encuentro lo exportado", 404)
    tipo = cuerpo.get("tipo"); t0 = time.time()
    try:
        if tipo == "video":
            fmt = "mov" if cuerpo.get("contenedor") == "mov" else "mp4"
            dst = src.with_name(src.stem + "_d." + fmt)
            if cuerpo.get("codec") == "hevc" or cuerpo.get("mbps"):
                _codificar(src, dst, cuerpo.get("codec") or "h264", int(cuerpo.get("q") or 22), cuerpo.get("mbps"), fmt)
            else:   # solo otro contenedor: sin recodificar
                _m.ffmpeg(["-i", f"file:{src}", "-map", "0", "-c", "copy", "-movflags", "+faststart", "-f", fmt, f"file:{dst}"], "contenedor")
        elif tipo == "hevc":
            # lo mismo que /terminar para el H.264: rango de vídeo BT.709 sin recodificar y el índice delante
            fmt = "mov" if cuerpo.get("contenedor") == "mov" else "mp4"
            dst = src.with_name(src.stem + "_d." + fmt)
            _m.ffmpeg(["-i", f"file:{src}", "-map", "0", "-c", "copy",
                       "-bsf:v", "hevc_metadata=video_full_range_flag=0:colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1",
                       "-tag:v", "hvc1"] + COLOR + ["-movflags", "+faststart", "-f", fmt, f"file:{dst}"], "marcar hevc")
        elif tipo == "gif":
            # una paleta propia del tramo (palettegen) con lo que cambia entre fotogramas, y difuminado suave al aplicarla:
            # sin bandas en los degradados y sin el ruido que da la paleta fija
            dst = src.with_name(src.stem + "_d.gif")
            fps = max(5, min(30, int(cuerpo.get("fps") or 15)))
            filtro = f"fps={fps},split[a][b];[a]palettegen=max_colors=256:stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle"
            _m.ffmpeg(["-i", f"file:{src}", "-an", "-filter_complex", filtro, "-loop", "0", f"file:{dst}"], "gif")
        elif tipo == "audio":
            f = cuerpo.get("formato")
            if f == "wav": return dict(salida=src.name)
            dst = src.with_name(src.stem + "_d." + ("mp3" if f == "mp3" else "m4a"))
            cod = ["-c:a", "libmp3lame", "-b:a", "320k", "-id3v2_version", "3"] if f == "mp3" else ["-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart"]
            _m.ffmpeg(["-i", f"file:{src}", "-map", "0:a:0"] + cod + [f"file:{dst}"], "audio")
        else:
            return _mal("No sé hacer esa salida")
    except RuntimeError as e:
        return _mal(str(e)[-600:], 500)
    src.unlink(missing_ok=True)
    _m.log(f"  salida {tipo} en {time.time() - t0:.1f} s")
    return dict(salida=dst.name)


@rutas.get("/api/salidas/comprobar/{nombre}")
def comprobar(nombre: str):
    """La comprobación de cualquier salida (vídeo, GIF, audio): que se lee entera, sus pistas y la sonoridad si suena"""
    try: p = _m.nombre_seguro(nombre)
    except ValueError: return _mal("Nombre no válido")
    import subprocess
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", f"file:{p}", "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    d = _m.ffprobe(str(p))
    pistas = [dict(tipo=s["codec_type"], codec=s["codec_name"], duracion=float(s.get("duration") or d.get("format", {}).get("duration") or 0),
                   ancho=s.get("width"), alto=s.get("height"), fotogramas=int(s.get("nb_frames") or 0)) for s in d["streams"]]
    son = _m.sonoridad(p) if any(x["tipo"] == "audio" for x in pistas) else None
    return dict(ruta=str(p), bytes=p.stat().st_size, pistas=pistas, errores_decodificado=r.stderr.strip()[-600:], sonoridad=son)


@rutas.post("/api/salidas/llevar")
def llevar(cuerpo: dict):
    """Lleva una salida a la carpeta exportado del proyecto con su nombre y su extensión, sin pisar otra"""
    e = _exportado(cuerpo.get("pid", ""))
    if not e: return _mal("No encuentro el proyecto", 404)
    try: src = _m.nombre_seguro(cuerpo["salida"])
    except (ValueError, KeyError): return _mal("Nombre de salida no válido")
    ext = "." + str(cuerpo.get("ext", "mp4")).lower().lstrip(".")
    if ext not in EXT_VIDEO: return _mal("Extensión no válida")
    dst = _unico(e, _base(cuerpo.get("nombre")) or "exportado", ext)
    os.replace(src, dst)
    return dict(ruta=str(dst))


@rutas.post("/api/salidas/texto")
def texto(cuerpo: dict):
    """Subtítulos (SRT, VTT) o notas junto a lo exportado. Con `junto`, el nombre del archivo de al lado más el sufijo;
    sin él, con el nombre dado y sin pisar otro"""
    e = _exportado(cuerpo.get("pid", ""))
    if not e: return _mal("No encuentro el proyecto", 404)
    ext = str(cuerpo.get("ext", "")).lower()
    if ext not in ("srt", "vtt", "txt"): return _mal("Extensión no válida")
    suf = "".join(c for c in str(cuerpo.get("sufijo", "")) if c.isalnum() or c in "_-")[:24]
    if cuerpo.get("junto"):
        v = Path(cuerpo["junto"]).resolve()
        if v.parent != e.resolve(): return _mal("Ese archivo no está en la carpeta exportado")
        dst = e / f"{v.stem}{suf}.{ext}"
    else:
        dst = _unico(e, (_base(cuerpo.get("nombre")) or "subtitulos") + suf, f".{ext}")
    t = str(cuerpo.get("texto", "")).replace("\r\n", "\n")
    # SRT con saltos de Windows, que es como lo esperan los programas viejos. VTT tal cual, en UTF-8 sin marca
    dst.write_text(t.replace("\n", "\r\n") if ext != "vtt" else t, encoding="utf-8-sig" if ext == "txt" else "utf-8")
    return dict(ruta=str(dst))


@rutas.post("/api/salidas/imagen")
async def imagen(req: Request, pid: str, nombre: str, ext: str):
    """La portada (JPG o PNG ya pintada por el motor) en la carpeta exportado"""
    e = _exportado(pid)
    if not e: return _mal("No encuentro el proyecto", 404)
    ext = ext.lower()
    if ext not in ("jpg", "png"): return _mal("Extensión no válida")
    datos = await req.body()
    dst = _unico(e, _base(nombre) or "portada", f".{ext}")
    dst.write_bytes(datos)
    return dict(ruta=str(dst), bytes=len(datos))


# ------------------------------------------------------------------ kits de serie
def _kits():
    import srv_preferencias as preferencias
    return preferencias.junto("Kits")


@rutas.get("/api/salidas/kits")
def kits():
    """Los kits guardados y los que llevan dentro las plantillas de proyecto (un proyecto de la serie guardado como
    plantilla trae su kit: así está en los dos sitios sin copiarlo a mano)"""
    out, vistos = [], set()
    c = _kits()
    for f in sorted(c.glob("*.json")) if c.is_dir() else []:
        try: k = _m.leer_json(f); k["id"] = f.stem; out.append(k); vistos.add(k.get("nombre", "").lower())
        except Exception as e: _m.log("kit ilegible", f.name, e)
    try:
        import srv_plantillas
        pc = srv_plantillas.carpeta()
        for f in sorted(pc.glob("*.json")) if pc.is_dir() else []:
            try:
                x = _m.leer_json(f); k = (x.get("proyecto") or {}).get("kit")
                if k and k.get("nombre", "").lower() not in vistos:
                    out.append(dict(k, id=f"plantilla_{f.stem}", plantilla=x.get("nombre") or f.stem)); vistos.add(k.get("nombre", "").lower())
            except Exception: pass
    except Exception as e: _m.log("kits de plantillas", e)
    return dict(kits=sorted(out, key=lambda k: str(k.get("nombre", "")).lower()), carpeta=str(c))


@rutas.post("/api/salidas/kits")
def guardar_kit(cuerpo: dict):
    k = dict(cuerpo.get("kit") or {})
    nombre = _m.nombre_visible(k.get("nombre"))[:60] if k.get("nombre") else ""
    if not nombre: return _mal("Ponle un nombre al kit")
    c = _kits(); c.mkdir(parents=True, exist_ok=True)
    base = re.sub(r"[^\w-]+", "_", nombre.lower()).strip("_")[:50] or "kit"
    # el mismo nombre es el mismo kit: guardar otra vez lo actualiza
    for f in c.glob("*.json"):
        try:
            if _m.leer_json(f).get("nombre", "").lower() == nombre.lower(): base = f.stem; break
        except Exception: pass
    k.update(nombre=nombre, id=base, t=time.time())
    _m.escribir_json(c / f"{base}.json", k)
    _m.log("kit guardado", nombre)
    return k


@rutas.delete("/api/salidas/kits/{kid}")
def borrar_kit(kid: str):
    f = _kits() / f"{_m.limpiar_id(kid)}.json"
    if not f.exists(): return _mal("Ese kit está dentro de una plantilla o ya no existe", 404)
    f.unlink(); return dict(ok=True)
