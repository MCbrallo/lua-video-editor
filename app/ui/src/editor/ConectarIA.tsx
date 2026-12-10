// Lua · Conecta cualquier IA. Lua no lleva una IA dentro ni gasta la clave de nadie. Cualquier app de IA que hable MCP puede
// entrar por el conector y editar en este mismo editor, a la vista y con deshacer. Esta pantalla lo explica y da el texto
// ya hecho para cada app, con las rutas de este Lua (servidor/srv_conector.py). Sale en Inicio y en la pestaña IA.
import { useEffect, useState } from 'react';
import { api, puente } from '../api';
import Desplegable from '../ui/Desplegable';
import { textoError } from '../ui/explicar';
import { hay } from '../funciones';
import { Ic } from './iconos';
import { usePresencia } from './presenciaIA';
import { ponerPermiso, usePermiso } from './puertaIA';

interface Conector { listo: boolean; orden: string; argumentos: string[]; extension: string | null }
interface App { id: string; nombre: string; pasos: string[]; codigo?: (c: Conector) => string; extension?: boolean }

const json = (clave: string) => (c: Conector) => JSON.stringify({ [clave]: { lua: { command: c.orden, args: c.argumentos } } }, null, 2);
const entre = (t: string) => `"${t}"`;
const linea = (c: Conector) => [c.orden, ...c.argumentos].map((x) => (/[\s\\]/.test(x) ? entre(x) : x)).join(' ');
// en TOML las comillas simples no tocan las barras de Windows
const toml = (c: Conector) => `[mcp_servers.lua]\ncommand = '${c.orden}'\nargs = [${c.argumentos.map((x) => `'${x}'`).join(', ')}]`;

export const APPS: App[] = [
  { id: 'claude', nombre: 'Claude (app de escritorio)', extension: true,
    pasos: ['En Claude, abre Ajustes, Extensiones, Avanzado e Instalar extensión.', 'Elige el archivo Lua.mcpb. El botón de abajo te lo enseña en su carpeta.', 'Abre un chat nuevo y pídele un vídeo.'] },
  { id: 'chatgpt', nombre: 'ChatGPT (app de escritorio) y Codex', codigo: toml,
    pasos: ['Abre el archivo config.toml de la carpeta .codex de tu usuario. Si no existe, créalo.', 'Copia el texto de abajo, pégalo al final y guarda.', 'Reinicia la app. También puedes añadirlo en Ajustes, MCP servers, como STDIO.'] },
  { id: 'claudecode', nombre: 'Claude Code', codigo: (c) => `claude mcp add --scope user lua -- ${linea(c)}`, pasos: ['Copia la orden de abajo y pégala en un terminal.', 'Abre Claude Code y pídele un vídeo.'] },
  { id: 'cursor', nombre: 'Cursor', codigo: json('mcpServers'), pasos: ['Abre el archivo mcp.json de la carpeta .cursor de tu usuario.', 'Copia el texto de abajo, pégalo y guarda. Si ya hay otros servidores, añade solo la parte de lua.'] },
  { id: 'vscode', nombre: 'VS Code', codigo: json('servers'), pasos: ['Crea el archivo mcp.json en la carpeta .vscode de tu proyecto.', 'Copia el texto de abajo, pégalo, guarda y usa el chat en modo agente.'] },
  { id: 'gemini', nombre: 'Gemini CLI', codigo: json('mcpServers'), pasos: ['Abre el archivo settings.json de la carpeta .gemini de tu usuario.', 'Copia el texto de abajo, pégalo y guarda. Si ya hay otros servidores, añade solo la parte de lua.'] },
  { id: 'lmstudio', nombre: 'LM Studio (IA en tu PC)', codigo: json('mcpServers'), pasos: ['Abre la pestaña Program, Install y Edit mcp.json.', 'Copia el texto de abajo, pégalo y guarda. Elige un modelo que sepa usar herramientas.'] },
  { id: 'otra', nombre: 'Otra IA', codigo: json('mcpServers'), pasos: ['Busca en tu app dónde se añade un servidor MCP local (STDIO).', 'Copia el texto de abajo. Lleva la orden y los argumentos, y casi todas lo aceptan tal cual.'] },
];
const ejemplo = () => (hay('transcribir') ? 'Abre Lua, crea un vídeo vertical con los clips de mi carpeta Vídeos, quita las pausas y ponle subtítulos.'
  : 'Abre Lua, crea un vídeo vertical con los clips de mi carpeta Vídeos, quédate con lo mejor de cada uno y ponle un título.');

