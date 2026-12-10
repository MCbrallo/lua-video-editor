# Lua · lo que suena y nadie ha escrito. Whisper limpia lo que no le parece texto. Tomas repetidas, arranques
# fallidos y muletillas se quedan dentro del tiempo de una palabra vecina, y lo que no está escrito no se puede quitar editando por texto.
#   1. Cada palabra con más voz dentro de la que caben sus sílabas, y partida por silencios, es sospechosa. También cada hueco con voz.
#   2. Esos trozos se escuchan otra vez solos. Si se oye más de lo escrito, lo de más entra con «oculta».
#   3. Las frases donde el alineador oye letras que no están escritas (voz_alinear.de_mas) se escuchan otra vez enteras, y lo que se oye y
#      no está entra también. Antes se escuchaba otra vez todo. Así son una de cada cinco y se encuentra lo mismo.
# Los tiempos de lo oído aquí solo sirven para ponerlo en orden. El corte lo decide después la energía de la voz.
import difflib, re, unicodedata
import numpy as np
from voz_bordes import energia, tramos_de

SR = 16000
# lo que Whisper se inventa sobre el silencio o el ruido
INVENTOS = {"gracias", "graciasporver", "graciasporverelvideo", "subtitulosrealizadosporlacomunidaddeamaraorg", "subtitulosporlacomunidaddeamaraorg",
            "grazas", "grazasporver", "thankyou", "thanksforwatching", "thankyouforwatching", "you", "bye"}
SONIDOS = {"e", "eh", "ehm", "em", "ah", "a", "mm", "mmm", "hm", "hmm", "uh", "uhm", "um", "er"}          # no son letras claras. De estas decide si hay voz debajo (voz_bordes.montar)
NUM = dict(
    en={"0": "zero", "1": "one", "2": "two", "3": "three", "4": "four", "5": "five", "6": "six", "7": "seven", "8": "eight", "9": "nine", "10": "ten", "11": "eleven",
        "12": "twelve", "18": "eighteen", "20": "twenty", "70": "seventy", "100": "hundred", "140": "hundredforty"},
    es={"0": "cero", "1": "uno", "2": "dos", "3": "tres", "4": "cuatro", "5": "cinco", "6": "seis", "7": "siete", "8": "ocho", "9": "nueve", "10": "diez", "11": "once",
        "12": "doce", "15": "quince", "20": "veinte", "30": "treinta", "40": "cuarenta", "50": "cincuenta", "100": "cien", "200": "doscientos", "1000": "mil", "un": "uno", "una": "uno"},
    gl={"0": "cero", "1": "un", "2": "dous", "3": "tres", "4": "catro", "5": "cinco", "6": "seis", "7": "sete", "8": "oito", "9": "nove", "10": "dez", "11": "once", "12": "doce",
        "15": "quince", "20": "vinte", "30": "trinta", "40": "corenta", "50": "cincuenta", "100": "cen", "1000": "mil", "unha": "un", "duas": "dous"})
PORCIENTO = dict(en=["percent"], es=["por", "ciento"], gl=["por", "cento"])


def norm(w):
    w = unicodedata.normalize("NFD", w.lower())
    return re.sub(r"[^a-z0-9]", "", "".join(c for c in w if unicodedata.category(c) != "Mn"))


def fichas(w, idioma):
    """La palabra como se compara. «1 %» y «uno por ciento» son lo mismo"""
    n = norm(w); out = [NUM.get(idioma, {}).get(n, n)] if n else []
    return out + PORCIENTO.get(idioma, []) if "%" in w else out


def silabas(t):
    n = norm(t)
    return max(1, round(len(n) * 1.5)) if n.isdigit() else max(1, len(re.findall(r"[aeiouy]+", n)))


def cabe(t): return 0.12 + 0.16 * silabas(t)
def parecido(a, b): return difflib.SequenceMatcher(None, a, b).ratio()


def sospechosas(W, x):
    E = energia(x); n = len(E)
    if not n: return []
    voz = E > np.percentile(E, 10) + 22; out = []
    for k, w in enumerate(W):
        s = min(w["start"], w.get("start_w") or w["start"]); e = max(w["end"], w.get("end_w") or w["end"])
        v = voz[max(0, int(s * 100)):min(n, int(e * 100) + 1)]
        if len(v) < 10: continue
        tr = tramos_de(v); partes = sum(1 for i, t in enumerate(tr) if i == 0 or t[0] - tr[i - 1][1] >= 8)          # separados por 80 ms de silencio
        if v.sum() / 100 > cabe(w["word"]) + 0.30 and partes >= 2: out.append(dict(k=k, hueco=False, t0=s, t1=e))
    for k in range(len(W) - 1):
        s = max(W[k]["end"], W[k].get("end_w") or 0); e = min(W[k + 1]["start"], W[k + 1].get("start_w") or 9e9)
        if e - s < 0.4: continue
        a, b = int(s * 100) + 3, min(n, int(e * 100) - 3)
        if b > a and voz[a:b].sum() >= 35: out.append(dict(k=k, hueco=True, t0=s, t1=e))
    return sorted(out, key=lambda r: r["t0"])


