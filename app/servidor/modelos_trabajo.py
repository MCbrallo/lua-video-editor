# Lua · funciones con modelos, el proceso que hace el trabajo. Corre aparte, con el Python que tenga
# numpy, OpenCV y onnxruntime (el de Lua, app\python) o con torch (el music-env, para RIFE). El servidor de
# la ventana no importa nada de esto: lanza este archivo con el Python que pida cada tarea y lee una
# línea JSON por avance. La cámara lenta suave solo necesita numpy y torch; lo demás, numpy y OpenCV u onnxruntime.
#   python modelos_trabajo.py <orden> <pedido.json>
# Órdenes: sonda, variante (parpadeo, ruido, estabilizar y cámara lenta suave), fondo (máscara de persona), seguir
# (seguimiento de una zona) y color (estadística para igualar clips). Lo que sale va a la carpeta del pedido.
# Modelos, todos de licencia libre para uso comercial (app/LICENCIAS/modelos.txt):
#   MODNet (Apache 2.0), BiRefNet lite (MIT), Practical-RIFE 4.25 (MIT), ViT tracker de opencv_zoo (Apache 2.0).
# Los pesos se bajan la primera vez a app/modelos. LUA_MODELOS_FALSO=1 usa dobles sin pesos (la maqueta).
import os, sys, json, math, time, shutil, zipfile, subprocess, urllib.request
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))        # el Python de Lua va cerrado a sus carpetas
import codificadores as _cod
from disco import cambiar

APP = Path(__file__).resolve().parent.parent
MODELOS = APP / "modelos"
FALSO = bool(os.environ.get("LUA_MODELOS_FALSO"))
SIN_GPU = bool(os.environ.get("LUA_SIN_GPU"))
HF = "https://huggingface.co"

# nombre -> (archivo en app/modelos, url, MB aproximados)
PESOS = {
    "rife": ("rife_v4.25.zip", f"{HF}/Bash2X/RIFE-Models/resolve/main/RIFE_v4.25.zip", 25),
}


def decir(**k):
    print(json.dumps(k, ensure_ascii=False), flush=True)


def avance(x, fase):
    decir(avance=round(max(0.0, min(0.999, x)), 4), fase=fase)


# ------------------------------------------------------------------ pesos
def pesos(nombre, desde=0.0, hasta=0.05):
    """El archivo del modelo, bajado la primera vez (a .part y luego renombrado: a medias nunca se toma por hecho)"""
    archivo, url, mb = PESOS[nombre]
    p = MODELOS / archivo
    if p.exists(): return p
    MODELOS.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(p.suffix + ".part")
    avance(desde, f"Bajando el modelo, unos {mb} MB. Solo la primera vez")
    req = urllib.request.Request(url, headers={"User-Agent": "Lua"})
    with urllib.request.urlopen(req, timeout=60) as r, open(tmp, "wb") as f:
        total = int(r.headers.get("Content-Length") or mb * 1e6); n = 0; ult = 0
        while True:
            b = r.read(1 << 20)
            if not b: break
            f.write(b); n += len(b)
            if time.time() - ult > 0.5:
                ult = time.time(); avance(desde + (hasta - desde) * n / total, f"Bajando el modelo, {n / 1e6:.0f} de {total / 1e6:.0f} MB. Solo la primera vez")
    cambiar(tmp, p)
    return p


# ------------------------------------------------------------------ ffmpeg
_cache = {}


def _ffmpeg_tiene(que, buscar):
    k = (tuple(que), buscar)
    if k not in _cache:
        r = subprocess.run(["ffmpeg", "-hide_banner", *que], capture_output=True, text=True, encoding="utf-8", errors="replace")
        _cache[k] = buscar in r.stdout
    return _cache[k]


def hay_vidstab(): return _ffmpeg_tiene(["-filters"], "vidstabtransform")
def hay_rotacion(): return _ffmpeg_tiene(["-h", "full"], "display_rotation")


def hay_nvenc():
    return not SIN_GPU and _cod.hay_nvenc()


def medir(ruta):
    """Ancho y alto codificados (sin girar), giro, cadencia, HDR y transferencia"""
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_streams", "-of", "json", f"file:{ruta}"],
                       capture_output=True, text=True, encoding="utf-8")
    v = json.loads(r.stdout)["streams"][0]
    rot = 0
    for sd in v.get("side_data_list", []):
        if "rotation" in sd: rot = int(sd["rotation"])
    if "rotate" in v.get("tags", {}): rot = -int(v["tags"]["rotate"])
    a, b = (v.get("avg_frame_rate") or v.get("r_frame_rate") or "30/1").split("/")
    fps = float(a) / float(b) if float(b) else 30.0
    trc = v.get("color_transfer") or "bt709"
    return dict(w=int(v["width"]), h=int(v["height"]), rot=rot, fps=fps, hdr=trc in ("arib-std-b67", "smpte2084"), transfer=trc)


def par(x): return max(2, int(round(x / 2)) * 2)


def tam_corto(w, h, corto):
    """Medidas con el lado corto a `corto` (sin agrandar), pares"""
    k = min(1.0, corto / min(w, h))
    return par(w * k), par(h * k)


