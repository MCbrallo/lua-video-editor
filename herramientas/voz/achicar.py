# Lua · achica un modelo de herramientas\voz\alineador.py.
#   python achicar.py <entrada.onnx> <salida.onnx> [fp16|q8|q4|d8]
# q4 y q8 guardan las matrices grandes en 4 u 8 bits por bloques (MatMulNBits) y lo demás en 16 bits. Necesita onnx, onnxslim y onnxruntime.
import sys, os
if os.environ.get("LUA_EXTRA"): sys.path.insert(0, os.environ["LUA_EXTRA"])
import onnx
from onnxruntime.transformers.float16 import convert_float_to_float16

ent, sal, modo = sys.argv[1], sys.argv[2], (sys.argv[3] if len(sys.argv) > 3 else "q4")
import onnxslim
m = onnxslim.slim(onnx.load(ent))
if modo in ("q4", "q8"):
    from onnxruntime.quantization.matmul_nbits_quantizer import MatMulNBitsQuantizer
    q = MatMulNBitsQuantizer(m, bits=int(modo[1]), block_size=32, is_symmetric=True, accuracy_level=4); q.process(); m = q.model.model
if modo == "d8":                                        # las matrices en 8 bits enteros y los datos también, sobre la marcha. Lo demás se queda en 32
    from onnxruntime.quantization import quantize_dynamic, QuantType
    onnx.save(m, sal + ".tmp"); quantize_dynamic(sal + ".tmp", sal, op_types_to_quantize=["MatMul"], per_channel=True, weight_type=QuantType.QInt8, extra_options=dict(MatMulConstBOnly=True)); os.remove(sal + ".tmp")
    print(os.path.getsize(sal) >> 20, "MB"); sys.exit()
m = convert_float_to_float16(m, keep_io_types=True, op_block_list=["MatMulNBits"] if os.environ.get("LUA_NBITS32") else None, disable_shape_infer=modo != "fp16")
onnx.save(m, sal)
from collections import Counter
print(os.path.getsize(sal) >> 20, "MB", Counter(n.op_type for n in m.graph.node).most_common(14), flush=True)
