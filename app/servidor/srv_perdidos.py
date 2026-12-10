# Lua · medios perdidos y recoger archivos. Al abrir un proyecto se mira
# cada medio. Si su archivo ya no está donde estaba, se busca por su huella (el id del medio es la huella de su
# contenido) en las carpetas de la biblioteca y cerca de donde estaba. Si aparece, se reubica solo. Si no, el editor
# deja elegir la ruta nueva y con ella reubica los demás que estaban en la misma carpeta. Mientras falta, el visor
# enseña un gris en su sitio y el editor dice qué falta: nunca un negro sin explicación. Exportar sigue parado hasta
# que aparezca (antes_de_exportar), así lo gris nunca sale en un vídeo.
import os, json, time, string, shutil, secrets, threading
import codificadores as _cod
from pathlib import Path
from fastapi import APIRouter
from fastapi.responses import FileResponse, JSONResponse, Response

rutas = APIRouter()
_m = None
FALTAN: dict[str, dict] = {}          # rid -> recurso del proyecto (medidas y ruta), para los sustitutos grises
_cerrojo_sust = threading.Lock()
EXT_MEDIO = {".mp4", ".mov", ".mkv", ".webm", ".m4v", ".avi", ".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg", ".opus",
             ".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif", ".avif", ".mts", ".m2ts", ".mxf"}
# Buscar no puede dejar el editor parado: como mucho tantos archivos mirados y tantos segundos
MAX_ARCHIVOS, MAX_S = 60000, 6.0


def registrar(app, principal):
    global _m
    _m = principal
    app.include_router(rutas)


def _huella(p):
    try: return _m.huella(p)
    except OSError: return None


def _recurso_cache(rid):
    f = _m.CACHE / rid / "recurso.json"
    try: return json.load(open(f, encoding="utf-8")) if f.exists() else None
    except ValueError: return None


def _sitios(ruta_vieja, d_proyecto, otras):
    """Dónde buscar, de lo más probable a lo menos, con cuánta profundidad. La carpeta donde estaba y sus padres (un
    bruto movido a una subcarpeta), la misma ruta en otras unidades (C:, G:, Drive), el proyecto, las carpetas de los
    otros medios del proyecto y la biblioteca"""
    out, vistos = [], set()

    def add(p, prof):
        try: p = Path(p)
        except TypeError: return
        k = str(p).lower()
        if k in vistos or not p.is_dir(): return
        vistos.add(k); out.append((p, prof))
    v = Path(ruta_vieja)
    for i, padre in enumerate(list(v.parents)[:3]):
        if len(padre.parts) > 1: add(padre, (3, 2, 1)[i])
    if os.name == "nt" and v.drive and len(v.parts) > 1:
        for letra in string.ascii_uppercase[2:]:
            otra = Path(f"{letra}:\\") / Path(*v.parts[1:])
            if otra.parent.exists(): add(otra.parent, 2)
    add(d_proyecto, 4)
    for o in otras: add(Path(o).parent, 2)
    add(_m.BIBLIOTECA, 6)
    return out


def _recorrer(base, prof, limite):
    """Los archivos de medio bajo `base`, hasta `prof` niveles, sin entrar en carpetas ocultas"""
    pila = [(base, 0)]
    while pila:
        d, n = pila.pop()
        try: hijos = list(os.scandir(d))
        except OSError: continue
        for e in hijos:
            if limite["n"] <= 0 or time.time() > limite["fin"]: return
            if e.name.startswith((".", "$")): continue
            try:
                if e.is_dir(follow_symlinks=False):
                    if n + 1 < prof: pila.append((e.path, n + 1))
                elif Path(e.name).suffix.lower() in EXT_MEDIO:
                    limite["n"] -= 1
                    yield e
            except OSError: continue


def buscar(perdidos, d_proyecto, otras):
    """{rid: ruta nueva} de los perdidos que aparecen. Candidatos por nombre (barato) y por tamaño si se conoce. Cada
    uno se confirma con la huella, que es el id del medio"""
    hallados, limite = {}, dict(n=MAX_ARCHIVOS, fin=time.time() + MAX_S)
    sitios = []
    for rid, r in perdidos.items():
        for s in _sitios(r.get("ruta") or "", d_proyecto, otras):
            if s not in sitios: sitios.append(s)
    por_nombre, por_tam = {}, {}
    for rid, r in perdidos.items():
        por_nombre.setdefault(Path(r.get("ruta") or r.get("nombre") or "").name.lower(), []).append(rid)
        b = r.get("bytes") or (_recurso_cache(rid) or {}).get("bytes")
        if b: por_tam.setdefault(int(b), []).append(rid)
    for base, prof in sitios:
        for e in _recorrer(base, prof, limite):
            faltan = [x for x in por_nombre.get(e.name.lower(), []) if x not in hallados]
            try: tam = e.stat().st_size
            except OSError: continue
            faltan += [x for x in por_tam.get(tam, []) if x not in hallados and x not in faltan]
            if not faltan: continue
            h = _huella(e.path)
            if h in faltan: hallados[h] = e.path
            if len(hallados) == len(perdidos): return hallados
    return hallados


