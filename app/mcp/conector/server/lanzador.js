// Lua · conector de escritorio. Claude Desktop arranca este archivo con su propio Node. Busca Lua en este
// ordenador y lanza su servidor MCP (app\mcp\lua_mcp.py) con el Python que trae Lua, pasándole la entrada y la
// salida tal cual. Así el conector no necesita nada instalado aparte y siempre usa el servidor de la versión de Lua
// que hay en el equipo.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const casa = process.env.USERPROFILE || '';
const local = process.env.LOCALAPPDATA || path.join(casa, 'AppData', 'Local');
// el Python de Lua: app\entorno en la copia de trabajo y app\python en lo instalado (solo miraba el primero)
const pythonDe = (d) => [path.join(d, 'app', 'entorno', 'Scripts', 'python.exe'), path.join(d, 'app', 'python', 'python.exe')].find((p) => fs.existsSync(p));
// dónde puede estar: la carpeta elegida en el conector, la instalación normal y la copia de trabajo
const sitios = [process.env.LUA_HOME, path.join(local, 'Programs', 'Lua'), path.join(casa, 'Montaxe')].filter(Boolean);
const raiz = sitios.find((d) => fs.existsSync(path.join(d, 'app', 'mcp', 'lua_mcp.py')) && pythonDe(d));

if (!raiz) {
  process.stderr.write(`Lua: no encuentro Lua en este ordenador. Busqué en ${sitios.join(', ')}. Instala Lua o elige su carpeta en los ajustes del conector.\n`);
  process.exit(1);
}
const py = pythonDe(raiz);
// los datos, donde dijo el instalador. Nunca dentro del programa: el desinstalador no borra una carpeta que tenga cache
let datos = raiz;
try { datos = JSON.parse(fs.readFileSync(path.join(raiz, 'app', 'instalacion.json'), 'utf8').replace(/^\uFEFF/, '')).datos || raiz; } catch { /* la copia de trabajo no lo lleva */ }
// un diario corto en la caché de Lua, para saber qué pasó sin buscar los registros de Claude Desktop
const diario = path.join(datos, 'cache', 'conector.log');
const anotar = (t) => { try { fs.mkdirSync(path.dirname(diario), { recursive: true }); fs.appendFileSync(diario, `${new Date().toISOString()} ${t}\n`); } catch { /* sin diario */ } };
anotar(`arranca node ${process.version} pid ${process.pid} stdin ${process.stdin.isTTY ? 'tty' : typeof process.stdin.fd}`);
// La entrada y la salida van por tuberías y no heredadas. El Node de Claude Desktop no tiene descriptores de
// verdad, y con «inherit» el Python leía la entrada vacía y se cerraba justo después de initialize
const hijo = spawn(py, ['-X', 'utf8', '-u', path.join(raiz, 'app', 'mcp', 'lua_mcp.py')], {
  cwd: raiz, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' },
});
process.stdin.pipe(hijo.stdin);
hijo.stdout.pipe(process.stdout);
hijo.stderr.on('data', (d) => { process.stderr.write(d); anotar(`stderr ${String(d).trim().slice(0, 400)}`); });
process.stdin.on('end', () => { anotar('fin de la entrada'); try { hijo.stdin.end(); } catch { /* ya salió */ } });
hijo.stdin.on('error', () => { /* el servidor se cerró: lo dice su salida */ });
process.stderr.write(`Lua: servidor arrancado desde ${raiz}\n`);
hijo.on('exit', (c, sig) => { anotar(`el servidor salió con ${c} ${sig ?? ''}`); process.exit(c ?? 0); });
hijo.on('error', (e) => { process.stderr.write(`Lua: no pude arrancar el servidor (${e.message})\n`); process.exit(1); });
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { try { hijo.kill(); } catch { /* ya salió */ } });
