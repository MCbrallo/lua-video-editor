# Estilos con nombre

Un vídeo tiene un solo estilo y un sistema visual escrito antes de montar. Los estilos son opiniones de gusto. Cada uno trae sus prohibiciones, y por eso dos fuentes serias (`cinetic` y memex-lab) discrepan en el brillo y los degradados. Aquí no hay un gusto único.

Las paletas, las fuentes y los números de cada estilo son decisiones mías a partir de lo que vi, no medidas de vídeos reales. Los códigos hexadecimales son puntos de partida. Las fuentes son las que trae Lua en `app\fuentes` y se ponen con `rotulo.fuente: 'montaxe/<archivo>.ttf'`. Si el usuario tiene marca, su paleta y su fuente mandan y el estilo solo decide el ritmo y los recursos.

## Cómo se elige

| El encargo parece | Estilo por defecto |
|---|---|
| Producto digital, app, herramienta | Estudio sobrio |
| Anuncio de tienda, moda, calle, evento joven | Calle |
| Cafetería, restaurante, artesanía, local | Editorial cálido |
| Lanzamiento con mucha energía, tráiler | Cartel |
| Datos, resultados, ciencia, informe | Dato |
| Asociación, evento, documental, homenaje | Cine documental |

Si dudas entre dos, el que menos efectos necesite. Un encargo muy vago con material propio del usuario suele pedir Editorial cálido o Calle. Sin material, Cartel o Dato, porque viven de la tipografía.

## Cartel

Para un gancho que se clava y se recuerda.
- Fondo casi negro (`#0B0B0C`) o color pleno de la marca. Texto hueso (`#F4F1EA`). Un solo acento (`#FF4D2E`) en el 5 % de los píxeles.
- Fuentes `Archivo-Negra`, `League-Gothic`, `Antonio-Negrita`. Una sola familia.
- Palabras de 1 a 3 por tarjeta, el 11 al 48 % del alto. Mayúsculas.
- Cortes de 0,7 a 1,2 s. Curva de entrada `ease_out_expo`, salida `ease_in_cubic` un 30 % más corta.
- Recursos que le van, T1, T3, T7, C1, X1, X2, G6. Evita T8 y T15.
- Prohibido el degradado, el brillo y el fundido cruzado.
- Duración 15 a 30 s.

## Estudio sobrio

Para una app o un producto digital que se enseña real.
- Fondo `#09090B`. Texto `#EDEDED`. Acento `#6EE7B7` o el de la marca, en menos del 5 %.
- Fuentes `Space-Grotesk-Negrita` o `Instrument-Sans-Estrecha-Negrita` para titulares, `JetBrains-Mono-Negrita` para datos.
- Mucho vacío, del 50 al 90 % alrededor del texto. La interfaz real a pantalla grande. El texto de la interfaz no baja del 2,5 % del alto.
- Cortes de 1,3 a 2,5 s. Curvas de salida lenta, entradas de 0,4 s.
- Recursos que le van, T2, T4, T5, C2, C3, C4, C8, X3, X7.
- Prohibido el rebote, las partículas y el brillo de neón.
- Duración 20 a 40 s.

## Editorial cálido

Para un local, comida, artesanía.
- Fondo crema (`#F3EBDD`) o madera oscura (`#2B1D14`). Texto `#2B1D14` o crema. Acento terracota (`#C4572D`).
- Fuentes `Fraunces-Negra`, `DM-Serif-Display`, `Playfair-Display-Negra` para titulares y `Outfit-Seminegrita` para apoyo.
- Planos largos de 1,6 a 2,8 s, grano suave (`grano` 0,2), `vineta` 0,3, tono `calido` 0,3. Texto pequeño, bien colocado, sin gritar.
- Recursos que le van, T2, T3, T4, T10, T11, T14, C6, C7, C9, X3, X7, G3. Los de texto son los más quietos del banco. Se quedan fuera los que gritan y los que piden golpe.
- Prohibidos los efectos de golpe, el VHS y los colores fríos.
- Duración 15 a 30 s.

## Calle

Para tienda, moda, evento, ritmo de música.
- Colores saturados, fondo del color del producto o negro. Texto blanco con contorno. Acento fluorescente en el 8 % como mucho.
- Fuentes `Oswald-Negrita`, `Antonio-Negrita`, `Unbounded-Negra`, `Barlow-Estrecha-Negra`.
- Cortes de 0,5 a 1,0 s al compás. `mano`, `temblor` suave, `vhs` en una sola escena.
- Recursos que le van, T1, T3, T9, T10, T11, T15, C1, C7, C10, X1, X2.
- Prohibido el texto pequeño y la transición suave.
- Duración 10 a 20 s.

## Dato

Para resultados, cifras, ciencia.
- Fondo `#0E1116` o blanco roto. Texto claro u oscuro según el fondo. Acento `#F5B700`.
- Fuentes `Space-Mono-Negrita`, `JetBrains-Mono-Negrita` para cifras y `Barlow-Estrecha-Negra` para titulares.
- Una cifra por plano, del 15 al 40 % del alto. Líneas finas, barras, mapa.
- Recursos que le van, T4, T5, T8, G1, G2, G4, C2, C9, X4.
- Prohibido el texto que no sea una cifra o una frase corta.
- Duración 20 a 40 s.

## Cine documental

Para asociaciones, eventos, homenajes, un tono más humano.
- Imagen con `cine` 0,5, `halacion` 0,3, `grano` 0,3, `vineta` 0,4 (la receta `r-35mm` de Lua lo trae junto).
- Fuentes `Cormorant-Garamond-Negrita`, `Cinzel-Negra` para títulos y `Outfit-Media` para subtítulos. Texto pequeño y quieto, en el tercio inferior, con margen.
- Planos de 2 a 4 s, cortes de fundido corto o corte duro. Música que respira.
- Recursos que le van, T2, T14, C7, C9, C6, X7, X3.
- Prohibido el golpe, el VHS y los cortes bruscos.
- Duración 30 a 60 s.

## Ficha del sistema visual

Antes de montar, escríbela y no la cambies.

```
Estilo      Cartel
Paleta      fondo #0B0B0C · texto #F4F1EA · acento #FF4D2E
Fuentes     Archivo-Negra (titular), Outfit-Seminegrita (apoyo)
Margen      13 % arriba, 20 % abajo, 6 % lados (9:16)
Entrada     ease_out_expo, 0,4 s el principal
Salida      ease_in_cubic, 0,28 s
Rótulos     ≤ 5 palabras, 0,4 s por palabra, el principal 1,2 s mínimo
```