def _reapuntar_cache(rid, ruta):
    """El recurso de la caché sigue al archivo: su ruta y, si el maestro era el original, también el maestro"""
    rec = _recurso_cache(rid)
    if not rec: return
    vieja = rec.get("ruta")
    rec["ruta"] = str(ruta); rec["nombre"] = Path(ruta).name
    if rec.get("maestro") == vieja: rec["maestro"] = str(ruta)
    _m.guardar_recurso(rec)


def _completa(rid, ruta):
    """La caché del medio tiene lo que necesita el motor. Si no (la borró el tope de la caché o se abre en otro
    equipo), se prepara otra vez detrás"""
    import srv_cola as cola
    rec = _recurso_cache(rid)
    if rec and cola.listo(rec) and not rec.get("pendiente"): return True
    if cola.pendiente(rid): return False
    try:
        if Path(ruta).suffix.lower() in _m.EXT_IMAGEN: _m.preparar_imagen(str(Path(ruta).resolve())); return True
        nuevo = _m.planear(ruta)
        if nuevo["id"] != rid: return True        # no es el mismo contenido: no se toca
        _m.guardar_recurso(dict(nuevo, pendiente=True)); cola.poner(nuevo)
    except Exception as e:
        _m.log("no he podido volver a preparar", ruta, e); return True
    return False


@rutas.post("/api/proyecto/{pid}/medios")
def comprobar(pid: str, cuerpo: dict):
    """Mira los medios del proyecto (los manda el editor, con las rutas que tiene ahora). Por cada uno: ok,
    preparando, reubicado (con la ruta nueva, que el editor guarda) o falta."""
    import srv_cola as cola
    d = _m.carpeta_proyecto(pid)
    if not d: return JSONResponse({"error": "No encuentro el proyecto"}, status_code=404)
    recursos = cuerpo.get("recursos") or {}
    out, perdidos, otras = {}, {}, []
    for rid, r in recursos.items():
        ruta = r.get("ruta") or ""
        if ruta and Path(ruta).is_file(): otras.append(ruta)
        else: perdidos[rid] = r
    hallados = buscar(perdidos, d, otras) if perdidos else {}
    for rid, r in recursos.items():
        ruta = hallados.get(rid) or r.get("ruta") or ""
        if rid in perdidos and rid not in hallados:
            FALTAN[rid] = dict(r, id=rid)
            # sin_cache: en su sitio se ve un gris. Con caché se ve bien, pero sin el original no se exporta
            out[rid] = dict(estado="falta", nombre=r.get("nombre"), ruta=r.get("ruta"), sin_cache=_recurso_cache(rid) is None)
            continue
        FALTAN.pop(rid, None)
        if rid in hallados:
            _reapuntar_cache(rid, ruta); _m.log("reubicado por su huella", r.get("nombre"), "→", ruta)
        listo = _completa(rid, ruta)
        e = dict(estado="reubicado" if rid in hallados else "ok" if listo else "preparando", nombre=r.get("nombre"))
        if rid in hallados: e["ruta"] = str(ruta)
        if not listo: e["preparando"] = True
        out[rid] = e
    falta = [x for x in out.values() if x["estado"] == "falta"]
    if falta: _m.log("medios perdidos al abrir", d.name, ", ".join(str(x["nombre"]) for x in falta))
    return dict(medios=out, faltan=len(falta), cola=cola.estado(",".join(out)).get("cola", 0))


