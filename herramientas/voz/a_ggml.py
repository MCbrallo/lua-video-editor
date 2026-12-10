# Lua · pasa un Whisper afinado de Hugging Face (safetensors) al formato de whisper.cpp.
#   python a_ggml.py <model.safetensors> <molde.bin> <salida.bin>
# El molde es el mismo Whisper sin afinar, ya en ese formato y en el tamaño que se quiere (ggml-large-v3-turbo-q5_0.bin de ggerganov/whisper.cpp).
# De él salen las medidas, los filtros y el vocabulario, que no cambian al afinar, y en cuántos bits va cada peso. Solo se cambian los pesos, uno
# a uno y por su nombre. Nada más que numpy. Con el original por entrada tiene que dar el mismo archivo que el molde, y así se probó.
import sys, json, struct, numpy as np

ent, molde, sal = sys.argv[1:4]
with open(ent, "rb") as f: n = struct.unpack("<Q", f.read(8))[0]; cab = json.loads(f.read(n))
todo = np.memmap(ent, np.uint8, "r", offset=8 + n); TIPO = dict(F32=np.float32, F16=np.float16)


def peso(nombre):
    c = cab[nombre]; a, b = c["data_offsets"]
    return np.frombuffer(todo[a:b].tobytes(), TIPO[c["dtype"]]).reshape(c["shape"])


def suyo(n):
    """El nombre en Hugging Face del peso n de whisper.cpp"""
    for a, b in (("decoder.token_embedding.weight", "decoder.embed_tokens.weight"), ("positional_embedding", "embed_positions.weight"), (".blocks.", ".layers."), ("cross_attn_ln", "encoder_attn_layer_norm"), ("attn_ln", "self_attn_layer_norm"),
                 ("cross_attn.", "encoder_attn."), (".attn.", ".self_attn."), (".query.", ".q_proj."), (".key.", ".k_proj."), (".value.", ".v_proj."), (".out.", ".out_proj."), (".mlp.0.", ".fc1."), (".mlp.2.", ".fc2."),
                 (".mlp_ln.", ".final_layer_norm."), ("encoder.ln_post", "encoder.layer_norm"), ("decoder.ln.", "decoder.layer_norm.")):
        if a == ".attn." and "encoder_attn." in n: continue
        n = n.replace(a, b) if not (a == "attn_ln" and "encoder_attn" in n) else n
    return "model." + n


def q5(w):
    """En 5 bits por bloques de 32, como ggml (quantize_row_q5_0)"""
    x = w.astype(np.float32).reshape(-1, 32); m = x[np.arange(len(x)), np.abs(x).argmax(1)]; d = m / -16; inv = np.divide(1, d, out=np.zeros_like(d), where=d != 0)
    q = np.minimum(31, (x * inv[:, None] + 16.5).astype(np.int8)).astype(np.uint8); out = np.zeros((len(x), 22), np.uint8)
    out[:, :2] = d.astype(np.float16).view(np.uint8).reshape(-1, 2)
    out[:, 2:6] = np.packbits(q >> 4, axis=1, bitorder="little"); out[:, 6:] = (q[:, :16] & 15) | (q[:, 16:] & 15) << 4
    return out.tobytes()


f = open(molde, "rb"); g = open(sal, "wb")
def copia(n): b = f.read(n); g.write(b); return b
copia(4); copia(44); nm, nf = struct.unpack("<2i", copia(8)); copia(4 * nm * nf)
for _ in range(struct.unpack("<i", copia(4))[0]): copia(struct.unpack("<i", copia(4))[0])
usados, dif = set(), []
while True:
    c = f.read(12)
    if len(c) < 12: break
    g.write(c); nd, ln, ft = struct.unpack("<3i", c); d = struct.unpack(f"<{nd}i", copia(4 * nd)); nombre = copia(ln).decode(); n = int(np.prod(d))
    viejo = f.read({0: 4 * n, 1: 2 * n, 6: n // 32 * 22}[ft]); w = peso(suyo(nombre)); usados.add(suyo(nombre))
    assert w.size == n and [x for x in w.shape if x > 1] == [x for x in d[::-1] if x > 1], (nombre, w.shape, d)
    b = w.astype(np.float32).tobytes() if ft == 0 else w.astype(np.float16).tobytes() if ft == 1 else q5(w.astype(np.float16)); assert len(b) == len(viejo); g.write(b); dif.append(b != viejo)
g.close(); faltan = {k for k in cab if k != "__metadata__"} - usados - {"proj_out.weight"}
print(len(usados), "pesos. Sin usar:", faltan or "ninguno", f". Distintos del molde, {sum(dif)} de {len(dif)}")
