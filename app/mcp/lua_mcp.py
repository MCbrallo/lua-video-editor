# Lua · el conector para cualquier IA (servidor MCP). Deja que una IA que no conoce Lua edite con él desde el primer minuto, a la
# vez que el usuario y a la vista. Habla con el Lua que está abierto por su puerta (servidor\srv_puerta.py), que pide el permiso del
# usuario y el código de esa sesión, y usa la misma API con deshacer que la interfaz (ui\src\editor\api_ia.ts). Lo de analizar
# un vídeo de referencia no necesita el editor y corre aquí con ffmpeg.
#
# Por qué pocas herramientas y ricas. Cada herramienta que el agente tiene cargada gasta contexto en cada turno, y una que
# hace un trabajo entero ahorra decenas de llamadas pequeñas. Las respuestas son texto corto o una imagen pequeña, nunca el
# proyecto entero. Las que este Lua no puede hacer no se ofrecen (servidor\funciones.py).
#
# Cómo se conecta un cliente. Vale cualquier app que hable MCP por STDIO. La orden es el Python de Lua con este archivo, y la
# pantalla «Conecta cualquier IA» de Lua da el texto ya hecho para cada app (servidor\srv_conector.py). Para la app de Claude hay
# además una extensión de un clic (app\mcp\conector).
# Protocolo MCP por la entrada y la salida estándar, un JSON por línea (JSON-RPC 2.0). Solo biblioteca estándar.
import os, re, sys, json, time, base64, shutil, hashlib, subprocess, tempfile, urllib.request, urllib.error
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(RAIZ / "app" / "servidor"))
import rutas as R, permisos, funciones                        # noqa: E402  (rutas pone además en el PATH el ffmpeg de Lua)
VERSION = "2025-06-18"
REFS = R.DATOS / "cache" / "referencias"
OCULTO = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def log(*a):
    print(*a, file=sys.stderr, flush=True)


# ------------------------------------------------------------------ Lua por su puerta
class NoPasa(Exception):
    """Un error con su código y su arreglo, que va tal cual a la IA"""
    def __init__(s, codigo, mensaje, arreglo): super().__init__(mensaje); s.plano = dict(codigo=codigo, mensaje=mensaje, arreglo=arreglo)


SIN_PERMISO = ("IA_SIN_PERMISO", "Lua no deja entrar a ninguna IA ahora mismo",
               "Pide al usuario que abra Lua, entre en Conecta cualquier IA y encienda «Dejar que una IA trabaje en Lua». No lo puede encender la IA")


