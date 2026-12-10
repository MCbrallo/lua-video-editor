# Lua · la lista de licencias de los paquetes de Python de cada entorno, con lo que no permite vender marcado.
# Lee los metadatos instalados (License, License-Expression y clasificadores), sin red. Una licencia que no se reconoce sale como
# «revisar», no como buena. No decide por ti: LGPL se puede usar sin modificar y enlazando dinámicamente, GPL y AGPL no, y lo no comercial no.
#   python licencias.py [python1 python2 ...]   (sin argumentos, los entornos conocidos)  ->  escribe docs\LICENCIAS_PAQUETES.md
import json, subprocess, sys
from pathlib import Path
RAIZ = Path(__file__).resolve().parents[1]
ENTORNOS = {
    "entorno (la ventana y el servidor)": RAIZ / "app" / "entorno" / "Scripts" / "python.exe",
    "entorno_modelos": RAIZ / "app" / "entorno_modelos" / "Scripts" / "python.exe",
    "video-env": Path.home() / "tools" / "video" / "video-env" / "Scripts" / "python.exe",
    "music-env": Path.home() / "tools" / "video" / "music-env" / "Scripts" / "python.exe",
    "foto3d-env": Path.home() / "tools" / "video" / "foto3d-env" / "Scripts" / "python.exe",
    "depth-env": Path.home() / "tools" / "video" / "depth-env" / "Scripts" / "python.exe",
    "imagen-env": Path.home() / "tools" / "video" / "imagen-env" / "Scripts" / "python.exe",
}
LEER = r'''
import json, importlib.metadata as m
out = []
for d in m.distributions():
    md = d.metadata
    cl = [c.split("::")[-1].strip() for c in (md.get_all("Classifier") or []) if c.startswith("License")]
    out.append({"n": md.get("Name"), "v": md.get("Version"), "l": (md.get("License-Expression") or md.get("License") or "").strip().splitlines()[0][:120] if (md.get("License-Expression") or md.get("License")) else "", "c": cl})
print(json.dumps(out))
'''
MALAS = ("agpl", "gpl", "non-commercial", "noncommercial", "cc-by-nc", "cc by-nc", "sspl", "busl", "commons clause", "research use", "non commercial")
BUENAS = ("mit", "apache", "bsd", "isc", "psf", "python software foundation", "mpl", "mozilla", "zlib", "unlicense", "public domain", "cc0", "hpnd", "bsl-1.0", "boost", "0bsd", "ofl", "historical", "curl")
def clase(l, c):
    t = (l + " " + " ".join(c)).lower()
    if "lgpl" in t or "lesser general" in t: return "lgpl"
    if any(k in t for k in MALAS): return "mala"
    if any(k in t for k in BUENAS): return "buena"
    return "revisar"
def main():
    ents = {Path(a).parent.parent.parent.name: Path(a) for a in sys.argv[1:]} if len(sys.argv) > 1 else ENTORNOS
    lineas = ["# Licencias de los paquetes de Python", "", "Generado por `herramientas\\licencias.py` con los metadatos instalados en cada entorno. «mala» es GPL, AGPL, no comercial u otra que no deja vender; «lgpl» se puede usar sin tocar el código y enlazando dinámicamente; «revisar» es que no se reconoció y hay que mirarla a mano. No es consejo legal.", ""]
    for nombre, py in ents.items():
        if not Path(py).exists(): lineas += [f"## {nombre}", "", "No existe en este PC.", ""]; continue
        r = subprocess.run([str(py), "-c", LEER], capture_output=True, text=True, encoding="utf-8", errors="replace")
        if r.returncode: lineas += [f"## {nombre}", "", f"No se pudo leer: {r.stderr.strip()[-200:]}", ""]; continue
        L = sorted(json.loads(r.stdout), key=lambda x: (x["n"] or "").lower()); cuenta = {}
        filas = []
        for p in L:
            k = clase(p["l"], p["c"]); cuenta[k] = cuenta.get(k, 0) + 1
            if k != "buena": filas.append(f"| {p['n']} | {p['v']} | {k} | {(p['l'] or ', '.join(p['c']) or '(sin dato)')[:90]} |")
        lineas += [f"## {nombre}", "", f"{len(L)} paquetes. " + ", ".join(f"{v} {k}" for k, v in sorted(cuenta.items())) + ".", ""]
        if filas: lineas += ["| Paquete | Versión | Clase | Licencia que dice |", "|---|---|---|---|", *filas, ""]
    salida = RAIZ / "docs" / "LICENCIAS_PAQUETES.md"
    salida.write_text("\n".join(lineas) + "\n", encoding="utf-8"); print(salida)
    print("\n".join(l for l in lineas if l.startswith("## ") or "paquetes." in l))
if __name__ == "__main__": main()
