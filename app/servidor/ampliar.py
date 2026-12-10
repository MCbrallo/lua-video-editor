# Lua · ampliar fotos. Real-ESRGAN realesr-general-x4v3 (BSD-3, app/modelos/ampliar_x4.onnx y aviso en
# app/LICENCIAS/real-esrgan.txt) por trozos con solape, con onnxruntime en otro proceso (el servidor de la
# ventana no carga numpy ni OpenCV). La foto ampliada se guarda al lado de las de la biblioteca, en
# Biblioteca\Imágenes, con «_ampliada» en el nombre. Nunca se toca la original.
#   python ampliar.py --ampliar <modelo> <entrada> <salida> <lado_max>        (lo que lanza el servidor)
import os, sys, json, subprocess
from pathlib import Path

MODELO = Path(__file__).resolve().parent.parent / "modelos" / "ampliar_x4.onnx"
sys.path.insert(0, str(Path(__file__).resolve().parent))        # el Python de Lua va cerrado a sus carpetas
from rutas import python_cv as _python


def ampliar(modelo, entrada, salida, lado_max):
    """Amplía por 4 en trozos de 192 px con 16 de solape y deja el resultado con su lado largo en lado_max como mucho"""
    import cv2, numpy as np, motor
    # OpenCV no abre ni guarda rutas con tildes en Windows (Biblioteca\Imágenes): se lee y se escribe por bytes
    img = cv2.imdecode(np.fromfile(entrada, np.uint8), cv2.IMREAD_UNCHANGED)
    if img is None: raise RuntimeError("No puedo leer la imagen")
    alfa = None
    if img.ndim == 2: img = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
    elif img.shape[2] == 4: alfa = img[:, :, 3]; img = img[:, :, :3]
    s = motor.Sesion(modelo, mb=800)
    h, w = img.shape[:2]; T, S = 192, 16
    x = img[:, :, ::-1].astype(np.float32) / 255.0
    out = np.zeros((h * 4, w * 4, 3), np.float32)
    for y0 in range(0, h, T):
        for x0 in range(0, w, T):
            a0, b0 = max(0, y0 - S), max(0, x0 - S); a1, b1 = min(h, y0 + T + S), min(w, x0 + T + S)
            t = x[a0:a1, b0:b1].transpose(2, 0, 1)[None]
            r = s.correr({"entrada": np.ascontiguousarray(t)})[0][0].transpose(1, 2, 0)
            ya, xa = (y0 - a0) * 4, (x0 - b0) * 4
            hh, ww = min(T, h - y0) * 4, min(T, w - x0) * 4
            out[y0 * 4:y0 * 4 + hh, x0 * 4:x0 * 4 + ww] = r[ya:ya + hh, xa:xa + ww]
    out = (np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8)[:, :, ::-1]
    k = min(1.0, lado_max / max(out.shape[:2]))
    if k < 1: out = cv2.resize(out, (round(out.shape[1] * k), round(out.shape[0] * k)), interpolation=cv2.INTER_AREA)
    if alfa is not None:
        a = cv2.resize(alfa, (out.shape[1], out.shape[0]), interpolation=cv2.INTER_CUBIC)
        out = np.dstack([out, a])
    ok, buf = cv2.imencode('.png', out)
    if not ok: raise RuntimeError('No pude guardar la imagen ampliada')
    buf.tofile(salida)
    return {"ancho": int(out.shape[1]), "alto": int(out.shape[0]), "donde": s.donde}


def registrar(app, principal):
    from fastapi import APIRouter
    rutas = APIRouter()

    @rutas.post("/api/imagenes/ampliar")
    def api_ampliar(cuerpo: dict):
        """{ruta, lado?} -> {ruta, ancho, alto}. La guarda en Biblioteca\\Imágenes con «_ampliada» y, si ya existe, la da"""
        ruta = cuerpo.get("ruta"); lado = int(cuerpo.get("lado") or 3840)
        if not ruta or not Path(ruta).exists(): return {"error": "No encuentro la imagen"}
        import funciones, srv_preferencias
        if not funciones.hay("ampliar"): return {"error": funciones.falta("ampliar")}
        if not MODELO.exists(): return {"error": "Falta el modelo para ampliar (app\\modelos\\ampliar_x4.onnx)"}
        destino = principal.BIBLIOTECA / "Imágenes"; destino.mkdir(parents=True, exist_ok=True)
        sal = destino / f"{Path(ruta).stem}_ampliada.png"
        if sal.exists() and sal.stat().st_mtime >= Path(ruta).stat().st_mtime: return {"ruta": str(sal), "ya": True}
        import tarjetas, motor
        sin = []
        while True:             # si la tarjeta se lleva el proceso, otra vez sin ella, como modelos_srv._ejecutar
            r = subprocess.run([_python(), "-X", "utf8", os.path.abspath(__file__), "--ampliar", str(MODELO), str(ruta), str(sal), str(lado)],
                               capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=900,
                               env=dict(os.environ, LUA_MOTOR_TARJETA=srv_preferencias.leer()["tarjeta"], LUA_MOTOR_APUNTES=str(principal.CACHE / "motor.json"), LUA_MOTOR_SIN="|".join(sin)))
            usada = next((json.loads(x)["tarjeta"] for x in reversed(r.stdout.splitlines()) if x.startswith('{"tarjeta"')), None)
            if not r.returncode or not usada or usada in sin: break
            motor._APUNTES = principal.CACHE / "motor.json"; sin.append(usada)
            for t in tarjetas.lista():
                if t["nombre"] == usada: motor.apuntar(MODELO.name, t, f"El proceso se ha cerrado solo ({r.returncode})")
        if r.returncode or not sal.exists(): return {"error": "No se pudo ampliar", "detalle": r.stderr[-500:]}
        return {"ruta": str(sal), **json.loads(r.stdout.strip().splitlines()[-1])}

    app.include_router(rutas)


if __name__ == "__main__" and len(sys.argv) > 5 and sys.argv[1] == "--ampliar":
    print(json.dumps(ampliar(sys.argv[2], sys.argv[3], sys.argv[4], int(sys.argv[5]))))
