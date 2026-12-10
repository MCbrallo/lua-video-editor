# Banco de recursos

Este banco es la defensa contra lo genérico. Un modelo que elige libremente repite siempre la misma entrada. Un modelo al que se le sortea un recurso y se le obliga a usarlo no puede. La idea viene de `cinetic`, que saca al azar de 273 técnicas. Este banco es más pequeño y se construye solo con lo que Lua ya hace, así que todo se puede montar y retocar dentro del editor.

Cada recurso dice qué se ve, cómo se monta en Lua y qué evita. Los ids de efectos, animaciones y transiciones son los reales del código de Lua (se pueden ver con `lua_ayuda`). Los valores numéricos son puntos de partida míos, no medidas, y se ajustan mirando la hoja de contacto.

## Cómo se sortea

1. Cuenta las escenas del tablero.
2. Para cada escena, elige un tipo (T texto, C cámara, X corte, G gráfico) según lo que pida el guion.
3. Baraja el banco de ese tipo con una semilla que no dependa de tu gusto. Usa este código dentro de `lua_hacer` y coge los primeros que sean compatibles con el estilo.

```js
const baraja = (lista, semilla) => {
  let a = semilla >>> 0;
  const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return lista.map((x) => [rnd(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
};
// semilla: la suma de los caracteres del encargo del usuario
```

4. Reglas del sorteo.
- Dos escenas seguidas no usan el mismo recurso ni el mismo tipo de entrada.
- En un vídeo hay como mucho dos recursos de cada tipo repetidos.
- Cada vídeo usa al menos tres recursos de texto distintos si lleva más de tres rótulos.
- Si un recurso sorteado no encaja con el estilo, se descarta y se saca el siguiente. No se cambia por uno favorito.
- Si el recurso sorteado no tiene sentido en esa escena (una cifra que cuenta no abre un vídeo sin cifras), se descarta y se saca el siguiente de la baraja, y se apunta el descarte en la ficha. No se salta nunca al recurso favorito.
- El orden de la baraja es el orden de las escenas de texto. Las escenas sin texto (solo imagen o solo corte) toman recursos de los tipos C, X y G con otra baraja.
- El recurso estrella de cada idea se sortea entre los que el estilo permite, y se apunta en la ficha.

## T. Texto