class Lector:
    """Fotogramas RGB del tramo [a, a+d) de la fuente, a cadencia constante. Sin girar (el giro va como metadato en lo
    que sale) salvo con girar=True (el seguimiento trabaja con la imagen como se ve). `ancho` escala al leer"""

    def __init__(self, ruta, a, d, fps, filtros=(), ancho=None, girar=False, hdr=False, cwd=None):
        import numpy as np
        self.np = np
        info = medir(ruta)
        w, h = info["w"], info["h"]
        if girar and abs(info["rot"]) % 180 == 90: w, h = h, w
        vf = [f"fps={fps:.6f}", *filtros]
        if ancho and ancho < w: h = par(h * ancho / w); w = par(ancho); vf.append(f"scale={w}:{h}:flags=area")
        self.w, self.h, self.prof = w, h, (2 if hdr else 1)
        fmt = "rgb48le" if hdr else "rgb24"
        if hdr: vf.append("scale=in_color_matrix=bt2020:in_range=tv")
        vf.append(f"format={fmt}")
        cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", *([] if girar else ["-noautorotate"]), "-ss", f"{a:.4f}", "-t", f"{d:.4f}",
               "-i", f"file:{ruta}", "-map", "0:v:0", "-vf", ",".join(vf), "-f", "rawvideo", "-pix_fmt", fmt, "-"]
        self.p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, cwd=cwd)
        self.n = w * h * 3 * self.prof

    def __iter__(self):
        np = self.np
        while True:
            b = self.p.stdout.read(self.n)
            if len(b) < self.n: break
            x = np.frombuffer(b, np.uint16 if self.prof == 2 else np.uint8).reshape(self.h, self.w, 3)
            yield x.astype(np.float32) / (65535.0 if self.prof == 2 else 255.0)
        self.cerrar()

    def cerrar(self):
        try: self.p.stdout.close()
        except Exception: pass
        if self.p.poll() is None: self.p.kill()
        self.p.wait()


def _salidas(w, h, hdr, transfer, maestro, proxy, gris=False, cq_m=17, pre=""):
    """Los argumentos de las dos salidas (maestro y vista ligera de 540), como prepara principal.py sus proxies"""
    mw, mh = (tam_corto(w, h, 1080) if gris else (par(w), par(h)))
    pw, ph = tam_corto(w, h, 540)
    if hdr and not gris:
        color = ["-color_primaries", "bt2020", "-color_trc", transfer, "-colorspace", "bt2020nc"]
        cod = ["-c:v", "hevc_nvenc", "-profile:v", "main10", "-preset", "p5", "-rc", "vbr", "-b:v", "0"] if hay_nvenc() else _cod.diez_bits_codigo()
        fmt = "p010le" if hay_nvenc() else "yuv420p10le"
        conv = "scale=out_color_matrix=bt2020:out_range=tv,"
    else:
        color = ["-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"]
        cod = ["-c:v", "h264_nvenc", "-preset", "p5", "-rc", "vbr", "-b:v", "0"] if hay_nvenc() else _cod.h264_codigo("veryfast")
        fmt, conv = "yuv420p", "scale=out_color_matrix=bt709:out_range=tv,"
    calidad = (lambda q: ["-cq", str(q)]) if hay_nvenc() else (_cod.diez_bits_calidad if hdr and not gris else _cod.h264_calidad)
    grafo = f"[0:v]{pre + ',' if pre else ''}split=2[a][b];[a]{conv}scale={mw}:{mh}:flags=bicubic,format={fmt}[m];[b]{conv}scale={pw}:{ph}:flags=bicubic,format={fmt}[p]"
    return ["-filter_complex", grafo,
            "-map", "[m]", *cod, *calidad(cq_m), "-g", "30", "-bf", "0", *color, "-an", f"file:{maestro}",
            "-map", "[p]", *cod, *calidad(23), "-g", "15", "-bf", "0", *color, "-an", f"file:{proxy}"]


class Escritor:
    """Recibe fotogramas RGB (o grises) en coma flotante y escribe maestro y vista ligera a la vez. El giro del original
    va como metadato, así el motor gira lo que sale igual que gira la fuente"""

    def __init__(self, w, h, fps, maestro, proxy, rot=0, hdr=False, transfer="bt709", gris=False):
        import numpy as np
        self.np, self.gris, self.hdr = np, gris, hdr and not gris
        fmt = "gray" if gris else ("rgb48le" if self.hdr else "rgb24")
        rotar = (["-display_rotation", str(rot)] if rot and hay_rotacion() else [])
        cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", fmt, "-s", f"{w}x{h}", "-r", f"{fps:.6f}",
               *rotar, "-i", "-", *_salidas(w, h, hdr, transfer, maestro, proxy, gris)]
        self.p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
        self.n = 0

    def poner(self, x):
        np = self.np
        if self.gris: b = (np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8)
        elif self.hdr: b = (np.clip(x, 0, 1) * 65535 + 0.5).astype("<u2")
        else: b = (np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8)
        self.p.stdin.write(b.tobytes()); self.n += 1

    def cerrar(self):
        self.p.stdin.close()
        err = self.p.stderr.read().decode("utf-8", "replace")
        if self.p.wait(): raise RuntimeError("ffmpeg no pudo escribir. " + err[-600:])


