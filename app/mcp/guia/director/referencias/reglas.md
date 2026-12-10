# Reglas medibles

Cada regla dice qué se mide, qué número es bueno y cómo se comprueba. «Revisar» es `lua_revisar`. «Mirar» es `lua_mirar`. «Nuevo» es una comprobación que se añade a `lua_revisar` con esta skill (ver `docs\API_IA.md`). Los números vienen de `docs\DIRECTOR_INVESTIGACION.md`. Los de `cinetic` son datos de segunda mano y los de zona segura son un compromiso mío.

## Reglas de rótulo

| Regla | Número | Comprobación |
|---|---|---|
| Tiempo de lectura | Al menos 0,4 s por palabra y 0,5 s en total. El principal, 1,2 s | Nuevo `ROTULO_CORTO` |
| Longitud | Como mucho 8 palabras | Nuevo `ROTULO_LARGO` |
| Tamaño | El texto no baja del 2,5 % del alto. Frase principal del 5,5 al 11 % | Revisar `TEXTO_PEQUENO` (hoy con 2,2 %) |
| Dentro del cuadro | Margen del 2 % | Revisar `TEXTO_FUERA` |
| Zona segura 9:16 | Nada en el 13 % de arriba, el 20 % de abajo ni el 6 % de los lados | Nuevo `ZONA_SEGURA` |
| Rótulo sobre subtítulo | Ninguno a la vez en el mismo sitio | Revisar `ROTULO_TAPA_SUBTITULO` |
| Entrada con curva | Toda entrada usa una curva que no sea `lineal`. El título principal, 0,4 s con `ease_out_expo` o `salida_rapida` | Nuevo `ENTRADA_SIN_CURVA` |
| Entrada compuesta | Una entrada cambia al menos dos propiedades (animación de texto más escala o posición) | Nuevo `ROTULO_PLANO` |
| Escalonado | Ningún instante empieza más de 3 elementos. Se separan de 0,07 a 0,2 s | Nuevo `TODO_A_LA_VEZ` |
| Cierre | La tarjeta final dura de 1,5 a 3 s | Nuevo `FINAL_CORTO` |

## El rótulo plano

Un rótulo es plano cuando cambia menos de tres de estos cinco ejes respecto al «rótulo por defecto». Al mirarlo a ojo se cuentan los cinco. `lua_revisar` mide solo cuatro (entrada, posición, escala y aspecto) y avisa con menos de dos, para no dar falsos avisos. Que `lua_revisar` calle no es una prueba de que el rótulo sea bueno (centrado, fuente del estilo, tamaño medio, fundido, sin relación con nada).

1. Entrada. Una animación de texto distinta de `aparecer`, o una animación de clip que mueva algo.
2. Posición. Fuera del centro exacto (x o y distintos de 0,5 con una diferencia de más de 0,08).
3. Escala. Una palabra al menos dos veces mayor que el texto secundario del mismo plano, o un alto del 11 % o más.
4. Aspecto. Fuente, peso, inclinación, contorno o extrusión distintos del rótulo anterior.
5. Relación. Va detrás del sujeto, interactúa con una forma, con otro rótulo o con el corte.

Un rótulo plano se rehace con otro recurso del banco. Los rótulos de relleno que no son el mensaje (créditos, avisos legales) pueden ser planos y se marcan como tales.

## Reglas de ritmo y montaje

| Regla | Número | Comprobación |
|---|---|---|
| Plano mínimo con texto | 0,45 s | Mirar y Revisar `CLIP_DE_UN_FOTOGRAMA` |
| Plano mediano | Entre 1,1 y 2,8 s | Mirar la hoja de contacto |
| Plano estático | Ninguno más de 2 s sin movimiento ni efecto | Mirar |
| Golpe en el compás | A menos de 60 ms | Revisar `GOLPE_FUERA_DE_COMPAS` |
| Huecos en la pista principal | Ninguno de más de 1 s | Revisar `HUECO_EN_PRINCIPAL` |
| Producto a la vista | Antes de los 3 s | Mirar el fotograma de 2,5 s |
| Gancho | Algo legible o con movimiento marcado antes de 0,5 s | Mirar el de 0,3 y el de 0,5 s |
| Dos escenas seguidas | No comparten recurso ni tipo de entrada | Comparar con el tablero |

## Reglas de sonido

| Regla | Número | Comprobación |
|---|---|---|
| Sonoridad | −14 LUFS integrados | `lua_exportar` |
| Pico real | Menos de −1 dBTP | `lua_exportar` |
| Impacto en el golpe | A menos de un fotograma del corte | Revisar `GOLPE_FUERA_DE_COMPAS` |

## Lo que se mira

Con la hoja de contacto de `lua_mirar` delante, comprueba y anota cada punto.

1. Cada escena se parece a su ficha del tablero. Texto, posición, colores.
2. Cada fotograma asentado funciona como un cartel parado, con un foco claro.
3. Ningún texto se corta, se lee mal sobre el fondo ni queda fuera de la zona segura.
4. Hay una jerarquía clara en cada plano. Lo más importante es lo más grande y entra primero.
5. Hay un solo estilo. Misma paleta, mismas fuentes (una o dos), mismos márgenes.
6. El acento ocupa poco y hay un solo momento a pantalla completa.
7. No hay hábitos de plantilla. Todo entrando a la vez, el mismo fondo oscuro con brillo en todas las escenas, un efecto que se repite en cada plano.
8. Los cortes caen en el compás y las transiciones varían.
9. El cierre es una sola acción legible.
10. Si falta el sonido, se entiende igual.

Para cada fallo, escribe qué regla es, qué número saca y qué número debería sacar. Rehaz solo eso.