@rutas.post("/api/proyecto/{pid}/reubicar")
def reubicar(pid: str, cuerpo: dict):
    """el usuario eligió dónde está ahora un medio perdido. Tiene que ser el mismo archivo (la misma huella). Con él se
    buscan en esa carpeta los demás perdidos que estaban en la misma carpeta que él, por nombre y huella."""
    d = _m.carpeta_proyecto(pid)
    if not d: return JSONResponse({"error": "No encuentro el proyecto"}, status_code=404)
    rid, ruta = cuerpo.get("rid", ""), cuerpo.get("ruta", "")
    perdidos = cuerpo.get("perdidos") or {}
    if not Path(ruta).is_file(): return JSONResponse({"error": "No encuentro ese archivo"}, status_code=404)
    if _huella(ruta) != rid:
        return JSONResponse({"error": "Ese archivo no es el mismo medio. Lua reconoce cada medio por lo que lleva dentro, no por el nombre"}, status_code=409)
    hechos = {rid: str(Path(ruta).resolve())}
    vieja = Path((perdidos.get(rid) or {}).get("ruta") or "").parent
    nueva = Path(ruta).parent
    for otro, r in perdidos.items():
        if otro in hechos or Path(r.get("ruta") or "").parent != vieja: continue
        cand = nueva / Path(r.get("ruta") or "").name
        if cand.is_file() and _huella(cand) == otro: hechos[otro] = str(cand.resolve())
    # los que no tenían nada en la caché se veían en gris: el editor tiene que volver a cargarlos
    sin_cache = [x for x in hechos if _recurso_cache(x) is None]
    for x, r in hechos.items():
        FALTAN.pop(x, None); _reapuntar_cache(x, r); _completa(x, r)
    _m.log("reubicados a mano", len(hechos), "en", nueva)
    return dict(reubicados=hechos, recargar=bool(sin_cache))


# ------------------------------------------------------------------ sustitutos grises de lo que falta
def _gris(rid, m, tipo):
    """Un vídeo gris del tamaño y la duración del medio (pequeño, un fotograma por segundo) o un segundo de silencio.
    Solo para la vista previa: exportar no deja seguir con medios perdidos (antes_de_exportar)."""
    d = _m.CACHE / "_faltan"; d.mkdir(exist_ok=True)
    if tipo == "audio":
        f = d / "silencio.wav"
        if not f.exists():
            tmp = d / f"silencio_{secrets.token_hex(3)}.wav"
            _m.ffmpeg(["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", "1", "-c:a", "pcm_s16le", f"file:{tmp}"], "silencio")
            os.replace(tmp, f)
        return f
    w, h = int(m.get("ancho") or 1920), int(m.get("alto") or 1080)
    k = 136 / max(1, min(w, h)); pw, ph = max(2, int(round(w * k / 2)) * 2), max(2, int(round(h * k / 2)) * 2)
    dur = max(1.0, float(m.get("duracion") or 1))
    f = d / f"{rid}_{pw}x{ph}_{dur:.0f}.mp4"
    if not f.exists():
        tmp = d / f"{f.stem}_{secrets.token_hex(3)}.mp4"
        _m.ffmpeg(["-f", "lavfi", "-i", f"color=c=0x3A4047:s={pw}x{ph}:r=1:d={dur + 1:.0f}", *_cod.h264_cpu(30, "ultrafast"),
                   "-pix_fmt", "yuv420p", "-g", "1", "-t", f"{dur + 1:.0f}", f"file:{tmp}"], "sustituto gris")
        os.replace(tmp, f)
    return f


def sustituto(rec, tipo):
    """Lo que sirve /media de un medio cuyo original no está y cuya caché tampoco. El maestro nunca: no se exporta gris"""
    if tipo not in ("proxy", "audio"): return Response(status_code=404)
    m = rec.get("medidas") or {}
    if tipo == "proxy" and m.get("tipo", rec.get("tipo")) not in ("video", None): return Response(status_code=404)
    try:
        with _cerrojo_sust: return FileResponse(_gris(rec.get("id"), m, tipo))
    except Exception as e:
        _m.log("sustituto", e); return Response(status_code=404)


def sin_cache(rid, tipo):
    r = FALTAN.get(rid)
    if not r: return Response(status_code=404)
    return sustituto(dict(r, medidas=dict(r.get("medidas") or {}, tipo=r.get("tipo"))), tipo)


# ------------------------------------------------------------------ recoger archivos (G)
_recogidas: dict[str, dict] = {}


