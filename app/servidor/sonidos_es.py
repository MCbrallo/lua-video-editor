# Lua · el banco de sonidos ordenado para encontrar rápido. Pocos sonidos y bien organizados. Tres ideas.
#   1. Por lo que se quiere hacer, no por cómo los clasificó su autor. Ocho usos: Transición, Aparecer, Golpe, Subir
#      y bajar, Bien y mal, Pantalla, Objetos y Cierre (más los tuyos).
#   2. Un sonido con sus variantes es una sola fila. «Whoosh rápido duro», «Whoosh lento suave» y otros siete son
#      Whoosh, con dos elecciones (rapidez y fuerza). Así 420 archivos quedan en unos 120 sonidos.
#   3. Todo en español, con los mejores de cada uso delante.
import re

USOS = [
    ("transicion", "Transición", "Para pasar de un plano a otro"),
    ("aparecer", "Aparecer", "Cuando entra un texto, una imagen o una pegatina"),
    ("golpe", "Golpe", "Para remarcar una frase o un dato"),
    ("subir", "Tensión", "Subidas antes de algo y bajadas después"),
    ("bienmal", "Bien y mal", "Acierto, fallo, aviso, aplausos"),
    ("pantalla", "Pantalla", "Clics, teclado, datos y cosas digitales"),
    ("objetos", "Objetos", "Papel, dinero, teléfono, reloj, escribir"),
    ("cierre", "Cierre", "Firmas para el final o el logo"),
]

USO_DE_CATEGORIA = {
    "whooshes": "transicion", "reverse-whooshes": "transicion", "swishes-and-zips": "transicion", "swipes": "transicion",
    "pops": "aparecer", "appear-and-vanish": "aparecer", "bounce-spin-zoom": "aparecer", "shape-changes": "aparecer", "shimmers": "aparecer",
    "impacts": "golpe", "cinematic-hits": "golpe", "booms-and-bass": "golpe",
    "risers-and-fallers": "subir",
    "notifications": "bienmal", "celebration": "bienmal", "tones": "bienmal",
    "interface": "pantalla", "keyboard": "pantalla", "digital": "pantalla", "data": "pantalla",
    "mechanical": "objetos", "foley": "objetos", "everyday-props": "objetos", "writing-and-drawing": "objetos", "money": "objetos",
    "phone": "objetos", "time": "objetos",
    "logo-stings": "cierre",
}

# palabras que distinguen variantes de un mismo sonido, con su nombre en español y el orden en que se enseñan
VARIANTE = {
    "fast": ("rápido", 0), "quick": ("rápido", 0), "medium": ("medio", 1), "mid": ("medio", 1), "slow": ("lento", 2), "steady": ("tranquilo", 2),
    "soft": ("suave", 3), "subtle": ("sutil", 3), "light": ("ligero", 3), "firm": ("firme", 4), "clear": ("claro", 4), "hard": ("duro", 5),
    "strong": ("fuerte", 5), "heavy": ("pesado", 5), "deep": ("profundo", 6),
    "short": ("corto", 10), "long": ("largo", 12), "small": ("pequeño", 10), "large": ("grande", 12), "big": ("grande", 11), "massive": ("enorme", 12),
    "1s": ("1 s", 10), "2s": ("2 s", 11), "4s": ("4 s", 12),
    "in": ("entra", 20), "out": ("sale", 21), "bubble": ("burbuja", 22),
    "bright": ("brillante", 30), "sparkle": ("chispas", 31),
    "airy": ("aéreo", 40), "bold": ("rotundo", 41), "minimal": ("mínimo", 42), "playful": ("juguetón", 43), "tech": ("tecnológico", 44), "warm": ("cálido", 45),
    "chime": ("campanilla", 50), "ding": ("din", 50), "fanfare": ("fanfarria", 51), "flourish": ("floritura", 52), "pluck": ("pellizco", 53),
    "deflate": ("se desinfla", 50), "fall": ("se cae", 51), "knock": ("toque", 52), "low": ("grave", 53), "minor": ("menor", 54), "thud": ("golpe sordo", 55),
    "wobble": ("tambaleo", 56), "high": ("agudo", 7),
    "slide": ("arrastrar", 60), "touch": ("tocar", 61), "draw": ("dibujar", 62), "tick": ("marcar", 63), "write": ("escribir", 64),
    "classic": ("clásico", 70), "modern": ("moderno", 71), "hand": ("en la mano", 72), "table": ("en la mesa", 73),
}
# timbres que solo son variantes en los avisos (en «transform-deflate» o «tone-ding-high», no)
SOLO_AVISOS = {"chime", "ding", "fanfare", "flourish", "pluck", "deflate", "fall", "knock", "minor", "thud", "wobble", "dingding"}
# «ding-ding» es un timbre entero, no dos variantes
JUNTAS = {"ding-ding": "dingding"}
VARIANTE["dingding"] = ("din don", 50)

