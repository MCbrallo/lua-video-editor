# Lua · buscar y revisar imágenes. Corre en video-env con las funciones de
# el motor de antes, sin escribir en su carpeta: la caché de búsqueda va a la caché de
# Lua y la revisión apunta su gasto ahí. Solo entra en Biblioteca\Imágenes lo que pasa la revisión: fuera los
# bancos de imágenes, lo que el OCR lee como marca de agua y lo que Claude ve con marca, texto encima, hecho con IA,
# collage, con personas en primer plano o famosas, o de calidad baja. Nada se descarta en silencio.
#   python imagenes_trabajo.py buscar "consulta" <cache> [--formato vertical]
#   python imagenes_trabajo.py revisar <pedido.json> <Biblioteca\Imágenes> <cache>
# Una línea JSON por evento. La clave de la API la lee claude_api y nunca se imprime.
import os, sys, json, re, argparse, unicodedata
from rutas import MOTOR
sys.path.insert(0, str(MOTOR)); sys.path.insert(0, str(MOTOR / "imagenes"))


def decir(**d):
    sys.stdout.write(json.dumps(d, ensure_ascii=False) + "\n"); sys.stdout.flush()


def nombre_archivo(t, n=60):
    t = unicodedata.normalize("NFKD", t or "imagen").encode("ascii", "ignore").decode()
    t = re.sub(r"[^A-Za-z0-9]+", " ", t).strip().lower()
    return (re.sub(r"\s+", "_", t)[:n] or "imagen").strip("_")


def buscar(q, cache, formato):
    import imagenes as I, revision as RV
    I.CACHE = os.path.join(cache, "busquedas")             # no en la caché
    R = I.buscar(q, formato=formato, colocacion="pegatina", n=40)
    out = []
    for c in R["candidatos"]:
        st = RV.es_stock(c.get("url_imagen"), c.get("url_pagina"))
        if st: continue                                      # los bancos de imágenes ni se enseñan
        mini = c.get("miniatura")
        if mini and not os.path.isabs(mini): mini = os.path.normpath(os.path.join(I.ROOT, mini))
        out.append(dict(cid=c["cid"], titulo=c.get("titulo"), url=c["url_imagen"], pagina=c.get("url_pagina"), ancho=c.get("ancho"),
                        alto=c.get("alto"), dominio=c.get("dominio"), miniatura=mini if mini and os.path.exists(mini) else None, clase=c.get("clase")))
    decir(tipo="resultados", consulta=q, candidatos=out, avisos=R.get("avisos") or [], descartados=R.get("descartados"))


def revisar(pedido, destino, cache):
    import imagenes as I, revision as RV
    P = json.load(open(pedido, encoding="utf-8-sig"))
    q = P["consulta"]; items = P["imagenes"]
    tmp = os.path.join(cache, "revision", nombre_archivo(q)); os.makedirs(tmp, exist_ok=True)
    bajadas, fuera = [], []
    for k, it in enumerate(items, 1):
        decir(tipo="paso", texto=f"Bajando {k} de {len(items)}")
        st = RV.es_stock(it.get("url"), it.get("pagina"))
        if st: fuera.append(dict(it, motivos=[f"banco de imágenes ({st})"])); continue
        try:
            datos = I._traer(dict(url=it["url"], pagina=it.get("pagina")))
            b, ext, w, h, dh = I._normalizar(datos, it.get("titulo") or q)
        except Exception as e:
            fuera.append(dict(it, motivos=[f"no se pudo bajar ({e})"])); continue
        r = os.path.join(tmp, f"{k:02d}.{ext}"); open(r, "wb").write(b)
        bajadas.append(dict(it, ruta=r, ancho=w, alto=h))
    decir(tipo="paso", texto="Mirando marcas de agua")
    para_claude = []
    for im in bajadas:
        oc = None
        try: oc = RV.marca_ocr(im["ruta"])
        except Exception as e: decir(tipo="aviso", texto=f"OCR no disponible ({e})")
        if oc: fuera.append(dict(im, motivos=[f"marca de agua leída («{oc}»)"]))
        else: para_claude.append(im)
    V = []
    if para_claude:
        decir(tipo="paso", texto=f"Claude revisa {len(para_claude)}")
        V = RV.mirar(cache, [im["ruta"] for im in para_claude], q, P.get("contexto", ""), os.path.join(tmp, "respuesta.json"))
    por = {v["n"]: v for v in V}
    buenas = []
    carpeta = os.path.join(destino, nombre_archivo(q, 40)); os.makedirs(carpeta, exist_ok=True)
    for n, im in enumerate(para_claude, 1):
        v = por.get(n); mot = RV.veredicto(v) if v else ["Claude no contestó por esta"]
        if mot: fuera.append(dict(im, motivos=mot, nota=(v or {}).get("nota"))); continue
        base = nombre_archivo(im.get("titulo") or q); ext = os.path.splitext(im["ruta"])[1]
        dst = os.path.join(carpeta, base + ext); j = 2
        while os.path.exists(dst): dst = os.path.join(carpeta, f"{base}_{j}{ext}"); j += 1
        os.replace(im["ruta"], dst)
        buenas.append(dict(ruta=dst, url=im["url"], pagina=im.get("pagina"), titulo=im.get("titulo"), consulta=q, ancho=im["ancho"],
                           alto=im["alto"], calidad=v.get("calidad"), nota=v.get("nota")))
    for x in fuera: x.pop("ruta", None)
    decir(tipo="hecho", buenas=buenas, fuera=fuera)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("orden", choices=["buscar", "revisar"]); ap.add_argument("a"); ap.add_argument("b")
    ap.add_argument("c", nargs="?"); ap.add_argument("--formato", default="vertical")
    a = ap.parse_args()
    try:
        if a.orden == "buscar": buscar(a.a, a.b, a.formato)
        else: revisar(a.a, a.b, a.c)
    except Exception as e:
        import traceback
        decir(tipo="error", error=str(e)[-400:], detalle=traceback.format_exc()[-1200:]); sys.exit(1)
