# Lua · genera app/ui/src/motor/transicionesGL.ts y app/LICENCIAS/gl-transitions.txt desde el paquete
# gl-transitions (npm pack gl-transitions@1, descomprimido). Solo entran transiciones con licencia MIT, porque su aviso
# va completo en LICENCIAS. Para añadir una, ponla en la lista con su nombre en español y su grupo. Solo sobrias: se quitaron
# corazones, estrellas, caleidoscopios, cubos, páginas, puertas y demás transiciones de presentación.
# Los parámetros a mano en español, las que se ocultan (Sueño, Láminas, Desenfoque y Película quemada siguen aquí para
# los proyectos viejos) y las transiciones propias de Lua van en app/ui/src/motor/efectosTransiciones.ts.
#   python herramientas/transiciones_gl.py <carpeta del paquete>
import json, os, sys

PAQ = sys.argv[1] if len(sys.argv) > 1 else "/tmp/glt/package"
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
L = [
    ('suenyo', 'Dreamy', 'Sueño', 'Fundido con una onda suave, para recuerdos', 'suaves'),
    ('desenfoque', 'LinearBlur', 'Desenfoque', 'El plano se desenfoca y aparece el siguiente', 'suaves'),
    ('quemado', 'Overexposure', 'Luz', 'Se quema a blanco suave y vuelve con el plano nuevo', 'suaves'),
    ('gris', 'fadegrayscale', 'En gris', 'Pierde el color en el paso y lo recupera', 'suaves'),
    ('choque', 'CrossZoom', 'Zoom de choque', 'Un zoom con desenfoque muy rápido, para dar golpe', 'movimiento'),
    ('barrido', 'directionalwipe', 'Barrido', 'Una cortinilla en diagonal con el borde suave', 'cortinillas'),
    ('circulo', 'circleopen', 'Círculo', 'Un círculo se abre desde el centro', 'cortinillas'),
    ('laminas', 'windowslice', 'Láminas', 'Franjas verticales que se ensanchan', 'cortinillas'),
    ('tinta', 'perlin', 'Manchas', 'El plano nuevo aparece en manchas, como tinta', 'cortinillas'),
    ('pelicula', 'FilmBurn', 'Película quemada', 'Fugas de luz de película antigua', 'estilo'),
]
d = {t['name']: t for t in json.load(open(os.path.join(PAQ, 'gl-transitions.json'), encoding='utf-8'))}
out = ["// Lua · transiciones con sombreador, sacadas de gl-transitions (https://github.com/gl-transitions/gl-transitions,",
       "// licencia MIT, aviso y autores en LICENCIAS/gl-transitions.txt). Generado por herramientas/transiciones_gl.py desde",
       "// el paquete gl-transitions, versión GLSL ES 3.00. No se edita a mano. Cada una define vec4 transition(vec2 uv) con",
       "// getFromColor y getToColor, y pintor.ts pone el resto.",
       "",
       "export interface TransicionGL { id: string; gl: string; nombre: string; explica: string; grupo: string; autor: string; licencia: string; params: Record<string, number | number[] | boolean>; tipos: Record<string, string>; glsl: string }",
       "",
       "export const TRANSICIONES_GL: TransicionGL[] = ["]
for i, g, n, e, gr in L:
    t = d[g]
    assert t['license'] == 'MIT', g
    src = open(os.path.join(PAQ, 'glsl3', g + '.glsl'), encoding='utf-8').read()
    out.append("  " + json.dumps(dict(id=i, gl=g, nombre=n, explica=e, grupo=gr, autor=t['author'], licencia=t['license'],
                                      params=t.get('defaultParams') or {}, tipos=t.get('paramsTypes') or {}, glsl=src), ensure_ascii=False) + ",")
out += ["];", "", "export const GL = new Map(TRANSICIONES_GL.map((t) => [t.id, t]));", ""]
open(os.path.join(RAIZ, 'app/ui/src/motor/transicionesGL.ts'), 'w', encoding='utf-8').write("\n".join(out))
os.makedirs(os.path.join(RAIZ, 'app/LICENCIAS'), exist_ok=True)
txt = ("Transiciones de gl-transitions (https://github.com/gl-transitions/gl-transitions) usadas en Lua\n\n"
       + open(os.path.join(PAQ, 'LICENSE'), encoding='utf-8').read()
       + "\n\nAutores por transición\n" + "\n".join(f"{n} ({g}) de {d[g]['author']}, {d[g]['license']}" for i, g, n, e, gr in L) + "\n")
open(os.path.join(RAIZ, 'app/LICENCIAS/gl-transitions.txt'), 'w', encoding='utf-8').write(txt)
print(len(L), "transiciones")
