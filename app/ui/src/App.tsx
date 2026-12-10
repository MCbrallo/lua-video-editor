// Lua · la aplicación. Inicio y editor, y los modos de prueba (?prueba=etapa0, codec o hdr).
// La lista de proyectos vive aquí, así al volver del editor se ve enseguida la de antes y se pone al día sola.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { EstiloRotulo } from './motor/tipos';
import { cargarFunciones } from './funciones';
import { leerPermiso } from './editor/puertaIA';
import { cargarEstilos, FUENTES_QUE_FALTAN } from './proyecto/estilos';
import { nuevoProyecto, type Proyecto } from './proyecto/modelo';
import { Inicio, type Aviso, type EnPapelera, type ResumenProyecto } from './Inicio';
import type { Fuente } from './editor/FuenteVisor';
// El editor y sus 1,5 MB de motor no hacen falta para ver la lista de proyectos. Se bajan aparte y se
// adelantan en cuanto la lista está a la vista, así que al abrir un proyecto ya están
const cargarEditor = () => import('./editor/Editor').then((m) => ({ default: m.Editor }));
const Editor = lazy(cargarEditor);
import { conPresencia } from './editor/presenciaIA';
import { Ic } from './editor/iconos';
import { textoError } from './ui/explicar';
import { Barrera } from './ui/Barrera';
import { sesion } from './srvSesion';

// fuente: abrir el proyecto con un medio en el visor de fuente y una frase marcada (buscar lo que se dice desde Inicio)
type Pantalla = { tipo: 'inicio' } | { tipo: 'editor'; P: Proyecto; colocar?: string[]; fuente?: Fuente } | { tipo: 'prueba' };

const nombreNuevo = () => {
  const d = new Date();
  return `Proyecto ${d.getDate()}-${d.getMonth() + 1} ${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}`;
};

/** Mientras llegan los estilos y la lista de proyectos. Sale a los 150 ms para no parpadear si es rápido */
import lunaNoche from './img/lua_luna_noche.webp';
import lunaDia from './img/lua_luna_dia.webp';

function Carga({ texto }: { texto: string }) {
  const [ver, setVer] = useState(false);
  useEffect(() => { const t = setTimeout(() => setVer(true), 150); return () => clearTimeout(t); }, []);
  return (
    <div className={`carga${ver ? ' ver' : ''}`} role="status" aria-label={texto}>
      {/* el arranque de Lua: la Luna grande con LUA encima y lo que se está abriendo */}
      <img className="carga-luna noche" src={lunaNoche} alt="" aria-hidden="true" />
      <img className="carga-luna dia" src={lunaDia} alt="" aria-hidden="true" />
      <span className="carga-nombre">LUA</span>
      <div className="carga-barra"><div /></div>
      <span className="etq">{texto}</span>
    </div>
  );
}

// La primera vez que la lista de proyectos está a la vista, el servidor apunta cuánto tardó el arranque entero
let arranqueMarcado = false;

