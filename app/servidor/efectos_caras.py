# Lua · la cara a los dos lados de un corte, para el Corte suave. Saca con ffmpeg el
# fotograma pedido de cada medio y busca la cara con YuNet (opencv_zoo, MIT, app/modelos y aviso en
# app/LICENCIAS/yunet.txt). El servidor de la ventana no importa OpenCV ni numpy: la búsqueda corre en
# otro proceso con el Python que los tenga, el de Lua.
#   python efectos_caras.py --detectar <modelo> <img1> [<img2> ...]     (lo que lanza el servidor)
import os, sys, json, shutil, tempfile, subprocess
from pathlib import Path

MODELO = Path(__file__).resolve().parent.parent / "modelos" / "face_detection_yunet_2023mar.onnx"
sys.path.insert(0, str(Path(__file__).resolve().parent))        # el Python de Lua va cerrado a sus carpetas
from rutas import python_cv as _python


def detectar(modelo, imagenes):
    """Para cada imagen, la cara más grande como [x, y, ancho, alto] en fracción de la imagen, o None"""
    import cv2, numpy as np
    if len(imagenes) == 1 and os.path.isdir(imagenes[0]): imagenes = sorted(str(p) for p in Path(imagenes[0]).glob("*.png"))
    d = cv2.FaceDetectorYN.create("onnx", np.fromfile(modelo, np.uint8), np.array([], np.uint8), (320, 320), 0.7, 0.3, 50)
    out = []
    for ruta in imagenes:
        img = cv2.imdecode(np.fromfile(ruta, np.uint8), cv2.IMREAD_COLOR) if os.path.exists(ruta) else None      # con tildes en la ruta, imread no abre
        if img is None: out.append(None); continue
        h, w = img.shape[:2]
        d.setInputSize((w, h))
        _, caras = d.detect(img)
        if caras is None or not len(caras): out.append(None); continue
        x, y, cw, ch = max(caras, key=lambda c: c[2] * c[3])[:4]
        out.append([float(x) / w, float(y) / h, float(cw) / w, float(ch) / h])
    return out


def registrar(app, principal):
    from fastapi import APIRouter
    rutas = APIRouter()

    @rutas.post("/api/efectos/caras")
    def api_caras(cuerpo: dict):
        """{ruta, tiempos: [s, ...]} -> {caras: [[x, y, w, h] o null, ...]}. Sin modelo u OpenCV, {caras: null, motivo}"""
        ruta, tiempos = cuerpo.get("ruta"), cuerpo.get("tiempos") or []
        if not ruta or not Path(ruta).exists(): return {"caras": None, "motivo": "No encuentro el archivo del vídeo"}
        if not MODELO.exists(): return {"caras": None, "motivo": "Falta el modelo de caras"}
        tmp = Path(tempfile.mkdtemp(prefix="lua_caras_"))
        try:
            imgs = []
            for i, t in enumerate(tiempos):
                p = tmp / f"{i}.png"
                subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{max(0.0, float(t)):.3f}", "-i", ruta,
                                "-frames:v", "1", "-vf", "scale=640:-2", str(p)], capture_output=True, timeout=60)
                imgs.append(str(p))
            r = subprocess.run([_python(), "-X", "utf8", os.path.abspath(__file__), "--detectar", str(MODELO), *imgs],
                               capture_output=True, text=True, encoding="utf-8", timeout=120)
            if r.returncode: return {"caras": None, "motivo": "No se pudo buscar la cara", "detalle": r.stderr[-400:]}
            return {"caras": json.loads(r.stdout.strip().splitlines()[-1])}
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    app.include_router(rutas)


if __name__ == "__main__" and len(sys.argv) > 2 and sys.argv[1] == "--detectar":
    print(json.dumps(detectar(sys.argv[2], sys.argv[3:])))
