# Lua · notas desde el móvil. La copia de revisión se deja en la carpeta que elige el usuario (Preferencias, Carpetas), en <proyecto>,
# con un <vídeo>_notas.txt al lado. El usuario la ve en el móvil con la app de Drive y escribe sus notas en texto, una por
# línea con el minuto delante («1:23 quita esta pausa», «0:40-0:52 más corto»). Lua lee cualquier .txt o .md de esa
# carpeta (el de plantilla editado, o uno que guarde en ella desde su app de notas con Compartir > Drive) y, si no
# llega, el mismo texto se pega en Lua. Cada nota entra como marcador en la secuencia de esa revisión, en
# el fotograma de su minuto. Nada de servicios ni cuentas nuevas: solo una carpeta que el PC ya sincroniza (Drive, OneDrive…).
# Por qué no una página HTML junto al vídeo: la app de Drive no ejecuta HTML (enseña el código), y abierta en Chrome
# desde Drive no puede escribir de vuelta en Drive ni cargar el vídeo de al lado. Lo único que funciona siempre es texto.
import os, re, json, time, shutil, hashlib, threading
from pathlib import Path
from fastapi import APIRouter

rutas = APIRouter()
_m = None
_cerrojo = threading.Lock()
_leidos: dict[str, tuple[float, int, list]] = {}      # ruta -> (mtime, tamaño, notas): Drive no se lee dos veces igual
EXT_NOTAS = (".txt", ".md")


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


# ------------------------------------------------------------ dónde se copian
def base_drive() -> Path | None:
    """La carpeta que cada uno elige en Preferencias, Carpetas (la de Drive, OneDrive, Dropbox o la que se vea en su móvil).
    Sin elegir no se copia nada. LUA_DRIVE la fija en las pruebas"""
    env = os.environ.get("LUA_DRIVE")
    if env: return Path(env)
    import srv_preferencias
    c = srv_preferencias.leer()["carpeta_revision"]
    return Path(c) if c else None


def _limpio(n: str) -> str:
    n = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", n).strip().rstrip(".")
    return n[:80] or "Proyecto"


def _carpeta(d: Path, b: Path) -> Path:
    """La carpeta del proyecto en Drive, con el nombre de su carpeta .montaxe"""
    return b / _limpio(d.name[: -len(".montaxe")] if d.name.endswith(".montaxe") else d.name)


# ------------------------------------------------------------ registro de revisiones del proyecto
def _archivo(d: Path) -> Path: return d / "movil.json"


def _leer(d: Path, pid: str) -> dict:
    try:
        x = json.loads(_archivo(d).read_text(encoding="utf-8"))
        # un proyecto duplicado se lleva este archivo: sus revisiones son de otro proyecto y no cuentan
        if x.get("pid") == pid: return x
    except (OSError, ValueError): pass
    return dict(pid=pid, revisiones=[], hechas=[])


