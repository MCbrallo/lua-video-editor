# 3D por código. La vía para lo épico

Probado con el reel del café. Es un prototipo con una escena hecha a mano, no una herramienta general todavía. Sirve para saber que se llega y cómo.

## Qué es

Una escena de Three.js (licencia MIT) escrita como código. Todo lo que se mueve es función del tiempo. Se dibuja en la gráfica del usuario dentro de la ventana de Lua, que ya es un navegador con WebGL, y sale un clip por plano. El clip entra en Lua como un vídeo más y encima van los rótulos y el sonido de Lua, que el usuario puede mover.

## Las cinco cosas que dan la calidad

1. Una idea con plantilla. En el café fue «la prisa se hunde en el café», una analogía visual. Las letras de PRISA flotan y se hunden.
2. Un mundo. Un plató de color con suelo, cielo en degradado, niebla y sol bajo. Tres capas, granos delante, taza en medio, texto gigante detrás.
3. El texto es un objeto. Letras con grosor y bisel que caen del cielo, rebotan, levantan polvo, proyectan sombra y quedan tapadas por la taza y por el vapor.
4. Acumulación. Cada fotograma es la media de muchas muestras (de 48 a 128). En cada una se mueve la cámara dentro del diafragma, el sol dentro de su disco, una luz de cielo por toda la bóveda y el tiempo dentro del obturador. De ahí salen el desenfoque óptico, las sombras blandas, la oclusión y el desenfoque de movimiento sin ningún efecto de pantalla.
5. Acabado al final. Curva de tono, brillo solo en lo muy brillante, viñeta, grano y una aberración mínima.

## Reglas que salieron de la prueba

- Un fotograma clave por plano antes de animar. Se mira, se corrige y solo entonces se anima.
- Paleta de tres colores y una familia de materiales. Crema, terracota y café.
- Dos papeles tipográficos dentro del 3D. Negra en mayúsculas para el peso y cursiva en minúsculas para el contraste.
- El texto 3D se ajusta a lo ancho del encuadre vertical apilando filas del mismo ancho.
- El texto que informa (dirección, cifra con su frase) va en rótulos de Lua, no en el 3D, para que se pueda cambiar.
- Fondo más oscuro y saturado que el texto. Con cielo claro el texto crema no se lee.
- El brillo solo salta por encima de 2,6 en luz lineal. Con umbral bajo todo queda lechoso.
- Una cámara, un movimiento por plano.
- El sonido se sintetiza o sale de la biblioteca de Lua. Golpe en cada caída, gota en cada letra que se hunde, soplo en cada corte.

## Tiempos medidos en la RTX 3060 de 6 GB

1080 por 1920, sombras de 4096. Con 48 muestras, de 0,2 a 0,4 s por fotograma. Con 128 muestras, 0,26 s por fotograma en el plano del monolito. Los 13 s enteros, menos de 3 minutos. En la nube, sin gráfica, el mismo fotograma a 405 por 720 y 5 muestras tarda de 1 a 4 s, así que la nube vale para componer y el PC para el render final.

## Lo que no hace todavía

No hay un clip de texto 3D dentro del motor de Lua. El usuario no puede cambiar las letras 3D sin volver a renderizar. La escena del café está escrita a mano y no hay un juego de mundos reutilizable. No hay personas ni nada orgánico. No es fotorrealista como Cycles. Los reflejos son de entorno, no hay reflejo real de las letras en el café.

## El kit

El motor ya no es una escena escrita a mano. Es un kit con huecos que se rellenan con un guion en JSON. Con el mismo kit salieron el reel del café y el tráiler de una app en un mundo nocturno, cambiando solo el guion (`banco/director/d3/guiones/app.json`).

| Hueco | Qué es | Valores |
|---|---|---|
| `heroe` | El objeto del que va el vídeo | `taza` (con la marca pintada) o `pantalla` (un móvil con una interfaz inventada) |
| `hundir` | La palabra del problema, que flota y se hunde | Una palabra corta |
| `filas` | El mensaje en tres filas, de abajo arriba. `cursiva: true` da el papel de contraste | Tres textos cortos |
| `cifra` | El dato que sale del suelo | Un número |
| `marca`, `app` | El nombre en el héroe | Textos |
| `paleta` | Suelo, cielo, niebla, texto, objeto, tinta, atrezo, sol | Colores. El cielo en el horizonte y la niebla deben ser casi iguales |
| `fuente` | La fuente de peso | `negra` (serif) o `grotesk` (sans) |
| `atrezo` | Lo que hay suelto por el suelo | `granos`, `esferas`, `ninguno` |
| `umbral`, `bloom` | El brillo | Con umbral por debajo de 2,4 salen destellos que tapan cosas |

Los cuatro números del kit. La palabra que se hunde (cenital). El monolito que cae detrás del héroe. El héroe repetido hasta el horizonte con la cifra. El héroe que gira y enseña su nombre.

Cómo se usa hoy. `render_pc.py <ancho> <alto> <muestras> <sombra> <planos> <paso> <guion.json> <nombre>` renderiza en la ventana de pruebas. Los fotogramas se juntan en clips `d3_<nombre>_k1..4.mp4`. `montar_ultra.py <nombre>` los monta en Lua, pasa la puerta y exporta.

Lo que falta para que sea de la skill de verdad. Una herramienta del conector que haga el render desde un guion, para que un agente con solo el conector pueda usar el modo ultra. Más héroes (caja de producto con foto, botella, tarjeta). Más números. Un clip de texto 3D dentro del motor de Lua.
