# Lua · lo del tiempo que hace el servidor.
#   Invertir. Copia al revés de un tramo, por trozos (cada uno cabe en memoria) que se dan la vuelta con reverse y se
#   unen en orden inverso. El audio, del WAV alineado al vídeo, con areverse. Queda en cache\invertidos (la poda no la
#   toca) y se prepara como un medio más (proxy y audio), así el motor la lee hacia delante, rápido, como cualquier otra.
#   Separar escenas. Los cambios de plano con el filtro de escena de ffmpeg sobre el proxy.
#   Seguir a la persona. La cara en muestras del tramo con YuNet (efectos_caras.py, en otro proceso con OpenCV).
import os, re, json, math, shutil, tempfile, subprocess, threading
import codificadores as _cod
from pathlib import Path

_cerrojo_inv = threading.Lock()


def _rec(m, rid):
    rec = m.RECURSOS.get(rid)
    if not rec:
        f = m.CACHE / rid / "recurso.json"
        if not f.exists(): raise RuntimeError("Ese medio ya no está en la caché. Ábrelo otra vez")
        rec = m.RECURSOS[rid] = json.load(open(f, encoding="utf-8"))
    return rec


def _codificar(md):
    """Lo mismo que el maestro: por la GPU a calidad 17, HEVC de 10 bits si es HDR; sin GPU (la maqueta), por CPU"""
    hdr = md.get("hdr")
    color = (["-color_primaries", "bt2020", "-color_trc", md.get("transfer") or "arib-std-b67", "-colorspace", "bt2020nc"] if hdr else
             ["-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"])
    gop = ["-g", str(max(1, int(round(md["fps"])))), "-bf", "0"]
    if not _cod.hay_nvenc():
        cod = (["-pix_fmt", "yuv420p10le", *_cod.diez_bits_codigo("fast"), *_cod.diez_bits_calidad(16)] if hdr
               else ["-pix_fmt", "yuv420p", *_cod.h264_cpu(16, "veryfast")])
    else:
        cod = (["-c:v", "hevc_nvenc", "-profile:v", "main10", "-pix_fmt", "p010le"] if hdr else ["-c:v", "h264_nvenc", "-pix_fmt", "yuv420p"]) \
              + ["-preset", "p5", "-tune", "hq", "-rc", "vbr", "-cq", "17", "-b:v", "0"]
    return cod + gop + color


