# La API dentro de lua_hacer

En `lua_hacer` el código es el cuerpo de una función async con `api` a mano (y `app` para los proyectos). Lo que devuelves vuelve como resultado.

| Función | Qué hace |
|---|---|
| `api.ayuda(tema)` | La ayuda. Temas operaciones, efectos, formas, rotulos, errores, calidad |
| `api.ver(detalle)` | El proyecto como texto |
| `api.estado()` | El proyecto como objeto en segundos |
| `api.clip(id)` | Un clip entero |
| `api.hacer(etiqueta, (s, P) => …, { fijados })` | Un cambio en un paso de deshacer. Si la función lanza un error no cambia nada. Si toca un clip que el usuario fijó a mano da FIJADO; con `{ fijados: true }` lo toca, solo si te lo pidió |
| `api.op` | Las operaciones de la interfaz (`ponerVideo`, `cortar`, `congelar`, `normalizar`…) |
| `api.segundosAFotogramas(seg)` | Los tiempos de los clips van en fotogramas |
| `api.importar(rutas)` | Importa y espera. Devuelve los rid |
| `api.formato({ ancho, alto, fps })` | Cambia el formato |
| `api.encajar(ids, 'encajar' o 'llenar')` | Un vídeo de otra forma que la secuencia |
| `api.quitarFondo(ids, esperar)` | Quita el fondo de esos clips |
| `api.trabajos()` | Los trabajos de los modelos |
| `api.mirar({ segundos, ancho })` | Hoja de contacto (mejor con `lua_mirar`) |
| `api.revisar()` | Lo que se mide |
| `api.exportar({ nombre, destino, calidad })` | Exporta y espera |
| `api.deshacer()` | Deshace tu último paso. Lo del usuario no lo toca aunque sea posterior. Si después se cambió lo mismo, da NO_SE_DESHACE |
| `api.ensayar(async (api) => …)` | Lo mismo sobre una copia. Devuelve `{ pasos, valor, quedaria, revision }` y no toca el proyecto. Dentro se puede mirar, no importar ni exportar |

## Un clip

`id`, `pista`, `en` y `dur` en fotogramas. Un medio lleva `recurso` y `desde` (`[num, den]` segundos de la fuente). Un rótulo lleva `texto`, `estilo` y `rotulo`. Una forma lleva `forma`. Una capa de ajuste lleva `ajuste: true` y afecta a lo de debajo. `efectos` es una lista de `{ tipo, intensidad, p }` con `p` en claves `[[fotograma, valor]]`. `transform` lleva `x`, `y`, `escala`, `rot` y `opacidad` en claves, con `x` e `y` de 0 a 1 en el lienzo y `escala` relativa a cubrir el lienzo.

## Ejemplos

Subir un rótulo:

```js
return api.hacer('Subir el título', (s) => { const c = s.clips.find((c) => c.texto); c.transform = { ...(c.transform ?? {}), y: [[0, 0.3]] }; });
```

Poner un golpe en un corte:

```js
const f = api.segundosAFotogramas;
return api.hacer('Golpe en el corte', (s) => { s.clips.push({ id: 'g' + Date.now(), pista: 'V2', en: f(4.07), dur: f(0.45), ajuste: true, efectos: [{ tipo: 'golpe', intensidad: 1, p: { corte: [[0, 0.13]] } }] }); });
```
