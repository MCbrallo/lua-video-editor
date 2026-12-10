# Lua · BiRefNet lite (MIT) para cualquier tarjeta. Parte del ONNX de onnx-community y cambia sus 20 convoluciones deformables, que
# vienen desenrolladas en GatherND de hasta 784 MB, por GridSample fila a fila. Los pesos no cambian. No ejecuta código del modelo.
#   python operar_fondo.py birefnet_lite.onnx fondo_fino.onnx
import sys, numpy as np, onnx, onnxslim
from onnx import helper as h, numpy_helper as nh
m = onnxslim.slim(sys.argv[1]); g = m.graph
I = {i.name: i for i in g.initializer}; grupos = sorted({n.name.split("/atrous_conv/")[0] for n in g.node if "/atrous_conv/" in n.name})
nuevos, fuera, ini = {}, set(), []


def k(nombre, v, t=np.float32): ini.append(nh.from_array(np.asarray(v, t), nombre)); return nombre


for G in grupos:
    N = {n.name[len(G) + 13:]: n for n in g.node if n.name.startswith(G + "/atrous_conv/")}
    off, fin = N["offset_conv/Conv"], N["Add_3_output_0"]; x = off.input[0]; mod = N["Mul"].output[0]
    H, W = I[N["Add"].input[0]].dims[-2:]; w = nh.to_array(I[fin.input[1]]); b = nh.to_array(I[fin.input[2]]); O, C, kh, kw = w.shape; K = kh * kw; pad = kh // 2
    # la salida de los desplazamientos viene (y, x) por punto y GridSample quiere (x, y): se cambia el orden en sus pesos
    orden = np.arange(2 * K).reshape(K, 2)[:, ::-1].reshape(-1)
    ow, ob = nh.to_array(I[off.input[1]])[orden], nh.to_array(I[off.input[2]])[orden]
    esc = np.tile([2.0 / (W - 1), 2.0 / (H - 1)], K).astype(np.float32)               # de píxeles a -1..1, ya dentro de los pesos
    p = G + "/gs/"; o = []
    o.append(h.make_node("Conv", [x, k(p + "ow", ow * esc[:, None, None, None]), k(p + "ob", ob * esc)], [p + "off"], p + "off", kernel_shape=[kh, kw], pads=[pad] * 4))
    base = np.stack(np.broadcast_arrays((np.arange(W, dtype=np.float32) * 2 / (W - 1) - 1)[None, :], (np.arange(H, dtype=np.float32) * 2 / (H - 1) - 1)[:, None]))[None, None]
    k(p + "base", base); k(p + "eje", [1], np.int64); ant = None
    k(p + "f1", [1, kw, 2, H, W], np.int64); k(p + "f2", [1, kw * H, W, 2], np.int64); k(p + "f3", [1, 1, kw * H, W], np.int64); k(p + "f4", [1, C * kw, H, W], np.int64)
    for i in range(kh):
        q = f"{p}{i}_"
        pos = np.array([[(j - pad) * 2 / (W - 1), (i - pad) * 2 / (H - 1)] for j in range(kw)], np.float32).reshape(1, kw, 2, 1, 1)
        if kh > 1:
            o.append(h.make_node("Slice", [p + "off", k(q + "a", [2 * kw * i], np.int64), k(q + "b", [2 * kw * (i + 1)], np.int64), p + "eje"], [q + "o"], q + "o"))
            o.append(h.make_node("Slice", [mod, k(q + "c", [kw * i], np.int64), k(q + "d", [kw * (i + 1)], np.int64), p + "eje"], [q + "m"], q + "m"))
        of, mf = (q + "o", q + "m") if kh > 1 else (p + "off", mod)
        o += [h.make_node("Reshape", [of, p + "f1"], [q + "r"], q + "r"), h.make_node("Add", [q + "r", p + "base"], [q + "s"], q + "s"), h.make_node("Add", [q + "s", k(q + "pos", pos)], [q + "t"], q + "t"),
              h.make_node("Transpose", [q + "t"], [q + "u"], q + "u", perm=[0, 1, 3, 4, 2]), h.make_node("Reshape", [q + "u", p + "f2"], [q + "g"], q + "g"),
              h.make_node("GridSample", [x, q + "g"], [q + "v"], q + "v", align_corners=1, mode="bilinear", padding_mode="zeros"),
              h.make_node("Reshape", [mf, p + "f3"], [q + "n"], q + "n"), h.make_node("Mul", [q + "v", q + "n"], [q + "w"], q + "w")]
        # las kw muestras pasan a canales, que es solo otra lectura de la misma memoria, y una convolución de 1 × 1 las junta. Con una
        # convolución separada (dilations) la tarjeta NVIDIA se quedaba colgada en DirectML
        o.append(h.make_node("Reshape", [q + "w", p + "f4"], [q + "x"], q + "x"))
        ent = [q + "x", k(q + "p", w[:, :, i, :].reshape(O, C * kw, 1, 1))] + ([k(q + "bias", b)] if i == kh - 1 else [])
        ult = i == kh - 1; so = fin.output[0] if kh == 1 else q + "y"
        o.append(h.make_node("Conv", ent, [so], q + "y", kernel_shape=[1, 1]))
        if ant and ult: o.append(h.make_node("Add", [ant, so], [fin.output[0]], q + "suma"))
        elif ant: o.append(h.make_node("Add", [ant, so], [q + "suma"], q + "suma")); ant = q + "suma"
        else: ant = so
    nuevos[fin.name] = o; fuera |= {n.name for n in N.values() if n.name not in (N["Mul"].name, N["Sigmoid"].name, N["modulator_conv/Conv"].name)}
