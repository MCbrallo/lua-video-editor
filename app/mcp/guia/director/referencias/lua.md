# Vocabulario de Lua para dirigir

Esto es lo que la dirección necesita de Lua. Los ids salen del código de Lua. Para el detalle de cada parámetro, `lua_ayuda` con el tema `efectos`, `formas`, `rotulos` u `operaciones`.

Probado en la ventana de pruebas con tres encargos: rótulos con animaciones, curvas, `ultima`, `contorno`, `extrusion`, formas, transiciones `barrido` y `choque`, efectos `lupa`, `foco` y capas de golpe. Sin probar todavía. `foto3d` sobre una imagen sintética, los movimientos de cámara de `animacion` en pantalla distintos de los usados, y el audio. Sigue mirando un fotograma antes de dar nada por bueno.

## Cuántos hay

13 animaciones de texto, 9 formas, 34 efectos y 14 recetas de efectos, 19 transiciones (9 básicas y 10 de sombreador) y unas 40 fuentes en `app\fuentes`. Contado en el código de Lua el 5/12.

## Animaciones de texto (clip.animTexto)

`animTexto: { entra: { tipo, dur, curva }, sale: { tipo, dur, curva } }`. `dur` en fotogramas. Tipos: `aparecer`, `subir`, `borroso`, `maquina`, `palabras`, `deslizar`, `trazo`, `contar`, `resaltador`, `letras`, `golpe`, `voltear`, `lateral`. El resaltador y el trazo aceptan `color` y `palabra`. Curvas: `lineal`, `ease_in`, `ease_out`, `ease_in_out`, `ease_out_cubic`, `ease_in_cubic`, `ease_in_out_cubic`, `ease_out_expo`, `ease_out_back`, `ease_out_elastic`, `ease_out_bounce`, `resorte`, `suave`, `salida_rapida`, `entrada_salida`.

## Animaciones de clip (clip.animacion)

`animacion: { entra: { tipo, dur }, sale: { tipo, dur }, durante }`. Entrada y salida, `aparecer`, `acercarse`, `desde-cerca`, `izquierda`, `derecha`, `abajo`, `arriba`. Durante, `acercar`, `alejar`, `deriva`, `balanceo`, `flotar`.

## Rótulo (clip.rotulo)

`color`, `fuente` (ruta como «montaxe/Archivo-Negra.ttf»), `tam`, `alinear`, `anclar`, `degradado`, `inclinar` (grados), `espaciado`, `contorno { px, color }`, `contorno2 { px, color }`, `extrusion { px, angulo, color, degradado }`, `sombra { dx, dy, blur, alpha, color }`, `anchoMax` (fracción del ancho), `separacion` y `ultima { … }`. Los píxeles van con 1080 de alto. El estilo (`estilo: 'anton_impacto'`) trae un punto de partida. Los estilos de la Biblioteca para tráiler son `trailer_golpe`, `trailer_marca`, `trailer_dato`, `trailer_prepara`, `trailer_remate` y `trailer_burbuja`.

## Formas

`flecha`, `linea`, `rotulador`, `rect`, `elipse`, `mancha`, `progreso`, `mapa`, `fondo`. Un clip de la pista de texto sin texto y con `forma`.

## Efectos (clip.efectos)

`efectos: [{ tipo, intensidad, p: { parametro: [[fotograma, valor]] } }]`. Ids útiles para la dirección.
- Cámara y movimiento. `golpe`, `zoom`, `latido`, `zoomborroso`, `mano`, `temblor`, `rastro`. La velocidad no es un efecto, es el campo `velocidad` del clip.
- Encuadre. `zona`, `lupa`, `marco`, `dispositivo`, `dividida`, `foco`, `fondo`.
- Aspecto. `vineta`, `grano`, `fuga`, `brillo`, `halacion`, `desenfoque`, `nitidez`, `vhs`, `aberracion`, `duotono`, `silueta`, `pixelar`.
- Color. `bn`, `sepia`, `calido`, `frio`, `vivo`, `apagado`, `cine`.
- Recetas de efectos listas (`r-35mm`, `r-16mm`, `r-cine`, `r-pelicula`, `r-vintage`, `r-vhs`, `r-sueno`, `r-bn`, `r-verano`, `r-norte`, `r-sin-blanqueo`, `r-documental`, `r-retrato`, `r-portada`).

El efecto `golpe` va en una capa de adaptación (`ajuste: true`) que empieza un poco antes del corte, con `corte` como el segundo de la capa en que cae el corte.

## Transiciones (clip.transicion)

`transicion: { tipo, dur, p }` en el clip que empieza donde acaba el anterior, centrada en el corte, con `dur` en fotogramas. Básicas, `fundido`, `negro`, `blanco`, `izquierda`, `derecha`, `arriba`, `abajo`, `zoom`, `giro`. De sombreador, `suenyo`, `desenfoque`, `quemado`, `gris`, `choque`, `barrido`, `circulo`, `laminas`, `tinta`, `pelicula`.

## Foto 3D