class Editor:
    cliente = ""

    def __init__(s): s.http = urllib.request.build_opener(urllib.request.ProxyHandler({}))     # nunca por un proxy, es este PC

    def _puerta(s):
        try: return json.loads(permisos.archivo_puerta(R.DATOS).read_text(encoding="utf-8"))
        except (OSError, ValueError): return None

    def _ir(s, p, ruta, cuerpo=None, espera=5):
        q = urllib.request.Request(f"http://127.0.0.1:{p['puerto']}{ruta}", data=None if cuerpo is None else json.dumps(cuerpo).encode(),
                                   headers={"x-lua-codigo": p["codigo"], "content-type": "application/json"})
        try:
            with s.http.open(q, timeout=espera) as r: return json.load(r)
        except urllib.error.HTTPError as e:
            try: return json.load(e)
            except ValueError: raise RuntimeError(f"Lua contesta {e.code}")

    def _permiso(s):
        try: return bool(json.loads((R.DATOS / "ajustes.json").read_text(encoding="utf-8-sig")).get("ia"))
        except (OSError, ValueError, AttributeError): return False

    def _viva(s):
        """La puerta de un Lua abierto y con la página lista, o None"""
        p = s._puerta()
        if not p: return None
        try: r = s._ir(p, "/ia/estado")
        except (OSError, RuntimeError, ValueError): return None
        return p if r.get("ok") and r.get("pagina") else None

    def conectar(s, abrir=True):
        if (p := s._viva()): return p
        if not s._permiso(): raise NoPasa(*SIN_PERMISO)
        if not abrir: raise RuntimeError("Lua no está abierto")
        lua = next((x for x in (RAIZ / "app" / "entorno" / "Scripts" / "Lua.exe", RAIZ / "app" / "python" / "Lua.exe") if x.exists()), None)
        orden = [str(lua)] if lua else [sys.executable, "-X", "utf8", str(RAIZ / "app" / "servidor" / "ventana.py")]
        if not s._puerta() or not s._abierto():
            # la salida no se hereda: es la de la conversación con la app de IA
            subprocess.Popen(orden, cwd=str(RAIZ), creationflags=getattr(subprocess, "DETACHED_PROCESS", 0), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        t0 = time.time()
        while time.time() - t0 < 60:
            if (p := s._viva()): return p
            time.sleep(0.5)
        raise NoPasa("LUA_NO_ABRE", "Lua no ha abierto la puerta de la IA en un minuto", "Cierra Lua y ábrelo otra vez, sin «Ejecutar como administrador»")

    def _abierto(s):
        p = s._puerta()
        try: return bool(p) and bool(s._ir(p, "/ia/estado"))
        except (OSError, RuntimeError, ValueError): return False

    def llamar(s, cuerpo, editor=True, espera=600):
        """Ejecuta `cuerpo` (el cuerpo de una función async con api y app a mano) y devuelve {ok, valor} o {ok, error}.
        El error de Lua llega con su código y su arreglo"""
        p = s.conectar()
        return s._ir(p, "/ia/pedir", dict(cuerpo=cuerpo, editor=editor, cliente=s.cliente, espera=espera), espera + 15)


ED = Editor()


# ------------------------------------------------------------------ respuestas
def texto(t): return {"content": [{"type": "text", "text": t if isinstance(t, str) else json.dumps(t, ensure_ascii=False, separators=(",", ":"))}]}
def fallo(e): return {"content": [{"type": "text", "text": json.dumps(e, ensure_ascii=False)}], "isError": True}


def no_esta(f, arreglo="Hazlo de otra forma o dile al usuario que esta versión de Lua no lo tiene"):
    return fallo({"codigo": "NO_ESTA", "mensaje": funciones.falta(f), "arreglo": arreglo})


def resultado(r):
    return texto(r["valor"] if r.get("valor") is not None else "hecho") if r.get("ok") else fallo(r.get("error"))


J = lambda x: json.dumps(x, ensure_ascii=False)


# ------------------------------------------------------------------ herramientas
def direccion(tema):
    """La skill «director» desde el propio conector, para que viaje con Lua aunque el agente no la tenga instalada.
    tema «direccion» da su SKILL.md y «direccion/recursos» (o guion, reglas, estilos, rutas, tablero, lua) un anexo."""
    base = Path(__file__).parent / "guia" / "director"
    parte = tema.split("/", 1)[1].strip() if "/" in tema else ""
    if not parte: ruta = base / "SKILL.md"
    else:
        ruta = base / "referencias" / (parte if parte.endswith(".md") else parte + ".md")
        if not ruta.resolve().is_relative_to((base / "referencias").resolve()) or not ruta.exists():
            nombres = sorted(p.stem for p in (base / "referencias").glob("*.md"))
            return fallo({"codigo": "TEMA_DESCONOCIDO", "mensaje": f"No hay anexo «{parte}» de la dirección", "arreglo": "Usa direccion/" + ", direccion/".join(nombres)})
    if not ruta.exists(): return fallo({"codigo": "SIN_DIRECCION", "mensaje": "Esta versión de Lua no trae la skill director", "arreglo": "Actualiza Lua"})
    return texto(ruta.read_text(encoding="utf-8"))


def t_ayuda(a):
    tema = a.get("tema")
    if tema and tema.strip().lower().startswith("direccion"): return direccion(tema.strip())
    try:
        r = ED.llamar(f"return api.ayuda({J(tema) if tema else ''});")
        if r.get("ok") or r.get("error", {}).get("codigo") != "SIN_PROYECTO": return resultado(r)
    except Exception as e:
        log("ayuda sin editor:", e)
    # sin proyecto abierto, la guía de uso
    return texto((Path(__file__).parent / "guia" / "lua" / "SKILL.md").read_text(encoding="utf-8"))


def t_proyecto(a):
    acc = a.get("accion")
    if acc == "lista": return resultado(ED.llamar("return { abierto: app.abierto(), proyectos: await app.proyectos() };", editor=False))
    if acc == "abrir":
        if not a.get("id"): return fallo({"codigo": "FALTA_ID", "mensaje": "Di qué proyecto abrir", "arreglo": "accion lista da los id"})
        return resultado(ED.llamar(f"if (app.pantalla() === 'editor') app.salir(); await new Promise(r => setTimeout(r, 800)); await app.abrir({J(a['id'])}); "
                                   "const listo = async () => { for (let i = 0; i < 60; i++) { if (window.lua && window.lua.api && app.pantalla() === 'editor') return true; await new Promise(r => setTimeout(r, 250)); } return false; }; if (!(await listo())) throw new Error('No se abrió ese proyecto. Mira los id con accion lista'); return window.lua.api.ver(0);", editor=False))
    if acc == "nuevo":
        # Sin formato, el primer vídeo que se importa elige el formato (proyecto/entrega.ts). Con una
        # captura vertical primero, todo el proyecto quedaba vertical sin que nadie lo pidiera. Se avisa en el resultado
        if not a.get("formato"):
            r = ED.llamar(f"if (app.pantalla() === 'editor') app.salir(); await new Promise(r => setTimeout(r, 800)); "
                          f"const p = await app.nuevo({J(a.get('nombre') or '')}); "
                          "const listo = async () => { for (let i = 0; i < 60; i++) { if (window.lua && window.lua.api && app.pantalla() === 'editor') return true; await new Promise(r => setTimeout(r, 250)); } return false; }; if (!(await listo())) throw new Error('No se pudo crear el proyecto'); return { ...p, ver: window.lua.api.ver(0) };", editor=False)
            if r.get("ok") and isinstance(r.get("valor"), dict):
                r["valor"]["aviso"] = "Sin formato, el primer vídeo que importes decide el formato. Pasa formato {ancho, alto, fps} si lo sabes"
            return resultado(r)
        return resultado(ED.llamar(f"if (app.pantalla() === 'editor') app.salir(); await new Promise(r => setTimeout(r, 800)); "
                                   f"const p = await app.nuevo({J(a.get('nombre') or '')}, {J(a.get('formato')) if a.get('formato') else 'undefined'}); "
                                   "const listo = async () => { for (let i = 0; i < 60; i++) { if (window.lua && window.lua.api && app.pantalla() === 'editor') return true; await new Promise(r => setTimeout(r, 250)); } return false; }; if (!(await listo())) throw new Error('No se pudo crear el proyecto'); return { ...p, ver: window.lua.api.ver(0) };", editor=False))
    if acc == "importar":
        rutas = a.get("rutas") or []
        faltan = [r for r in rutas if not Path(r).exists()]
        if faltan: return fallo({"codigo": "NO_EXISTE", "mensaje": f"No existe {', '.join(faltan)}", "arreglo": "Rutas completas de Windows, como C:\\\\Users\\\\…"})
        return resultado(ED.llamar(f"return await api.importar({J(rutas)});"))
    return fallo({"codigo": "ACCION_DESCONOCIDA", "mensaje": f"No hay la acción «{acc}»", "arreglo": "Valen lista, abrir, nuevo, importar"})


def t_ver(a):
    return resultado(ED.llamar(f"return api.ver({int(a.get('detalle', 1))});"))


def t_hacer(a):
    codigo = a.get("codigo") or ""
    if not a.get("ensayo"): return resultado(ED.llamar(codigo))
    # ensayo: sobre una copia del proyecto. El usuario no ve nada ni pierde nada, aunque esté editando a la vez
    r = ED.llamar("const r = await api.ensayar(async (api) => { " + codigo + " });"
                  " if (r.error) throw Object.assign(new Error(r.error.mensaje), r.error); return r;")
    return resultado(r)


def t_mirar(a):
    seg = a.get("segundos") or []
    r = ED.llamar(f"return await api.mirar({J({'segundos': seg, 'ancho': a.get('ancho', 320), 'columnas': a.get('columnas')})});")
    if not r.get("ok"): return fallo(r.get("error"))
    url = r["valor"]; datos = url.split(",", 1)[1]
    return {"content": [{"type": "image", "data": datos, "mimeType": "image/jpeg"},
                        {"type": "text", "text": f"Hoja de contacto de {len(seg)} fotogramas: {', '.join(f'{x:.2f} s' for x in seg)}"}]}


MODO = {"valor": None}   # el modo de la skill director declarado en esta sesión (directo, animado, ultra)


def _opciones_modo(a):
    o = {k: a[k] for k in ("modo", "pausas", "muletillas", "subtitulos") if a.get(k) is not None}
    if o.get("modo"): MODO["valor"] = dict(o)
    return o


def t_revisar(a):
    o = _opciones_modo(a)
    if not o and MODO["valor"]: o = MODO["valor"]
    return resultado(ED.llamar(f"return api.revisar({J(o)});"))


def t_exportar(a):
    # Destino es para qué se exporta, no una carpeta. Una ruta en destino pasaba sin aviso y el vídeo
    # acababa en exportado\ del proyecto. Ahora se dice, y carpeta copia el resultado donde se pida (sin borrar nada)
    d = a.get("destino")
    if d and d not in ("youtube", "redes", "revision"):
        return fallo({"codigo": "DESTINO_RARO", "mensaje": f"destino es youtube, redes o revision, no «{d}»",
                      "arreglo": "Para dejar el vídeo en una carpeta, pásala en carpeta"})
    # La puerta. Con un modo declarado no se exporta nada que no llegue a su suelo, salvo que el usuario
    # lo pida a sabiendas (forzar)
    m = _opciones_modo(a) or MODO["valor"]
    if m and not a.get("forzar"):
        rv = ED.llamar(f"return api.revisar({J(m)});")
        pu = (rv.get("valor") or {}).get("puerta") if rv.get("ok") else None
        if pu and not pu.get("pasa"):
            return fallo({"codigo": "PUERTA_CERRADA", "mensaje": f"No llega al suelo del modo {pu.get('modo')}: " + ", ".join(pu.get("faltan", [])),
                          "arreglo": "Arregla lo que dice lua_revisar y vuelve a exportar. Solo con el permiso del usuario, forzar: true"})
    o = {k: a[k] for k in ("nombre", "destino", "calidad") if a.get(k)}
    r = ED.llamar(f"return await api.exportar({J(o)});", espera=3600)
    car = a.get("carpeta")
    if car and r.get("ok") and isinstance(r.get("valor"), dict) and r["valor"].get("ruta"):
        dest = Path(car)
        if not dest.is_dir():
            return fallo({"codigo": "NO_EXISTE", "mensaje": f"Exportado en {r['valor']['ruta']}, pero no existe la carpeta {car}", "arreglo": "Pasa una carpeta que exista"})
        org = Path(r["valor"]["ruta"]); fin = dest / org.name; k = 2
        while fin.exists(): fin = dest / f"{org.stem} ({k}){org.suffix}"; k += 1
        shutil.copy2(org, fin)
        r["valor"]["copia"] = str(fin)
    return resultado(r)


# ---- referencia: un vídeo que hay que imitar, analizado con ffmpeg ----------------------------------------------------
def _ff(*args, **kw):
    return subprocess.run(["ffmpeg", "-hide_banner", "-nostats", *args], capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=OCULTO, **kw)


def bajar(url):
    REFS.mkdir(parents=True, exist_ok=True)
    clave = hashlib.sha1(url.encode()).hexdigest()[:12]
    hecho = next(REFS.glob(f"{clave}.*"), None)
    if hecho: return hecho
    py = ["py", "-3.12"] if os.name == "nt" else [sys.executable]
    r = subprocess.run([*py, "-m", "yt_dlp", "-f", "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080]", "--merge-output-format", "mp4",
                        "-o", str(REFS / f"{clave}.%(ext)s"), url], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=900, creationflags=OCULTO)
    hecho = next(REFS.glob(f"{clave}.*"), None)
    if not hecho: raise RuntimeError(f"No se pudo bajar el vídeo: {r.stderr[-300:]}")
    return hecho


def t_referencia(a):
    ruta = a.get("ruta"); url = a.get("url")
    if url and not ruta and not funciones.hay("youtube"): return no_esta("youtube", "Pasa ruta con un archivo del disco")
    try: f = Path(ruta) if ruta else bajar(url) if url else None
    except Exception as e: return fallo({"codigo": "NO_SE_BAJA", "mensaje": str(e)})
    if not f or not f.exists(): return fallo({"codigo": "NO_EXISTE", "mensaje": "Pasa ruta con un archivo que exista"})
    p = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=width,height,r_frame_rate,codec_type", "-of", "json", str(f)],
                                  capture_output=True, text=True, creationflags=OCULTO).stdout or "{}")
    dur = float(p.get("format", {}).get("duration", 0) or 0)
    v = next((x for x in p.get("streams", []) if x.get("codec_type") == "video"), {})
    num, den = (v.get("r_frame_rate") or "30/1").split("/"); fps = float(num) / float(den or 1)
    desde, hasta = float(a.get("desde", 0)), float(a.get("hasta", dur) or dur)
    rango = ["-ss", f"{desde:.3f}", "-t", f"{max(0.1, hasta - desde):.3f}"]
    # cortes: cambios de plano fuertes
    r = _ff(*rango, "-i", str(f), "-vf", "scale=320:-2,select='gt(scene,0.32)',showinfo", "-an", "-f", "null", "-")
    cortes = [round(desde + float(x.split("pts_time:")[1].split()[0]), 3) for x in r.stderr.splitlines() if "pts_time:" in x]
    # congelados: tramos quietos de más de 0,15 s
    r = _ff(*rango, "-i", str(f), "-vf", "scale=320:-2,freezedetect=n=0.004:d=0.15", "-an", "-f", "null", "-")
    ini = [float(x.split("freeze_start: ")[1]) for x in r.stderr.splitlines() if "freeze_start: " in x]
    fin = [float(x.split("freeze_end: ")[1]) for x in r.stderr.splitlines() if "freeze_end: " in x]
    congelados = [[round(desde + i, 3), round(desde + (fin[k] if k < len(fin) else hasta - desde), 3)] for k, i in enumerate(ini)]
    # sonoridad y picos
    r = _ff(*rango, "-i", str(f), "-af", "ebur128=peak=true", "-f", "null", "-")
    lufs = pico = None
    for x in r.stderr.splitlines()[::-1]:
        if lufs is None and x.strip().startswith("I:"): lufs = float(x.split()[1])
        if pico is None and x.strip().startswith("Peak:"): pico = float(x.split()[1])
    # una hoja de contacto: un fotograma por tramo entre cortes (como mucho 12), y el de justo después de cada corte
    marcas = sorted(set([desde] + cortes))
    puntos = []
    for k, t in enumerate(marcas):
        t1 = marcas[k + 1] if k + 1 < len(marcas) else hasta
        puntos += [t + 0.03, (t + t1) / 2]
    puntos = [x for x in puntos if desde <= x < hasta][:12]
    tmp = Path(tempfile.mkdtemp(prefix="lua_ref_"))
    try:
        for i, t in enumerate(puntos):
            _ff("-y", "-ss", f"{t:.3f}", "-i", str(f), "-frames:v", "1", "-vf", f"scale=320:-2,drawtext=text='{t:.2f}':x=6:y=h-22:fontsize=16:fontcolor=white:box=1:boxcolor=black@0.6", str(tmp / f"{i:02d}.jpg"))
        hoja = tmp / "hoja.jpg"
        cols = min(4, max(1, len(puntos)))
        _ff("-y", "-framerate", "1", "-i", str(tmp / "%02d.jpg"), "-vf", f"tile={cols}x{(len(puntos) + cols - 1) // cols}", "-frames:v", "1", str(hoja))
        img = base64.b64encode(hoja.read_bytes()).decode() if hoja.exists() else None
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    medida = {"archivo": str(f), "duracion": round(dur, 3), "ancho": v.get("width"), "alto": v.get("height"), "fps": round(fps, 3),
              "tramo": [desde, round(hasta, 3)], "cortes": cortes, "cortes_por_segundo": round(len(cortes) / max(0.1, hasta - desde), 2),
              "congelados": congelados, "sonoridad_lufs": lufs, "pico_dbtp": pico,
              "notas": "Cada fila de la hoja es un tramo entre cortes: su principio y su mitad. Un congelado justo antes de un corte suele ser una tarjeta (golpe). Si la sonoridad pasa de −9 LUFS o el pico de 0 dBTP, el original satura: no lo copies"}
    out = [{"type": "text", "text": json.dumps(medida, ensure_ascii=False, separators=(",", ":"))}]
    if img: out.insert(0, {"type": "image", "data": img, "mimeType": "image/jpeg"})
    return {"content": out}


