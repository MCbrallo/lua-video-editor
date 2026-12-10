# Lua · análisis de una pieza de música de la biblioteca (3.10 y 3.12). Corre en music-env con
# las funciones, sin escribir nada en su carpeta: pulso y compases (beat_this), energía por compás, golpes y
# caídas, tonalidad, final real (remontaje.final_real) y un CLAP medio para buscar por
# descripción. Deja <huella>.json y <huella>_clap.npy en la caché.
#   python musica_analisis.py <carpeta de salida> <ruta>|<huella> [<ruta>|<huella> ...]
#   python musica_analisis.py --texto "algo con pulso y final limpio"      (un CLAP de texto, para buscar)
import os, sys, json, time
from rutas import MOTOR
sys.path.insert(0, str(MOTOR)); sys.path.insert(0, str(MOTOR / "musica"))
import numpy as np

VERSION = "m1"


def decir(**d):
    sys.stdout.write(json.dumps(d, ensure_ascii=False) + "\n"); sys.stdout.flush()


def r3(v): return round(float(v), 3)


def analizar(M, A, R, ruta):
    from nucleo import ffmpeg_pcm
    y22 = ffmpeg_pcm(ruta, 22050); dur = len(y22) / 22050
    P = A.pulso(M, y22)
    out = dict(version=VERSION, ruta=ruta, duracion=r3(dur))
    if P is None:
        out.update(sin_pulso=True, beats=[], downbeats=[])
    else:
        out.update(P)
        bars, _, _ = A.por_compas(y22, P["downbeats"], dur)
        gol, cai, par = A.golpes_y_caidas(bars)
        out.update(energia_db=r3(np.median([b["db"] for b in bars])) if bars else None,
                   golpes=[g["t"] for g in gol], caidas=[c["t"] for c in cai], parones=par)
    ton, conf = A.tonalidad(y22)
    out.update(tonalidad=ton, tonalidad_conf=conf)
    # el final de verdad, como lo busca el motor de antes para que la música acabe con su final y no cortada
    fin, claro = R.final_real(dict(duracion=dur, parones=out.get("parones") or []), ruta)
    out.update(final=r3(fin), final_claro=bool(claro))
    return out


def main():
    if sys.argv[1] == "--texto":
        from analizar import Modelos
        M = Modelos(); e = M.texto([" ".join(sys.argv[2:])])[0]
        decir(tipo="texto", emb=[round(float(x), 5) for x in e]); return
    if sys.argv[1] == "--ordenar":          # --ordenar "frase" <carpeta> <huella> ...: parecido de cada pieza con la frase
        from analizar import Modelos
        M = Modelos(); e = M.texto([sys.argv[2]])[0]; out = {}
        for h in sys.argv[4:]:
            f = os.path.join(sys.argv[3], h + "_clap.npy")
            if os.path.exists(f): out[h] = round(float(np.load(f).astype(np.float32) @ e), 4)
        decir(tipo="orden", parecidos=out); return
    if sys.argv[1] == "--salto":            # --salto <ruta> <análisis.json>: el mejor salto atrás para alargar (remontaje)
        import remontaje as R
        A = json.load(open(sys.argv[3], encoding="utf-8"))
        C = dict(downbeats=A.get("downbeats") or [], beats=A.get("beats") or [])
        s = R.mejor_salto(sys.argv[2], A, C, A.get("final") or A.get("duracion"))
        decir(tipo="salto", salto=None if not s else dict(a=r3(s[0]), b=r3(s[1]), puntos=s[2])); return
    sal = sys.argv[1]; os.makedirs(sal, exist_ok=True)
    import analizar as A, remontaje as R
    M = A.Modelos()
    for par in sys.argv[2:]:
        ruta, h = par.rsplit("|", 1)
        t0 = time.time()
        try:
            decir(tipo="empieza", huella=h, ruta=ruta)
            res = analizar(M, A, R, ruta)
            try:
                E = A.clap_audio(M, ruta, res["duracion"])
                if len(E):
                    m = E.mean(0); m = m / (np.linalg.norm(m) + 1e-9); np.save(os.path.join(sal, h + "_clap.npy"), m.astype(np.float32))
                    res["clap"] = True
            except Exception as e:
                res["clap_error"] = str(e)[-300:]
            res["segundos"] = r3(time.time() - t0)
            tmp = os.path.join(sal, h + ".json.tmp")
            json.dump(res, open(tmp, "w", encoding="utf-8"), ensure_ascii=False)
            os.replace(tmp, os.path.join(sal, h + ".json"))
            decir(tipo="hecho", huella=h, tempo=res.get("tempo"), final=res.get("final"), final_claro=res.get("final_claro"), segundos=res["segundos"])
        except Exception as e:
            import traceback
            json.dump(dict(version=VERSION, ruta=ruta, error=str(e)[-500:]), open(os.path.join(sal, h + ".json"), "w", encoding="utf-8"), ensure_ascii=False)
            decir(tipo="error", huella=h, error=traceback.format_exc()[-800:])


if __name__ == "__main__":
    main()