`lua_imagen` con `accion: 'foto3d'`, `clip`, `movimiento` (`acercar`, `alejar`, `izquierda`, `derecha`, `subir`, `bajar`, `orbita`, `vertigo`, `quieta`), `cantidad` de 0 a 1, `foco` (`sujeto`, `cerca`, `lejos`, `cambio`) y `desenfoque` de 0 a 1.

## Transformación

`transform: { x, y, escala, rot, opacidad }`, cada uno como claves `[[fotograma, valor]]`. `x` e `y` de 0 a 1 en el lienzo. `escala` relativa a cubrir el lienzo.

Medido en la prueba del café (9:16, ventana de pruebas), no supuesto.
- En un clip de texto, `y` no es una posición. Se suma al sitio que ya da el estilo, y 0,5 es no mover. Con `editorial_serif` el centro cae hacia el 71 % de la altura, así que el centro final sale como `y + 0,21`. Para colocar un rótulo en el centro T, pon `y = T - 0,21` con ese estilo y comprueba con `lua_mirar`. Con otro estilo el desfase es otro.
- En una forma (`forma`), `y` sí es absoluta, de 0 a 1. Para tachar una palabra, pon la línea a la altura final de esa palabra.
- Con varias líneas, la separación por defecto es de −30 %, las líneas se montan. Pon `separacion: 0.12` o más en el `rotulo` si no quieres que se pisen.
- Funcionan y se ven: `trazo` sobre una `linea`, `ultima` con otra fuente y color, `contorno` más `extrusion`, `inclinar`, `contar`, `letras`, `borroso`, `subir`, `deslizar`.

## Ejemplos

Una palabra héroe con golpe (recurso T1). Mira antes cómo se llama la pista de texto con `lua_ver`.

```js
const f = api.segundosAFotogramas;
return api.hacer('Palabra héroe', (s) => {
  s.clips.push({
    id: 'h' + Date.now(), pista: 'T1', en: f(0.2), dur: f(1.4),
    texto: 'AHORA', estilo: 'trailer_golpe',
    rotulo: { fuente: 'montaxe/Archivo-Negra.ttf', anchoMax: 0.85, color: '#F4F1EA' },
    animTexto: { entra: { tipo: 'golpe', dur: 12, curva: 'ease_out_expo' }, sale: { tipo: 'aparecer', dur: 6, curva: 'ease_in_cubic' } },
    transform: { y: [[0, 0.46]] },
  });
});
```

Una cifra que cuenta con subrayado que se dibuja (recurso T4).

```js
const f = api.segundosAFotogramas;
return api.hacer('Cifra que cuenta', (s) => {
  s.clips.push({
    id: 'c' + Date.now(), pista: 'T1', en: f(4.2), dur: f(1.8),
    texto: '312', estilo: 'trailer_dato',
    rotulo: { fuente: 'montaxe/Space-Mono-Negrita.ttf', tam: 220, color: '#F5B700' },
    animTexto: { entra: { tipo: 'contar', dur: 30, curva: 'salida_rapida' } },
    transform: { x: [[0, 0.3]], y: [[0, 0.45]] },
  });
});
```

Un golpe en un corte (recurso X1), el mismo de la skill `lua`.

```js
const f = api.segundosAFotogramas;
return api.hacer('Golpe en el corte', (s) => { s.clips.push({ id: 'g' + Date.now(), pista: 'V2', en: f(4.07), dur: f(0.45), ajuste: true, efectos: [{ tipo: 'golpe', intensidad: 1, p: { corte: [[0, 0.13]] } }] }); });
```

## Dónde mirar si algo no cuadra

`lua_ayuda` con el tema que toque. No inventes nombres de campos ni de efectos. Si dudas, pregunta a `lua_ayuda` y no a tu memoria.

Más cosas medidas.
- Una forma de relleno (`rect` con `relleno`) tapa el rótulo de su misma pista en cualquier orden. Crea una pista antes con `s.pistas.splice(1, 0, { id: 'F1', tipo: 'texto', nombre: 'Formas' })` y pon la forma ahí. El `alto` de un `rect` va en proporción al ancho, así que para llenar un 9:16 hace falta `ancho: 1.2, alto: 2.2`.
- `fondo` es un degradado con nubes, no un color pleno. Su color se llama `relleno` y `relleno2`.
- Los efectos llevan los parámetros en `p`, por ejemplo `{ tipo: 'lupa', intensidad: 1, p: { x: 0.62, y: 0.5, tamano: 0.2, aumento: 2.2 } }`. Sin `p` y sin `intensidad`, `zona`, `foco` y `dispositivo` no se ven.
- La capa de ajuste del golpe es `{ id, pista: 'T1', en, dur, ajuste: true, efectos: [{ tipo: 'golpe', intensidad: 1, p: { corte: 0.12, zoom: 0.4 } }] }`.
- Sin `estilo` propio, el centro de un rótulo cae en `y − 0,10`.
- No funciona como se esperaba. `resaltador` con `palabra` pinta todo el rótulo. El marco de `dispositivo` no se vio. No lo uses para algo que dependa de eso sin mirar el fotograma.

