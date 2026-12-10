---
name: lua
description: Editar vídeo con Lua, un editor de Windows con línea de tiempo, por su servidor MCP. Úsala para montar, copiar el estilo de otro vídeo, poner subtítulos, revisar y exportar.
---

# Lua

Lua es un editor de vídeo de escritorio con línea de tiempo. El usuario lo maneja a mano y tú a la vez, por el servidor MCP `lua`. Todo lo que cambias sale en su pantalla y entra en su historial marcado como de la IA. Cada uno deshace lo suyo. Tu `api.deshacer()` no toca lo del usuario y su Ctrl+Z no toca lo tuyo. Para probar sin tocar nada, `ensayo: true` (trabaja sobre una copia). Los clips que el usuario fijó a mano no se tocan salvo que te lo pida. No edites el vídeo con ffmpeg por tu cuenta, porque Lua ya tiene el motor, los efectos y la revisión.

## Cómo se trabaja

1. `lua_proyecto` con `lista`, y `abrir` o `nuevo`. Para material nuevo, `importar` con las rutas completas. Devuelve el `rid` de cada medio.
2. `lua_ver` para saber qué hay. Es una tabla corta con los tiempos en segundos.
3. Para la voz y el texto, `lua_texto` (transcribir, quitar muletillas, acortar pausas, subtítulos). Para el sonido, `lua_audio`. Para la música, los sonidos y las imágenes guardadas, `lua_biblioteca`. Para fotos con movimiento, `lua_imagen`.
4. Para lo demás, `lua_hacer` con código. Dentro tienes `api`. `api.hacer('qué hice', (s, P) => { … })` cambia el proyecto en un paso de deshacer. Los tiempos de los clips van en fotogramas (`api.segundosAFotogramas`). Si no sabes un nombre, `lua_ayuda` con el tema y no lo inventes.
5. Antes de dar nada por bueno, `lua_revisar` y `lua_mirar`. Mira los fotogramas del golpe y uno asentado por rótulo.
6. `lua_exportar`. Devuelve la ruta y la sonoridad. El objetivo es −14 LUFS y menos de −1 dBTP.

## Copiar el estilo de otro vídeo

1. `lua_referencia` con la ruta, y `desde` y `hasta` si solo interesa un tramo. Da cortes, congelados, sonoridad y una hoja de contacto.
2. Monta un tramo con `lua_hacer`, compáralo con la hoja de la referencia usando `lua_mirar` y repite la misma función con las demás tomas.
3. No copies los defectos del original. Si satura (más de −9 LUFS o picos sobre 0 dBTP), si lleva marca de agua o si está escalado, hazlo mejor.

## Errores

Cada error trae `codigo`, `mensaje` y `arreglo`. Haz lo que dice el arreglo. Si dice «¿Querías decir…?», usa ese nombre. Los más comunes son `SIN_PROYECTO` (abre o crea uno con `lua_proyecto`), `FIJADO` (eso lo cambió el usuario a mano) y `ESTILO_DESCONOCIDO` (elige uno de los que propone).

## Reglas

- No uses la cara de nadie en algo que no sea el vídeo que te piden.
- No dobles a nadie con una voz clonada.
- Los derechos de la música y las imágenes los lleva el usuario.
- No borres sus archivos.

Más detalle en `referencias/api.md`.
