# Los tres modos, paso a paso

## Directo. Vídeo hablado limpio

Probado con una charla sintética de 18,6 s. Tras transcribir, la puerta pedía `PAUSA_LARGA`, `MULETILLAS` y `SIN_SUBTITULOS`. Tras los pasos quedó en 12,7 s y pasó.

1. `lua_ver` para saber en qué pista está la voz. Si el clip hablado está en `V1` y no en la pista de voz, pasa `pista: 'V1'` en cada llamada de `lua_texto`.
2. `lua_texto { accion: 'transcribir' }`.
3. `lua_texto { accion: 'acortar_pausas' }`. Va antes que los subtítulos. Un subtítulo palabra a palabra sobre un silencio se queda quieto.
4. `lua_texto { accion: 'quitar_muletillas' }`.
5. `lua_texto { accion: 'subtitulos', estilo: 'dinamico_grande' }`. Para fondos difíciles, `caja_resalte`. Los dos resaltan la palabra que suena.
6. `lua_audio { accion: 'mejorar_voz' }`.
7. `lua_revisar { modo: 'directo' }` hasta que pase. `lua_mirar` en tres momentos. `lua_exportar { modo: 'directo' }`.

Variantes que pide la gente. Solo pausas, `lua_revisar { modo: 'directo', muletillas: false, subtitulos: false }`. Pausas y muletillas sin subtítulos, `subtitulos: false`.

Lo que el estado del arte añade y Lua no hace solo todavía. Acercar el encuadre en los cambios de frase, resaltar una o dos palabras clave con el color de acento, planos de apoyo sobre la voz. Si lo piden, es modo animado.

## Animado. Rótulos con vida

1. Guion de 4 a 8 escenas con `referencias/guion.md`. El primer fotograma no puede estar vacío.
2. Sistema con `referencias/estilos.md`. Una fuente de titular, una de apoyo y como mucho una de acento. Tres colores.
3. Sorteo de recursos con `referencias/recursos.md`. La semilla es el encargo. No se repite recurso en escenas seguidas.
4. Montaje con `lua_hacer`. Vocabulario y medidas en `referencias/lua.md`.
5. Sonido. Un golpe o un soplo en cada corte importante. Sin sonido la puerta no pasa.
6. `lua_revisar { modo: 'animado' }` hasta que pase, mirar, exportar.

Si hay voz, se hace primero todo el modo directo y encima se anima.

## Ultra. Espectacular

1. **Idea.** Tres ideas de tres plantillas de creatividad distintas, sorteadas (analogía visual, situación extrema, consecuencias, competencia, experimento, cambio de dimensión). Cada una en una frase, con lo que se ve en el primer fotograma y a quién se lo mandaría alguien.
2. **Tablero.** Con la idea elegida, la estructura completa y un fotograma clave por plano. Formato en `referencias/tablero.md`.
3. **El sí.** El usuario aprueba, cambia o pide otra idea. Sin su sí no se renderiza.
4. **Planos 3D.** Con el kit de `referencias/tresd.md`. Se escribe un guion con sus huecos, se sacan fotogramas clave, se miran y se renderiza.
5. **Montaje en Lua.** Los planos entran como clips `d3_`. Lo que informa (cifra con su frase, dirección, llamada final) va en rótulos de Lua. El sonido en su pista.
6. `lua_revisar { modo: 'ultra' }` hasta que pase, mirar un fotograma por plano y una tira de tres por segundo, exportar.
