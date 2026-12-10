# El tablero de escenas

El tablero es lo que el usuario ve antes de que se monte nada. Sirve para decidir con una imagen y no con una descripción. Las fuentes que estudié (Lemo-Opuscar, memex-lab, el flujo de Jake Moran) hacen lo mismo. Se aprueba el fotograma antes de gastar tiempo en el movimiento.

## Las tres ideas

Antes del tablero, tres ideas de tres líneas cada una (idea, estilo, recurso estrella). Se enseñan en una tabla corta y se marca la recomendada. Plantilla.

| | Idea A | Idea B | Idea C |
|---|---|---|---|
| La idea en una frase | | | |
| Estilo | | | |
| Recurso estrella | | | |
| Qué se recordará | | | |

Las tres tienen que diferir de verdad en el gancho. Si el gancho es el mismo, no son tres ideas.

## La ficha de una escena

Cada escena del tablero tiene una imagen y esta ficha debajo.

```
Escena 3 · 4,2 s a 6,0 s · recurso T4 + G2 + C9
Se ve    La cifra «312» en grande a la izquierda, barra fina debajo que se llena, plano de la cafetera derivando a la derecha
Texto    «312 cafés cada día» (4 palabras, 1,8 s en pantalla)
Entra    La cifra cuenta de 0 a 312 en 30 fotogramas (salida rápida). La barra sale 6 fotogramas después. «cafés cada día» sube desde la ranura 6 fotogramas después de la barra
Se mueve El plano deriva 3 % hacia la derecha durante toda la escena
Sale     Todo se va hacia la izquierda en 8 fotogramas y empuja el barrido de la escena 4
Sonido   Golpe grave en el 312, la música baja 3 dB
```

Reglas de la ficha.
- El texto va exacto, con las palabras que saldrán.
- «Entra» dice cuándo y con qué curva y duración. «Sale» dice hacia dónde, para que la escena siguiente entre desde ahí.
- Lleva el id del recurso. Si no lo lleva, la escena no está dirigida.
- Si usa material del usuario, dice cuál (el rid o el nombre).

## Las imágenes

Por orden de preferencia.

**1. Fotogramas de Lua.** Es lo que se exportará, con las fuentes y los efectos reales.
1. Monta el borrador completo con `ensayar`, que trabaja sobre una copia y no toca el proyecto. Si no hay medios, usa fondos de color con la forma `fondo` y los rótulos.
2. Con `lua_mirar` pide el segundo en que cada recurso está asentado, uno por escena, de seis a nueve en total. `columnas` 3 y `ancho` 480 si quieres una hoja clara.
3. Mira la hoja tú antes de enseñarla. Si un texto sale cortado, pequeño o ilegible, arréglalo en el borrador y vuelve a mirar.
4. Entrega la hoja y escribe las fichas debajo. Si hay chat con archivos, guarda la imagen y envíala. Si no, deja la imagen en la respuesta.

**2. Boceto con HTML.** Cuando no hay medios, cuando la idea aún cambia mucho o cuando el borrador de Lua tardaría demasiado. Una página con una tarjeta por escena en la proporción del vídeo, el texto con la fuente real de Lua (están en `app\fuentes`), los colores del sistema visual y una nota de movimiento. Avisa de que es un boceto y de que las curvas se verán de otra manera en Lua. Si el usuario puede ver artefactos, publícalo como página.

Una escena con movimiento se puede enseñar con dos fotogramas en la misma imagen, el inicio y el asentado. Lo que se mueve se explica en la ficha y no se intenta dibujar.

**Lo que no hace falta.** No hay que renderizar vídeo para el tablero ni generar imágenes con IA. Si el usuario pide ver cómo se mueve antes de seguir, enseña un tramo con `lua_exportar` de una sola escena, no del vídeo entero.

## Lo que lleva el pie del tablero

- Sistema visual en seis líneas. Paleta (tres colores como mucho), fuentes (una o dos de las de Lua), margen, curva de entrada, curva de salida, duración de los rótulos.
- Sonido en dos líneas. De dónde sale la música y dónde cae el golpe o el silencio.
- Duración total y formato.
- Una pregunta concreta para el usuario.

## Cambios

El usuario puede pedir cambios sueltos o rehacer escenas. Tabla de qué hacer.

| Dice | Haz |
|---|---|
| «Más rápido» | Baja la duración de cada plano un 20 % sin pasar de los mínimos de `reglas.md` y quita la escena menos útil si hace falta |
| «Más raro» o «más original» | Vuelve a sortear el recurso estrella y el de cada escena sin cambiar el guion |
| «Más sobrio» | Cambia a un estilo de menos efectos (`Estudio sobrio` o `Editorial cálido`) y quita los recursos T6, T7, X5 y X6 |
| «No me gusta la escena N» | Vuelve a sortear solo esa escena y enseña solo esa ficha |
| «Quita la N» | Quítala, reparte su tiempo y revisa que el resumen sigue entendiéndose |
| «Cambia el texto» | Cambia el texto, vuelve a comprobar el tiempo de lectura y la longitud |
| «Me gusta» | Pasa a montar |

Cuando se rehace una escena, el resto del tablero se queda como está. No se sortea de nuevo lo que ya estaba aprobado.

## El tablero del modo ultra

Es lo que el usuario ve antes de que se gaste tiempo en renderizar. Tiene que entrar por los ojos y poder cambiarse por partes.

1. **La idea en una línea** y la plantilla de la que sale. Debajo, las otras dos ideas descartadas en una línea cada una, por si prefiere otra.
2. **El arco.** Gancho, giro, prueba y cierre, con sus segundos.
3. **Un fotograma clave por plano**, renderizado de verdad con el kit a baja resolución (405 por 720 y 5 muestras tarda segundos). Nunca una descripción en vez de la imagen.
4. **Debajo de cada fotograma**, cuatro líneas. Qué se mueve. Qué hace la cámara. Qué suena. Qué texto es 3D y cuál es rótulo de Lua.
5. **El sistema.** Tres colores con su nombre, la fuente de peso y la de contraste, el material.
6. **Lo que puede cambiar** sin rehacer nada (textos, cifra, colores, marca) y lo que obliga a volver a empezar (la idea, el héroe).

Se pregunta una sola cosa. «¿Lo hago así o cambio algo?». Con el sí se renderiza a calidad final.
