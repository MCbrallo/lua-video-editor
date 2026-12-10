# Lua · ventana. Arranca el servidor en un puerto libre de 127.0.0.1 y abre la interfaz en WebView2 con pywebview.
# La página se sirve siempre por http y nunca como archivo, porque WebCodecs solo existe en un contexto seguro
# (LECCIONES 1).
#   python ventana.py                         abre el editor
#   python ventana.py --prueba etapa0 --ruta R --ruta2 R2 [--oculta]   pasa la prueba y se cierra
#   python ventana.py --depurar               abre WebView2 con puerto de depuración 9222 (pruebas con clics)
import os, sys, json, time, socket, secrets, subprocess, threading, argparse, urllib.parse

os.environ.setdefault("LUA_TOKEN", secrets.token_urlsafe(24))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ventana_sitio                   # lo primero: marca el principio del arranque
import webview
# La ventana ya no carga el servidor. `principal` es aquí solo rutas.py (dónde vive cada cosa y el registro,
# sin nada pesado). El servidor arranca en su propio proceso (servidor.py) mientras esta ventana se abre. Solo
# --prueba y --render, que cierran la ventana desde el servidor, lo llevan dentro y sustituyen este nombre en main()
import rutas as principal
# Con pythonw no hay consola. Los errores van a cache\ventana.log en lugar de perderse
if sys.stdout is None or sys.stderr is None:
    sys.stdout = sys.stderr = open(principal.CACHE / "ventana.log", "a", encoding="utf-8", buffering=1)


def oscuro_windows():
    """El modo de color de las apps de Windows (Lua sigue a Windows si no se elige otro)"""
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize") as k:
            return winreg.QueryValueEx(k, "AppsUseLightTheme")[0] == 0
    except OSError:
        return False