@rutas.post("/api/proyecto/{pid}/recoger")
def recoger(pid: str, cuerpo: dict):
    """Copia el proyecto y todos sus medios a `destino`, en una carpeta <nombre>.montaxe con los medios en Medios, y
    reapunta las rutas de la copia. El proyecto de siempre no cambia. Va en un hilo, con su avance"""
    d = _m.carpeta_proyecto(pid)
    if not d: return JSONResponse({"error": "No encuentro el proyecto"}, status_code=404)
    destino = Path(cuerpo.get("destino") or "")
    if not cuerpo.get("destino") or not destino.is_dir(): return JSONResponse({"error": "Elige una carpeta que exista"}, status_code=400)
    try:
        destino.resolve().relative_to(d.resolve())
        return JSONResponse({"error": "No se puede recoger dentro del propio proyecto"}, status_code=400)
    except ValueError: pass
    P = _m.leer_json(d / "proyecto.json")
    medios = [(rid, Path(r.get("ruta") or "")) for rid, r in P.get("recursos", {}).items()]
    dentro = lambda p: str(p.resolve()).lower().startswith(str(d.resolve()).lower() + os.sep)
    fuera = [(rid, p) for rid, p in medios if p.is_file() and not dentro(p)]
    necesario = sum(p.stat().st_size for _, p in fuera) + _m.tamano(d)
    try: libre = shutil.disk_usage(destino).free
    except OSError: libre = None
    if libre is not None and libre < necesario * 1.02 + 50 * 2 ** 20:
        return JSONResponse({"error": f"No cabe. Hacen falta {necesario / 1e9:.1f} GB y en esa carpeta quedan {libre / 1e9:.1f} GB"}, status_code=409)
    tid = secrets.token_hex(4)
    T = _recogidas[tid] = dict(hecho=False, avance=0.0, texto="Empezando", error=None, total=necesario, copiado=0, faltan=[])
    threading.Thread(target=_recoger, args=(T, d, P, medios, destino), daemon=True).start()
    return dict(trabajo=tid, bytes=necesario, medios=len(fuera))


def _copiar(src, dst, T):
    """Copia por trozos para ir contando, y conserva la fecha"""
    with open(src, "rb") as a, open(dst, "wb") as b:
        while True:
            x = a.read(8 << 20)
            if not x: break
            b.write(x); T["copiado"] += len(x); T["avance"] = round(min(0.99, T["copiado"] / max(1, T["total"])), 3)
    shutil.copystat(src, dst)


def _recoger(T, d, P, medios, destino):
    tmp = destino / f".recogiendo_{secrets.token_hex(3)}"
    try:
        T["texto"] = "Copiando el proyecto"
        shutil.copytree(d, tmp, ignore=lambda c, ns: [n for n in ns if n in ("exportado", ".abierto.json") or n.endswith(".tmp")])
        (tmp / "exportado").mkdir(exist_ok=True)
        T["copiado"] += _m.tamano(tmp)
        (tmp / "Medios").mkdir(exist_ok=True)
        usados = set()
        for i, (rid, p) in enumerate(medios):
            r = P["recursos"][rid]
            if not p.is_file():
                T["faltan"].append(r.get("nombre") or p.name); continue
            try: rel = p.resolve().relative_to(d.resolve())
            except ValueError: rel = None
            if rel is not None:                       # ya dentro del proyecto (Grabaciones): va con la carpeta
                r["_rel"] = str(rel); continue
            n, k = p.name, 2
            while n.lower() in usados: n = f"{p.stem} ({k}){p.suffix}"; k += 1
            usados.add(n.lower())
            T["texto"] = f"Copiando {p.name} ({i + 1} de {len(medios)})"
            _copiar(p, tmp / "Medios" / n, T)
            r["_rel"] = str(Path("Medios") / n)
        base = _m.base_carpeta(_m.nombre_visible(P.get("nombre")) or "proyecto")
        final = _m.carpeta_libre(destino, base)
        for r in P["recursos"].values():
            rel = r.pop("_rel", None)
            if rel: r["ruta"] = str(final / rel)
        P["id"] = _m.nuevo_id()
        _m.escribir_json(tmp / "proyecto.json", P)
        (tmp / "diario.jsonl").unlink(missing_ok=True)       # el historial de deshacer es del original
        os.replace(tmp, final)
        T.update(hecho=True, avance=1.0, carpeta=str(final),
                 texto=f"Recogido en {final}" + (f". Faltaban {len(T['faltan'])}" if T["faltan"] else ""))
        _m.log("recoger", d.name, "→", final, "faltan", T["faltan"])
    except Exception as e:
        shutil.rmtree(tmp, ignore_errors=True)
        T.update(hecho=True, error=f"No he podido recogerlo ({getattr(e, 'strerror', None) or e})")
        _m.log("recoger falló", d.name, e)


@rutas.get("/api/recoger/{tid}")
def recoger_estado(tid: str):
    T = _recogidas.get(tid)
    if not T: return JSONResponse({"error": "No encuentro ese trabajo"}, status_code=404)
    return T