# ------------------------------------------------------------------ el resto de lo que el usuario puede hacer en Lua
# la función que necesita cada acción (funciones.py). Sin ella no se ofrece, y si se pide igual se dice
NECESITA = {("texto", "transcribir"): "transcribir", ("audio", "modos"): "mejorar_voz", ("audio", "mejorar_voz"): "mejorar_voz",
            ("biblioteca", "youtube"): "youtube", ("biblioteca", "bajar"): "youtube", ("imagen", "foto3d"): "foto3d", ("imagen", "ampliar"): "ampliar"}


def _accion(espacio, acciones, a, espera=3600):
    """Llama a api.<espacio>.<metodo>(args) con la accion traducida a su método. Lo demás de `a` va como argumentos"""
    acc = a.get("accion")
    if (f := NECESITA.get((espacio, acc))) and not funciones.hay(f): return no_esta(f)
    if acc not in acciones: return fallo({"codigo": "ACCION_DESCONOCIDA", "mensaje": f"No hay accion {acc}", "arreglo": f"Acciones: {', '.join(acciones)}"})
    args = {k: v for k, v in a.items() if k != "accion"}
    return resultado(ED.llamar(f"return await api.{espacio}.{acciones[acc]}({J(args)});", espera=espera))


def t_texto(a):
    return _accion("texto", {"transcribir": "transcribir", "leer": "leer", "buscar": "buscar", "subtitulos": "subtitulos",
                             "quitar_muletillas": "quitarMuletillas", "acortar_pausas": "acortarPausas", "quitar": "quitar"}, a)


