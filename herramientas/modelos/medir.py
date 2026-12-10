import sys, time, json, subprocess, threading
import numpy as np, cv2, onnxruntime as ort
from pathlib import Path
A = Path(__file__).resolve().parents[2]; AQ = A/'cache/motor_prueba'; MOD = A/'app/modelos'
que, donde = sys.argv[1], sys.argv[2]           # modelo, 0 1 cpu cuda
if hasattr(ort,'preload_dlls') and donde=='cuda': ort.preload_dlls()
ort.set_default_logger_severity(3)
so = ort.SessionOptions()
import os
if os.environ.get('SIN_FUSION'): so.add_session_config_entry('ep.dml.disable_graph_fusion','1')
if donde=='cpu': prov=['CPUExecutionProvider']
elif donde=='cuda': prov=[('CUDAExecutionProvider',dict(arena_extend_strategy='kSameAsRequested',cudnn_conv_algo_search='HEURISTIC',cudnn_conv_use_max_workspace='0')),'CPUExecutionProvider']
else: so.enable_mem_pattern=False; so.execution_mode=ort.ExecutionMode.ORT_SEQUENTIAL; prov=[('DmlExecutionProvider',dict(device_id=int(donde))),'CPUExecutionProvider']
F = dict(modnet=MOD/'modnet.onnx', bire=MOD/'birefnet_lite.onnx', bire16=MOD/'birefnet_lite_fp16.onnx', demucs=AQ/'demucs_voz.onnx', demucs16=AQ/'demucs_voz16.onnx')
if que not in F: F[que]=AQ/(que+'.onnx')
lado = int(sys.argv[3]) if len(sys.argv)>3 else 1024
t=time.time(); pico=[0]; fin=[False]
def mira():
    while not fin[0]:
        try: pico[0]=max(pico[0],int(subprocess.run(['nvidia-smi','--query-gpu=memory.used','--format=csv,noheader,nounits'],capture_output=True,text=True,creationflags=0x08000000).stdout.split()[0]))
        except Exception: pass
        time.sleep(.3)
base=int(subprocess.run(['nvidia-smi','--query-gpu=memory.used','--format=csv,noheader,nounits'],capture_output=True,text=True,creationflags=0x08000000).stdout.split()[0])
threading.Thread(target=mira,daemon=True).start()
try:
    s=ort.InferenceSession(str(F[que]),so,providers=prov); carga=time.time()-t
    ins=s.get_inputs(); R=[]
    if que.startswith('demucs'):
        n=ins[0].shape[-1]; n=n if isinstance(n,int) else 343980
        rng=np.random.default_rng(1); tt=np.arange(n)/44100
        x=np.stack([.3*np.sin(2*np.pi*220*tt)*(1+np.sin(2*np.pi*3*tt)),.2*np.sin(2*np.pi*330*tt)+.05*rng.standard_normal(n)])[None].astype(np.float32)
        ent={ins[0].name:x}
        if len(ins)>1: ent={i.name:(x if len(i.shape)==3 else np.random.default_rng(2).standard_normal([1,2,2,2049,340]).astype(np.float32)) for i in ins}
    else:
        im=cv2.imread(str(AQ/'astronaut.png'))[...,::-1].astype(np.float32)/255
        if que=='modnet': m,d,L=.5,.5,512
        else: m,d,L=np.array([.485,.456,.406],np.float32),np.array([.229,.224,.225],np.float32),lado
        y=((cv2.resize(im,(L,L),interpolation=cv2.INTER_LINEAR)-m)/d).transpose(2,0,1)[None]
        ent={ins[0].name:y.astype(np.float16 if 'float16' in ins[0].type else np.float32)}
    veces=[]; N=int(sys.argv[4]) if len(sys.argv)>4 else (3 if donde=='cpu' else 10)
    for i in range(N): t=time.time(); r=s.run(None,ent); veces.append(time.time()-t)
    fin[0]=True
    np.save(AQ/f'sal_{que}_{donde}_{lado}.npy',np.asarray(r[0],np.float32))
    import ctypes
    print(json.dumps(dict(que=que,donde=donde,lado=lado,usa=s.get_providers()[0],carga=round(carga,1),primera=round(veces[0],2),ms=round(1000*float(np.median(veces[1:] or veces))),vram=pico[0]-base,entrada=[str(i.shape) for i in ins][:2],salida=str(np.shape(r[0])))),flush=True)
except Exception as e:
    fin[0]=True; print(json.dumps(dict(que=que,donde=donde,lado=lado,error=str(e)[:300])),flush=True)