def frases(x):
    """La voz partida en ventanas de 3 s o más por el centro de los silencios de 0,3 s"""
    E = energia(x); n = len(E)
    if not n: return []
    cortes = [(a + b) // 2 for a, b in tramos_de(E <= np.percentile(E, 10) + 14) if b - a >= 30]; out, a = [], 0
    for c in cortes + [n]:
        if c - a >= 300 or (c == n and c > a): out.append((a / 100, c / 100)); a = c
    return out


def inventada(ws):
    """Lo que Whisper dice cuando no hay nada. «[MÚSICA]», o un trozo de «Gracias por ver el vídeo»"""
    n = norm("".join(z["word"] for z in ws)); return n in INVENTOS or len(n) >= 8 and any(n in i for i in INVENTOS)


def buscar(W, x, oye, idioma, avance=None, marcas=None, suena=None):
    """W con las palabras escondidas en su sitio, y cuántas. oye(a, b) escribe lo que se dice entre a y b. marcas, dónde suena algo
    que no está escrito. Sin ellas se vuelve a escuchar todo. suena(palabra, a, b) dice si de verdad se oye, y lo que no, no entra"""
    W = [w for w in W if w["word"].strip()]; dur = len(x) / SR; av = avance or (lambda v: None)
    S = sospechosas(W, x); F = [(a, b) for a, b in frases(x) if marcas is None or any(m0 < b and m1 > a for m0, m1 in marcas)]
    hechos, total = 0, len(S) + len(F) or 1                                                    # escuchar 1 s o 20 cuesta casi lo mismo

    def oido(a, b):
        ws = [dict(word=" " + z["word"].strip(), start=round(z["start"], 2), end=round(z["end"], 2)) for z in oye(a, b) if z["word"].strip() and z["p"] >= 0.5 and not re.search(r"[\[\]()*♪]", z["word"])]
        return [] if inventada(ws) else ws

    def de_verdad(L): return [] if inventada(L) else [z for z in L if suena is None or norm(z["word"]) in SONIDOS or suena(z["word"].strip(), z["start"], z["end"])]

    nuevas, tras = {}, {}                           # por palabra, lo de antes, lo de después y ella misma. Y lo del hueco que la sigue
    for s in S:
        k = s["k"]; w = W[k]; av(hechos / total); hechos += 1
        if s["hueco"]: lo, hi = s["t0"] + 0.02, s["t1"] - 0.02
        else:
            lo = max(W[k - 1]["end"] if k else 0.0, s["t0"] - 0.15); hi = min(W[k + 1]["start"] if k + 1 < len(W) else dur, s["t1"] + 0.15)
        if hi - lo < 0.1: continue
        O = oido(lo, hi)
        if s["hueco"]:
            O = de_verdad(O)
            if O: tras[k] = O
            continue
        obj = norm(w["word"])
        if not O or not obj: continue
        r = [parecido(norm(z["word"]), obj) for z in O]; j = int(np.argmax(r))
        if r[j] >= 0.6 and len(O) > 1:
            antes, luego = de_verdad(O[:j]), de_verdad(O[j + 1:])
            if antes or luego: nuevas[k] = (antes, luego, O[j])
    oc = lambda z: dict(word=z["word"], start=z["start"], end=z["end"], start_w=z["start"], end_w=z["end"], p=None, oculta=True)
    out = []
    for k, w in enumerate(W):
        if k in nuevas:
            antes, luego, yo = nuevas[k]; w = dict(w); out += [oc(z) for z in antes]
            if antes: w["start"] = max(w["start"], yo["start"]); w["start_w"] = max(w["start_w"], yo["start"]) if w.get("start_w") is not None else None
            if luego: w["end"] = min(w["end"], yo["end"]); w["end_w"] = min(w["end_w"], yo["end"]) if w.get("end_w") is not None else None
            if w["end"] <= w["start"]: w["end"] = w["start"] + 0.05
            out.append(w); out += [oc(z) for z in luego]
        else: out.append(w)
        out += [oc(z) for z in tras.get(k, [])]
    # la segunda escucha, por frases, contra lo que ya hay. «mañana a mi amigo porque» se escribió «mañana Porque», el alineador repartió esa
    # voz entre las dos y ninguna parecía larga
    oidas = []
    for a, b in F: av(hechos / total); hechos += 1; oidas += oido(a, b)
    escrito = [(f, w) for w in out if any(a <= (w["start"] + w["end"]) / 2 < b for a, b in F) for f in fichas(w["word"], idioma)]; oido_ = [(f, w) for w in oidas for f in fichas(w["word"], idioma)]
    extra = []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, [e[0] for e in escrito], [o[0] for o in oido_], autojunk=False).get_opcodes():
        if op not in ("insert", "replace"): continue
        for f, o in oido_[j1:j2]:
            if any(parecido(f, e[0]) >= 0.6 for e in escrito[i1:i2]): continue                          # la misma palabra oída de otra forma
            d = o["end"] - o["start"]                                                                   # la voz de una palabra escrita de duración normal ya tiene dueño
            if d > 0 and any(min(o["end"], w["end"]) - max(o["start"], w["start"]) >= 0.5 * d and w["end"] - w["start"] <= cabe(w["word"]) + 0.30
                             for w in out if w["end"] > o["start"] and w["start"] < o["end"]): continue
            if not extra or extra[-1] is not o: extra.append(o)
    extra = de_verdad(extra)
    for h in extra:
        pos = next((i for i, w in enumerate(out) if w["start"] > h["start"]), len(out))
        if pos > 0 and out[pos - 1]["start"] < h["start"] < out[pos - 1]["end"]: out[pos - 1] = dict(out[pos - 1], end=h["start"])
        if pos < len(out) and out[pos]["start"] < h["end"] < out[pos]["end"]: out[pos] = dict(out[pos], start=h["end"])
        out.insert(pos, oc(h))
    return out, dict(sospechosas=len(S), frases=len(F), metidas=sum(len(a) + len(b) for a, b, _ in nuevas.values()) + sum(map(len, tras.values())) + len(extra))