def dar_argumentos(args):
    """Los argumentos del navegador. 7/12: desde WebView2 150, si el programa corre como administrador, Windows no hace
    caso a WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS. pywebview pega REMOTE_DEBUGGING_PORT tal cual en los argumentos que da por
    la API de WebView2, que sí valen siempre, y detrás del puerto van los demás. Solo las ventanas de pruebas llevan puerto"""
    puerto = next((x for x in args if x.startswith("--remote-debugging-port=")), None)
    if puerto:
        os.environ.pop("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", None)
        webview.settings["REMOTE_DEBUGGING_PORT"] = " ".join([puerto.split("=", 1)[1]] + [x for x in args if x is not puerto])
    else: os.environ["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = " ".join(args)


def puerto_libre():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p


class Puente:
    """Lo que la página pide al sistema y el navegador no puede hacer. Lo expone pywebview como window.pywebview.api.
    La ventana va en `_w`: pywebview recorre los atributos públicos del puente y con la ventana entra en bucle por
    sus objetos nativos y deja colgado el servidor."""
    def __init__(s): s._w = None; s._ampliar = False

    def ampliacion(s):
        """La ampliación que tiene puesta la ventana ahora. Sigue puesta al recargar la página, así que la página la
        pregunta al empezar en vez de suponer el 100 %"""
        if not s._ampliar or s._w is None or getattr(s._w, "native", None) is None: return 1
        try:
            from System import Func, Double
            f = s._w.native
            return float(f.Invoke(Func[Double](lambda: f.browser.webview.ZoomFactor)))
        except Exception:
            return 1

    def ampliar(s, z):
        """3/12: amplía toda la interfaz, como el zoom del navegador (ZoomFactor de WebView2). La página decide cuánto
        (apariencia.ts) para que Lua se vea igual de proporcionada en cualquier pantalla. Solo en la ventana normal:
        las de pruebas miden a su tamaño exacto. Devuelve lo que quedó puesto (1 si no se puede)"""
        if not s._ampliar or s._w is None or getattr(s._w, "native", None) is None: return 1
        z = max(0.5, min(3.0, float(z)))
        try:
            from System import Action
            f = s._w.native
            def poner():
                wv = f.browser.webview
                # con Ctrl y la rueda el zoom cambiaría sin que la página lo sepa: lo lleva Preferencias
                try: wv.CoreWebView2.Settings.IsZoomControlEnabled = False
                except Exception: pass
                wv.ZoomFactor = z
            f.Invoke(Action(poner))
            return z
        except Exception:
            return 1

    def elegir_archivos(s, tipo="medios"):
        import webview
        filtros = {"medios": ("Vídeo audio e imágenes (*.mp4;*.mov;*.mkv;*.webm;*.m4v;*.mp3;*.wav;*.flac;*.m4a;*.aac;*.ogg;*.jpg;*.jpeg;*.png;*.webp)", "Todo (*.*)"),
                   "imagenes": ("Imágenes (*.jpg;*.jpeg;*.png;*.webp;*.bmp;*.gif)", "Todo (*.*)"),
                   "audio": ("Audio (*.mp3;*.wav;*.flac;*.m4a;*.aac;*.ogg;*.opus)", "Todo (*.*)")}.get(tipo, ("Todo (*.*)",))
        r = s._w.create_file_dialog(webview.FileDialog.OPEN, allow_multiple=True, file_types=filtros)
        return list(r or [])

    def elegir_carpeta(s, inicial=""):
        """Una carpeta (recoger archivos, buscar un medio perdido). Vacío si se cancela"""
        import webview
        r = s._w.create_file_dialog(webview.FileDialog.FOLDER, directory=inicial if inicial and os.path.isdir(inicial) else "")
        return (r[0] if isinstance(r, (list, tuple)) else r) or ""

    def elegir_uno(s, inicial=""):
        """Un archivo cualquiera, empezando en `inicial` si existe (reubicar un medio perdido)"""
        import webview
        d = inicial if inicial and os.path.isdir(inicial) else ""
        r = s._w.create_file_dialog(webview.FileDialog.OPEN, directory=d, allow_multiple=False)
        return (r[0] if r else "") or ""

    def rutas_soltadas(s, nombres):
        """Las rutas completas de los archivos soltados, por su nombre (ver soltar). WebView2 las da un momento después"""
        from webview.dom import _dnd_state
        import urllib.parse as up
        fin, out, quedan = time.time() + 1.5, [], list(nombres or [])
        while quedan and time.time() < fin:
            for n in list(quedan):
                par = next((x for x in _dnd_state["paths"] if up.unquote(x[0]) == n), None)
                if par: _dnd_state["paths"].remove(par); out.append(up.unquote(par[1])); quedan.remove(n)
            if quedan: time.sleep(0.03)
        return out

    def mostrar_en_carpeta(s, ruta):
        """Abre el Explorador con el archivo seleccionado, o dentro si es una carpeta. Solo rutas de Lua."""
        p = os.path.abspath(ruta)
        if not any((os.path.normcase(p) + os.sep).startswith(os.path.normcase(str(r)).rstrip(os.sep) + os.sep) for r in {principal.RAIZ, principal.DATOS, *_carpeta_revision()}): return False
        subprocess.Popen(["explorer", p] if os.path.isdir(p) else ["explorer", "/select,", p]); return True


def _carpeta_revision():
    try: c = json.loads((principal.DATOS / "ajustes.json").read_text(encoding="utf-8")).get("carpeta_revision")
    except (OSError, ValueError): c = ""
    return [c] if c else []


def soltar(w):
    """Arrastrar archivos del Explorador sobre la ventana da sus rutas completas.
    4/12: antes se escuchaban dragover y drop del documento con los eventos del DOM de pywebview. pywebview convierte
    cada evento entero a JSON y lo manda a Python, y dragover salta sin parar mientras se arrastra: soltar un recurso
    tardaba 3 a 4 s y arrastrar iba a tirones. Además se volvían a apuntar en cada carga de la página, y se sumaban.
    Ahora la página escucha ella misma (main.tsx). Solo cuando lo soltado son archivos manda los archivos a WebView2
    (FilesDropped, que pywebview ya sabe traducir a rutas) y pide las rutas con Puente.rutas_soltadas"""
    from webview.dom import _dnd_state
    _dnd_state["num_listeners"] = max(1, _dnd_state.get("num_listeners", 0))


def al_frente(w):
    """Solo para las pruebas (--depurar). WebView2 tira los clics y las teclas que manda la prueba si la ventana no
    tiene el foco de Windows, y Windows no deja que una ventana nueva se lo quite a otra (CapCut). Se pide el
    foco uniendo un momento la entrada de este hilo a la de la ventana que lo tiene."""
    try:
        import ctypes
        u, k = ctypes.windll.user32, ctypes.windll.kernel32
        h = int(w.native.Handle.ToInt64())
        fg = u.GetForegroundWindow()
        if fg == h: return
        t_fg, t_yo = u.GetWindowThreadProcessId(fg, None), k.GetCurrentThreadId()
        u.AttachThreadInput(t_yo, t_fg, True)
        u.ShowWindow(h, 3); u.BringWindowToTop(h); u.SetForegroundWindow(h); u.SetFocus(h)
        u.AttachThreadInput(t_yo, t_fg, False)
        principal.log("ventana de prueba al frente", u.GetForegroundWindow() == h)
    except Exception as e:
        principal.log("no he podido poner la ventana de prueba al frente", e)


def sin_barra(w):
    """Render de la revisión: quita la ventana de la barra de tareas (estilo de ventana de herramientas) sin darle el foco"""
    try:
        import ctypes
        u = ctypes.windll.user32; h = int(w.native.Handle.ToInt64())
        GWL_EXSTYLE, TOOL, APP = -20, 0x80, 0x40000
        u.ShowWindow(h, 0)                                                   # oculta un momento para que la barra se entere
        u.SetWindowLongW(h, GWL_EXSTYLE, (u.GetWindowLongW(h, GWL_EXSTYLE) | TOOL) & ~APP)
        u.ShowWindow(h, 4)                                                   # SW_SHOWNOACTIVATE, sin quitar el foco a nadie
    except Exception as e:
        principal.log("render de la revisión: no he podido quitar la ventana de la barra", e)


def servidor_aparte(puerto):
    """Lanza servidor.py en otro proceso (Lua.exe hace de Python cuando recibe argumentos) y devuelve su Popen.
    Sin ventana de consola, con su salida de errores a cache/servidor.log"""
    os.environ["LUA_T0"] = repr(ventana_sitio.T0)          # sus tiempos de arranque cuentan desde el nuestro
    cmd = [sys.executable, "-X", "utf8", os.path.join(os.path.dirname(os.path.abspath(__file__)), "servidor.py"),
           "--puerto", str(puerto), "--padre", str(os.getpid())]
    err = open(principal.CACHE / "servidor.log", "a", encoding="utf-8", buffering=1)
    return subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=err, creationflags=0x08000000)