# nombre en español de cada sonido (la base sin variantes), en el orden en que aparecen en su uso: los primeros son
# los que más se usan en un vídeo hablado para redes
NOMBRES = {
    # transición
    "whoosh": "Whoosh", "swipe": "Barrido", "swish": "Zas", "reverse-whoosh": "Whoosh al revés", "zip": "Zip",
    # aparecer
    "pop": "Pop", "shimmer": "Brillo", "appear-poof": "Puf", "appear-burst": "Estallido", "move-zoom": "Zoom",
    "appear-flip": "Voltear", "appear-materialise": "Materializar", "appear-dissolve": "Disolver", "move-bounce": "Pelota que bota",
    "move-spring": "Muelle", "move-spin": "Giro", "transform-grow": "Crecer", "transform-shrink": "Encoger", "transform-inflate": "Inflar",
    "transform-deflate": "Desinflar", "transform-stretch": "Estirar", "transform-morph": "Transformar", "transform-fill": "Llenar", "transform-empty": "Vaciar",
    # golpe
    "impact": "Impacto", "boom-hit": "Bum", "cinematic-drum": "Tambor de cine", "bass-808": "Bajo 808", "cinematic-slam": "Portazo de cine",
    "boom-drop": "Caída con bum", "bass-sub-drop": "Caída grave", "cinematic-metal": "Golpe metálico", "cinematic-thunder": "Trueno",
    "bass-rumble": "Retumbo",
    # subir y bajar
    "riser": "Subida", "faller": "Bajada",
    # bien y mal
    "notification-success": "Acierto", "notification-failure": "Fallo", "notification-error": "Error", "celebration-applause": "Aplausos",
    "tone-ding": "Din", "notification-alert": "Alerta", "notification-attention": "Atención", "celebration-confetti": "Confeti",
    "celebration-popper": "Matasuegras", "celebration-fireworks": "Fuegos artificiales", "notification-message": "Mensaje", "tone-step": "Pasos del 1 al 5",
    "k-confirmation": "Confirmar (Kenney)", "k-error": "Error (Kenney)", "k-question": "Pregunta (Kenney)",
    # pantalla
    "click-mouse": "Clic de ratón", "click-button": "Botón", "click-tap": "Toque", "click-snap": "Chasquido de dedos", "click-clap": "Palmada",
    "keyboard-typing": "Teclear", "keyboard-letter": "Tecla", "keyboard-return": "Intro", "keyboard-space": "Espacio",
    "click-toggle": "Interruptor", "click-toggle-on": "Encender", "click-toggle-off": "Apagar", "click-hover": "Pasar por encima",
    "click-latch": "Pulsador", "click-clip": "Pinza", "click-rocker": "Basculante",
    "data-countup": "Contador que sube", "data-decrease": "Contador que baja", "data-number-land": "Número que cae", "data-bar-grow": "Barra que crece",
    "data-chart-reveal": "Gráfica que aparece", "data-progress": "Barra de progreso", "data": "Tic del contador",
    "digital-glitch": "Fallo digital", "digital-blip": "Blip", "digital-scan": "Escáner", "digital-process": "Procesando", "digital-power-up": "Arrancar el sistema",
    "digital-power-down": "Apagar el sistema", "digital-denied": "Acceso denegado", "digital-decrypt": "Descifrado", "digital-breach": "Brecha", "digital-hacker": "Hacker",
    "digital-corrupt": "Datos que se rompen", "digital-scramble": "Revolver", "digital-interference": "Interferencia", "digital-signal-drop": "Se pierde la señal",
    "digital-static": "Nieve de tele", "digital-radio": "Radio",
    "k-click": "Clic (Kenney)", "k-select": "Elegir (Kenney)", "k-switch": "Interruptor (Kenney)", "k-toggle": "Conmutar (Kenney)", "k-tick": "Tic (Kenney)",
    "k-scroll": "Desplazar (Kenney)", "k-open": "Abrir (Kenney)", "k-close": "Cerrar (Kenney)", "k-back": "Atrás (Kenney)", "k-maximize": "Maximizar (Kenney)",
    "k-minimize": "Minimizar (Kenney)", "k-drop": "Soltar (Kenney)", "k-glass": "Cristal (Kenney)", "k-bong": "Bong (Kenney)", "k-pluck": "Pellizco (Kenney)",
    "k-glitch": "Fallo (Kenney)", "k-scratch": "Rasgar (Kenney)",
    # objetos
    "money-register": "Caja registradora", "money-coin-drop": "Moneda que cae", "money-coins-pour": "Lluvia de monedas", "money-coin-stack": "Apilar monedas",
    "money-coin-spin": "Moneda que gira", "money-notes": "Contar billetes", "money-card-tap": "Pagar con tarjeta",
    "phone-vibrate": "Móvil que vibra", "phone-ring": "Teléfono que suena", "phone-keypad": "Marcar",
    "time-clock": "Reloj", "time-countdown": "Cuenta atrás 3, 2, 1", "time-alarm": "Despertador", "time-stopwatch": "Cronómetro", "time-timer": "Fin del temporizador",
    "writing-pen": "Bolígrafo", "writing-pencil": "Lápiz", "writing-marker": "Rotulador", "writing-chalk": "Tiza", "writing-highlighter": "Subrayador",
    "writing-scribble": "Garabato", "writing-eraser": "Goma", "writing-wipe": "Borrar la pizarra",
    "props-page-turn": "Pasar página", "props-book-close": "Cerrar un libro", "props-box-open": "Abrir una caja", "props-scissors": "Tijeras",
    "props-tape": "Cinta adhesiva", "props-zip": "Cremallera", "props-doorbell": "Timbre", "props-shop-bell": "Campanilla de tienda",
    "props-splash": "Chapoteo", "props-drip": "Gotas",
    "foley-paper": "Papel", "foley-card": "Carta", "foley-glass": "Cristal", "foley-wood": "Madera", "foley-plastic": "Plástico", "foley-fabric": "Tela",
    "mechanical-shutter": "Obturador de cámara", "mechanical-switch": "Interruptor de pared", "mechanical-lock": "Cerradura", "mechanical-latch": "Pestillo",
    "mechanical-ratchet": "Carraca", "mechanical-slider": "Corredera",
    # cierre
    "sting": "Firma",
}
ORDEN = {b: i for i, b in enumerate(NOMBRES)}
# los que salen marcados como los más usados en su uso
DESTACADOS = {"whoosh", "swipe", "pop", "shimmer", "appear-poof", "impact", "boom-hit", "cinematic-drum", "bass-808", "riser", "notification-success",
              "notification-failure", "celebration-applause", "tone-ding", "click-mouse", "keyboard-typing", "data-countup", "digital-glitch",
              "money-register", "phone-vibrate", "time-clock", "mechanical-shutter", "writing-pen", "sting"}

