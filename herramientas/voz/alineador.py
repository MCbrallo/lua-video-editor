# Lua · pasa a ONNX un alineador de palabras (wav2vec2 por letras) que ya está en el disco.
#   python alineador.py <carpeta del modelo> <salida.onnx>
# Necesita torch, transformers y onnx. Entra la voz a 16 kHz ya puesta a media 0 y desviación 1, (1, muestras), y sale el
# logaritmo de la probabilidad de cada letra cada 20 ms, (1, fotogramas, letras). Los pesos salen en 32 bits. Achicar es otro paso.
import sys, json, os, torch
from transformers import Wav2Vec2ForCTC


class Voz(torch.nn.Module):
    def __init__(s, m): super().__init__(); s.m = m
    def forward(s, voz): return torch.log_softmax(s.m(voz).logits, -1)


torch.set_num_threads(8)
m = Wav2Vec2ForCTC.from_pretrained(sys.argv[1], attn_implementation="eager").eval()
# la convolución de posición va con el peso partido en dos. Se junta antes de sacar el modelo
try: torch.nn.utils.parametrize.remove_parametrizations(m.wav2vec2.encoder.pos_conv_embed.conv, "weight")
except Exception: torch.nn.utils.remove_weight_norm(m.wav2vec2.encoder.pos_conv_embed.conv)
x = torch.randn(1, 16000 * 5)
with torch.no_grad():
    torch.onnx.export(Voz(m), (x,), sys.argv[2], input_names=["voz"], output_names=["letras"], dynamic_axes={"voz": {1: "muestras"}, "letras": {1: "fotogramas"}}, opset_version=17, dynamo=False)
print(os.path.getsize(sys.argv[2]) >> 20, "MB", flush=True)