def t_audio(a):
    return _accion("audio", {"modos": "modos", "mejorar_voz": "mejorarVoz"}, a)


def t_biblioteca(a):
    return _accion("biblioteca", {"musica": "musica", "sonidos": "sonidos", "imagenes": "imagenes", "youtube": "youtube", "bajar": "bajar"}, a)


def t_imagen(a):
    return _accion("imagen", {"foto3d": "foto3d", "ampliar": "ampliar"}, a)


def t_historial(a):
    acc = a.get("accion", "ver")
    if acc == "ver":
        return resultado(ED.llamar("const h = window.lua.historial(); return { hechos: h.hechos.slice(-int).map(x => ({ id: x.id, etiqueta: x.etiqueta, autor: x.autor === 'ia' ? 'ia' : 'usuario' })), "
                                   "deshechos: (h.deshechos || []).slice(-10).map(x => ({ id: x.id, etiqueta: x.etiqueta, autor: x.autor === 'ia' ? 'ia' : 'usuario' })) };".replace("int", str(int(a.get("n", 15))))))
    if acc in ("deshacer", "rehacer"):
        q = {"id": a["id"]} if a.get("id") and acc == "deshacer" else "ia"
        r = ED.llamar(f"return window.lua.{acc}({J(q)});")
        v = r.get("valor") if r.get("ok") else None
        if isinstance(v, dict) and v.get("ok") is False:
            return fallo({"codigo": "NADA_QUE_" + acc.upper(), "mensaje": v.get("motivo") or f"No hay nada que {acc}", "arreglo": "Mira los pasos con accion ver"})
        return resultado(r)
    return fallo({"codigo": "ACCION_DESCONOCIDA", "mensaje": f"No hay accion {acc}", "arreglo": "Acciones: ver, deshacer, rehacer"})


