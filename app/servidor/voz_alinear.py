# Lua · el tiempo de cada palabra. Quien escribe la voz acierta las palabras, pero sus bordes bailan decenas
# de milisegundos, y eso se nota al cortar entre palabras pegadas y al sincronizar subtítulos. Aquí un modelo por letras del idioma
# (wav2vec2, Apache 2.0) dice cada 20 ms qué letra suena, y el camino más probable que pasa por todas las letras de lo escrito pone
# cada palabra en su sitio. Solo numpy y el motor.
import difflib, unicodedata
import numpy as np

SR = 16000


def camino(em, ids, blanco):
    """La letra de cada fotograma, con blanco donde no hay ninguna (Viterbi de CTC). em es (fotogramas, letras) en logaritmo. Da lo
    mismo que torchaudio.functional.forced_align, que es con lo que se midió todo hasta aquí. None si no cabe"""
    ids = np.asarray(ids); L, T, S = len(ids), len(em), 2 * len(ids) + 1
    if not L or T < L + int((ids[1:] == ids[:-1]).sum()): return None
    eti = np.full(S, blanco); eti[1::2] = ids
    salta = np.zeros(S, bool); salta[3::2] = ids[1:] != ids[:-1]                    # de una letra a la siguiente sin pasar por el blanco, si son distintas
    a = np.full(S, -np.inf); a[:2] = em[0, eti[:2]]; de = np.zeros((T, S), np.int8); inf = -np.inf
    x1 = np.empty(S); x2 = np.empty(S); E = em[:, eti].astype(np.float64)
    for t in range(1, T):
        x1[0] = inf; x1[1:] = a[:-1]; x2[:2] = inf; x2[2:] = a[:-2]; x2[~salta] = inf
        dos = (x2 > x1) & (x2 > a); uno = ~dos & (x1 > a) & (x1 > x2)
        de[t] = np.where(dos, 2, np.where(uno, 1, 0)); a = np.where(dos, x2, np.where(uno, x1, a)) + E[t]
    s = S - 1 if a[S - 1] > a[S - 2] else S - 2
    if not np.isfinite(a[s]): return None
    pos = np.empty(T, int)
    for t in range(T - 1, -1, -1): pos[t] = s; s -= int(de[t, s])
    return pos                                                                      # impar 2k+1, la letra k. Par, blanco


def limpia(w, letras):
    w = w.lower().replace("’", "'")
    if not any(c in letras for c in "aeiou"): w = w.upper()                         # modelos con las letras en mayúsculas
    return "".join(c for c in unicodedata.normalize("NFC", w) if c in letras)


def trozos(W):
    """De habla, de hasta 20 s, partidos en huecos de más de 0,6 s"""
    out = [[0]] if W else []
    for i in range(1, len(W)):
        if W[i]["start"] - W[i - 1]["end"] > 0.6 or W[i]["end"] - W[out[-1][0]]["start"] > 20: out.append([i])
        else: out[-1].append(i)
    return out


def plano(t): return "".join(c for c in unicodedata.normalize("NFD", t.lower()) if unicodedata.category(c) != "Mn").replace("h", "").replace("v", "b")


def oido_en(em, letras, sep, blanco):
    """Lo que el modelo oye sin saber qué se ha escrito, [(letra, fotograma)]"""
    nombre = {v: k for k, v in letras.items()}; a = em.argmax(1)
    return [(c, f) for f, k in enumerate(a) if k != blanco and (f == 0 or a[f - 1] != k) and len(nombre[k]) == 1 and nombre[k] != sep for c in plano(nombre[k])]


