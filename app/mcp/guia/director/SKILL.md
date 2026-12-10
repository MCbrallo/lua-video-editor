---
name: director
description: Dirige vídeos en Lua con un suelo de calidad garantizado por una puerta que mide el propio programa. Tres modos. Directo para vídeo hablado (quitar pausas y muletillas, subtítulos). Animado para reels y anuncios con rótulos con vida. Ultra para lanzamientos espectaculares con mundos 3D y un tablero que el usuario aprueba. Úsala cuando pidan un reel, un anuncio, un tráiler, un vídeo de lanzamiento o limpiar un vídeo hablado.
---

# Director de Lua

## La regla

Cada modo tiene un suelo de calidad. El suelo no depende de tu criterio. Lo mide `lua_revisar` con `modo` y `lua_exportar` se niega a exportar si no se pasa. Tu trabajo es elegir el modo, seguir su flujo y no saltarte la puerta.

## 1. Elige el modo

| Modo | Cuándo | Qué recibe el usuario | Trabajo |
|---|---|---|---|
| `directo` | Hay alguien hablando y piden limpiarlo o subtitularlo | El mismo vídeo sin aire muerto ni muletillas, con subtítulos que siguen la voz | Minutos |
| `animado` | Piden un reel o un anuncio y hay material, o basta con rótulos con vida | Montaje con rótulos animados, dos papeles tipográficos, ritmo y sonido | Un rato |
| `ultra` | Piden un lanzamiento, un tráiler, algo espectacular o épico, o no hay material | Un tablero con la idea y los planos para aprobar y después un vídeo con mundos 3D | Largo |

Si no lo dicen, elige tú y dilo en una línea. «Voy en modo animado. Si quieres algo más espectacular, dímelo y paso a ultra». Ante la duda entre dos, el más alto.

## 2. Sigue el flujo del modo

Los pasos exactos, con sus llamadas, están en `referencias/modos.md`. Léelo antes de empezar. En resumen.

**Directo**
```
- [ ] lua_texto transcribir
- [ ] lua_texto acortar_pausas
- [ ] lua_texto quitar_muletillas
- [ ] lua_texto subtitulos (estilo dinamico_grande o caja_resalte)
- [ ] lua_audio mejorar_voz
- [ ] puerta y entrega (puntos 3 a 5)
```
El usuario puede pedir solo una parte. «Solo pausas» es `pausas` sin lo demás y la puerta se pide con `muletillas: false, subtitulos: false`.

**Animado**
```
- [ ] guion de escenas (referencias/guion.md)
- [ ] sistema visual y tipográfico (referencias/estilos.md)
- [ ] recursos sorteados, no elegidos (referencias/recursos.md)
- [ ] montaje con lua_hacer (referencias/lua.md)
- [ ] sonido en cada golpe
- [ ] puerta y entrega
```

**Ultra**
```
- [ ] tres ideas de tres plantillas distintas, una frase cada una
- [ ] tablero con la estructura y un fotograma clave por plano (referencias/tablero.md)
- [ ] el usuario aprueba o cambia. Sin su sí no se anima nada
- [ ] planos 3D con el kit (referencias/tresd.md). Sus archivos se llaman d3_
- [ ] montaje en Lua con rótulos y sonido editables
- [ ] puerta y entrega
```

## 3. La puerta

1. `lua_revisar` con `modo`. Devuelve `puerta { pasa, faltan }`.
2. Si no pasa, arregla lo que dice cada `arreglo` y vuelve al paso 1.
3. **Solo cuando pasa**, sigue.

No cambies de modo para que pase. No uses `forzar` salvo que el usuario lo pida sabiendo lo que falta. Los códigos y lo que significan están en `referencias/calidad.md`.

## 4. Mirar

La puerta mide. No ve. Antes de exportar pide `lua_mirar` con un fotograma por plano y uno en cada cambio, y contesta las seis preguntas de `referencias/calidad.md`. Una respuesta mala se arregla y se vuelve a mirar. El 5/12 la puerta dio por bueno un plano con cuatro destellos tapando la interfaz. Solo se vio al mirar.

## 5. Entrega

`lua_exportar` con el mismo `modo`. Dile al usuario qué modo se usó, qué pasó la puerta, qué miraste y qué no pudiste comprobar (no oyes el sonido, no ves el movimiento entero). Todo queda en el proyecto de Lua para que mueva lo que quiera.

## Lo que no se hace

- Un rótulo plano, centrado y con la fuente de siempre.
- Exportar sin pasar la puerta o con `forzar` por tu cuenta.
- Animar en ultra sin el sí del usuario al tablero.
- Inventar herramientas. Si algo no se puede, se dice.
- Caras de personas reales sin permiso, voz clonada, marcas ajenas.

## Anexos

- `referencias/modos.md`. Los tres flujos paso a paso.
- `referencias/calidad.md`. La puerta, sus códigos y las seis preguntas.
- `referencias/tablero.md`. Cómo se presenta la idea y la estructura.
- `referencias/tresd.md`. El kit de mundos 3D.
- `referencias/recursos.md`, `estilos.md`, `guion.md`, `reglas.md`, `rutas.md`, `lua.md`. Banco de recursos, estilos, estructura, reglas, vías y vocabulario de Lua.