def espera_html(url, fondo):
    """La ventana nace ya, con el color de fondo de Windows, y sondea el puerto del servidor hasta que contesta. Entonces
    pasa a la interfaz. Así WebView2 no ve nunca un «no se puede conectar» si el servidor tarda más que la ventana.
    no-cors: basta con que conteste algo, no hace falta leerlo"""
    return ("<!doctype html><meta charset=utf-8><body style=\"margin:0;background:" + fondo + "\"><script>"
            "const u=" + json.dumps(url) + ";let n=0;"
            "(function s(){fetch(u.split('#')[0],{mode:'no-cors',cache:'no-store'}).then(()=>location.replace(u),()=>{"
            "if(++n>1500){document.body.style.cssText+=';color:#8a93a0;font:15px sans-serif;padding:28px';"
            "document.body.textContent='Lua no ha podido arrancar su servidor. Cierra la ventana y vuelve a abrirla.';}"
            "else setTimeout(s,50);});})();</script>")


def main():
    global principal
    ap = argparse.ArgumentParser()
    ap.add_argument("--prueba"); ap.add_argument("--ruta", action="append", default=[])
    ap.add_argument("--oculta", action="store_true"); ap.add_argument("--depurar", action="store_true")
    # El editor entero en una ventana fuera de la pantalla, con el puerto 9224, para que un agente saque capturas de
    # la interfaz sin tapar ni quitar el foco al usuario (el análisis de UX). Se pinta aunque no se vea
    ap.add_argument("--capturas", action="store_true")
    a = ap.parse_args()
    # el servidor va dentro (como antes) en las pruebas, que cierran la ventana desde el servidor, y con LUA_SERVIDOR_JUNTO=1
    junto = bool(a.prueba) or os.environ.get("LUA_SERVIDOR_JUNTO") == "1"
    if junto:
        import uvicorn, principal as _principal
        principal = _principal
    # Es un editor: el audio tiene que poder sonar sin esperar a un clic (LECCIONES 2)
    args = ["--autoplay-policy=no-user-gesture-required"]
    if a.depurar: args.append("--remote-debugging-port=9222")
    # LUA_CAPTURAS_N=2 abre una segunda ventana de pruebas (puerto 9225, su propia carpeta de WebView2), para
    # probar dos ventanas a la vez
    elif a.capturas: args += [f"--remote-debugging-port={9223 + int(os.environ.get('LUA_CAPTURAS_N', '1'))}", "--disable-background-timer-throttling"]
    # La ventana normal ya no abre ningún puerto de depuración. La IA entra por el servidor, con permiso y código (srv_puerta.py)
    # Una prueba corre mientras el usuario usa el PC. Si la ventana queda detrás de otra, Windows la da por tapada,
    # WebView2 la duerme y se pierden los clics que manda la prueba. Las pruebas no se duermen
    if a.depurar or a.prueba or a.capturas:
        args += ["--disable-features=CalculateNativeWinOcclusion", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding"]
    dar_argumentos(args)
    if (a.capturas or a.depurar or a.prueba) and not os.environ.get("LUA_CON_PUERTA"): os.environ["LUA_SIN_PUERTA"] = "1"   # no pisan la de la ventana normal
    p = puerto_libre()
    hijo = None
    if junto:
        srv = uvicorn.Server(uvicorn.Config(principal.app, host="127.0.0.1", port=p, log_level="warning"))
        threading.Thread(target=srv.run, daemon=True).start()
        while not srv.started: time.sleep(0.05)
        ventana_sitio.marca(principal, "servidor listo")
        # Calienta lo que la primera petición paga: la tabla de tipos de archivo (mimetypes.init tarda de 0,7 a 1,3 s la primera vez)
        def _calentar():
            try:
                import mimetypes
                mimetypes.init(); mimetypes.guess_type("calentar.mp4")
            except Exception:
                pass
        threading.Thread(target=_calentar, daemon=True, name="calentar").start()
    else:
        hijo = servidor_aparte(p)
        ventana_sitio.marca(principal, "servidor lanzado")
    q = ""
    if a.prueba:
        q = "?" + urllib.parse.urlencode([("prueba", a.prueba)] + [("ruta", r) for r in a.ruta])
    elif os.environ.get("LUA_SIN_NVIDIA"): q = "?sin_gpu"       # para probar Lua como en un PC sin tarjeta
    url = f"http://127.0.0.1:{p}/{q}#t={os.environ['LUA_TOKEN']}"
    principal.log("Lua en", f"http://127.0.0.1:{p}/", "(servidor en otro proceso)" if hijo else "(servidor dentro)")
    # con el servidor aparte la ventana empieza por una página de espera y pasa a la interfaz cuando el puerto contesta
    def contenido(fondo): return dict(url=url) if junto else dict(html=espera_html(url, fondo))
    puente = Puente()
    if a.capturas:
        w = webview.create_window("Lua · capturas", **contenido("#FFFFFF"), width=1600, height=900, x=-32000, y=-32000, min_size=(1180, 720),
                                  focus=False, background_color="#FFFFFF", js_api=puente)
        w.events.shown += lambda: sin_barra(w)
    else:
        # la del usuario vuelve con su tamaño y su sitio; las pruebas abren siempre igual, maximizadas
        normal = not (a.oculta or a.depurar or a.prueba)
        if normal: ventana_sitio.id_de_app()
        sitio = ventana_sitio.opciones(principal) if normal else dict(width=1440, height=900, maximized=not a.oculta)
        w = webview.create_window("Lua", **contenido(("#0B0E12" if oscuro_windows() else "#EEF1F4") if normal else "#FFFFFF"), min_size=(1180, 720), hidden=a.oculta,
                              # El fondo del color de Windows, como la Luna de Lua.exe, sin un blanco entre una y otra
                              background_color=("#0B0E12" if oscuro_windows() else "#EEF1F4") if normal else "#FFFFFF", js_api=puente, **sitio,
                              # la ventana de una prueba va encima de todo: tapada por otra (CapCut a pantalla completa), WebView2
                              # no recibe los clics que manda la prueba
                              on_top=a.depurar)
    puente._w = w
    puente._ampliar = not (a.capturas or a.oculta or a.depurar or a.prueba) or os.environ.get("LUA_AMPLIAR") == "1"   # 1: para probarla en la de capturas
    if not a.capturas and not (a.oculta or a.depurar or a.prueba):
        w.events.shown += lambda: ventana_sitio.al_mostrar(w, principal)
        w.events.closing += lambda: ventana_sitio.al_cerrar(w, principal)
        cargas = [0]
        def _cargada():
            # con el servidor aparte la primera carga es la página de espera
            cargas[0] += 1
            if cargas[0] >= (1 if junto else 2): ventana_sitio.marca(principal, "página cargada")
        w.events.loaded += _cargada
    soltar(w)
    if a.depurar: w.events.loaded += lambda: threading.Timer(0.5, al_frente, (w,)).start()
    if junto: principal.AL_TERMINAR.append(lambda: w.destroy())
    # Dos ventanas con la misma carpeta de WebView2 comparten el navegador y la segunda pierde sus argumentos (el
    # puerto de depuración). Las pruebas usan otra carpeta para poder correr con el editor del usuario abierto
    carpeta = ("webview_capturas" + ("" if os.environ.get("LUA_CAPTURAS_N", "1") == "1" else os.environ["LUA_CAPTURAS_N"])) if a.capturas else "webview_pruebas" if (a.depurar or a.prueba) else "webview"
    if hijo:
        # si el servidor se cae con la ventana abierta, que quede apuntado (su error va a cache\servidor.log)
        def _vigilar():
            c = hijo.wait()
            if not cerrando[0]: principal.log("servidor: se ha parado con la ventana abierta, código", c)
        cerrando = [False]
        threading.Thread(target=_vigilar, daemon=True, name="vigilar-servidor").start()
    webview.start(gui="edgechromium", private_mode=False, storage_path=str(principal.CACHE / carpeta))
    if hijo and hijo.poll() is None:
        cerrando[0] = True
        hijo.terminate()
        try: hijo.wait(5)
        except subprocess.TimeoutExpired: hijo.kill()


if __name__ == "__main__":
    main()
