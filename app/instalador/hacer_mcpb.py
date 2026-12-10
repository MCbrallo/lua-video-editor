# Lua · hace conectores\\Lua.mcpb, la extensión de un clic para la app de Claude. Es un zip con lo de app\\mcp\\conector.
import json, zipfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]; DE = RAIZ / "app" / "mcp" / "conector"; A = RAIZ / "conectores" / "Lua.mcpb"
A.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(A, "w", zipfile.ZIP_DEFLATED) as z:
    for p in sorted(DE.rglob("*")):
        if p.is_file(): z.writestr(zipfile.ZipInfo(p.relative_to(DE).as_posix(), (2026, 1, 1, 0, 0, 0)), p.read_bytes(), zipfile.ZIP_DEFLATED)
print(f"{A.name} {json.loads((DE / 'manifest.json').read_text(encoding='utf-8'))['version']}, {A.stat().st_size / 1024:.0f} KB")
