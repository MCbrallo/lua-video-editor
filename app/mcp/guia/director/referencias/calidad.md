# El suelo de calidad

## Cómo funciona

`lua_revisar { modo }` convierte en error todo lo que no llega al suelo del modo y devuelve `puerta { modo, pasa, faltan }`. El conector recuerda el modo. `lua_exportar` vuelve a medir y, si no pasa, devuelve `PUERTA_CERRADA` y no exporta. `forzar: true` existe para cuando el usuario decide exportar igualmente.

## Códigos por modo

| Código | Modo | Qué mide | Arreglo |
|---|---|---|---|
| `SIN_VOZ` | directo | No hay voz transcrita | Transcribir, o pasar a animado |
| `ARRANQUE_LENTO` | directo y con voz | La primera palabra llega después de 0,45 s | Acortar pausas |
| `PAUSA_LARGA` | directo y con voz | Queda alguna pausa de más de 0,9 s | Acortar pausas |
| `MULETILLAS` | directo y con voz | Quedan muletillas | Quitar muletillas |
| `SIN_SUBTITULOS` | directo y con voz | Hay voz y no hay subtítulos | Crear subtítulos |
| `ROTULO_PLANO` | animado, ultra | Un rótulo cambia menos de 2 de 4 ejes | Otra entrada, sitio, tamaño o aspecto |
| `POCA_VARIEDAD` | animado, ultra | Tres rótulos o más y todos entran igual | Sortear entradas |
| `UNA_SOLA_FUENTE` | animado, ultra | Dos rótulos o más con la misma fuente | Dos papeles tipográficos |
| `DEMASIADAS_FUENTES` | animado, ultra | Más de tres fuentes | Titular, apoyo y acento |
| `TRES_IGUALES` | animado, ultra | Tres rótulos seguidos con la misma fuente, tamaño, sitio y entrada | Cambiar uno |
| `SIN_SONIDO` | animado, ultra | No hay voz, música ni efectos | Pista de efectos o música |
| `NADA_ANIMADO` | animado | Ni rótulos ni voz | Rótulos del banco |
| `SIN_MUNDO_3D` | ultra | Menos del 60 % del vídeo son planos `d3_` | Renderizar con el kit |
| `TEXTO_FUERA`, `TEXTO_PEQUENO`, `ZONA_SEGURA`, `ROTULO_CORTO`, `FINAL_CORTO`, `ENTRADA_SIN_CURVA` | animado, ultra | Los avisos de siempre, que aquí son errores | El de cada aviso |

## Las seis preguntas al mirar

La puerta no ve. Con la hoja de `lua_mirar` delante, contesta sí o no.

1. ¿El primer fotograma tiene algo que mirar y se entiende sin sonido?
2. ¿Se lee todo el texto de un vistazo y nada tapa nada (destellos, vapor, objetos, botones de la red)?
3. ¿Hay tres capas (algo delante, el sujeto, algo detrás) o al menos dos?
4. ¿El texto principal cambia de sitio, tamaño o papel entre planos?
5. ¿El último plano dice quién es y qué hacer, y se queda lo bastante?
6. ¿Parece de la misma familia de principio a fin (colores, fuentes, luz)?

Un no se arregla y se vuelve a mirar. En ultra se mira además una tira de tres fotogramas por segundo para ver el movimiento.

## Lo que este suelo no garantiza

Que la idea sea buena. Que el sonido suene bien, porque nadie lo ha oído. Que el movimiento entre dos fotogramas mirados no tenga un fallo. Por eso el tablero lo aprueba el usuario y la entrega dice lo que no se comprobó.

