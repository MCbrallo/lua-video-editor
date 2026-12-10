# Rutas de ejecución

Todo vídeo acaba montado en Lua para que el usuario pueda mover la música, quitar una parte o cambiar un texto. Lo que cambia entre rutas es cómo se hace cada material. Las licencias vienen de `docs\DIRECTOR_INVESTIGACION.md`. Los tiempos que no medí en este equipo se marcan como tales.

## Regla de oro

Si Lua lo puede hacer dentro, se hace dentro. Un rótulo de Lua se puede retocar. Un vídeo renderizado fuera solo se puede cortar y mover.

## Las rutas

### A. Montaje con el material del usuario

Hay grabaciones o fotos suyas. Lo normal. Se importan, se cortan, se les pone el recurso del tablero y el color del estilo. Tiempo, minutos. Tiene que cuidar las caras, que no salen en ninguna prueba ni muestra.

### B. Gráficos y rótulos animados dentro de Lua

La ruta por defecto. Lua trae 13 animaciones de texto, 9 formas, 34 efectos y 19 transiciones. Con eso salen casi todos los recursos de `recursos.md`. Es lo que se usa cuando no hay material o cuando el material es poco. Tiempo, minutos. No usa nada externo.

### C. Foto 3D con paralaje de Lua

Hay una foto buena con un sujeto claro. `lua_imagen foto3d`. La primera vez mide la foto. Evita fotos planas o con mucho texto. Tiempo, segundos a minutos.

### D. Render externo con código

Solo para lo que Lua no puede dibujar (una escena 3D, un fondo generativo, una animación de datos compleja) y solo si el usuario ya tiene la herramienta instalada. Nunca se instala nada pesado sin preguntar.

| Herramienta | Licencia | Cómo entra en Lua | Nota |
|---|---|---|---|
| HyperFrames | Apache 2.0 | La instala el usuario. Se renderiza a MP4 y entra con `lua_proyecto importar` | Trae GSAP y un Chromium. No la reparte Lua |
| Remotion | Licencia propia. Gratis para una persona o hasta 3 empleados | Igual | Cada uno mira su licencia. Lua no la lleva dentro |
| Blender con `mcp-for-blender` | GPL | Igual. Solo como herramienta externa del agente | No se reparte |
| ComfyUI | GPL 3.0 | Igual, por su API local | No se reparte |

Esta ruta pierde la edición, así que se reserva para planos sueltos y no para el vídeo entero. Tiempos de render en este portátil, sin medir. Las cifras que vi (un vídeo de 13 s en 44 s, 300 fotogramas a 1080p en 9,8 s) son de otros equipos.

### E. Clips de IA

Solo para un plano concreto que no se puede grabar ni dibujar. En un portátil con una RTX 3060 de 6 GB, no encontré ninguna medida fiable. Lo más cercano es de tarjetas de 12 GB. No es la ruta principal. Antes de usarla se pregunta y se muestra el coste de tiempo, y si es un servicio de pago, el coste en dinero y se espera el sí.

## Cuándo no usar cada una

| Ruta | Evita cuando |
|---|---|
| A | El material tiene mala calidad y el vídeo depende de verse bien |
| B | Hace falta profundidad real o un objeto en 3D |
| C | La foto es plana, con muchas caras o con texto |
| D | Se puede hacer dentro de Lua, o el usuario no tiene la herramienta |
| E | Es la forma de evitar pensar el vídeo. Si un plano con tipografía lo resuelve, no se usa |

## Qué se pregunta antes de usar D o E

1. ¿Se puede hacer dentro de Lua con otro recurso? Si sí, se hace dentro.
2. ¿El usuario ya tiene la herramienta? Si no, se dice y se ofrece la alternativa.
3. ¿Cuánto tarda y cuánto cuesta? Se dice antes.
4. ¿Qué se pierde? Se dice que el plano ya no se podrá editar dentro de Lua.