def suena(palabra, a, b, x, modelo, letras, margen=0.2):
    """Si las letras de esa palabra se oyen entre a y b. Whisper se inventa palabras sobre el silencio, y esto no, porque no sabe hablar"""
    p = [c for c in plano(palabra) if c.isalpha()]
    if not p: return any(c.isdigit() for c in palabra)                              # una cifra no tiene letras que buscar
    seg = x[int(max(0, a - margen) * SR):int((b + margen) * SR)]
    if len(seg) < SR * 0.1: return False
    seg = (seg - seg.mean()) / np.sqrt(seg.var() + 1e-7)
    o = [c for c, _ in oido_en(modelo(seg.astype(np.float32)), letras, "|" if "|" in letras else " ", letras.get("<pad>", letras.get("[PAD]", 0)))]
    return sum(m.size for m in difflib.SequenceMatcher(None, p, o, autojunk=False).get_matching_blocks()) >= max(1, 0.5 * len(p))


def de_mas(em, escrito, letras, sep, blanco, t0, dt, minimo=4):
    """Los ratos donde el modelo oye letras que no están en lo escrito, [(a, b)]. Oye mal muchas letras sueltas, así que solo cuentan
    4 o más de más seguidas. Dice dónde merece la pena escuchar otra vez (voz_escondidas.py)"""
    oido = [(c, t0 + f * dt) for c, f in oido_en(em, letras, sep, blanco)]; out = []; junto = None
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, plano(escrito), [c for c, _ in oido], autojunk=False).get_opcodes():
        # dos trozos de más separados por una o dos letras iguales por casualidad son el mismo
        if op == "equal" and i2 - i1 > 2: junto = None; continue
        if op != "equal":
            n = (j2 - j1) - (i2 - i1)
            if junto is None: junto = [j1, j2, n]
            else: junto[1] = j2; junto[2] += n
            if junto[2] >= minimo and junto[1] > junto[0]:
                r = (oido[junto[0]][1], oido[junto[1] - 1][1] + 0.1)
                if out and out[-1][0] == r[0]: out[-1] = r
                else: out.append(r)
    return out


def alinear(W, x, modelo, letras, avance=None, marcas=None):
    """Pone en cada palabra de W su tiempo en start y end. El que traía se queda en start_w y end_w. x es la voz a 16 kHz, modelo(voz)
    da el logaritmo de cada letra por fotograma y letras es el vocabulario del modelo. Devuelve cuántas se han colocado. En marcas deja
    dónde suena algo que no está escrito"""
    sep = "|" if "|" in letras else " "; blanco = letras.get("<pad>", letras.get("[PAD]", 0)); abc = {k for k in letras if len(k) == 1 and k != sep}
    n = 0; TZ = trozos(W)
    for q, tz in enumerate(TZ):
        if avance: avance(q / len(TZ))
        t0 = max(0.0, W[tz[0]]["start"] - 0.25); t1 = min(len(x) / SR, W[tz[-1]]["end"] + 0.25)
        seg = x[int(t0 * SR):int(t1 * SR)]
        if len(seg) < SR * 0.2: continue
        pal = [(i, w) for i, w in ((i, limpia(W[i]["word"], abc)) for i in tz) if w]
        if not pal: continue
        seg = (seg - seg.mean()) / np.sqrt(seg.var() + 1e-7)
        em = modelo(seg.astype(np.float32)); dt = (t1 - t0) / len(em)
        if marcas is not None: marcas += de_mas(em, "".join(w for _, w in pal), letras, sep, blanco, t0, dt)
        pos = camino(em, [letras[c] for c in sep.join(w for _, w in pal)], blanco)
        if pos is None: continue
        k = 0
        for i, w in pal:
            f0 = int(np.searchsorted(pos, 2 * k + 1)); f1 = int(np.searchsorted(pos, 2 * (k + len(w) - 1) + 1, "right"))
            k += len(w) + 1
            s0, s1 = t0 + f0 * dt, t0 + f1 * dt; ws, we = W[i]["start"], W[i]["end"]
            if abs(s0 - ws) < 0.5 and abs(s1 - we) < 0.5 and s1 > s0:
                W[i].update(start_w=ws, end_w=we, start=round(s0, 3), end=round(s1, 3)); n += 1
    return n
