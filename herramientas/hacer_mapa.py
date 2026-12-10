# Lua · los datos del mapa de documental, de Natural Earth (dominio público). Dos niveles: «mundo» (1:50 m) para
# vistas de más de ~1500 km y «detalle» (1:10 m, simplificado a ~100 m) para acercarse. Coordenadas en diezmilésimas
# de grado, en diferencias, con la caja de cada trazo para no pintar lo que no se ve
import json, sys
from shapely.geometry import shape, mapping
from shapely import simplify
NE = sys.argv[1]; SAL = sys.argv[2]
Q = 10000
def anillo(coords):
    pts = [(round(x * Q), round(y * Q)) for x, y in coords]
    out, px, py = [], 0, 0
    for x, y in pts:
        if out and x == px and y == py: continue
        out += [x - px, y - py]; px, py = x, y
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    return [min(xs), min(ys), max(xs), max(ys)], out
def capa(f, tol, tipo, filtro=None, minpts=2):
    G = json.load(open(f"{NE}/{f}.geojson", encoding="utf-8"))
    res = []
    for ft in G["features"]:
        if not ft.get("geometry") or (filtro and not filtro(ft["properties"])): continue
        g = shape(ft["geometry"])
        if tol: g = simplify(g, tol, preserve_topology=True)
        if g.is_empty: continue
        geoms = list(getattr(g, "geoms", [g]))
        for h in geoms:
            if tipo == "pol":
                if h.geom_type != "Polygon" or len(h.exterior.coords) < 4: continue
                rings = [anillo(h.exterior.coords)] + [anillo(i.coords) for i in h.interiors if len(i.coords) >= 4]
                caja = rings[0][0]
                res.append([caja, [r[1] for r in rings]])
            else:
                if h.geom_type != "LineString" or len(h.coords) < minpts: continue
                caja, r = anillo(h.coords)
                res.append([caja, [r]])
    return res
rio = lambda p: (p.get("scalerank") or 99) <= 6 and p.get("featurecla", "").startswith("River")
lago = lambda p: (p.get("scalerank") or 99) <= 6
datos = {
  "fuente": "Natural Earth (naturalearthdata.com), dominio público",
  "q": Q,
  "mundo": {"tierra": capa("ne_50m_land", 0.02, "pol"), "fronteras": capa("ne_50m_admin_0_boundary_lines_land", 0.02, "lin"),
            "lagos": capa("ne_50m_lakes", 0.02, "pol")},
  "detalle": {"tierra": capa("ne_10m_land", 0.0015, "pol"), "fronteras": capa("ne_10m_admin_0_boundary_lines_land", 0.001, "lin"),
              "provincias": capa("ne_10m_admin_1_states_provinces_lines", 0.001, "lin", lambda p: p.get("ADM0_A3") in ("ESP", "PRT")),
              "rios": capa("ne_10m_rivers_lake_centerlines", 0.001, "lin", rio), "lagos": capa("ne_10m_lakes", 0.001, "pol", lago)},
}
s = json.dumps(datos, separators=(",", ":"))
open(SAL, "w").write(s)
n = lambda c: sum(len(r) // 2 for x in c for r in x[1])
print(len(s) // 1024, "KB", {k: {kk: (len(vv), n(vv)) for kk, vv in v.items()} for k, v in datos.items() if isinstance(v, dict)})