KENNEY_BIEN_MAL = {"confirmation", "error", "question"}

# cómo se llama cada elección según las palabras que la forman
DIMENSIONES = [
    ("Rapidez", {"fast", "quick", "slow", "steady"}), ("Fuerza", {"soft", "subtle", "light", "firm", "clear", "hard", "strong", "heavy", "deep"}),
    ("Largo", {"short", "long", "1s", "2s", "4s"}), ("Tamaño", {"small", "large", "big", "massive"}), ("Tipo", {"in", "out", "bubble"}),
    ("Color", {"bright", "sparkle"}), ("Estilo", {"airy", "bold", "minimal", "playful", "tech", "warm"}),
    ("Timbre", SOLO_AVISOS | {"low"}), ("Altura", {"high", "low"}), ("Gesto", {"slide", "touch", "draw", "tick", "write"}),
    ("Dónde", {"hand", "table"}), ("Estilo", {"classic", "modern"}),
]

# apartados dentro de los usos largos, por el principio de la base
SECCIONES = {
    "pantalla": [("Clics", ("click-", "k-")), ("Teclado", ("keyboard-",)), ("Datos y números", ("data",)), ("Digital", ("digital-",))],
    "objetos": [("Dinero", ("money-",)), ("Teléfono y tiempo", ("phone-", "time-")), ("Escribir", ("writing-",)), ("Cosas de casa", ("props-",)),
                ("Tocar materiales", ("foley-",)), ("Mecanismos", ("mechanical-",))],
    "bienmal": [("Acierto y fallo", ("notification-success", "notification-failure", "notification-error", "k-confirmation", "k-error", "k-question")),
                ("Fiesta", ("celebration-",)), ("Avisos y tonos", ("notification-", "tone-"))],
    "aparecer": [("Entrar y salir", ("pop", "shimmer", "appear-")), ("Moverse", ("move-",)), ("Cambiar de forma", ("transform-",))],
    "golpe": [("Golpes", ("impact", "boom-hit", "cinematic-")), ("Graves", ("bass-", "boom-drop"))],
}


