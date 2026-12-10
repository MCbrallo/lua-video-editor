# Guion

Un guion es una tabla plano a plano. Se escribe antes de montar y se enseña dentro del tablero. Las cifras de ritmo salen de `docs\DIRECTOR_INVESTIGACION.md`. Las de `cinetic` son medidas de su autor sobre películas de referencia que no pude contrastar, y las uso como punto de partida, no como ley.

## Estructura por tipo

| Tipo | Estructura | Duración |
|---|---|---|
| Lanzamiento o tráiler de producto | Gancho, promesa, demostración, prueba, cierre | 20 a 45 s |
| Reel de producto o de local | Gancho, tres planos de lo mejor, cierre con una acción | 10 a 20 s |
| Anuncio corto | Gancho, problema, producto, acción | 8 a 15 s |
| Bucle para redes | Un solo gesto que vuelve a empezar | 4 a 10 s |
| Resumen de evento | Ambiente, tres momentos, cifra, cierre | 30 a 60 s |

Reparto de tiempo de un spot de 30 s según memex-lab. Gancho 15 %, revelado 15 %, demostración 45 %, clímax 15 %, cierre 10 %. Un teaser de 15 s se parte en 20 % de gancho, 50 % de vistazos y 30 % de logo. No contrasté estos repartos con vídeos reales.

## Duración por formato

| Formato | Medidas | Duración habitual | Zona segura |
|---|---|---|---|
| 9:16 (reel, TikTok, short) | 1080 por 1920 | 8 a 30 s | 13 % arriba, 20 % abajo, 6 % lados |
| 16:9 (web, YouTube) | 1920 por 1080 | 20 a 60 s | 5 % en cada borde |
| 1:1 (feed) | 1080 por 1080 | 8 a 20 s | 8 % en cada borde |

La zona segura vertical es un compromiso mío entre varias guías de terceros. Meta publica la regla en palabras para anuncios y varias páginas la convierten en píxeles (arriba 14 %, abajo 35 %, lados 6 %). Para vídeo orgánico no hay cifras oficiales. Se apunta en el resumen que no es una medida oficial.

## Ritmo

- Plano mediano de 1,1 a 2,8 s. En un montaje de cortes, 1,1 a 1,6 s.
- Algo cambia en pantalla cada 0,7 s aproximadamente.
- Un plano con texto legible dura al menos 0,45 s.
- Primer cambio visible hacia los 0,1 s. Primera palabra legible hacia 0,4 s.
- La premisa queda clara hacia los 2 s. El producto o su interfaz están a la vista antes de los 3 s.
- Ningún plano estático más de 2 s (memex-lab).
- Una sola quietud en todo el vídeo, de 1,0 a 1,6 s, sobre la frase más importante.
- Energía en arco. Pico pronto (10 al 25 % del vídeo), valle breve, pico mayor hacia el 80 %, cola calmada al final.
- Cierre de 1,5 a 3 s con una sola acción (la dirección, el nombre, una web).

## Plantilla del guion

```
Plano | Tiempo | Qué se ve | Texto | Recurso | Entra | Sale | Sonido
1     | 0,0-1,4 | | | T1 | | |
2     | 1,4-3,0 | | | | | |
```

Cada plano lleva un recurso de `recursos.md`. Si no lleva, está sin dirigir.

## Texto

- De 3 a 4 palabras por tarjeta de media, hasta 7 como mucho. En un rótulo lo normal son 3 a 5 y el máximo 8.
- Tiempo en pantalla de 0,4 s por palabra, con un mínimo de 0,5 s por tarjeta. El rótulo principal, 1,2 s como mínimo.
- Una palabra héroe se queda de 0,5 a 1,5 s. Un pie sobre una interfaz, de 2,7 a 3,4 s.
- Tamaño sobre el alto del cuadro. Frase principal del 5,5 al 11 %. Palabras héroe del 11 al 48 %. Pie con la altura de mayúscula del 3,6 al 5 %. Texto de interfaz como mínimo el 2,5 %. En Lua los píxeles van con 1080 de alto.
- Contraste mínimo de 4,5 a 1.
- La entrada dura de 0,2 a 0,4 s. El escalonado entre palabras, de 0,07 a 0,2 s.

## Sonido

- Música con licencia de la Biblioteca del usuario, o ninguna. Si el vídeo no lleva voz, la música baja a −18 LUFS con efectos o a −14 LUFS con música sola.
- Un impacto de sonido en cada golpe, a menos de un fotograma del corte.
- La música baja de 3 a 6 dB cuando entra una frase importante.
- Se diseña para verse sin sonido. Todo lo importante está también en pantalla.
