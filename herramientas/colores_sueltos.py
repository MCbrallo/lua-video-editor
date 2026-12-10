# Lua · ningún color, letra ni radio suelto en la interfaz. Dice dónde queda alguno fuera de las
# variables de estilos/base.css. Lo que no es interfaz sino el vídeo (las paletas de los rótulos, los fondos de la
# secuencia, el motor) va en PERMITIDOS con su motivo. Sale con 1 si encuentra algo.
#   python colores_sueltos.py
import re, sys
from pathlib import Path
SRC = Path(__file__).resolve().parents[1] / "app" / "ui" / "src"
COLOR = re.compile(r"#[0-9a-fA-F]{3,8}\b|rgba?\(\s*\d")
PERMITIDOS = {
    # carpetas que pintan el vídeo, no la interfaz
    "motor": "el motor pinta el vídeo", "proyecto": "datos del proyecto y de las recetas (colores del vídeo)",
    # archivos con colores del vídeo (paletas, fondos y valores por defecto de rótulos y formas) o arte de marca
    "ui/ColorDesplegable.tsx": "paleta de colores para el vídeo", "editor/Inspector.tsx": "colores y cajas de los rótulos del vídeo",
    "editor/TextoInspector.tsx": "colores, sombras y formas del vídeo", "editor/Editor.tsx": "fondos de la secuencia",
    "editor/iconos.tsx": "la marca dibujada", "App.tsx": "la marca y la pantalla de pruebas", "Inicio.tsx": "la marca",
    "editor/PlantillasTexto.tsx": "la muestra del vídeo bajo el rótulo", "prueba.ts": "pruebas", "ui/tema.ts": "valor de reserva",
    "editor/vistaEfecto.ts": "la escena de muestra de los efectos", "editor/vistaTransicion.ts": "las escenas de muestra de las transiciones",
    "editor/vistaTrMuestras.ts": "las escenas de muestra de las transiciones", "editor/vistaTrGL.ts": "el dibujo sobre la muestra de una transición",
    "editor/api_ia.ts": "la hoja de fotogramas que mira la IA", "estilos.css": "hoja vieja que ya no se importa (main.tsx usa estilos/)",
}
def permitido(rel):
    return next((m for k, m in PERMITIDOS.items() if rel == k or rel.startswith(k + "/")), None)
malos = []
for f in sorted(SRC.rglob("*")):
    if f.suffix not in (".css", ".ts", ".tsx"): continue
    rel = f.relative_to(SRC).as_posix()
    if permitido(rel): continue
    s = f.read_text(encoding="utf-8")
    if f.suffix == ".css":
        s = re.sub(r"/\*.*?\*/", lambda m: "\n" * m.group(0).count("\n"), s, flags=re.S)
        s = re.sub(r":root[^{]*\{[^}]*\}", lambda m: "\n" * m.group(0).count("\n"), s)
    for n, linea in enumerate(s.split("\n"), 1):
        if f.suffix != ".css":
            linea = re.sub(r"//.*$", "", linea)
        if COLOR.search(linea): malos.append(f"{rel}:{n}: color {COLOR.search(linea).group(0)}  {linea.strip()[:110]}")
        if f.suffix == ".css" and re.search(r"font-family:\s*['\w]", linea) and "var(" not in linea: malos.append(f"{rel}:{n}: letra  {linea.strip()[:110]}")
        if f.suffix == ".css" and re.search(r"radius:[^;]*\b\d+(\.\d+)?px", linea) and "var(--radio)" not in linea and not re.search(r"radius:\s*(50|99|999)\d*px", linea):
            malos.append(f"{rel}:{n}: radio  {linea.strip()[:110]}")
print("\n".join(malos) or "Nada suelto")
print(len(malos), "sueltos")
sys.exit(1 if malos else 0)