def seccion(uso, base):
    for nombre, pre in SECCIONES.get(uso, []):
        if base.startswith(pre): return nombre
    return None


def _partes(sid):
    """(base, variantes) de un id. «whoosh-fast-hard» da ("whoosh", ["fast", "hard"])"""
    nombre = sid.split("/")[-1]
    if "kenney" in sid or re.search(r"_\d{3}$", nombre):
        m = re.match(r"(.+?)_(\d+)$", nombre)
        return ("k-" + (m.group(1) if m else nombre)), ([str(int(m.group(2)))] if m else [])
    for a, b in JUNTAS.items(): nombre = nombre.replace(a, b)
    t = nombre.split("-")
    base, var = [], []
    for i, x in enumerate(t):
        # la primera palabra siempre es base (pop, zip, sting...), y los números de los pasos son variantes
        es_var = x in VARIANTE and (x not in SOLO_AVISOS or t[0] == "notification")
        if i > 0 and (es_var or re.fullmatch(r"\d", x)): var.append(x)
        else: base.append(x)
    b = "-".join(base)
    # algunos «sonidos» del kit son variantes de otro por su nombre
    if b == "notification-message": pass
    if b == "time-clock" and not var: var = ["normal"]
    return b, var


# nombres de variante que dependen del sonido
POR_BASE = {("move-zoom", "in"): "acerca", ("move-zoom", "out"): "aleja", ("notification-message", "in"): "llega", ("notification-message", "out"): "se va",
            ("impact", "soft"): "blanda", ("impact", "firm"): "firme", ("impact", "hard"): "dura"}
# nombre de una elección que no sale bien de sus palabras
DIM_NOMBRE = {("impact", 0): "Peso", ("impact", 1): "Superficie", ("shimmer", 1): "Color", ("notification-success", 0): "Timbre", ("sting", 0): "Estilo"}
MEDIAS = {"medium", "mid", "normal"}


def etiqueta_variante(var, base=""):
    if not var: return "único"
    if all(re.fullmatch(r"\d+", v) for v in var): return " ".join(var)
    return " · ".join(POR_BASE.get((base, v)) or (VARIANTE.get(v, (v, 0))[0] if v != "normal" else "normal") for v in var)


