# Lua · maqueta de pruebas. Arranca el servidor real (sin GPU) con la interfaz de app/ui/dist y la abre en
# Chrome sin ventana con una pantalla de referencia (2560x1300 físicos a escala 200 %, 1280x650 CSS). Prepara un proyecto
# de ejemplo con charla_corta (30 s del vídeo de prueba), música y un rótulo, y hace capturas de cada estado.
#   python3 maqueta.py --puerto 8801 --salida /tmp/cap               capturas de todas las escenas
#   python3 maqueta.py --puerto 8802 --ancho 1920 --alto 1080 --escala 1
# Como librería:  with Maqueta(8803) as m: m.demo(); m.foto("x")   (m.pg es la página de Playwright)
import os, sys, json, time, shutil, argparse, subprocess, urllib.request
from playwright.sync_api import sync_playwright

APP = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "app"))
DATOS = os.environ.get("LUA_MAQUETA_DATOS", os.path.join(APP, "..", "maqueta"))      # vídeo y música de prueba, fuera del repositorio
VIDEO = f"{DATOS}/maqueta/charla_corta.mp4"; MUSICA = f"{DATOS}/maqueta/musica_corta.flac"
TOKEN = "maqueta"


class Maqueta:
    def __init__(s, puerto=8801, ancho=1280, alto=650, escala=2, salida="/tmp/capturas", limpio=True, dist=None):
        s.puerto, s.ancho, s.alto, s.escala, s.salida, s.limpio, s.dist = puerto, ancho, alto, escala, salida, limpio, dist
        os.makedirs(salida, exist_ok=True)

    def __enter__(s):
        proy = f"{DATOS}/proyectos_{s.puerto}"
        if s.limpio: shutil.rmtree(proy, ignore_errors=True); shutil.rmtree(f"{DATOS}/biblioteca_{s.puerto}", ignore_errors=True)
        env = dict(os.environ, LUA_HODIE=DATOS, LUA_SIN_GPU="1", LUA_PROYECTOS=proy, LUA_TOKEN=TOKEN, PYTHONPATH=f"{APP}/servidor",
                   LUA_TRANSCRIPCION_FALSA=f"{DATOS}/maqueta/transcripcion_corta.json",
                   LUA_BAIXA_FALSA=MUSICA, LUA_ANALISIS_FALSO=f"{DATOS}/maqueta/analisis_musica.json",
                   LUA_BIBLIOTECA=f"{DATOS}/biblioteca_{s.puerto}", LUA_IMAGENES_FALSAS=f"{DATOS}/maqueta/imagenes", LUA_VOZLOCAL_FALSO="1")
        if s.dist: env["LUA_UI"] = s.dist
        s.srv = subprocess.Popen([sys.executable, "-m", "uvicorn", "principal:app", "--host", "127.0.0.1", "--port", str(s.puerto), "--log-level", "warning"],
                                 cwd=f"{APP}/servidor", env=env, stdout=open(f"/tmp/maqueta_{s.puerto}.log", "w"), stderr=subprocess.STDOUT)
        for _ in range(100):
            try: urllib.request.urlopen(f"http://127.0.0.1:{s.puerto}/"); break
            except Exception: time.sleep(0.2)
        s.pw = sync_playwright().start()
        s.br = s.pw.chromium.launch(channel="chrome", headless=True, args=[
            "--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist"])
        s.ctx = s.br.new_context(viewport=dict(width=s.ancho, height=s.alto), device_scale_factor=s.escala, permissions=["microphone"])
        s.pg = s.ctx.new_page()
        s.errores = []
        s.pg.on("pageerror", lambda e: s.errores.append(str(e)))
        s.pg.on("console", lambda m: m.type == "error" and s.errores.append(m.text))
        s.abrir()
        return s

    def __exit__(s, *a):
        try: s.br.close(); s.pw.stop()
        finally: s.srv.terminate()

    def abrir(s, q=""):
        s.pg.goto(f"http://127.0.0.1:{s.puerto}/?sin_gpu=1{q}#t={TOKEN}")
        s.pg.wait_for_load_state("networkidle")

    def js(s, expr): return s.pg.evaluate(expr)

    def esperar(s, expr, t=120):
        s.pg.wait_for_function(f"() => !!({expr})", timeout=t * 1000)

    def foto(s, nombre, espera=0.4):
        time.sleep(espera)
        ruta = os.path.join(s.salida, nombre + ".png"); s.pg.screenshot(path=ruta); return ruta

    def api(s, ruta, cuerpo=None, metodo=None):
        req = urllib.request.Request(f"http://127.0.0.1:{s.puerto}{ruta}", method=metodo or ("POST" if cuerpo is not None else "GET"),
                                     data=None if cuerpo is None else json.dumps(cuerpo).encode(), headers={"x-token": TOKEN, "content-type": "application/json"})
        return json.load(urllib.request.urlopen(req))

    def P(s): return s.js("window.lua.proyecto()")

    def demo(s):
        """Proyecto nuevo con el vídeo puesto, la música debajo y un rótulo. Deja el editor abierto."""
        s.pg.click("[data-prueba=editar]")
        s.esperar("window.lua && window.lua.proyecto && window.lua.proyecto().id")
        s.js(f"window.luaSoltar({json.dumps([VIDEO, MUSICA])})")
        s.esperar("Object.keys(window.lua.proyecto().recursos).length === 2 && window.lua.importando().length === 0", 600)
        rec = s.P()["recursos"]
        rv = next(k for k, r in rec.items() if r["tipo"] != "audio")
        ra = next(k for k, r in rec.items() if r["tipo"] == "audio")
        s.pg.click(f"[data-prueba=poner-{rv}]"); time.sleep(0.8)
        s.pg.click(f"[data-prueba=poner-{ra}]"); time.sleep(0.8)
        return rv, ra


