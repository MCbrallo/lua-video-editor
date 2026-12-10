# Lua · los bordes de cada palabra y la transcripción final.
#   ajustar()    los bordes del subtítulo, llevados a donde empieza y acaba la voz. El alineador acierta la palabra pero no su borde. Le
#                pega el silencio de delante, o la empieza dentro de la voz de la anterior. Medido sobre 166 arranques de palabra tras un
#                silencio claro, el tiempo de Whisper se iba 350 ms de mediana, el alineador 101 y este ajuste 20
#   montar()     palabras, energía y lo que sale al proyecto
# Los cortes no usan los bordes del subtítulo. Usan los generosos (el más temprano y el más tardío de Whisper y del alineador) para no
# morder ninguna palabra.
import base64
import numpy as np

SR = 16000


def energia(x):
    """En dB, cada 10 ms"""
    h = SR // 100; n = len(x) // h
    e = np.sqrt((x[:n * h].reshape(n, h) ** 2).mean(1)) + 1e-9
    return 20 * np.log10(np.convolve(e, np.ones(3) / 3, "same")) if n else np.zeros(0)


def tramos_de(m):
    d = np.flatnonzero(np.diff(np.concatenate([[0], np.asarray(m, np.int8), [0]])))
    return list(zip(d[::2].tolist(), d[1::2].tolist()))


def ajustar(W, quieto, adelanto=0.02):
    """[(inicio, fin)] de cada palabra. quieto dice cada 10 ms si hay silencio (energía por debajo del suelo + 14 dB).
      1. Un inicio que cae en silencio pasa a donde empieza la voz.
      2. Si en la primera parte de la palabra hay un silencio de 120 ms o más, la palabra empieza después de él.
      3 y 4. Lo mismo al revés para el final.
      5. Un inicio dentro de una voz seguida que arrancó tras una pausa de 150 ms, después del final de la palabra anterior y a menos de
         0,6 s, pasa a ese arranque."""
    n = len(quieto); out = []; prev = 0.0
    for w in W:
        i0 = max(0, int(round(w["start"] * 100))); i1 = min(n, max(i0 + 2, int(round(w["end"] * 100)))); L = i1 - i0
        rs = [(a + i0, b + i0) for a, b in tramos_de(quieto[i0:i1])] if L > 0 else []
        s = rs[0][1] if rs and rs[0][0] == i0 else i0
        largos = [r for r in rs if r[1] - r[0] >= 12 and r[0] - i0 <= 0.7 * L]
        if largos: s = max(s, largos[-1][1])
        e = i1
        if rs and rs[-1][1] == i1 and rs[-1][0] > s: e = rs[-1][0]
        finales = [r for r in rs if r[1] - r[0] >= 12 and r[1] - i0 >= 0.3 * L and r[0] > s]
        if finales: e = min(e, finales[0][0])
        if s == i0 and s < n and not quieto[s]:
            j = s
            while j > max(0, s - 60) and not quieto[j - 1]: j -= 1
            if j > s - 60 and j >= 15 and quieto[j - 15:j].all() and j / 100 >= prev - 0.01: s = j
        if e <= s: s, e = i0, i1
        ini = max(s / 100 - adelanto, prev); fin = max(e / 100, ini + 0.08)
        out.append((round(ini, 3), round(fin, 3))); prev = fin
    return out


def montar(W, x, idioma, modelo, **extra):
    """(transcripción, energía) en el formato del proyecto"""
    W = [w for w in W if w["word"].strip()]; E = energia(x); h = SR // 100
    p10 = float(np.percentile(E, 10)) if len(E) else -80.0
    sub = ajustar(W, E <= p10 + 14); pal = []
    for k, (w, (si, sf)) in enumerate(zip(W, sub)):
        ini, fin = float(w["start"]), float(w["end"]); sw, ew = w.get("start_w"), w.get("end_w")
        if sw is not None and ew is not None and abs(sw - ini) < 0.5 and abs(ew - fin) < 0.5: ini, fin = min(ini, sw), max(fin, ew)
        p = dict(id=f"w{k}", t=w["word"].strip(), ini=round(ini, 3), fin=round(fin, 3), ini_sub=si, fin_sub=sf)
        if w.get("oculta"): p["oculta"] = True
        if w.get("p") is not None: p["p"] = round(float(w["p"]), 3)
        pal.append(p)
    # lo que mete el paso de las escondidas también puede ser inventado. Se quita un tramo seguido de ocultas si va a una velocidad imposible
    # (dos o más a menos de 90 ms por palabra) o si debajo solo hay silencio
    # nunca por debajo de -80 dB: con silencio digital el percentil salía en -180 y no se encontraba ningún silencio
    suelo = max(p10, -80.0)
    def suena(a, b): i = int(a * SR / h); j = max(i + 1, int(b * SR / h)); return j <= len(E) and float(E[i:j].max()) > suelo + 14
    limpias, k, quitadas = [], 0, 0
    while k < len(pal):
        if not pal[k].get("oculta"): limpias.append(pal[k]); k += 1; continue
        j = k
        while j < len(pal) and pal[j].get("oculta"): j += 1
        tr = pal[k:j]; dur = tr[-1]["fin"] - tr[0]["ini"]
        if len(tr) >= 2 and dur / len(tr) < 0.09 or not suena(tr[0]["ini"], tr[-1]["fin"]): quitadas += len(tr)
        else: limpias.extend(tr)
        k = j
    T = dict(esquema="montaxe.transcripcion@1", idioma=idioma, duracion=round(len(x) / SR, 3), modelo=modelo, **{k: v for k, v in extra.items() if v}, palabras=limpias)
    if quitadas: T["alucinadas"] = quitadas
    # la energía de la voz cada 10 ms, para cortar en silencios de verdad. Un byte por muestra, dB + 120. Va aparte para que no viaje en el proyecto
    b = np.clip(np.round(E + 120), 0, 255).astype(np.uint8).tobytes()
    return T, dict(esquema="montaxe.energia@1", paso=0.01, suelo=round(suelo, 2), db120=base64.b64encode(b).decode())