| Id | Qué se ve | Cómo se monta en Lua | Qué evita |
|---|---|---|---|
| T1 Palabra héroe | Una palabra enorme que ocupa el 70 al 90 % del ancho y se clava con un golpe | `animTexto.entra` tipo `golpe` de 10 a 14 fotogramas, curva `ease_out_expo`. Rótulo con `anchoMax` 0,85, mayúsculas, fuente `Archivo-Negra` o `League-Gothic`. Un `golpe` de efecto en una capa de ajuste en su fotograma de entrada | El rótulo centrado y pequeño |
| T2 Línea desde la ranura | Cada línea sube desde debajo de sí misma, como por una rendija | `animTexto.entra` tipo `subir` o `letras`, 14 a 20 fotogramas, escalonado entre líneas | El fundido |
| T3 Contraste de escala | Una palabra gigante y al lado una frase pequeña en otra fuente | Dos rótulos. El grande a 11 % del alto o más, el pequeño a 3,6 al 5 %. Fuentes de familias distintas. Entradas distintas | Tres rótulos del mismo tamaño |
| T4 Cifra que cuenta | Un número que sube desde cero hasta su valor | `animTexto.entra` tipo `contar`, de 24 a 40 fotogramas, curva `salida_rapida`. Subrayado con tipo `trazo` en el mismo rótulo o una forma `linea` debajo | Escribir la cifra ya hecha |
| T5 Resaltador | Una banda de color pasa por detrás de la palabra clave | `animTexto.entra` tipo `resaltador` con `palabra` y `color`. Fondo oscuro, texto claro | Subrayar con una línea recta sin vida |
| T6 Voltear en 3D | El bloque cae desde tumbado en perspectiva | `animTexto.entra` tipo `voltear`, 16 a 22 fotogramas. Para una sola frase y una vez por vídeo | Que todo entre plano |
| T7 Entrada de lado con estela | Las líneas entran de lado por detrás de una ranura con rastro | `animTexto.entra` tipo `lateral`. La dirección debe seguir a la salida del plano anterior | La entrada sin relación con lo anterior |
| T8 Máquina | Letras una a una, con un cursor de forma | `animTexto.entra` tipo `maquina`, curva `lineal`, de 30 a 60 caracteres por segundo. Una forma `rect` fina como cursor | Usarlo con frases largas |
| T9 Palabra a palabra al ritmo de la voz | Cada palabra aparece con la voz | `animTexto.entra` tipo `palabras`, o un rótulo por palabra puesto con `lua_texto leer` con `palabras: true` | Subtítulos iguales de principio a fin |
| T10 Texto inclinado con contorno | Una palabra inclinada, con contorno grueso y extrusión | `rotulo` con `inclinar` de −6 a −10, `contorno`, `extrusion { px, angulo, color }`, `espaciado` ajustado | Un texto sin carácter |
| T11 Tachado y cambio | Una palabra se sustituye por otra (por ejemplo «caro» por «tuyo») | Dos rótulos en la misma posición. El primero con forma `linea` encima que se dibuja (`trazo`) y sale con `animTexto.sale`. El segundo entra con `golpe` | La lista de ventajas |
| T12 Texto detrás del sujeto | La palabra queda por detrás de la persona o del objeto | `quitarFondo` en el clip, duplicado encima del rótulo. Solo con un sujeto claro y tomas ya grabadas | El texto tapando la cara |
| T13 Texto que sigue al corte | El rótulo cruza el corte y cambia de color o de tamaño al caer el siguiente plano | Un rótulo que dura sobre dos planos con `transform.escala` y `color` con claves justo en el corte | Que el rótulo muera con cada plano |
| T14 Última línea distinta | Un titular de dos o tres líneas con la última en otro tamaño, color o cursiva | `rotulo.ultima { … }` con otro `color`, `tam` o fuente | Todas las líneas iguales |
| T15 Marquesina | Una banda de texto que cruza la pantalla sin parar | Un rótulo largo con `transform.x` en claves de un lado al otro. Opacidad baja. Detrás del contenido | Fondo vacío |

## C. Cámara y plano

| Id | Qué se ve | Cómo se monta en Lua | Qué evita |
|---|---|---|---|
| C1 Empuje en el golpe | La imagen llega más cerca y se aleja a su sitio | Efecto `golpe` con `zoom` 0,3 a 0,5 en una capa de ajuste que empieza 0,12 s antes del corte | Cortes sin fuerza |
| C2 Zona | Se acerca a un dato dentro de una captura | Efecto `zona` con `x`, `y` y `aumento` en claves | Enseñar una pantalla entera ilegible |
| C3 Lupa | Un círculo amplía un detalle sin cortar | Efecto `lupa` | Cortar a otro plano para el detalle |
| C4 Marco de dispositivo | Una captura dentro de un móvil o de una ventana | Efecto `dispositivo` o `marco` | La captura pegada sin contexto |
| C5 Pantalla dividida | Dos planos a la vez, antes y después | Efecto `dividida` en dos clips, uno con cada mitad | Alternar dos planos con cortes |
| C6 Foto 3D | La cámara se mueve dentro de una foto | `lua_imagen foto3d` con `movimiento` `orbita`, `acercar` o `vertigo`, `cantidad` 0,3 a 0,6 | Foto fija con zoom plano |
| C7 Cámara en mano | Un temblor lento y natural en un plano fijo | Efecto `mano` de 0,3 a 0,6 | El plano muerto |
| C8 Foco | Una zona se queda y el resto se oscurece | Efecto `foco` con `fundido` | Dos planos para decir «mira aquí» |
| C9 Deriva | El plano se desliza o acerca despacio | `animacion.durante` `acercar`, `alejar` o `deriva` | El plano estático más de 2 s |
| C10 Latido | Un pequeño zoom al compás | Efecto `latido` en un tramo corto con música | Música sin imagen que la siga |