def invertir(m, rec, a, b):
    """El tramo [a, b) del medio al revés, en un MP4 con su audio. Devuelve su ruta"""
    md = rec["medidas"]; fps = float(md["fps"]) or 30.0
    a = max(0.0, float(a)); b = min(float(md["duracion"]), float(b))
    n = max(1, int(round((b - a) * fps)))
    destino = m.CACHE / "invertidos" / f"{rec['id']}_{int(round(a * 1000))}_{n}.mp4"
    if destino.exists(): return destino
    destino.parent.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp(prefix="inv_", dir=str(destino.parent)))
    try:
        # trozos que caben en unos 600 MB de fotogramas descodificados
        por_foto = max(1, md["ancho"] * md["alto"] * (3 if md.get("hdr") else 1.5))
        k = max(4, min(int(fps * 4), int(6e8 // por_foto)))
        trozos = []
        for i in range(0, n, k):
            c = min(k, n - i); f = tmp / f"t{i:07d}.mp4"
            # -ss en la entrada es exacto al recodificar; trim deja justo c fotogramas, y reverse les da la vuelta
            m.ffmpeg(["-ss", f"{a + i / fps:.6f}", "-t", f"{(c + 2) / fps:.6f}", "-i", f"file:{rec['ruta']}", "-map", "0:v:0",
                      "-vf", f"fps={fps},trim=end_frame={c},setpts=PTS-STARTPTS,reverse", "-fps_mode", "cfr", "-r", f"{fps}"]
                     + _codificar(md) + ["-an", f"file:{f}"], f"invertir {i // k + 1} de {math.ceil(n / k)}")
            trozos.append(f)
        lista = tmp / "lista.txt"
        lista.write_text("".join(f"file '{t.as_posix()}'\n" for t in reversed(trozos)), encoding="utf-8")
        salida = tmp / "salida.mp4"
        audio = rec.get("audio")
        if audio and md.get("tiene_audio") and Path(audio).exists():
            # el WAV del motor va alineado al vídeo, así el sonido invertido cae en su fotograma
            m.ffmpeg(["-f", "concat", "-safe", "0", "-i", f"file:{lista}", "-ss", f"{a:.6f}", "-t", f"{n / fps:.6f}", "-i", f"file:{audio}",
                      "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-af", "areverse,apad", "-t", f"{n / fps:.6f}",
                      "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", f"file:{salida}"], "invertir, unir")
        else:
            m.ffmpeg(["-f", "concat", "-safe", "0", "-i", f"file:{lista}", "-c:v", "copy", "-movflags", "+faststart", f"file:{salida}"], "invertir, unir")
        os.replace(salida, destino)
        return destino
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def escenas(m, rec, umbral=0.32, minimo=0.6):
    """Los instantes (segundos del motor, 0 es el primer fotograma) donde cambia el plano"""
    fuente = rec.get("proxy") if rec.get("proxy") and Path(rec["proxy"]).exists() else rec["ruta"]
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-v", "info", "-i", f"file:{fuente}", "-an", "-map", "0:v:0",
                        "-vf", f"scale=-2:270,select='eq(n\\,0)+gt(scene\\,{umbral})',metadata=print", "-f", "null", "-"],
                       capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=1800)
    if r.returncode: raise RuntimeError("ffmpeg no pudo leer el vídeo. " + r.stderr[-300:])
    ts = [float(x) for x in re.findall(r"pts_time:([-\d.]+)", r.stderr)]
    if not ts: return []
    cero, dur = ts[0], float(rec["medidas"]["duracion"])
    cortes = []
    for t in ts[1:]:
        t -= cero
        # nada de planos de menos de minimo segundos (un destello o un movimiento brusco no son un corte)
        if t < minimo or t > dur - minimo or (cortes and t - cortes[-1] < minimo): continue
        cortes.append(round(t, 4))
    return cortes


def caras(m, rec, a, b, cada=0.25):
    """La cara más grande en muestras cada `cada` segundos del tramo [a, b): [[t, [x, y, w, h] o None], ...] en fracción
    de la imagen como se ve. Sin modelo u OpenCV, None con el motivo"""
    import efectos_caras as ec
    if not ec.MODELO.exists(): return None, "Falta el modelo de caras (YuNet)"
    fuente = rec.get("proxy") if rec.get("proxy") and Path(rec["proxy"]).exists() else rec["ruta"]
    a = max(0.0, float(a)); b = min(float(rec["medidas"]["duracion"]), float(b))
    cada = max(0.1, float(cada))
    if (b - a) / cada > 900: cada = (b - a) / 900          # como mucho 900 muestras
    tmp = Path(tempfile.mkdtemp(prefix="lua_seguir_"))
    try:
        m.ffmpeg(["-ss", f"{a:.6f}", "-t", f"{b - a:.6f}", "-i", f"file:{fuente}", "-an", "-vf", f"fps=1/{cada:.6f}:round=down,scale=640:-2",
                  "-start_number", "0", f"file:{tmp / '%05d.png'}"], "seguir a la persona")
        imgs = sorted(tmp.glob("*.png"))
        if not imgs: return [], None
        r = subprocess.run([ec._python(), "-X", "utf8", os.path.abspath(ec.__file__), "--detectar", str(ec.MODELO), str(tmp)],              # la carpeta: con cientos de rutas no cabe en la orden
                           capture_output=True, text=True, encoding="utf-8", timeout=1800)
        if r.returncode: return None, "No se pudo buscar la cara. " + r.stderr[-200:]
        cajas = json.loads(r.stdout.strip().splitlines()[-1])
        return [[round(a + i * cada, 4), c] for i, c in enumerate(cajas)], None
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def registrar(app, principal):
    from fastapi import APIRouter
    from fastapi.responses import JSONResponse
    from starlette.concurrency import run_in_threadpool
    m = principal
    rutas = APIRouter()

    @rutas.post("/api/tiempo/invertir")
    async def api_invertir(cuerpo: dict):
        """{rid, a, b} -> el medio invertido, preparado como los importados (id, nombre, ruta, medidas)"""
        def hacer():
            rec = _rec(m, cuerpo["rid"])
            if rec["medidas"].get("tipo") != "video": raise RuntimeError("Solo se invierte un vídeo")
            with _cerrojo_inv:
                ruta = invertir(m, rec, cuerpo.get("a", 0), cuerpo.get("b", rec["medidas"]["duracion"]))
                with m._cerrojo: return m.preparar(str(ruta))
        try:
            m.log("invertir", cuerpo)
            return await run_in_threadpool(hacer)
        except Exception as e:
            m.log("invertir falló", e)
            return JSONResponse({"error": str(e)}, status_code=500)

    @rutas.post("/api/tiempo/escenas")
    async def api_escenas(cuerpo: dict):
        """{rid, umbral?} -> {cortes: [segundos]}"""
        try:
            rec = _rec(m, cuerpo["rid"])
            return {"cortes": await run_in_threadpool(escenas, m, rec, float(cuerpo.get("umbral") or 0.32))}
        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)

    @rutas.post("/api/tiempo/caras")
    async def api_caras(cuerpo: dict):
        """{rid, a, b, cada?} -> {muestras: [[t, caja o null]]} o {muestras: null, motivo}"""
        import funciones
        if not funciones.hay("caras"): return JSONResponse({"error": funciones.falta("caras")}, status_code=501)
        try:
            rec = _rec(m, cuerpo["rid"])
            mu, motivo = await run_in_threadpool(caras, m, rec, cuerpo.get("a", 0), cuerpo.get("b", rec["medidas"]["duracion"]), cuerpo.get("cada") or 0.25)
            return {"muestras": mu, **({"motivo": motivo} if motivo else {})}
        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)

    app.include_router(rutas)