def _escribir(d: Path, x: dict):
    f = _archivo(d); tmp = f.with_name(f"{f.name}.{os.urandom(4).hex()}.tmp")
    tmp.write_text(json.dumps(x, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, f)


PLANTILLA = """# Notas de la revisión {nombre}
# Secuencia {secuencia}, {dur}.
#
# Escribe una nota por línea con el minuto delante, el que sale abajo en el vídeo.
#   1:23 quita esta pausa
#   0:40-0:52 más corto
# Una línea sin minuto, justo debajo de una nota, sigue esa nota.
# Las líneas que empiezan por # no cuentan.
# Al guardar, Lua pone cada nota como marcador en su sitio. También vale guardar en esta
# carpeta cualquier otro .txt con las notas, por ejemplo desde la app de notas del móvil.

"""


def _mmss(s: float) -> str:
    s = int(s); return f"{s // 3600}:{s // 60 % 60:02d}:{s % 60:02d}" if s >= 3600 else f"{s // 60}:{s % 60:02d}"


def _copiar(rev: dict, carpeta: Path) -> str:
    """Copia el vídeo a Drive con otro nombre y lo renombra al final, así Drive nunca sube medio archivo. La plantilla
    de notas solo se escribe si no existe (no se pisan las notas del usuario)"""
    carpeta.mkdir(parents=True, exist_ok=True)
    src = Path(rev["ruta_local"]); dst = carpeta / rev["archivo"]
    tmp = dst.with_name(dst.name + ".part")
    shutil.copyfile(src, tmp); os.replace(tmp, dst)
    notas = carpeta / f"{dst.stem}_notas.txt"
    if not notas.exists():
        txt = PLANTILLA.format(nombre=dst.name, secuencia=rev.get("secuencia") or "", dur=_mmss(rev.get("dur", 0)))
        # utf-8 con BOM y saltos de Windows: así lo abre bien cualquier editor, también el del móvil
        notas.write_text(txt.replace("\n", "\r\n"), encoding="utf-8-sig")
    return str(dst)


@rutas.post("/api/movil/{pid}/revision")
def revision(pid: str, cuerpo: dict):
    """Una revisión recién exportada (destino Revisión): se apunta y se copia a Drive con su plantilla de notas"""
    d = _m.carpeta_proyecto(pid)
    if not d: return _m.mal("No encuentro el proyecto", 404)
    local = Path(str(cuerpo.get("ruta", ""))).resolve()
    if local.parent != (d / "exportado").resolve() or not local.is_file(): return _m.mal("Esa revisión no está en la carpeta exportado", 400)
    fps = float(cuerpo.get("fps") or 0)
    if fps <= 0: return _m.mal("Falta la cadencia de la secuencia", 400)
    desde, hasta = int(cuerpo.get("desde", 0)), int(cuerpo.get("hasta", 0))
    rev = dict(archivo=local.name, ruta_local=str(local), ruta_drive=None, sid=str(cuerpo.get("sid") or ""), secuencia=str(cuerpo.get("secuencia") or ""),
               desde=desde, hasta=hasta, fps=fps, dur=max(0.0, (hasta - desde) / fps), cuando=time.time())
    b = base_drive(); error = None
    if b is None:
        error = None
    else:
        try:
            rev["ruta_drive"] = _copiar(rev, _carpeta(d, b))
        except OSError as e:
            error = f"No he podido copiarla a la carpeta de las revisiones ({e.strerror or e})."
    with _cerrojo:
        x = _leer(d, pid)
        x["revisiones"] = [r for r in x["revisiones"] if r["archivo"] != rev["archivo"]] + [rev]
        _escribir(d, x)
    _m.log("móvil: revisión", rev["archivo"], "→", rev["ruta_drive"] or error)
    return dict(ruta_drive=rev["ruta_drive"], error=error)


@rutas.post("/api/movil/{pid}/copiar")
def copiar_otra_vez(pid: str, cuerpo: dict):
    """Volver a copiar a Drive una revisión que no llegó (Drive cerrado al exportar)"""
    d = _m.carpeta_proyecto(pid)
    if not d: return _m.mal("No encuentro el proyecto", 404)
    b = base_drive()
    if b is None: return _m.mal("Elige antes la carpeta de las revisiones en Preferencias, Carpetas", 409)
    with _cerrojo:
        x = _leer(d, pid)
        rev = next((r for r in x["revisiones"] if r["archivo"] == cuerpo.get("archivo")), None)
        if not rev: return _m.mal("No encuentro esa revisión", 404)
        if not Path(rev["ruta_local"]).is_file(): return _m.mal("La revisión ya no está en la carpeta exportado", 410)
        try: rev["ruta_drive"] = _copiar(rev, _carpeta(d, b))
        except OSError as e: return _m.mal(f"No he podido copiarla ({e.strerror or e})", 500)
        _escribir(d, x)
    return dict(ruta_drive=rev["ruta_drive"])


# ------------------------------------------------------------ leer las notas
_T = r"(\d{1,2}(?::\d{1,2}){1,2}(?:[.,]\d+)?|\d+(?:[.,]\d+)?\s*s\b)"
_LINEA = re.compile(r"^\s*(?:[-•*·>]\s*)?(?:(?:en\s+el\s+)?min(?:uto)?\.?\s*)?" + _T +
                    r"(?:\s*(?:-|–|—|a|al|hasta)\s*" + _T + r")?\s*[:.,;)\-–—]?\s*(.*)$", re.I)


def _segundos(x: str) -> float:
    x = x.strip().replace(",", ".")
    if x.lower().endswith("s"): return float(x[:-1].strip())
    p = [float(v) for v in x.split(":")]
    return p[0] * 60 + p[1] if len(p) == 2 else p[0] * 3600 + p[1] * 60 + p[2]


def leer_texto(texto: str) -> list[dict]:
    """Las notas de un texto: [{t, t2, texto}] con t en segundos del vídeo de revisión (None si no lleva minuto).
    Una línea sin minuto justo debajo de una nota la sigue; tras una línea en blanco, es una nota suelta"""
    out: list[dict] = []; seguida = False
    for linea in texto.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        s = linea.strip()
        if not s: seguida = False; continue
        if s.startswith("#"): continue
        m = _LINEA.match(s)
        if m:
            try: t = _segundos(m.group(1)); t2 = _segundos(m.group(2)) if m.group(2) else None
            except ValueError: m = None
        if m:
            if t2 is not None and t2 <= t: t2 = None
            out.append(dict(t=t, t2=t2, texto=m.group(3).strip())); seguida = True
        elif seguida and out:
            out[-1]["texto"] = f"{out[-1]['texto']} {s}".strip()
        else:
            out.append(dict(t=None, t2=None, texto=s)); seguida = True
    return [n for n in out if n["texto"] or n["t"] is not None]


def _nota(n: dict, rev: dict | None, origen: str, sid: str, fps: float, desde: int = 0, hasta: int | None = None) -> dict:
    """Una nota con su fotograma en la secuencia. El minuto es el del vídeo de revisión, que empieza en el principio de
    su tramo (`desde`): es el que sale abajo con «Borrador». Lo que pasa del final se queda en el último fotograma"""
    t = n["t"]
    f = desde + round((t or 0) * fps)
    if hasta and hasta > desde: f = min(f, hasta - 1)
    dur = round((n["t2"] - t) * fps) if t is not None and n["t2"] is not None else 0
    clave = f"{origen}|{t}|{n['t2']}|{n['texto']}"
    return dict(id=hashlib.sha1(clave.encode("utf-8")).hexdigest()[:12], sid=sid, f=max(0, int(f)), dur=max(0, int(dur)), t=t, texto=n["texto"],
                sin_minuto=t is None, origen=origen, revision=rev["archivo"] if rev else None)


def _revision_de(nombre: str, mtime: float, revs: list[dict]) -> dict | None:
    """A qué revisión va un archivo de notas: la del mismo nombre si empieza igual que el vídeo; si no, la última que
    ya estaba en Drive cuando se escribieron las notas"""
    con = [r for r in revs if r.get("ruta_drive")]
    for r in sorted(con, key=lambda r: -len(Path(r["archivo"]).stem)):
        if nombre.lower().startswith(Path(r["archivo"]).stem.lower()): return r
    antes = [r for r in con if r["cuando"] <= mtime + 5]
    return max(antes or con, key=lambda r: r["cuando"], default=None)


def _leer_archivo(p: Path) -> list:
    st = p.stat()
    ya = _leidos.get(str(p))
    if ya and ya[0] == st.st_mtime and ya[1] == st.st_size: return ya[2]
    if st.st_size > 512 * 1024: return []
    crudo = p.read_bytes()
    try: txt = crudo.decode("utf-8-sig")
    except UnicodeDecodeError: txt = crudo.decode("cp1252", errors="replace")
    notas = leer_texto(txt)
    _leidos[str(p)] = (st.st_mtime, st.st_size, notas)
    return notas


def pendientes(d: Path, pid: str) -> tuple[dict, list[dict], list[str]]:
    x = _leer(d, pid); hechas = set(x.get("hechas", [])); out: list[dict] = []; avisos: list[str] = []
    carpetas = {Path(r["ruta_drive"]).parent for r in x["revisiones"] if r.get("ruta_drive")}
    for c in carpetas:
        try: archivos = [p for p in c.iterdir() if p.suffix.lower() in EXT_NOTAS and not p.name.startswith((".", "~"))]
        except OSError: continue      # Drive cerrado o sin conexión: se mira en la siguiente vuelta
        for p in archivos:
            try: notas = _leer_archivo(p); mt = p.stat().st_mtime
            except OSError as e: avisos.append(f"No he podido leer {p.name} ({e.strerror or e})"); continue
            rev = _revision_de(p.name, mt, [r for r in x["revisiones"] if r.get("ruta_drive") and Path(r["ruta_drive"]).parent == c])
            if not rev: continue
            for n in notas:
                k = _nota(n, rev, p.name, rev["sid"], rev["fps"], rev["desde"], rev["hasta"])
                if k["id"] not in hechas: out.append(k)
    return x, out, avisos


@rutas.get("/api/movil/{pid}")
def estado(pid: str):
    """Las revisiones de este proyecto y las notas que aún no han entrado. La interfaz pregunta cada 30 s mientras el
    proyecto está abierto: esa es la vigilancia (no hace falta un hilo mirando Drive con todo cerrado)"""
    d = _m.carpeta_proyecto(pid)
    if not d: return _m.mal("No encuentro el proyecto", 404)
    with _cerrojo: x, notas, avisos = pendientes(d, pid)
    b = base_drive()
    revs = [dict(archivo=r["archivo"], secuencia=r["secuencia"], sid=r["sid"], dur=r["dur"], cuando=r["cuando"], en_drive=bool(r.get("ruta_drive")),
                 ruta_drive=r.get("ruta_drive"), local=Path(r["ruta_local"]).is_file()) for r in sorted(x["revisiones"], key=lambda r: -r["cuando"])]
    return dict(drive=str(b) if b else None, carpeta=str(_carpeta(d, b)) if b else None, revisiones=revs, pendientes=notas, avisos=avisos)


@rutas.post("/api/movil/{pid}/pegar")
def pegar(pid: str, cuerpo: dict):
    """Las notas de un texto pegado en Lua (de WhatsApp, del correo o de donde sea), para la revisión elegida o, sin
    revisión, para la secuencia abierta desde su principio"""
    d = _m.carpeta_proyecto(pid)
    if not d: return _m.mal("No encuentro el proyecto", 404)
    x = _leer(d, pid)
    rev = next((r for r in x["revisiones"] if r["archivo"] == cuerpo.get("revision")), None)
    notas = leer_texto(str(cuerpo.get("texto", ""))[:200_000])
    if rev: out = [_nota(n, rev, "pegado", rev["sid"], rev["fps"], rev["desde"], rev["hasta"]) for n in notas]
    else:
        fps = float(cuerpo.get("fps") or 30)
        out = [_nota(n, None, "pegado", str(cuerpo.get("sid") or ""), fps, 0, int(cuerpo.get("hasta") or 0) or None) for n in notas]
    return dict(notas=out)


@rutas.post("/api/movil/{pid}/hechas")
def hechas(pid: str, cuerpo: dict):
    """Las notas que ya son marcadores. No vuelven aunque el usuario borre el marcador después de hacer el cambio"""
    d = _m.carpeta_proyecto(pid)
    if not d: return _m.mal("No encuentro el proyecto", 404)
    ids = [str(i)[:16] for i in (cuerpo.get("ids") or [])][:2000]
    with _cerrojo:
        x = _leer(d, pid)
        x["hechas"] = list(dict.fromkeys([*x.get("hechas", []), *ids]))[-5000:]
        _escribir(d, x)
    return dict(ok=True)
