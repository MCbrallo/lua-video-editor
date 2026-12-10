# El corazón de Demucs sin la transformada de Fourier, que puede ir fuera, con numpy
import onnx, numpy as np
from onnx import shape_inference
m = onnx.load('demucs_s.onnx'); g = m.graph
P = {o: n for n in g.node for o in n.output}; con = {}
for n in g.node:
    for i in n.input: con.setdefault(i, []).append(n)
T = {v.name: [d.dim_value for d in v.type.tensor_type.shape.dim] for v in shape_inference.infer_shapes(m).graph.value_info}
den = lambda n, c: c in n.name
ent = {o for n in g.node if den(n, 'real_stft') for o in n.output for c in con.get(o, []) if not den(c, 'real_stft')}
sal = {i for n in g.node if den(n, 'real_istft') for i in n.input if i in P and not den(P[i], 'real_istft')}
print('salen del stft', [(x, T.get(x)) for x in ent]); print('entran al istft', [(x, T.get(x)) for x in sal])
print('salida', g.output[0].name, P[g.output[0].name].op_type, [ (i, T.get(i), P[i].name if i in P else 'peso') for i in P[g.output[0].name].input])
# entradas: el espectro y la mezcla. salidas: el espectro de cada pista antes de deshacer la transformada, y la rama del tiempo
istft_fin = [n for n in g.node if 'real_istft' in n.name]
def llega(x, v=None):
    v = v if v is not None else {}
    if x in v: return v[x]
    n = P.get(x); v[x] = bool(n is not None and ('real_istft' in n.name or any(llega(i, v) for i in n.input))); return v[x]
import sys; sys.setrecursionlimit(100000)
f = P['stems']; tiempo = [i for i in f.input if not llega(i)]; print('rama del tiempo', tiempo)
onnx.save(m, 'x.onnx')
e = onnx.utils.Extractor(m); c = e.extract_model(['mix', '/real_stft/Reshape_3_output_0'], ['/Pad_2_output_0', *tiempo])
onnx.save(c, 'demucs_nucleo.onnx'); from collections import Counter
print(len(c.graph.node), Counter(n.op_type for n in c.graph.node).most_common(14))