def t_trabajos(a):
    return resultado(ED.llamar(
        "const leer = (u) => app.pedir(u).then((r) => r.trabajos || [], () => []);"
        "const corto = (t) => ({ id: t.id, estado: t.estado, avance: t.pct ?? t.avance, que: t.titulo || t.nombre || t.modo || t.tipo, texto: t.texto, error: t.error || undefined });"
        "const [transcribir, youtube, voz, foto3d, imagenes] = await Promise.all(['/api/voz/trabajos', '/api/youtube/trabajos', '/api/mejora_voz/trabajos', '/api/foto3d/trabajos', '/api/imagenes/trabajos'].map(leer));"
        "return { modelos: window.lua && window.lua.api ? window.lua.api.trabajos() : [], transcribir: transcribir.map((t) => ({ rid: t.rid, que: t.nombre, texto: t.texto, avance: t.avance, quedan_s: t.queda ?? undefined })), youtube: youtube.map(corto), mejora_de_voz: voz.map(corto), "
        "foto3d: foto3d.map(corto), imagenes: imagenes.map(corto) };", editor=False))


HERRAMIENTAS = [
    ("lua_ayuda", "Empieza aquí si no conoces Lua. Qué es, cómo se trabaja y, con tema, el detalle (operaciones, efectos, formas, rotulos, errores, calidad). Con el tema direccion, el método para dirigir un vídeo (ideas, tablero de escenas, recursos de texto y movimiento, reglas medibles); direccion/recursos, direccion/estilos, direccion/guion, direccion/reglas, direccion/rutas, direccion/tablero y direccion/lua dan cada anexo.",
     {"tema": {"type": "string", "description": "operaciones, efectos, formas, rotulos, errores, calidad o direccion (también direccion/recursos, estilos, guion, reglas, rutas, tablero, lua)"}}, [], t_ayuda),
    ("lua_proyecto", "Los proyectos de Lua. accion lista (los que hay y el abierto), abrir (id), nuevo (nombre y formato {ancho, alto, fps}) o importar (rutas de archivos del disco; devuelve sus rid).",
     {"accion": {"type": "string", "enum": ["lista", "abrir", "nuevo", "importar"]}, "id": {"type": "string"}, "nombre": {"type": "string"},
      "formato": {"type": "object", "properties": {"ancho": {"type": "integer"}, "alto": {"type": "integer"}, "fps": {"type": "number"}}},
      "rutas": {"type": "array", "items": {"type": "string"}}}, ["accion"], t_proyecto),
    ("lua_ver", "El proyecto abierto como texto corto: formato, pistas, medios y una tabla de clips con sus tiempos en segundos. detalle 0 resumen, 1 tabla, 2 con transformaciones y parámetros.",
     {"detalle": {"type": "integer", "enum": [0, 1, 2]}}, [], t_ver),
    ("lua_hacer", "Cambia el proyecto con código JavaScript (cuerpo de una función async con `api` a mano) en pasos con deshacer que el usuario ve. Ejemplo: return api.hacer('Subir el título', (s) => { const c = s.clips.find(c => c.texto); c.transform = { ...c.transform, y: [[0, 0.3]] }; }). Con ensayo true se hace sobre una copia: devuelve cómo quedaría y lo que la revisión vería, sin tocar el proyecto del usuario. Lo que él fijó a mano no se toca salvo con api.hacer(etiqueta, fn, { fijados: true }).",
     {"codigo": {"type": "string"}, "ensayo": {"type": "boolean"}}, ["codigo"], t_hacer),
    ("lua_mirar", "Una hoja de contacto de los segundos pedidos, tal como saldrá al exportar. Úsala antes de dar nada por bueno: los fotogramas del golpe y uno asentado por entrada.",
     {"segundos": {"type": "array", "items": {"type": "number"}}, "ancho": {"type": "integer", "description": "de cada fotograma, 320 por defecto"}, "columnas": {"type": "integer"}}, ["segundos"], t_mirar),
    ("lua_revisar", "Lo que se puede medir sin mirar: medios que faltan, fondos por quitar, textos fuera del cuadro o pequeños, golpes fuera del compás, huecos negros. Cada problema con su arreglo. Con modo (directo, animado o ultra) aplica la puerta de calidad de la skill director: lo que no llega al suelo de ese modo es un error y devuelve puerta { pasa, faltan }.",
     {"modo": {"type": "string", "enum": ["directo", "animado", "ultra"], "description": "El modo de la skill director. Se recuerda para lua_exportar"},
      "pausas": {"type": "boolean", "description": "Modo directo: exigir que no quede aire muerto. Por defecto sí"}, "muletillas": {"type": "boolean", "description": "Exigir que no queden muletillas. Por defecto sí"},
      "subtitulos": {"type": "boolean", "description": "Exigir subtítulos cuando hay voz. Por defecto sí"}}, [], t_revisar),
    ("lua_exportar", "Exporta el proyecto entero, espera y devuelve la ruta y lo medido (sonoridad, picos). Si hay un modo de la skill director declarado y no pasa su puerta, devuelve PUERTA_CERRADA y no exporta. destino youtube (al tamaño de la secuencia), redes o revision; calidad recomendada, alta o maxima.",
     {"nombre": {"type": "string"}, "destino": {"type": "string", "enum": ["youtube", "redes", "revision"]}, "calidad": {"type": "string", "enum": ["recomendada", "alta", "maxima"]},
      "carpeta": {"type": "string", "description": "Carpeta del disco donde dejar además una copia del vídeo. destino no es una carpeta"},
      "modo": {"type": "string", "enum": ["directo", "animado", "ultra"], "description": "Con un modo declarado (aquí o antes en lua_revisar) no exporta si no pasa la puerta de calidad"},
      "forzar": {"type": "boolean", "description": "Exportar aunque no pase la puerta. Solo si el usuario lo pide sabiendo lo que falta"}}, [], t_exportar),
    ("lua_referencia", "Analiza un vídeo que hay que imitar ({youtube?archivo o enlace de YouTube|un archivo del disco}): cortes, congelados, sonoridad y una hoja de contacto de cada tramo. No necesita el editor. desde y hasta acotan el tramo en segundos.",
     {"ruta": {"type": "string"}, "url": {"type": "string"}, "desde": {"type": "number"}, "hasta": {"type": "number"}}, [], t_referencia),
    ("lua_texto", "Lo que se dice en el vídeo. {transcribir?transcribir (rid o todos los medios sin transcribir; idioma es, en o gl; espera), |Esta versión no transcribe, así que solo hay texto en los proyectos que ya lo traen. }leer (frases con su tiempo; desde, hasta; palabras true da cada palabra con su número), buscar (frase), subtitulos (estilo), quitar_muletillas, acortar_pausas (mas, la pausa que queda en s) y quitar (desde y hasta, o palabras por número). Los cortes caen en las pausas, con deshacer. pista elige la voz.",
     {"accion": {"type": "string", "enum": ["transcribir", "leer", "buscar", "subtitulos", "quitar_muletillas", "acortar_pausas", "quitar"]},
      "rid": {"type": "string"}, "idioma": {"type": "string"}, "pista": {"type": "string"}, "desde": {"type": "number"}, "hasta": {"type": "number"},
      "palabras": {"type": ["boolean", "array"], "items": {"type": "integer"}}, "frase": {"type": "string"}, "estilo": {"type": "string"}, "mas": {"type": "number"}}, ["accion"], t_texto),
    ("lua_audio", "El sonido de la voz. modos (los de la mejora de voz) y mejorar_voz (modo, o null para el original; rid de un medio o pista para todas sus tomas). Espera a que acabe y lo deja puesto, con deshacer.",
     {"accion": {"type": "string", "enum": ["modos", "mejorar_voz"]}, "modo": {"type": ["string", "null"]}, "rid": {"type": "string"}, "pista": {"type": "string"}}, ["accion"], t_audio),
    ("lua_biblioteca", "Lo que el usuario tiene guardado{youtube? y lo que puede bajar|}. musica (q por nombre{describir_musica? o descripcion por cómo suena, p. ej. «piano tranquilo»|}), sonidos (q), imagenes (q){youtube?, youtube (texto para buscar o url para mirar) y bajar (url; video true para MP4, si no música en FLAC; desde y hasta como 1:30)|}. Lo que elijas se pone con lua_proyecto importar.",
     {"accion": {"type": "string", "enum": ["musica", "sonidos", "imagenes", "youtube", "bajar"]}, "q": {"type": "string"}, "descripcion": {"type": "string"},
      "n": {"type": "integer"}, "texto": {"type": "string"}, "url": {"type": "string"}, "video": {"type": "boolean"}, "desde": {"type": "string"}, "hasta": {"type": "string"}, "titulo": {"type": "string"}}, ["accion"], t_biblioteca),
    ("lua_imagen", "Fotos. {foto3d?foto3d (clip de imagen; movimiento acercar, alejar, izquierda, derecha, subir, bajar, orbita, vertigo o quieta, o null para quitarlo; cantidad 0 a 1; foco sujeto, cerca, lejos o cambio; desenfoque 0 a 1): la cámara se mueve dentro de la foto con profundidad. La primera vez mide la foto. |}{ampliar?ampliar (ruta): una foto pequeña a 4K.|}",
     {"accion": {"type": "string", "enum": ["foto3d", "ampliar"]}, "clip": {"type": "string"}, "movimiento": {"type": ["string", "null"]},
      "cantidad": {"type": "number"}, "foco": {"type": "string", "enum": ["sujeto", "cerca", "lejos", "cambio"]}, "desenfoque": {"type": "number"}, "suave": {"type": "number"}, "ruta": {"type": "string"}}, ["accion"], t_imagen),
    ("lua_historial", "El historial del proyecto. ver (los últimos n pasos con su autor), deshacer (el último paso de la IA, o el de id) y rehacer.",
     {"accion": {"type": "string", "enum": ["ver", "deshacer", "rehacer"]}, "n": {"type": "integer"}, "id": {"type": "string"}}, ["accion"], t_historial),
    ("lua_trabajos", "Lo que Lua está haciendo por detrás: preparar medios, quitar fondos, mejorar voz, fotos en 3D, imágenes. Con su estado y avance.",
     {}, [], t_trabajos),
]
POR_NOMBRE = {h[0]: h for h in HERRAMIENTAS}
# campos que sin su función no sirven
CAMPOS = {("lua_referencia", "url"): "youtube", ("lua_biblioteca", "texto"): "youtube", ("lua_biblioteca", "url"): "youtube", ("lua_biblioteca", "video"): "youtube",
          ("lua_biblioteca", "desde"): "youtube", ("lua_biblioteca", "hasta"): "youtube", ("lua_biblioteca", "titulo"): "youtube", ("lua_biblioteca", "descripcion"): "describir_musica",
          ("lua_texto", "idioma"): "transcribir"}