export default function App() {
  const q = new URLSearchParams(location.search);
  const [pantalla, setPantalla] = useState<Pantalla>(q.get('prueba') ? { tipo: 'prueba' } : { tipo: 'inicio' });
  const [estilos, setEstilos] = useState<Map<string, EstiloRotulo> | null>(null);
  const [errorEstilos, setErrorEstilos] = useState(false);
  const [lista, setLista] = useState<ResumenProyecto[] | null>(null);
  const [papelera, setPapelera] = useState<EnPapelera[]>([]);
  const [soltando, setSoltando] = useState(false);
  const [registro, setRegistro] = useState<string[]>([]);
  const [aviso, setAviso] = useState<(Aviso & { n: number }) | null>(null);
  const ocupado = useRef(false);
  const visor = useRef<HTMLCanvasElement>(null);

  const avisar = useCallback((a: Aviso) => setAviso({ ...a, n: Date.now() }), []);
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso((x) => (x?.n === aviso.n ? null : x)), aviso.error ? 9000 : aviso.accion ? 7000 : 4000);
    return () => clearTimeout(t);
  }, [aviso]);

  const recargar = useCallback(async () => {
    try {
      // La lista no espera a la papelera, que mide el tamaño de lo borrado (de 0,4 a 0,8 s en el arranque). Se pintan por separado
      const pp = api<{ proyectos: EnPapelera[] }>('/api/papelera').then((p) => { setPapelera(p.proyectos); return null; }, (e) => e);   // sin rechazo suelto
      const l = await api<ResumenProyecto[]>('/api/proyectos');
      setLista(l);
      const ep = await pp; if (ep) throw ep;
      if (!arranqueMarcado) {
        arranqueMarcado = true; void api('/api/arranque/listo', {}).catch(() => {});
        // con la lista ya a la vista y el hilo libre, se adelanta el editor para que abrir un proyecto no espere a bajarlo
        const w = window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void };
        const adelantar = () => void cargarEditor().catch(() => {});
        if (w.requestIdleCallback) w.requestIdleCallback(adelantar, { timeout: 3000 }); else setTimeout(adelantar, 1500);
      }
    } catch (e: any) { setLista((x) => x ?? []); avisar({ texto: textoError(e, 'leer los proyectos'), error: true }); }
  }, [avisar]);

  useEffect(() => {
    void leerPermiso().catch(() => {});
    void Promise.all([cargarEstilos(), cargarFunciones()]).then(([E]) => { setEstilos(E); if (FUENTES_QUE_FALTAN.length) avisar({ texto: `Faltan letras de Lua (${FUENTES_QUE_FALTAN.map((f) => f.split('/').pop()).join(', ')}). Esos rótulos salen con otra. Reinstala Lua para recuperarlas`, error: true }); }).catch((e) => { setErrorEstilos(true); avisar({ texto: textoError(e, 'leer los estilos de los rótulos'), error: true }); });
    const escribe = (t: string) => setRegistro((r) => [...r.slice(-14), t]);
    const p = q.get('prueba');
    // las pruebas se bajan solo si se piden (?prueba=...), no van en el arranque normal
    if (p === 'codec') void Promise.all([cargarEstilos(), import('./prueba')]).then(([, m]) => m.pruebaCodec(q.getAll('ruta'), escribe));
    if (p === 'hdr') void import('./prueba_hdr').then((m) => m.pruebaHdr(q.getAll('ruta'), escribe));
    if (p === 'rotulos') void import('./prueba_rotulos').then((m) => m.pruebaRotulos(q.get('texto') ?? '200 EUROS', escribe));
    if (p === 'rendimiento') void import('./prueba').then((m) => m.pruebaRendimiento(q.getAll('ruta'), escribe));
    if (p === 'etapa0') void Promise.all([cargarEstilos(), import('./prueba')]).then(([, m]) => m.pruebaEtapa0(q.getAll('ruta'), visor.current!, escribe));
    if (!p) void recargar();
    const pid = q.get('proyecto');
    if (pid) void abrir(pid);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function crear(colocar?: string[]) {
    if (ocupado.current) return;
    ocupado.current = true;
    // sin repetir el nombre de otro proyecto (dos proyectos nuevos en el mismo minuto)
    const usados = new Set((lista ?? []).map((p) => p.nombre.toLowerCase()));
    let nombre = nombreNuevo(), k = 2;
    while (usados.has(nombre.toLowerCase())) nombre = `${nombreNuevo()} (${k++})`;
    const P = nuevoProyecto(nombre);
    try {
      await api('/api/proyecto', { proyecto: P, sesion: sesion() });
      setPantalla({ tipo: 'editor', P, colocar });
    } catch (e: any) { avisar({ texto: textoError(e, 'crear el proyecto'), error: true }); }
    finally { ocupado.current = false; }
  }
  async function abrir(id: string, fuente?: Fuente) {
    if (ocupado.current) return;
    ocupado.current = true;
    try {
      // con la sesión, abrir es quedarse con el proyecto: otra ventana que ya lo tenga lo impide (srv_cerrojo.py)
      const r = await api<{ proyecto: Proyecto }>(`/api/proyecto/${id}?sesion=${sesion()}`);
      setPantalla({ tipo: 'editor', P: r.proyecto, fuente });
    } catch (e: any) {
      const m = String(e?.message ?? '');
      avisar({ texto: /otra ventana/.test(m) ? m : textoError(e, 'abrir el proyecto'), error: true }); void recargar();
    }
    finally { ocupado.current = false; }
  }
  /** Un proyecto nuevo desde una plantilla (srv_plantillas.py), que se abre como cualquier otro */
  async function desdePlantilla(tid: string) {
    const usados = new Set((lista ?? []).map((p) => p.nombre.toLowerCase()));
    let nombre = nombreNuevo(), k = 2;
    while (usados.has(nombre.toLowerCase())) nombre = `${nombreNuevo()} (${k++})`;
    try {
      const r = await api<{ id: string }>(`/api/plantillas/${encodeURIComponent(tid)}/nuevo`, { nombre, sesion: sesion() });
      await abrir(r.id);
    } catch (e: any) { avisar({ texto: textoError(e, 'empezar desde la plantilla'), error: true }); }
  }
  /** Tras un fallo del editor: se vuelve a leer el proyecto del disco (ya guardado) y se monta otra vez */
  async function reabrir(id: string) {
    await new Promise((r) => setTimeout(r, 900));      // lo último que estaba por guardar (700 ms) llega antes
    setPantalla({ tipo: 'inicio' });
    await abrir(id);
  }
  // La puerta de la IA fuera del editor. Ver los proyectos, abrir uno o crear otro, como en el inicio. Dentro del
  // editor la puerta es window.lua.api (editor/api_ia.ts)
  const pantallaRef = useRef(pantalla); pantallaRef.current = pantalla;
  useEffect(() => {
    (window as any).luaApp = conPresencia({
      pantalla: () => pantallaRef.current.tipo,
      abierto: () => (pantallaRef.current.tipo === 'editor' ? { id: (pantallaRef.current as any).P.id, nombre: (pantallaRef.current as any).P.nombre } : null),
      proyectos: async () => (await api<ResumenProyecto[]>('/api/proyectos')).map((p) => ({ id: p.id, nombre: p.nombre, formato: p.formato, clips: p.clips })),
      abrir: async (id: string) => { await abrir(id); return pantallaRef.current.tipo === 'editor'; },
      async nuevo(nombre?: string, formato?: { ancho: number; alto: number; fps: number }) {
        // Un formato mal escrito («9:16») dejaba un proyecto con la cadencia a null que el inicio ya no podía leer
        if (formato !== undefined && formato !== null) {
          const f = formato as any;
          if (typeof f !== 'object' || ![f.ancho, f.alto, f.fps].every((x) => typeof x === 'number' && Number.isFinite(x) && x > 0))
            throw new Error(`El formato tiene que ser { ancho, alto, fps } con números, por ejemplo { ancho: 1080, alto: 1920, fps: 30 } para vertical. Llegó ${JSON.stringify(formato)}`);
        }
        const usados = new Set(((await api<ResumenProyecto[]>('/api/proyectos')) ?? []).map((p) => p.nombre.toLowerCase()));
        let n = nombre?.trim() || nombreNuevo(), k = 2; const base = n;
        while (usados.has(n.toLowerCase())) n = `${base} (${k++})`;
        const P = nuevoProyecto(n);
        if (formato) { P.secuencias[0].formato = { ...P.secuencias[0].formato, ancho: formato.ancho, alto: formato.alto, fps: [Math.round(formato.fps * 1000), 1000] }; P.secuencias[0].formatoElegido = true; P.secuencias[0].nombre = formato.ancho > formato.alto ? 'Horizontal' : formato.ancho < formato.alto ? 'Vertical' : 'Cuadrado'; }
        await api('/api/proyecto', { proyecto: P, sesion: sesion() });
        setPantalla({ tipo: 'editor', P });
        return { id: P.id, nombre: n };
      },
      /** una pregunta al servidor de Lua, con el código de esta ventana (lua_trabajos) */
      pedir: (ruta: string) => api(ruta),
      salir: () => { const p = pantallaRef.current; salir(p.tipo === 'editor' ? (p as any).P.id : undefined); },
    });
  });
  const salir = useCallback((id?: string) => {
    setPantalla({ tipo: 'inicio' });
    // un proyecto abierto con Editar y sin tocar no se queda en la lista
    void (id ? api(`/api/proyecto/${id}/descartar`, {}).catch(() => {}) : Promise.resolve()).then(recargar);
  }, [recargar]);

  // soltar archivos en el inicio crea un proyecto con ellos
  useEffect(() => {
    if (pantalla.tipo !== 'inicio') return;
    (window as any).luaSoltar = (rutas: string[]) => {
      setSoltando(true); void crear(rutas).finally(() => setSoltando(false));
    };
    (window as any).montaxe = { pantalla: () => 'inicio' };
    return () => { delete (window as any).luaSoltar; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pantalla.tipo]);

  if (pantalla.tipo === 'prueba') {
    return (
      <div style={{ height: '100%', display: 'grid', placeItems: 'center', background: 'var(--alrededor)' }}>
        <canvas ref={visor} style={{ height: '70vh', aspectRatio: '9 / 16', background: '#000', borderRadius: 6 }} />
        {registro.length > 0 && <pre className="registro">{registro.join('\n')}</pre>}
      </div>
    );
  }
  let cuerpo;
  if (pantalla.tipo === 'inicio') {
    // el inicio no usa los estilos de los rótulos (unos 3 MB de fuentes): no los espera, así sale antes
    //. El editor sí los espera, con su «Cargando los estilos»
    cuerpo = lista === null ? <Carga key="carga" texto="Preparando Lua" /> : (
      <div className="pantalla" key="inicio">
        <Inicio lista={lista} papelera={papelera} recargar={recargar} abrir={(id, f) => void abrir(id, f)} nuevo={() => void crear()} soltando={soltando} avisar={avisar}
          desdePlantilla={(tid) => void desdePlantilla(tid)} />
      </div>
    );
  } else if (estilos) {
    cuerpo = (
      <div className="pantalla" key={`editor-${pantalla.P.id}`}>
        {/* si el editor entero falla, se vuelve a abrir el proyecto tal como quedó guardado */}
        <Barrera donde="el editor" clase="barrera-pantalla" volver={() => void reabrir(pantalla.P.id)}>
          <Suspense fallback={<Carga key="carga-editor-js" texto="Abriendo el editor" />}>
            <Editor key={pantalla.P.id} inicial={pantalla.P} colocar={pantalla.colocar} fuente={pantalla.fuente} estilos={estilos} salir={() => salir(pantalla.P.id)} />
          </Suspense>
        </Barrera>
      </div>
    );
  } else {
    cuerpo = errorEstilos
      ? <div className="pantalla carga ver"><span className="etq">Faltan los estilos de los rótulos y sin ellos no se puede abrir el editor. Reinstala Lua o avisa.</span><button className="btn contorno" onClick={() => salir()}>{Ic.atras(14)} Volver al inicio</button></div>
      : <Carga key="carga-editor" texto="Cargando los estilos" />;
  }
  return (
    <>
      {cuerpo}
      {aviso && (
        <div className={`toast${aviso.error ? ' error' : ''}`} role={aviso.error ? 'alert' : 'status'} key={aviso.n}>
          {aviso.error && <span className="toast-ico">{Ic.advertencia(14)}</span>}
          <span>{aviso.texto}</span>
          {aviso.accion && <button className="btn" onClick={() => { aviso.accion!.hacer(); setAviso(null); }}>{aviso.accion.texto}</button>}
          <button className="btn mini toast-cerrar" aria-label="Cerrar el aviso" onClick={() => setAviso(null)}>{Ic.cerrar(12)}</button>
        </div>
      )}
    </>
  );
}
