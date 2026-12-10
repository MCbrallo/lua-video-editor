# Lua · buscar y bajar de YouTube. Solo en el PC donde se hace Lua, la versión que se reparte no lo lleva. Corre con el Python del
# sistema, que es el que tiene yt-dlp, y usa las opciones del programa que diga app\local.json (youtube). Escribe una línea
# JSON por evento, que lee servidor\musica.py.
#   py -3.12 youtube_trabajo.py buscar "consulta" [-n 8]
#   py -3.12 youtube_trabajo.py info <url>
#   py -3.12 youtube_trabajo.py bajar <url> --carpeta <Biblioteca\Música> --meta <carpeta de la caché> [--desde 1:02 --hasta 2:30] [--lista] [--video]
# Sin --video baja el mejor audio y lo deja en FLAC con título, autor y portada. Con --video
# (recursos para Medios) baja el vídeo con su sonido en MP4, H.264 hasta 1080p, que Lua abre sin convertir. Lo que no es el
# audio (la ficha .info.json y la portada) va a --meta, nunca a la biblioteca.
import os, sys, json, argparse, importlib.machinery, importlib.util

from rutas import YOUTUBE


def decir(**d):
    sys.stdout.write(json.dumps(d, ensure_ascii=False) + "\n"); sys.stdout.flush()


def opciones_youtube():
    ld = importlib.machinery.SourceFileLoader("opciones_yt", str(YOUTUBE))
    sp = importlib.util.spec_from_loader("opciones_yt", ld); m = importlib.util.module_from_spec(sp)
    # ese programa abre su ventana solo dentro de su main. Cargarlo no la abre
    ld.exec_module(m)
    return dict(m.BASE_OPTS), m


def minutos(t):
    if t in (None, ""): return None
    if isinstance(t, (int, float)): return float(t)
    p = [float(x) for x in str(t).replace(",", ".").split(":")]
    s = 0.0
    for x in p: s = s * 60 + x
    return s


def ficha(e):
    d = e.get("duration") or 0
    return dict(id=e.get("id"), titulo=e.get("title"), autor=e.get("channel") or e.get("uploader"), duracion=d,
                vistas=e.get("view_count"), url=e.get("webpage_url") or e.get("url") or (f"https://www.youtube.com/watch?v={e.get('id')}" if e.get("id") else None),
                miniatura=(e.get("thumbnails") or [{}])[-1].get("url") if e.get("thumbnails") else e.get("thumbnail"))


def buscar(q, n):
    import yt_dlp
    o, _ = opciones_youtube()
    with yt_dlp.YoutubeDL(dict(o, extract_flat=True, skip_download=True)) as y:
        r = y.extract_info(f"ytsearch{n}:{q}", download=False)
    decir(tipo="resultados", resultados=[ficha(e) for e in r.get("entries") or []])


def info(url):
    import yt_dlp
    o, _ = opciones_youtube()
    with yt_dlp.YoutubeDL(dict(o, extract_flat="in_playlist", skip_download=True, noplaylist=False)) as y:
        r = y.extract_info(url, download=False)
    lista = r.get("_type") == "playlist"
    decir(tipo="info", lista=lista, n=(r.get("playlist_count") or len(list(r.get("entries") or []))) if lista else 1, **ficha(r))


def bajar(url, carpeta, meta, desde, hasta, lista, video=False):
    import yt_dlp
    from yt_dlp.utils import download_range_func
    o, B = opciones_youtube()
    os.makedirs(carpeta, exist_ok=True); os.makedirs(meta, exist_ok=True)
    hechos = []

    def gancho(d):
        st = d.get("status"); inf = d.get("info_dict") or {}
        if st == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate"); hecho = d.get("downloaded_bytes") or 0
            decir(tipo="progreso", pct=round(min(hecho * 100 / total, 100), 1) if total else None, bytes=hecho, total=total,
                  velocidad=d.get("speed"), queda=d.get("eta"), titulo=inf.get("title"),
                  indice=inf.get("playlist_index"), de=inf.get("n_entries") or inf.get("playlist_count"))
        elif st == "finished":
            decir(tipo="progreso", pct=100, texto="Descargado, preparando el vídeo" if video else "Descargado, preparando el FLAC", titulo=inf.get("title"))

    def gancho_pp(d):
        if d.get("status") == "started":
            decir(tipo="paso", texto=B.PP_NAMES.get(d.get("postprocessor"), d.get("postprocessor")))

    def al_final(ruta):
        hechos.append(ruta)

    plantilla = "%(playlist_title,playlist_id)s/%(playlist_index)03d - %(title)s.%(ext)s" if lista else "%(title)s.%(ext)s"
    comunes = dict(outtmpl={"default": plantilla, "infojson": os.path.join(meta, "%(id)s"), "thumbnail": os.path.join(meta, "%(id)s")},
                   paths={"home": carpeta}, noplaylist=not lista, ignoreerrors=lista, writeinfojson=True, writethumbnail=True,
                   progress_hooks=[gancho], postprocessor_hooks=[gancho_pp], post_hooks=[al_final])
    if video:
        # H.264 y AAC si los hay (los abre todo sin convertir); si no, lo mejor hasta 1080p y se junta en MP4
        o.update(format="bv*[vcodec^=avc1][height<=1080]+ba[acodec^=mp4a]/bv*[height<=1080]+ba/b[height<=1080]/b",
                 merge_output_format="mp4", postprocessors=[{"key": "FFmpegMetadata", "add_metadata": True}], **comunes)
    else:
        o.update(format="ba/b", postprocessors=[{"key": "FFmpegExtractAudio", "preferredcodec": "flac"}, {"key": "FFmpegMetadata", "add_metadata": True},
                                                {"key": "EmbedThumbnail", "already_have_thumbnail": True}], **comunes)
    a, b = minutos(desde), minutos(hasta)
    if a is not None or b is not None:
        o["download_ranges"] = download_range_func(None, [(a or 0.0, b if b is not None else float("inf"))])
    with yt_dlp.YoutubeDL(o) as y:
        r = y.extract_info(url, download=True)
    entradas = (r.get("entries") or []) if r.get("_type") == "playlist" else [r]
    piezas = [dict(id=e.get("id"), titulo=e.get("title"), autor=e.get("channel") or e.get("uploader"),
                   url=e.get("webpage_url") or f"https://www.youtube.com/watch?v={e.get('id')}", duracion=e.get("duration"))
              for e in entradas if e]
    decir(tipo="hecho", archivos=hechos, piezas=piezas, lista=r.get("title") if r.get("_type") == "playlist" else None)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("orden", choices=["buscar", "info", "bajar"]); ap.add_argument("que")
    ap.add_argument("-n", type=int, default=8); ap.add_argument("--carpeta"); ap.add_argument("--meta")
    ap.add_argument("--desde"); ap.add_argument("--hasta"); ap.add_argument("--lista", action="store_true"); ap.add_argument("--video", action="store_true")
    a = ap.parse_args()
    try:
        if a.orden == "buscar": buscar(a.que, a.n)
        elif a.orden == "info": info(a.que)
        else: bajar(a.que, a.carpeta, a.meta, a.desde, a.hasta, a.lista, a.video)
    except Exception as e:
        try:
            _, B = opciones_youtube(); msg = B.clean_err(e)
        except Exception: msg = str(e)
        decir(tipo="error", error=msg); sys.exit(1)