def _segun(t): return re.sub(r"\{(\w+)\?([^{}|]*)\|([^{}|]*)\}", lambda m: m[2] if funciones.hay(m[1]) else m[3], t)


def ofrecidas():
    """Las herramientas con lo que este Lua sabe hacer. La que se queda sin ninguna acción no sale"""
    out = []
    for n, d, p, req, _ in HERRAMIENTAS:
        p = {k: dict(v) for k, v in p.items() if (n, k) not in CAMPOS or funciones.hay(CAMPOS[n, k])}
        if "accion" in p:
            p["accion"]["enum"] = [x for x in p["accion"]["enum"] if not (f := NECESITA.get((n[4:], x))) or funciones.hay(f)]
            if not p["accion"]["enum"]: continue
        out.append({"name": n, "description": _segun(d), "inputSchema": {"type": "object", "properties": p, "required": req}})
    return out
# los nombres de antes de llamarse Lua (lua_ver…) siguen valiendo, para lo que ya los usaba
POR_NOMBRE.update({h[0].replace('lua_', 'lua_', 1): h for h in HERRAMIENTAS})

INSTRUCCIONES = ("Lua es un editor de vídeo para Windows, con línea de tiempo. Lo que haces aparece en la pantalla del usuario y entra en su historial "
                 "como de la IA, con deshacer. Orden: lua_ayuda si no lo conoces, lua_ver para saber qué hay, lua_hacer para cambiar la línea de tiempo, lua_revisar y lua_mirar antes de dar nada por bueno, "
                 "lua_exportar al final. Para la voz y el texto lua_texto, para la música, los sonidos y las imágenes lua_biblioteca. "
                 "Solo salen las herramientas de lo que este Lua sabe hacer. Lo que hagas se deshace con lua_historial. Los errores traen codigo, mensaje y arreglo: haz lo que dice el arreglo y no inventes nombres. "
                 "Si el encargo es un vídeo de producto, un reel, un tráiler o un anuncio, y sobre todo si es vago, lee antes lua_ayuda con el tema direccion: propone ideas y un tablero de escenas, evita los rótulos planos y dice qué medir. "
                 "No uses la cara de nadie en algo que no sea el vídeo que te piden.")