## X. Corte y transición

| Id | Qué se ve | Cómo se monta en Lua | Qué evita |
|---|---|---|---|
| X1 Corte duro con golpe | El corte cae en el compás con empuje | Capa de ajuste con efecto `golpe` y el corte en `corte`. Revisa que el golpe esté a menos de 60 ms del compás | El fundido cruzado |
| X2 Zoom de choque | Un zoom con desenfoque muy rápido entre dos planos | Transición `choque`, de 6 a 10 fotogramas | Transiciones de catálogo |
| X3 Barrido | Una cortinilla diagonal con borde suave | Transición `barrido`. La dirección sigue a la del movimiento de lo que sale | Cortinilla al azar |
| X4 Círculo | Un círculo se abre desde el centro | Transición `circulo`, para pasar a un detalle | Corte plano |
| X5 Tinta o láminas | Una cortinilla con textura | Transiciones `tinta` o `laminas`, una vez por vídeo como mucho | Repetirlas |
| X6 Luz | Se quema a blanco suave y vuelve | Transición `quemado`, solo en el clímax | Abusar |
| X7 Corte por coincidencia | La forma de lo que sale es la de lo que entra | Dos clips cuyo elemento principal ocupa el mismo sitio, corte duro sin transición | Mezclas largas |
| X8 Momento | Lo que sale empuja a lo que entra | Animación de salida de un clip (`sale` hacia la izquierda) y entrada del siguiente (`entra` desde la izquierda) | Salidas y entradas sin relación |

## G. Gráficos y formas

| Id | Qué se ve | Cómo se monta en Lua | Qué evita |
|---|---|---|---|
| G1 Flecha dibujada | Una flecha a mano que señala | Forma `flecha` o `rotulador` con `animTexto.entra` tipo `trazo` | Una flecha de icono |
| G2 Barra de progreso | Una barra que se llena con un dato | Forma `progreso` con claves | Un número suelto |
| G3 Mancha de color | Una mancha de acento detrás del texto | Forma `mancha` bajo el rótulo, con `animTexto.entra` tipo `borroso` o `aparecer` | El fondo plano |
| G4 Mapa | Un mapa que enseña dónde | Forma `mapa` | Poner la dirección en un rótulo |
| G5 Rejilla de planos | Tres o cuatro planos pequeños con paralaje | Varios clips con `transform` escalados y `animacion.durante` `flotar` con distinto signo | Tarjetas idénticas con la misma animación |
| G6 Banda de acento a pantalla completa | Un único momento de color pleno | Forma `fondo` o `rect` a pantalla completa 1,2 s con el color de acento | Acento repartido por todo el vídeo |

## Combinar recursos

Un recurso solo no hace un plano original. Una escena de calidad suma tres cosas. Un recurso de texto, uno de cámara o de corte, y un detalle de atmósfera (grano, viñeta, fuga de luz o un movimiento lento de fondo). Si la escena solo tiene el primero, falta profundidad.

Tres combinaciones que funcionan, como ejemplo y no como plantilla.
- T1 más C1 más X1. Palabra héroe con empuje y corte en compás, para el gancho.
- T4 más G2 más C9. Cifra que cuenta con barra que se llena sobre un plano que deriva, para la prueba.
- T14 más C8 más X8. Titular con última línea distinta sobre un foco, entrando por donde salió el plano anterior, para el cierre.

## Lo que no se sortea

Los cortes por el compás de la música, la zona segura en 9:16, el contraste mínimo y la sonoridad no se sortean. Son reglas de `reglas.md` y se cumplen siempre.