export function ConectarIA({ estrecho }: { estrecho?: boolean }) {
  const [c, setC] = useState<Conector | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [id, setId] = useState(() => { try { return localStorage.getItem('lua.conectar') || 'claude'; } catch { return 'claude'; } });
  const [copiado, setCopiado] = useState<string | null>(null);
  const ia = usePresencia(), permiso = usePermiso(), si = !!permiso?.si;
  const cambiar = (x: boolean) => void ponerPermiso(x).then(() => setError(null)).catch((e) => setError(textoError(e, 'cambiar el permiso')));
  useEffect(() => { api<Conector>('/api/conector').then(setC).catch((e) => setError(textoError(e, 'preparar el conector'))); }, []);
  useEffect(() => { if (!copiado) return; const t = setTimeout(() => setCopiado(null), 2000); return () => clearTimeout(t); }, [copiado]);
  const a = APPS.find((x) => x.id === id) ?? APPS[0];
  const elegir = (v: string) => { setId(v); try { localStorage.setItem('lua.conectar', v); } catch { /* sin guardar */ } };
  const copiar = (que: string, t: string) => void navigator.clipboard.writeText(t).then(() => setCopiado(que)).catch(() => setError('No se ha podido copiar. Selecciona el texto y pulsa Ctrl+C'));
  const codigo = c && a.codigo ? a.codigo(c) : null;
  return (
    <div className={`conecta${estrecho ? ' estrecho' : ''}`} data-prueba="conectar">
      <p>Conecta la IA que ya usas y edita directamente dentro de Lua, en tu línea de tiempo. Le hablas en su app, lo ves mientras pasa, lo cambias a mano y lo deshaces.</p>
      <label className="conecta-permiso"><input type="checkbox" className="interruptor" data-prueba="conectar-permiso" checked={si} disabled={!permiso || !!permiso.motivo} onChange={(e) => cambiar(e.target.checked)} />
        <span><b>Dejar que una IA trabaje en Lua</b><span className="etq">{permiso?.motivo ?? (si ? 'Puede ver y cambiar tus proyectos. Apágalo cuando quieras y se queda fuera al momento.' : 'Apagado, ninguna IA puede entrar.')}</span></span></label>
      {si && <div className={`conecta-estado${ia.conectada ? ' si' : ''}`} role="status" data-prueba="conectar-estado"><i />{ia.trabajando ? `${ia.quien || 'Una IA'} está trabajando en Lua` : ia.conectada ? `${ia.quien || 'Una IA'} ha usado Lua hace poco` : 'Todavía no ha entrado ninguna IA'}</div>}
      <div className="conecta-fila"><span className="etq">Tu IA</span>
        <Desplegable className="campo" aria-label="Qué IA usas" data-prueba="conectar-app" value={a.id} onChange={(e) => elegir(e.target.value)}>
          {APPS.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
        </Desplegable></div>
      <ol>{a.pasos.map((p) => <li key={p}>{p}</li>)}</ol>
      {codigo && !estrecho && <pre className="conecta-codigo" data-prueba="conectar-codigo">{codigo}</pre>}
      <div className="conecta-botones">
        {codigo && <button className="btn contorno" data-prueba="conectar-copiar" onClick={() => copiar('codigo', codigo)}>{Ic.copiar(14)} {copiado === 'codigo' ? 'Copiado' : 'Copiar el texto'}</button>}
        {a.extension && c?.extension && <button className="btn contorno" data-prueba="conectar-archivo" disabled={!puente()} onClick={() => void puente()?.mostrar_en_carpeta(c.extension!)}>{Ic.carpeta(14)} Enseñar Lua.mcpb</button>}
        <button className="btn contorno" data-prueba="conectar-ejemplo" onClick={() => copiar('ejemplo', ejemplo())}>{Ic.copiar(14)} {copiado === 'ejemplo' ? 'Copiado' : 'Copiar un ejemplo'}</button>
      </div>
      <p className="conecta-ejemplo">Vale cualquier app compatible con MCP. Lo que le cuentes y lo que ella vea de tu vídeo se rige por las condiciones de esa IA. Lua no te cobra por usarla.</p>
      {(error || (c && !c.listo)) && <p role="alert">{error ?? 'Falta el conector en esta instalación. Reinstala Lua.'}</p>}
    </div>
  );
}