# cómo se presentan las apps de IA y cómo las llama la gente
CLIENTES = {"claude-ai": "Claude", "claude-code": "Claude Code", "codex-mcp-client": "Codex", "gemini-cli-mcp-client": "Gemini CLI", "cursor-vscode": "Cursor", "visual studio code": "VS Code",
            "lmstudio": "LM Studio", "lmstudio-mcp-bridge": "LM Studio"}


def manejar(m):
    met, mid = m.get("method"), m.get("id")
    if met == "initialize":
        ci = m.get("params", {}).get("clientInfo") or {}
        ED.cliente = CLIENTES.get(str(ci.get("name", "")).lower()) or str(ci.get("title") or ci.get("name") or "")[:40]
        return {"jsonrpc": "2.0", "id": mid, "result": {"protocolVersion": m.get("params", {}).get("protocolVersion", VERSION),
                "capabilities": {"tools": {}}, "serverInfo": {"name": "lua", "version": "1.4"}, "instructions": INSTRUCCIONES}}
    if met == "ping": return {"jsonrpc": "2.0", "id": mid, "result": {}}
    if met == "tools/list":
        return {"jsonrpc": "2.0", "id": mid, "result": {"tools": ofrecidas()}}
    if met == "tools/call":
        nombre = m["params"]["name"]; args = m["params"].get("arguments") or {}
        h = POR_NOMBRE.get(nombre)
        if not h: return {"jsonrpc": "2.0", "id": mid, "result": fallo({"codigo": "HERRAMIENTA_DESCONOCIDA", "mensaje": nombre})}
        try: res = h[4](args)
        except NoPasa as e: res = fallo(e.plano)
        except Exception as e:
            log("fallo en", nombre, repr(e))
            res = fallo({"codigo": "LUA_NO_RESPONDE" if isinstance(e, (TimeoutError, ConnectionError, OSError)) else "ERROR", "mensaje": str(e),
                         "arreglo": "Comprueba que Lua está abierto. Si se cerró, vuelve a llamar y se abrirá solo"})
        return {"jsonrpc": "2.0", "id": mid, "result": res}
    if mid is None: return None            # notificaciones
    return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": f"Método desconocido {met}"}}


def main():
    entrada = sys.stdin.buffer
    while True:
        linea = entrada.readline()
        if not linea: break
        linea = linea.strip()
        if not linea: continue
        try: m = json.loads(linea)
        except Exception: continue
        r = manejar(m)
        if r is not None:
            sys.stdout.write(json.dumps(r, ensure_ascii=False) + "\n"); sys.stdout.flush()


def arrancar():
    if len(sys.argv) > 1 and sys.argv[1] == "--probar":
        # sin cliente MCP: una herramienta suelta, «--probar lua_ver '{"detalle":0}'»
        r = POR_NOMBRE[sys.argv[2]][4](json.loads(sys.argv[3]) if len(sys.argv) > 3 else {})
        for i, c in enumerate(r["content"]):
            if c["type"] == "text": print(c["text"])
            else:
                dest = os.environ.get("LUA_PROBAR_IMG")
                if dest: Path(dest).write_bytes(base64.b64decode(c["data"]))
                print(f"[imagen de {len(c['data']) * 3 // 4} bytes{' en ' + dest if dest else ''}]")
        if r.get("isError"): sys.exit(1)
    else:
        main()


if __name__ == "__main__": arrancar()