nodos = []
for n in g.node:
    if n.name in nuevos: nodos += nuevos[n.name]
    elif n.name not in fuera: nodos.append(n)
# salida 0..1
sal = g.output[0].name
if not any(n.op_type == "Sigmoid" and n.output[0] == sal for n in nodos): nodos.append(h.make_node("Sigmoid", [sal], ["alfa"], "alfa")); g.output[0].name = "alfa"
del g.node[:]; g.node.extend(nodos); g.initializer.extend(ini)
usados = {i for n in g.node for i in n.input}; vivos = [i for i in g.initializer if i.name in usados]; del g.initializer[:]; g.initializer.extend(vivos); del g.value_info[:]


def limpiar():
    """Nodos y pesos que no llegan a la salida, y pesos repetidos (la red pasa dos veces por el mismo tronco)"""
    P = {o: n for n in g.node for o in n.output}; vivos, pila = set(), [o.name for o in g.output]
    while pila:
        n = P.get(pila.pop())
        if n is not None and id(n) not in vivos: vivos.add(id(n)); pila += n.input
    L = [n for n in g.node if id(n) in vivos]; del g.node[:]; g.node.extend(L)
    visto, cambia, W = {}, {}, []
    usados = {i for n in g.node for i in n.input}
    for i in g.initializer:
        if i.name not in usados: continue
        c = (i.data_type, tuple(i.dims), nh.to_array(i).tobytes())
        if c in visto: cambia[i.name] = visto[c]
        else: visto[c] = i.name; W.append(i)
    del g.initializer[:]; g.initializer.extend(W)
    for n in g.node:
        for j, e in enumerate(n.input):
            if e in cambia: n.input[j] = cambia[e]


# los trozos de la imagen que entran al decodificador venían en 1.360 cortes sueltos. Es un cambio de forma
for n in list(g.node):
    if n.op_type == "Concat" and n.name.startswith("/decoder/Concat") and len(n.input) in (16, 64, 256, 1024):
        l = int(round(len(n.input) ** 0.5)); t = 1024 // l; q = n.name + "/trozos"
        g.initializer.extend([nh.from_array(np.array([1, 3, l, t, l, t], np.int64), q + "a"), nh.from_array(np.array([1, 3 * l * l, t, t], np.int64), q + "b")])
        j = list(g.node).index(n); g.node.remove(n)
        for d, x in enumerate([h.make_node("Reshape", [g.input[0].name, q + "a"], [q + "1"], q + "1"), h.make_node("Transpose", [q + "1"], [q + "2"], q + "2", perm=[0, 4, 2, 1, 3, 5]),
                               h.make_node("Reshape", [q + "2", q + "b"], [n.output[0]], q + "3")]): g.node.insert(j + d, x)
limpiar(); m = onnxslim.slim(m); g = m.graph; limpiar(); onnx.checker.check_model(m); onnx.save(m, sys.argv[2])
from collections import Counter
print(len(m.graph.node), "nodos", Counter(n.op_type for n in m.graph.node).most_common(22))

# media precisión, la mitad de archivo y de memoria. Las coordenadas de GridSample se quedan en 32 bits: en 16 se mueven hasta 0,06 píxeles
if len(sys.argv) > 3:
    from onnxruntime.transformers.float16 import convert_float_to_float16
    coord = [n.name for n in g.node if "/gs/" in n.name and n.op_type in ("Reshape", "Add", "Transpose", "Slice", "Conv", "GridSample") and n.name.split("_")[-1] in ("o", "r", "s", "t", "u", "g", "v")] + [n.name for n in g.node if n.name.endswith("/gs/off")]
    m16 = convert_float_to_float16(m, keep_io_types=True, node_block_list=coord, disable_shape_infer=False)
    onnx.save(m16, sys.argv[3]); print("media precisión", Counter(n.op_type for n in m16.graph.node)["Cast"], "cambios de tipo")
