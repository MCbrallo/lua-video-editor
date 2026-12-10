# Lua · foto en 3D, el trabajo pesado. Corre en tools\video\foto3d-env (torch con CUDA y MoGe). De una foto
# saca su geometría con MoGe-2 (Microsoft, licencia MIT en código y pesos, Ruicheng/moge-2-vitl-normal) y deja en la
# carpeta de salida lo que el motor de Lua necesita para mover una cámara dentro de la foto:
#   prof.png        la cercanía (disparidad, 1 cerca y 0 lejos) en 16 bits repartidos en R y G, y en B el borde entre
#                   lo cerca y lo lejos (donde, al mover la cámara, se ve lo que la foto no tenía)
#   fondo.png       la foto con lo de delante quitado en esa franja del borde y rellenado con lo de detrás
#   fondo_prof.png  la cercanía de ese fondo, igual que prof.png
#   normales.png    hacia dónde mira cada superficie, para pasar una luz por la escena
#   info.json       medidas, el campo de visión de la cámara y la cercanía del sujeto (lo que queda quieto)
# Una línea JSON por avance. Uso: python foto3d_trabajo.py <foto> <carpeta de salida>
import sys, os, json, time
os.environ.setdefault("PYTHONIOENCODING", "utf-8")


def decir(**d): print(json.dumps(d, ensure_ascii=False), flush=True)


def rg16(x, b=None):
    """De 0..1 a una imagen RGBA de 8 bits con 16 bits de precisión en R y G (y B si se da)"""
    import numpy as np
    v = np.clip(np.round(x * 65535), 0, 65535).astype(np.uint32)
    out = np.zeros(x.shape + (4,), np.uint8)
    out[..., 0] = (v >> 8).astype(np.uint8); out[..., 1] = (v & 255).astype(np.uint8)
    out[..., 2] = 0 if b is None else np.clip(b * 255, 0, 255).astype(np.uint8); out[..., 3] = 255
    return out