def ffmpeg_avance(cmd, total_s, desde, hasta, fase, cwd=None):
    """ffmpeg con -progress, contando el avance entre desde y hasta"""
    p = subprocess.Popen(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1", *cmd],
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace", cwd=cwd)
    for linea in p.stdout:
        if linea.startswith("out_time_us="):
            try: avance(desde + (hasta - desde) * min(1.0, int(linea.split("=", 1)[1]) / 1e6 / max(0.1, total_s)), fase)
            except ValueError: pass
    err = p.stderr.read()
    if p.wait(): raise RuntimeError("ffmpeg falló. " + err[-600:])


def vista(ruta, rgb, alfa=None):
    """La imagen del avance (360 de alto): lo que se ve, con el fondo quitado sobre un damero gris"""
    import cv2, numpy as np
    h, w = rgb.shape[:2]; k = 360 / h
    x = cv2.resize(rgb, (par(w * k), 360), interpolation=cv2.INTER_AREA)
    if alfa is not None:
        a = cv2.resize(alfa, (x.shape[1], x.shape[0]), interpolation=cv2.INTER_LINEAR)[..., None]
        yy, xx = np.mgrid[0:x.shape[0], 0:x.shape[1]]
        damero = np.where(((yy // 12) + (xx // 12)) % 2 == 0, 0.86, 0.74).astype(np.float32)[..., None]
        x = x * a + damero * (1 - a)
    tmp = str(ruta) + ".tmp.jpg"
    cv2.imencode(".jpg", (np.clip(x[..., ::-1], 0, 1) * 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 82])[1].tofile(tmp)      # OpenCV no escribe en rutas con tildes
    cambiar(tmp, ruta, True)                  # la vista del avance. Si el servidor la está enseñando, se salta
    decir(vista=True)


# ------------------------------------------------------------------ sonda
def sonda(_p=None):
    """Lo que hay en este Python: torch con CUDA, onnxruntime y sus proveedores, OpenCV y sus rastreadores"""
    o = dict(python=sys.executable, falso=FALSO, vidstab=hay_vidstab(), nvenc=hay_nvenc(),
             pesos={k: (MODELOS / v[0]).exists() for k, v in PESOS.items()}, mb={k: v[2] for k, v in PESOS.items()})
    try:
        import numpy; o["numpy"] = numpy.__version__
    except Exception: o["numpy"] = None
    try:
        import cv2; o["cv2"] = cv2.__version__; o["vit"] = hasattr(cv2, "TrackerVit"); o["csrt"] = hasattr(cv2, "TrackerCSRT_create") or hasattr(cv2, "legacy")
    except Exception: o["cv2"] = None
    try:
        import onnxruntime as ort; o["ort"] = ort.get_available_providers()
    except Exception: o["ort"] = []
    try:
        import torch; o["torch"] = torch.__version__; o["cuda"] = torch.cuda.is_available()
        if o["cuda"]: o["gpu"] = torch.cuda.get_device_name(0); o["vram_gb"] = round(torch.cuda.get_device_properties(0).total_memory / 2**30, 1)
    except Exception: o["torch"] = None; o["cuda"] = False
    decir(fin=o)


# ------------------------------------------------------------------ variante: parpadeo, ruido, estabilizar, cámara lenta
def filtros_limpieza(q):
    """Quitar parpadeo y ruido con ffmpeg. deflicker iguala el brillo medio con los vecinos (luces de 50 Hz, timelapse);
    hqdn3d es rápido y nlmeans más fino y lento"""
    f = []
    if q.get("parpadeo"): f.append(f"deflicker=size={int(q['parpadeo'])}:mode=pm")
    r = q.get("ruido") or {}
    n = int(r.get("nivel") or 0)
    if n:
        # Hqdn3d es GPL y el ffmpeg que reparte Lua no lo trae. Sin él, nlmeans con una ventana más pequeña
        if r.get("fino"): f.append(f"nlmeans=s={[0, 1.6, 3.0, 4.5][n]}:p=7:r=9")
        elif not _ffmpeg_tiene(["-filters"], "hqdn3d"): f.append(f"nlmeans=s={[0, 1.6, 3.0, 4.5][n]}:p=5:r=5")
        else: f.append(["", "hqdn3d=2:1.5:4:3", "hqdn3d=4:3:6:4.5", "hqdn3d=7:5:9:7"][n])
    return f


def _vidstab_transform(e, trf):
    s = int(e.get("suavidad") or 15)
    rec = e.get("recorte") or "ampliar"
    zoom = "optzoom=1:zoomspeed=0.2" if rec == "ampliar" else "optzoom=0"
    return f"vidstabtransform=input={trf}:smoothing={s}:{zoom}:crop={'black' if rec == 'negro' else 'keep'}:interpol=bicubic,unsharp=5:5:0.5:3:3:0.3"


def estabilizar_flujo(ruta, a, d, fps, e, filtros, hdr):
    """Estabilizar sin vidstab: el movimiento entre fotogramas con flujo óptico (esquinas de Shi-Tomasi seguidas con
    Lucas-Kanade y una afín parcial), la trayectoria suavizada con una media de `suavidad` fotogramas a cada lado, y
    cada fotograma corregido por la diferencia. Devuelve las matrices (2x3) por fotograma, a la escala completa"""
    import cv2, numpy as np
    L = Lector(ruta, a, d, fps, filtros, ancho=640)
    k = None; prev = None; mov = []
    total = max(1, int(round(d * fps)))
    for i, x in enumerate(L):
        g = cv2.cvtColor((x * 255).astype(np.uint8), cv2.COLOR_RGB2GRAY)
        if prev is None: prev = g; mov.append((0.0, 0.0, 0.0)); continue
        p0 = cv2.goodFeaturesToTrack(prev, maxCorners=300, qualityLevel=0.01, minDistance=20, blockSize=3)
        dx = dy = da = 0.0
        if p0 is not None and len(p0) >= 8:
            p1, st, _ = cv2.calcOpticalFlowPyrLK(prev, g, p0, None)
            ok = st.reshape(-1) == 1
            if ok.sum() >= 8:
                M, _ = cv2.estimateAffinePartial2D(p0[ok], p1[ok], method=cv2.RANSAC)
                if M is not None: dx, dy, da = float(M[0, 2]), float(M[1, 2]), math.atan2(M[1, 0], M[0, 0])
        mov.append((dx, dy, da)); prev = g
        if i % 10 == 0: avance(0.05 + 0.25 * i / total, "Midiendo el movimiento de la cámara")
    k = 640 / L.w if L.w > 640 else 1.0
    m = np.array(mov, np.float64); tray = np.cumsum(m, axis=0)
    r = int(e.get("suavidad") or 15)
    pad = np.pad(tray, ((r, r), (0, 0)), mode="edge")
    suave = np.stack([np.convolve(pad[:, j], np.ones(2 * r + 1) / (2 * r + 1), mode="valid") for j in range(3)], 1)
    corr = suave - tray
    info = medir(ruta)
    W = info["w"]; esc = W / L.w if L.w else 1.0   # el análisis se hizo a 640 de ancho
    Ms = []
    for dx, dy, da in corr:
        c, s = math.cos(da), math.sin(da)
        Ms.append(np.array([[c, -s, dx * esc], [s, c, dy * esc]], np.float32))
    # cuánto ampliar para no ver bordes: el mayor desplazamiento frente al tamaño
    w, h = info["w"], info["h"]
    amp = 1.0
    if (e.get("recorte") or "ampliar") == "ampliar" and len(corr):
        mx = np.abs(corr[:, 0]).max() * esc / w; my = np.abs(corr[:, 1]).max() * esc / h; ma = np.abs(corr[:, 2]).max()
        amp = min(1.25, 1.0 + 2 * max(mx, my) + 2 * math.sin(ma))
    return Ms, amp, k


def rife_modelo():
    """Practical-RIFE 4.25 (MIT) con torch. El .zip de pesos trae su IFNet_HDv3.py y RIFE_HDv3.py, que se cargan tal cual
    con un `model.warplayer` y un `model.loss` propios (los suyos piden torchvision solo para entrenar)"""
    import types, torch, torch.nn as nn, torch.nn.functional as F
    z = pesos("rife", 0.0, 0.05)
    base = MODELOS / "rife"; tl = base / "train_log"
    if not (tl / "flownet.pkl").exists():
        tl.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(z) as Z:
            for n in Z.namelist():
                nombre = Path(n).name
                if nombre in ("flownet.pkl",) or (nombre.endswith(".py") and "__MACOSX" not in n):
                    with Z.open(n) as s, open(tl / nombre, "wb") as d: shutil.copyfileobj(s, d)
        (tl / "__init__.py").touch()
    dev = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    rejillas = {}

    def warp(ten, flujo):
        k = (str(flujo.device), str(flujo.size()))
        if k not in rejillas:
            hor = torch.linspace(-1.0, 1.0, flujo.shape[3], device=dev).view(1, 1, 1, flujo.shape[3]).expand(flujo.shape[0], -1, flujo.shape[2], -1)
            ver = torch.linspace(-1.0, 1.0, flujo.shape[2], device=dev).view(1, 1, flujo.shape[2], 1).expand(flujo.shape[0], -1, -1, flujo.shape[3])
            rejillas[k] = torch.cat([hor, ver], 1).to(dev)
        f = torch.cat([flujo[:, 0:1] / ((ten.shape[3] - 1.0) / 2.0), flujo[:, 1:2] / ((ten.shape[2] - 1.0) / 2.0)], 1)
        g = (rejillas[k] + f).permute(0, 2, 3, 1)
        return F.grid_sample(input=ten, grid=g.to(ten.dtype), mode="bilinear", padding_mode="border", align_corners=True)

    class Nada(nn.Module):
        def __init__(self, *a, **k): super().__init__()
        def forward(self, *a, **k): return 0
    mod = types.ModuleType("model"); wl = types.ModuleType("model.warplayer"); lo = types.ModuleType("model.loss")
    wl.warp = warp
    for n in ("EPE", "SOBEL", "Ternary", "VGGPerceptualLoss", "MeanShift"): setattr(lo, n, Nada)
    lo.__all__ = ["EPE", "SOBEL", "Ternary", "VGGPerceptualLoss", "MeanShift"]
    mod.warplayer, mod.loss = wl, lo
    sys.modules.update({"model": mod, "model.warplayer": wl, "model.loss": lo})
    sys.path.insert(0, str(base))
    from train_log.RIFE_HDv3 import Model          # noqa: E402 (viene en el .zip de los pesos)
    M = Model()
    sd = torch.load(str(tl / "flownet.pkl"), map_location=dev)
    sd = {k.replace("module.", ""): v for k, v in sd.items()}
    falta = M.flownet.load_state_dict(sd, strict=False).missing_keys
    if len(falta) > len(sd) // 2: raise RuntimeError("Los pesos de RIFE no casan con su red")
    M.flownet.to(dev).eval()
    return M, dev


def interpolar(M, dev, I0, I1, ts, escala):
    """Los fotogramas intermedios entre I0 e I1 (H, W, 3 en 0..1) en los instantes ts"""
    import torch, torch.nn.functional as F, numpy as np
    h, w = I0.shape[:2]; tmp = max(128, int(128 / escala))
    ph, pw = ((h - 1) // tmp + 1) * tmp, ((w - 1) // tmp + 1) * tmp
    a = torch.from_numpy(np.ascontiguousarray(I0.transpose(2, 0, 1))).to(dev)[None]
    b = torch.from_numpy(np.ascontiguousarray(I1.transpose(2, 0, 1))).to(dev)[None]
    a = F.pad(a, (0, pw - w, 0, ph - h)); b = F.pad(b, (0, pw - w, 0, ph - h))
    out = []
    with torch.no_grad(), torch.autocast(device_type="cuda", dtype=torch.float16, enabled=dev.type == "cuda"):
        for t in ts:
            r = M.inference(a, b, t, escala)
            out.append(r[0, :, :h, :w].float().clamp(0, 1).permute(1, 2, 0).cpu().numpy())
    return out


def variante(q):
    """Parpadeo y ruido (ffmpeg), estabilizar (vidstab de ffmpeg o flujo óptico de OpenCV) y cámara lenta suave
    (RIFE), en este orden, sobre el tramo [a, b] de la fuente. Sale un vídeo que empieza en a y dura b − a"""
    ruta, a, b, out = q["fuente"], float(q["a"]), float(q["b"]), Path(q["salida"])
    info = medir(ruta); fps = float(q.get("fps") or info["fps"]); d = b - a
    hdr, rot = info["hdr"], info["rot"]
    maestro, proxy = out / "maestro.tmp.mp4", out / "proxy.tmp.mp4"
    filtros = filtros_limpieza(q)
    e = q.get("estabilizar"); lenta = int(q.get("lenta") or 1)
    usar_vidstab = bool(e) and hay_vidstab() and not e.get("flujo")
    if usar_vidstab:
        # pasada 1, el movimiento a un archivo junto al pedido (ruta relativa: el «C:» de Windows rompe el grafo)
        ffmpeg_avance(["-noautorotate", "-ss", f"{a:.4f}", "-t", f"{d:.4f}", "-i", f"file:{ruta}", "-map", "0:v:0",
                       "-vf", ",".join([f"fps={fps:.6f}", *filtros, "vidstabdetect=shakiness=6:accuracy=12:result=movimiento.trf"]), "-f", "null", "-"],
                      d, 0.02, 0.35, "Midiendo el movimiento de la cámara", cwd=str(out))
        filtros = filtros + [_vidstab_transform(e, "movimiento.trf")]
    if lenta <= 1 and not (e and not usar_vidstab):
        # todo en ffmpeg, de una pasada
        # con -noautorotate el giro del original pasa como metadato a lo que sale
        ffmpeg_avance(["-noautorotate", "-ss", f"{a:.4f}", "-t", f"{d:.4f}", "-i", f"file:{ruta}",
                       *_salidas(info["w"], info["h"], info["hdr"], info["transfer"], maestro, proxy, pre=",".join([f"fps={fps:.6f}", *filtros]))], d, 0.35 if usar_vidstab else 0.02, 0.99, "Preparando el clip", cwd=str(out))
    else:
        Ms = None
        if e and not usar_vidstab: Ms, amp, _ = estabilizar_flujo(ruta, a, d, fps, e, filtros, hdr)
        M = dev = None
        if lenta > 1 and not FALSO:
            try: M, dev = rife_modelo()
            except ImportError: raise RuntimeError("Para la cámara lenta suave hace falta torch en el entorno de vídeo")
        L = Lector(ruta, a, d, fps, filtros, hdr=hdr, cwd=str(out))
        E = Escritor(L.w, L.h, fps * lenta, maestro, proxy, rot=rot, hdr=hdr, transfer=info["transfer"])
        total = max(1, int(round(d * fps))); ant = None
        escala = 0.5 if max(L.w, L.h) > 2000 else 1.0       # en 4K, RIFE mide el flujo a media resolución
        base = 0.3 if Ms else 0.06
        if Ms is not None: import cv2, numpy as np     # solo para estabilizar sin vidstab (el entorno de torch no lo lleva)
        for i, x in enumerate(L):
            if Ms is not None and i < len(Ms):
                Mi = Ms[i].copy()
                if amp > 1:       # ampliar desde el centro para que no se vean los bordes
                    C = np.array([[amp, 0, (1 - amp) * L.w / 2], [0, amp, (1 - amp) * L.h / 2]], np.float32)
                    Mi = (np.vstack([C, [0, 0, 1]]) @ np.vstack([Mi, [0, 0, 1]]))[:2].astype(np.float32)
                borde = cv2.BORDER_CONSTANT if (e.get("recorte") == "negro") else cv2.BORDER_REPLICATE
                x = cv2.warpAffine(x, Mi, (L.w, L.h), flags=cv2.INTER_CUBIC, borderMode=borde)
            if lenta > 1 and ant is not None:
                ts = [k / lenta for k in range(1, lenta)]
                medio = [ant * (1 - t) + x * t for t in ts] if FALSO else interpolar(M, dev, ant, x, ts, escala)
                for y in medio: E.poner(y)
            E.poner(x); ant = x
            if i % 5 == 0: avance(base + (0.99 - base) * i / total, "Creando los fotogramas intermedios" if lenta > 1 else "Estabilizando")
        # el último fotograma se repite para que el tramo dure lo mismo (b − a)
        if lenta > 1 and ant is not None:
            for _ in range(lenta - 1): E.poner(ant)
        E.cerrar()
    cambiar(maestro, out / "maestro.mp4"); cambiar(proxy, out / "proxy.mp4")
    (out / "movimiento.trf").unlink(missing_ok=True)
    decir(fin=dict(fps=fps * lenta, a=a, b=b, vidstab=usar_vidstab))


def duracion(s):
    if s < 90: return f"{max(10, round(s / 10) * 10)} s"
    if s < 5400: return f"{round(s / 60)} min"
    return f"{s / 3600:.1f} h".replace(".", ",")


# ------------------------------------------------------------------ fondo: máscara de persona
class Fondo:
    """Máscara de persona por fotograma, con el motor de Lua (motor.py), en la tarjeta que haya o en el procesador. «rapida», MODNet (Apache 2.0),
    hecho para retratos. «fina», BiRefNet lite (MIT), mejor en el pelo y los bordes, reescrito para que quepa en cualquier
    tarjeta (herramientas/modelos/fondo_fino.py). Los dos son componentes que se bajan (componentes.py)"""

    def __init__(self, calidad, modelo=None):
        import numpy as np
        self.np = np; self.calidad = calidad; self.s = None
        if FALSO: return
        import motor
        if calidad == "fina": self.lado = 1024; self.media = np.array([0.485, 0.456, 0.406], np.float32); self.desv = np.array([0.229, 0.224, 0.225], np.float32)
        else: self.lado = 512; self.media = np.array([0.5] * 3, np.float32); self.desv = np.array([0.5] * 3, np.float32)
        self.s = motor.Sesion(modelo, mb=3600 if calidad == "fina" else 500, aviso=lambda t: decir(avance=0.0, fase=t))
        self.ent = self.s.entradas[0]; self.fp16 = "float16" in self.ent.type

    @property
    def motor(self): return f"{'BiRefNet lite' if self.calidad == 'fina' else 'MODNet'} en {self.s.donde if self.s else 'un doble'}"

    def alfa(self, x):
        import cv2
        np = self.np; h, w = x.shape[:2]
        if FALSO:
            # doble para la maqueta: una elipse en el centro, como una persona en un plano medio
            yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
            d = ((xx - w / 2) / (w * 0.28)) ** 2 + ((yy - h * 0.55) / (h * 0.42)) ** 2
            return np.clip((1.15 - d) * 4, 0, 1).astype(np.float32)
        if self.calidad == "fina": tw = th = self.lado
        else:
            k = self.lado / min(w, h); tw, th = max(32, int(round(w * k / 32)) * 32), max(32, int(round(h * k / 32)) * 32)
        y = cv2.resize(x, (tw, th), interpolation=cv2.INTER_AREA)
        y = ((y - self.media) / self.desv).transpose(2, 0, 1)[None].astype(np.float16 if self.fp16 else np.float32)
        r = self.s.correr({self.ent.name: y})[0][0]
        r = r[0] if r.ndim == 3 else r
        r = r.astype(np.float32)
        if r.min() < -0.01 or r.max() > 1.01: r = 1 / (1 + np.exp(-r))     # salida en logits
        return cv2.resize(r, (w, h), interpolation=cv2.INTER_LINEAR)


def fondo(q):
    """La máscara de persona del tramo [a, b], por trozos de `trozo` segundos en la caché. Un trozo hecho no se repite si
    el trabajo se corta y se vuelve a pedir. Sale un vídeo gris (blanco la persona) con las mismas medidas, giro y
    tiempos que la fuente, en dos tamaños (lado corto de 1080 y de 540). Suaviza en el tiempo para que el borde no
    tiemble: donde la máscara cambia poco se mezcla con la anterior, y donde cambia mucho (movimiento) manda la nueva"""
    import numpy as np
    ruta, a, b, out = q["fuente"], float(q["a"]), float(q["b"]), Path(q["salida"])
    info = medir(ruta); fps = float(q.get("fps") or info["fps"])
    T = float(q.get("trozo") or 10.0)
    tro = out / "trozos"; tro.mkdir(exist_ok=True)
    n = max(1, math.ceil((b - a) / T - 1e-6))
    F = Fondo(q.get("calidad") or "rapida", q.get("modelo")); dicho = None
    total = max(1, int(round((b - a) * fps))); hecho = 0; ant = None; ult_vista = ult = 0; t_hecho = None
    for i in range(n):
        t0 = a + i * T; d = min(T, b - t0)
        mm, pp = tro / f"{i:03d}_m.mp4", tro / f"{i:03d}_p.mp4"
        if mm.exists() and pp.exists(): hecho += int(round(d * fps)); ant = None; continue
        L = Lector(ruta, t0, d, fps, ancho=1280, hdr=False)
        E = Escritor(L.w, L.h, fps, tro / f"{i:03d}_m.tmp.mp4", tro / f"{i:03d}_p.tmp.mp4", rot=info["rot"], gris=True)
        for x in L:
            al = F.alfa(x)
            if ant is not None:
                cambio = np.abs(al - ant)
                k = np.clip(cambio * 6, 0, 1)        # 0 donde casi no cambia, 1 donde cambia mucho
                al = al * (0.55 + 0.45 * k) + ant * (0.45 - 0.45 * k)
            ant = al
            E.poner(al); hecho += 1
            if dicho != F.motor: dicho = F.motor; decir(motor=dicho); t_hecho = (time.time(), hecho)     # también si cambia de sitio a medias
            if time.time() - ult > 0.4:
                ult = time.time(); seg = (ult - t_hecho[0]) / max(1, hecho - t_hecho[1]) * (total - hecho)
                avance(0.02 + 0.95 * hecho / total, "Quitando el fondo" + (f", faltan unos {duracion(seg)}" if hecho - t_hecho[1] >= 5 and seg > 20 else ""))
            if time.time() - ult_vista > 1.2:
                ult_vista = time.time(); vista(out / "avance.jpg", x, al)
        E.cerrar()
        cambiar(tro / f"{i:03d}_m.tmp.mp4", mm); cambiar(tro / f"{i:03d}_p.tmp.mp4", pp)
    # los trozos, uno detrás de otro, sin recodificar
    for cual in ("m", "p"):
        lista = out / f"lista_{cual}.txt"
        lista.write_text("".join(f"file 'trozos/{i:03d}_{cual}.mp4'\n" for i in range(n)), encoding="utf-8")
        destino = "maestro" if cual == "m" else "proxy"
        r = subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lista.name, "-c", "copy",
                            f"{destino}.tmp.mp4"], cwd=str(out), capture_output=True, text=True, encoding="utf-8", errors="replace")
        if r.returncode: raise RuntimeError("No pude juntar los trozos. " + r.stderr[-400:])
        cambiar(out / f"{destino}.tmp.mp4", out / f"{destino}.mp4"); lista.unlink(missing_ok=True)
    shutil.rmtree(tro, ignore_errors=True)
    decir(fin=dict(motor=F.motor, fps=fps, a=a, b=b))


# ------------------------------------------------------------------ seguir una zona
def rastreador():
    import cv2
    if hasattr(cv2, "TrackerVit") and not FALSO:
        try:      # el modelo va en el instalador (0,7 MB) y se lee por bytes: OpenCV no abre una ruta con tildes
            import numpy as np
            return cv2.TrackerVit.create(cv2.dnn.readNetFromONNX(np.fromfile(MODELOS / "object_tracking_vittrack_2023sep.onnx", np.uint8))), "ViT de OpenCV"
        except Exception: pass
    for n in ("TrackerCSRT_create", "TrackerKCF_create"):
        if hasattr(cv2, n): return getattr(cv2, n)(), n[7:-7]
        if hasattr(cv2, "legacy") and hasattr(cv2.legacy, n): return getattr(cv2.legacy, n)(), n[7:-7]
    return cv2.TrackerMIL_create(), "MIL"


def seguir(q):
    """Sigue la caja elegida en t0 hacia delante hasta b y hacia atrás hasta a. La caja va en fracción de la imagen como
    se ve (ya girada), igual que la elige el usuario en el visor. Hacia atrás se lee por bloques de 4 s y se recorren al revés"""
    import cv2, numpy as np
    ruta, a, b, t0 = q["fuente"], float(q["a"]), float(q["b"]), float(q["t0"])
    info = medir(ruta); fps = float(q.get("fps") or info["fps"])
    t0 = min(max(a, t0), b - 1 / fps)
    caja = q["caja"]; puntos = {}; nombre = ""
    total = max(1, int(round((b - a) * fps))); hechos = [0]

    def pista(frames, ts, inicial):
        nonlocal nombre
        T, nombre = rastreador()
        h, w = frames[0].shape[:2]
        x, y, cw, ch = inicial
        T.init(frames[0], (int(x * w), int(y * h), max(4, int(cw * w)), max(4, int(ch * h))))
        ultima = inicial
        for j, (fr, t) in enumerate(zip(frames, ts)):
            ok = True
            if j:      # el primero es donde se empieza, con la caja que ya se sabe
                ok, bb = T.update(fr)
                if ok: ultima = [bb[0] / w, bb[1] / h, bb[2] / w, bb[3] / h]
            if round(t, 4) in puntos: continue     # lo que ya siguió la pasada hacia delante se queda
            puntos[round(t, 4)] = [round(t, 4), round(ultima[0] + ultima[2] / 2, 5), round(ultima[1] + ultima[3] / 2, 5),
                                   round(ultima[2], 5), round(ultima[3], 5), 1 if ok else 0]
            hechos[0] += 1
            if hechos[0] % 10 == 0: avance(0.05 + 0.9 * hechos[0] / total, "Siguiendo la zona")
        return ultima

    u8 = lambda x: cv2.cvtColor((x * 255).astype(np.uint8), cv2.COLOR_RGB2BGR)
    # hacia delante, sin guardar más que el fotograma en curso
    L = Lector(ruta, t0, b - t0, fps, ancho=640, girar=True)
    T, nombre = rastreador(); prim = True; ultima = caja; k = 0
    for x in L:
        fr = u8(x); h, w = fr.shape[:2]; t = t0 + k / fps; k += 1
        if prim:
            T.init(fr, (int(caja[0] * w), int(caja[1] * h), max(4, int(caja[2] * w)), max(4, int(caja[3] * h)))); prim = False; ok = True
        else:
            ok, bb = T.update(fr)
            if ok: ultima = [bb[0] / w, bb[1] / h, bb[2] / w, bb[3] / h]
        puntos[round(t, 4)] = [round(t, 4), round(ultima[0] + ultima[2] / 2, 5), round(ultima[1] + ultima[3] / 2, 5), round(ultima[2], 5), round(ultima[3], 5), 1 if ok else 0]
        hechos[0] += 1
        if hechos[0] % 10 == 0: avance(0.05 + 0.9 * hechos[0] / total, "Siguiendo la zona")
    # hacia atrás, por bloques
    fin = t0; ultima = caja
    while fin - a > 0.5 / fps:
        ini = max(a, fin - 4.0)
        fr = [u8(x) for x in Lector(ruta, ini, fin - ini + 1 / fps, fps, ancho=640, girar=True)]
        ts = [ini + j / fps for j in range(len(fr))]
        # el último del bloque es el de `fin`, donde ya se sabe la caja
        ultima = pista(fr[::-1], ts[::-1], ultima)
        fin = ini
    lista = [puntos[k] for k in sorted(puntos)]
    decir(fin=dict(puntos=lista, rastreador=nombre, fps=fps))


# ------------------------------------------------------------------ color
def color(q):
    """Estadística de color de cada clip para igualarlos: media y desviación de L, a y b (Lab) y la saturación media,
    en seis fotogramas repartidos por el tramo, a 256 de ancho"""
    import cv2, numpy as np
    out = []
    for c in q["clips"]:
        ruta, a, b = c["fuente"], float(c["a"]), float(c["b"])
        info = medir(ruta); d = max(0.05, b - a)
        L = Lector(ruta, a, d, max(0.5, 6 / d), ancho=256, hdr=False)
        px, rgb = [], []
        for x in L:
            lab = cv2.cvtColor(x, cv2.COLOR_RGB2Lab).reshape(-1, 3)
            paso = max(1, len(lab) // 8000)
            px.append(lab[::paso])
            # en lineal, sin lo casi negro ni lo quemado, para el balance de blancos (mundo gris)
            lin = np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4).reshape(-1, 3)[::paso]
            y = lin @ np.array([0.2126, 0.7152, 0.0722], np.float32)
            rgb.append(lin[(y > 0.01) & (lin.max(1) < 0.97)])
        if not px: out.append(None); continue
        p = np.concatenate(px); q = np.concatenate(rgb) if rgb else np.zeros((0, 3), np.float32)
        media = (q.mean(0) if len(q) > 50 else np.array([0.18, 0.18, 0.18])).tolist()
        croma = np.hypot(p[:, 1], p[:, 2])
        out.append(dict(L=[float(p[:, 0].mean()), float(p[:, 0].std())], a=[float(p[:, 1].mean()), float(p[:, 1].std())],
                        b=[float(p[:, 2].mean()), float(p[:, 2].std())], croma=float(croma.mean()),
                        bajo=float(np.percentile(p[:, 0], 2)), alto=float(np.percentile(p[:, 0], 98)), rgb=[float(v) for v in media], hdr=info["hdr"]))
    decir(fin=dict(clips=out))


ORDENES = dict(sonda=sonda, variante=variante, fondo=fondo, seguir=seguir, color=color)

if __name__ == "__main__":
    orden = sys.argv[1] if len(sys.argv) > 1 else "sonda"
    pedido = json.load(open(sys.argv[2], encoding="utf-8-sig")) if len(sys.argv) > 2 else {}
    try:
        import motor; motor.con_lua()
        ORDENES[orden](pedido)
    except Exception as e:
        import traceback
        decir(error=str(e)[-600:] or e.__class__.__name__, detalle=traceback.format_exc()[-1500:])
        sys.exit(1)