def construir(dist):
    """Compila la interfaz en una carpeta propia, para que cada proceso de pruebas vea lo suyo sin pisar app/ui/dist. Vite no
    comprueba tipos, así que un error de tipos de otro no frena la compilación (los de sintaxis sí)."""
    r = subprocess.run(["npx", "vite", "build", "--outDir", dist, "--emptyOutDir", "--logLevel", "error"], cwd=f"{APP}/ui", capture_output=True, text=True)
    if r.returncode: raise SystemExit("La compilación falló.\n" + r.stdout[-3000:] + r.stderr[-3000:])
    return dist


ESCENAS = ["inicio", "editor_vacio", "editor", "texto", "musica", "clip", "exportar", "inicio_con_proyectos"]

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--puerto", type=int, default=8801); ap.add_argument("--salida", default="/tmp/capturas")
    ap.add_argument("--ancho", type=int, default=1280); ap.add_argument("--alto", type=int, default=650); ap.add_argument("--escala", type=float, default=2)
    ap.add_argument("--construir", action="store_true", help="compila antes en /tmp/dist_<puerto>")
    a = ap.parse_args()
    dist = construir(f"/tmp/dist_{a.puerto}") if a.construir else None
    with Maqueta(a.puerto, a.ancho, a.alto, a.escala, a.salida, dist=dist) as m:
        m.foto("01_inicio_vacio")
        m.pg.click("[data-prueba=editar]"); m.esperar("window.lua && window.lua.proyecto && window.lua.proyecto().id")
        m.foto("02_editor_vacio")
        m.pg.click("[data-prueba=volver]"); time.sleep(0.5)
        rv, ra = m.demo(); m.foto("03_editor", 2)
        v = [c for c in m.P()["secuencias"][0]["clips"] if c["pista"] == "V1"][0]
        m.pg.click(f"[data-clip='{v['id']}']"); m.foto("04_clip_video")
        m.pg.click(f"[data-clip='{v['id']}']", button="right"); m.foto("05_menu_clip"); m.pg.keyboard.press("Escape")
        m.pg.click("[data-prueba=pest-texto]"); m.foto("06_pestana_texto", 1.5)
        m.pg.click("[data-prueba=estilo-gigante]"); time.sleep(0.6); m.foto("07_rotulo", 1)
        m.pg.click("[data-prueba=pest-musica]"); m.foto("08_pestana_musica")
        m.pg.click("[data-prueba=atajos]"); m.foto("09_atajos"); m.pg.keyboard.press("Escape"); m.pg.mouse.click(5, 300)
        m.pg.click("[data-prueba=exportar]"); m.foto("10_exportar"); m.pg.click("[data-prueba=cancelar-exportar]")
        m.pg.click("[data-prueba=volver]"); time.sleep(0.8); m.foto("11_inicio_con_proyectos", 1)
        print("errores:", m.errores[:8])