def main(foto, sal):
    import numpy as np, cv2, torch
    t0 = time.time(); os.makedirs(sal, exist_ok=True)
    decir(tipo="paso", texto="Leyendo la foto", pct=2)
    img = cv2.imread(foto, cv2.IMREAD_COLOR)
    if img is None: raise RuntimeError("No puedo leer la foto")
    H, W = img.shape[:2]
    # MoGe trabaja bien hacia 1 megapíxel; la salida se lleva luego al tamaño de la foto (como mucho 2560 de lado)
    k = min(1.0, 2560 / max(W, H)); Wo, Ho = round(W * k), round(H * k)
    if k < 1: img = cv2.resize(img, (Wo, Ho), interpolation=cv2.INTER_AREA)
    rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    decir(tipo="paso", texto="Cargando el modelo de geometría", pct=8)
    from moge.model.v2 import MoGeModel
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    modelo = MoGeModel.from_pretrained("Ruicheng/moge-2-vitl-normal").to(dev).eval()
    decir(tipo="paso", texto="Midiendo la escena", pct=35)
    x = torch.tensor(rgb / 255.0, dtype=torch.float32, device=dev).permute(2, 0, 1)
    with torch.inference_mode():
        r = modelo.infer(x, use_fp16=dev == "cuda")
    prof = r["depth"].float().cpu().numpy(); mascara = r["mask"].cpu().numpy().astype(bool)
    normal = r["normal"].float().cpu().numpy() if "normal" in r else None
    K = r["intrinsics"].float().cpu().numpy()
    del modelo; torch.cuda.empty_cache() if dev == "cuda" else None

    decir(tipo="paso", texto="Preparando las capas", pct=60)
    # cercanía = 1/profundidad, normalizada con percentiles (el cielo y lo inválido, al fondo del todo)
    dis = np.zeros_like(prof)
    ok = mascara & np.isfinite(prof) & (prof > 0)
    dis[ok] = 1.0 / prof[ok]
    lo, hi = np.percentile(dis[ok], 1) if ok.any() else 0, np.percentile(dis[ok], 99.5) if ok.any() else 1
    d = np.clip((dis - lo) / max(1e-6, hi - lo), 0, 1); d[~ok] = 0.0
    d = cv2.bilateralFilter(d.astype(np.float32), 5, 0.05, 3)   # sin escalones de ruido, con los bordes nítidos

    # el borde: un salto de cercanía grande. La franja del lado cercano es lo que la cámara puede destapar
    gx = cv2.Sobel(d, cv2.CV_32F, 1, 0, ksize=3); gy = cv2.Sobel(d, cv2.CV_32F, 0, 1, ksize=3)
    salto = np.hypot(gx, gy)
    borde = (salto > 0.08).astype(np.uint8)
    ancho = max(6, round(0.08 * max(Wo, Ho)))                     # lo que se destapa con el movimiento más grande
    cerca_max = cv2.dilate(d, np.ones((3, 3), np.uint8))
    lejos_min = cv2.erode(d, np.ones((2 * ancho + 1,) * 2, np.uint8))
    zona = cv2.dilate(borde, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * ancho + 1,) * 2))
    cerca = (d - lejos_min) > 0.12                                 # en la zona, lo que está claramente delante
    hueco = (zona.astype(bool) & cerca).astype(np.uint8) * 255
    # un poco más ancho: el borde suavizado de lo de delante, si queda fuera, hace que el relleno lo vuelva a dibujar
    hueco = cv2.dilate(hueco, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * max(3, ancho // 10) + 1,) * 2))

    decir(tipo="paso", texto="Rellenando lo que hay detrás", pct=72)
    # el fondo: el color de detrás entra en el hueco desde fuera (Telea) y su cercanía es la de lo lejano
    # con LaMa (Apache 2.0, big-lama), que inventa textura creíble; si no está, Telea de OpenCV, que difumina.
    # LaMa trabaja a 1024 de lado como mucho y su relleno solo se usa dentro del hueco
    relleno = None
    try:
        from simple_lama_inpainting import SimpleLama
        from PIL import Image as PI
        k2 = min(1.0, 1024 / max(Wo, Ho)); wl, hl = (round(Wo * k2) // 8) * 8, (round(Ho * k2) // 8) * 8
        lama = SimpleLama(torch.device(dev))
        r_l = lama(PI.fromarray(cv2.cvtColor(cv2.resize(img, (wl, hl), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2RGB)),
                   PI.fromarray(cv2.resize(hueco, (wl, hl), interpolation=cv2.INTER_NEAREST)))
        relleno = cv2.resize(cv2.cvtColor(np.array(r_l)[:hl, :wl], cv2.COLOR_RGB2BGR), (Wo, Ho), interpolation=cv2.INTER_CUBIC)
        del lama; torch.cuda.empty_cache() if dev == "cuda" else None
        metodo = "lama"
    except Exception as e:
        decir(tipo="paso", texto=f"Relleno sencillo ({str(e)[:80]})", pct=74)
    if relleno is None:
        paso = 2 if max(Wo, Ho) > 1600 else 1
        pequeña = cv2.resize(img, (Wo // paso, Ho // paso), interpolation=cv2.INTER_AREA) if paso > 1 else img
        hueco_p = cv2.resize(hueco, (Wo // paso, Ho // paso), interpolation=cv2.INTER_NEAREST) if paso > 1 else hueco
        relleno = cv2.inpaint(pequeña, hueco_p, max(3, ancho // (2 * paso)), cv2.INPAINT_TELEA)
        if paso > 1: relleno = cv2.resize(relleno, (Wo, Ho), interpolation=cv2.INTER_CUBIC)
        metodo = "telea"
    fondo = np.where(hueco[..., None] > 0, relleno, img)
    # la cercanía del fondo en el hueco: la de alrededor, extendida hacia dentro (Telea sobre la cercanía), sin pasar
    # nunca por delante de lo que se quitó
    # por filas: a cada punto del hueco, la cercanía de lo que hay a su izquierda o a su derecha fuera del hueco, la más
    # lejana de las dos. Al moverse de lado es lo que se destapa, y un suelo a nivel tiene la misma cercanía en su fila
    h = hueco > 0; cols = np.arange(Wo)[None, :].repeat(Ho, 0)
    izq = np.maximum.accumulate(np.where(~h, cols, -1), axis=1)
    der = np.minimum.accumulate(np.where(~h, cols, Wo)[:, ::-1], axis=1)[:, ::-1]
    filas = np.arange(Ho)[:, None].repeat(Wo, 1)
    L = np.where(izq >= 0, d[filas, np.clip(izq, 0, Wo - 1)], np.inf); R = np.where(der < Wo, d[filas, np.clip(der, 0, Wo - 1)], np.inf)
    d_rell = np.minimum(L, R); d_rell = np.where(np.isfinite(d_rell), d_rell, 0.0).astype(np.float32)
    d_fondo = np.where(h, np.minimum(d_rell, d), d).astype(np.float32)
    d_fondo = np.where(hueco > 0, cv2.GaussianBlur(d_fondo, (0, 0), 3), d_fondo)

    borde_suave = cv2.GaussianBlur(np.maximum(borde.astype(np.float32), (hueco > 0) * 0.5), (0, 0), 1.5)
    cv2.imwrite(os.path.join(sal, "prof.png"), cv2.cvtColor(rg16(d, np.clip(borde_suave * 2, 0, 1)), cv2.COLOR_RGBA2BGRA))
    cv2.imwrite(os.path.join(sal, "fondo_prof.png"), cv2.cvtColor(rg16(d_fondo), cv2.COLOR_RGBA2BGRA))
    cv2.imwrite(os.path.join(sal, "fondo.jpg"), fondo, [cv2.IMWRITE_JPEG_QUALITY, 92])
    if normal is not None:
        n = np.clip((normal * 0.5 + 0.5) * 255, 0, 255).astype(np.uint8)
        cv2.imwrite(os.path.join(sal, "normales.png"), cv2.cvtColor(n, cv2.COLOR_RGB2BGR))
    # el sujeto: la cercanía típica del centro del cuadro, que es lo que queda quieto al moverse
    c = d[Ho // 4: 3 * Ho // 4, Wo // 4: 3 * Wo // 4]
    sujeto = float(np.percentile(c[c > 0], 60)) if (c > 0).any() else 0.5
    fov_x = float(2 * np.degrees(np.arctan(0.5 / max(1e-6, K[0, 0]))))
    info = dict(ancho=Wo, alto=Ho, sujeto=round(sujeto, 4), fov=round(fov_x, 2), hueco=round(float((hueco > 0).mean()), 4), relleno=metodo,
                modelo="moge-2-vitl-normal", dispositivo=dev, segundos=round(time.time() - t0, 1))
    json.dump(info, open(os.path.join(sal, "info.json"), "w"), indent=1)
    decir(tipo="hecho", **info)


if __name__ == "__main__":
    try: main(sys.argv[1], sys.argv[2])
    except Exception as e:
        import traceback; traceback.print_exc()
        decir(tipo="error", error=str(e)[-400:]); sys.exit(1)