# Fuera del panel: los de dibujos animados o de videojuego, que dan aspecto de plantilla. Los
# archivos siguen en el banco, que es de solo lectura
OCULTOS = {"celebration-popper", "celebration-fireworks", "celebration-confetti", "move-spring", "move-bounce", "transform-inflate",
           "transform-deflate", "transform-stretch", "transform-shrink", "appear-poof", "digital-hacker", "digital-denied", "digital-corrupt",
           "digital-decrypt", "digital-power-up", "digital-power-down", "money-coins-pour", "money-coin-spin"}


def agrupar(sonidos):
    """De la lista plana (cada uno con id, categoria, nombre...) a sonidos con variantes, ya en español y ordenados"""
    grupos = {}
    for x in sonidos:
        if x.get("familia") == "propios":
            uso, base, var = "tuyos", "propio/" + x["id"], []
        else:
            base, var = _partes(x["id"])
            if base in OCULTOS: continue
            if base.startswith("k-"): uso = "bienmal" if base[2:] in KENNEY_BIEN_MAL else "pantalla"
            else: uso = USO_DE_CATEGORIA.get(x.get("cat_kit"), "pantalla")
        g = grupos.setdefault((uso, base), dict(id=f"{uso}:{base}", uso=uso, base=base, nombre=NOMBRES.get(base) or x["nombre"],
                                                  destacado=base in DESTACADOS, variantes=[], descripcion=x.get("descripcion_es") or x.get("descripcion")))
        g["variantes"].append(dict(x, etiqueta=etiqueta_variante(var, base), _var=var, _orden=[VARIANTE.get(v, ("", 99))[1] for v in var] + [int(v) for v in var if v.isdigit()]))
    out = []
    for g in grupos.values():
        g["variantes"].sort(key=lambda v: v["_orden"])
        g["seccion"] = seccion(g["uso"], g["base"])
        # la que se oye y se pone si no se elige otra: la que más «medio» tiene, y si no, la del medio
        cuenta = [sum(t in MEDIAS for t in v["_var"]) for v in g["variantes"]]
        g["defecto"] = cuenta.index(max(cuenta)) if max(cuenta, default=0) > 0 else len(g["variantes"]) // 2
        # las elecciones: una por posición de las palabras de variante, cada una con sus opciones en orden
        n = max((len(v["_var"]) for v in g["variantes"]), default=0)
        dims = []
        for i in range(n):
            toks = []
            for v in g["variantes"]:
                t = v["_var"][i] if i < len(v["_var"]) else "—"
                if t not in toks: toks.append(t)
            toks.sort(key=lambda t: (VARIANTE.get(t, ("", 99))[1], int(t) if t.isdigit() else 0))
            # «medio» va en medio: rápido, medio, lento
            med = [t for t in toks if t in MEDIAS]
            if med and len(toks) > 2:
                resto = [t for t in toks if t not in MEDIAS]; toks = resto[:len(resto) // 2] + med + resto[len(resto) // 2:]
            nombre = DIM_NOMBRE.get((g["base"], i)) or ("Variante" if all(t.isdigit() for t in toks) else
                      next((d for d, conj in DIMENSIONES if set(toks) - MEDIAS - {"—"} <= conj), "Variante"))
            dims.append(dict(nombre=nombre, opciones=[dict(clave=t, etiqueta=t if t.isdigit() else POR_BASE.get((g["base"], t)) or (VARIANTE.get(t, (t, 0))[0] if t != "normal" else "normal")) for t in toks]))
        g["dims"] = [d for d in dims if len(d["opciones"]) > 1]
        for v in g["variantes"]:
            v["claves"] = [v["_var"][i] if i < len(v["_var"]) else "—" for i in range(n) if len(dims[i]["opciones"]) > 1]
            v.pop("_orden", None); v.pop("_var", None)

        out.append(g)
    usos = [u for u, _, _ in USOS] + ["tuyos"]
    out.sort(key=lambda g: (usos.index(g["uso"]), not g["destacado"], ORDEN.get(g["base"], 999), g["nombre"]))
    return out
