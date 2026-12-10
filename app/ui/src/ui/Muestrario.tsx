// Lua · muestrario para revisar el sistema visual en la maqueta. Se abre con ?muestrario=iconos o ?muestrario=piezas.
// No forma parte de la app: main.tsx solo lo carga si la dirección lo pide.
import { useRef, useState } from 'react';
import { Ic } from '../editor/iconos';
import Dialogo from './Dialogo';
import Fila from './Fila';
import Menu from './Menu';
import Seccion from './Seccion';
import { confirmar } from './Confirmar';
import Desplegable from './Desplegable';

function Iconos() {
  const nombres = Object.keys(Ic).filter((n) => n !== 'marca') as (keyof typeof Ic)[];
  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{Ic.marca(18)}<span className="titulo" style={{ fontSize: 15 }}>Lua</span></span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{Ic.marca(24)}<span className="titulo" style={{ fontSize: 20 }}>Lua</span></span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{Ic.marca(32)}{Ic.marca(48)}{Ic.marca(16)}</span>
        <span className="etq">{nombres.length} iconos a 14, 16 y 20, y a 16 en azul y sobre gris</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '2px 8px' }}>
        {nombres.map((n) => (
          <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 10, height: 30, color: 'var(--tinta2)' }}>
            {Ic[n](14)}{Ic[n](16)}{Ic[n](20)}
            <span style={{ color: 'var(--azul)', display: 'flex' }}>{Ic[n](16)}</span>
            <span className="etq cortar">{n}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Piezas() {
  const [menu, setMenu] = useState<{ x: number; y: number } | HTMLElement | null>(null);
  const [dlg, setDlg] = useState(false);
  const [v, setV] = useState({ vol: 0, esc: 100, op: 72, vel: 1 });
  const btnMenu = useRef<HTMLButtonElement>(null);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 280px', height: '100%' }}>
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="etq mayus">Botones</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="btn principal">{Ic.exportar(16)} Exportar</button>
          <button className="btn">{Ic.carpeta(16)} Abrir</button>
          <button className="btn claro">{Ic.mas(16)} Importar</button>
          <button className="btn contorno">Cancelar</button>
          <button className="btn ia">{Ic.ia(16)} IA</button>
          <button className="btn activo">{Ic.iman(16)} Imán</button>
          <button className="btn peligro">{Ic.papelera(16)} Borrar</button>
          <button className="btn peligro lleno">Vaciar</button>
          <button className="btn" disabled data-tip="Llega más adelante">Desactivado</button>
          <button className="btn alto principal">Alto 34</button>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <button className="btn bajo">{Ic.dividir(16)} Dividir <span className="atajo">Ctrl+B</span></button>
          <span className="sep" />
          <span className="grupo-btn">
            <button className="btn peq activo" aria-label="Selección" data-tip="Selección" data-atajo="V">{Ic.seleccion(16)}</button>
            <button className="btn peq" aria-label="Cuchilla" data-tip="Cuchilla" data-atajo="C">{Ic.cuchilla(16)}</button>
            <button className="btn peq" aria-label="Imán" data-tip="Imán" data-atajo="S">{Ic.iman(16)}</button>
            <button className="btn peq" aria-label="Enlace" data-tip="Enlazar audio y vídeo">{Ic.enlace(16)}</button>
          </span>
          <span className="sep" />
          <button className="btn ico" aria-label="Deshacer" data-tip="Deshacer" data-atajo="Ctrl+Z">{Ic.deshacer(16)}</button>
          <button className="btn ico" aria-label="Rehacer" data-tip="Rehacer" data-atajo="Ctrl+Mayús+Z">{Ic.rehacer(16)}</button>
          <span className="sep" />
          <button className="btn mini" aria-label="Ojo" data-tip="Ocultar pista">{Ic.ojo(14)}</button>
          <button className="btn mini" aria-label="Candado" data-tip="Bloquear pista">{Ic.candado(14)}</button>
          <button className="btn mini" aria-label="Sonido" data-tip="Silenciar pista">{Ic.sonido(14)}</button>
          <span className="sep" />
          <button className="btn peq" aria-label="Anterior">{Ic.anterior(16)}</button>
          <button className="btn ico principal" aria-label="Reproducir" data-tip="Reproducir" data-atajo="Espacio">{Ic.play(16)}</button>
          <button className="btn peq" aria-label="Siguiente">{Ic.siguiente(16)}</button>
          <span className="sep" />
          <button ref={btnMenu} className="btn bajo" data-prueba="abrir-menu" onClick={() => setMenu(menu ? null : btnMenu.current)}>{Ic.formato(14)} 9:16 {Ic.chevronAbajo(12)}</button>
        </div>
        <div className="etq mayus">Campos</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <label className="campo" style={{ width: 200 }}>{Ic.buscar(14)}<input placeholder="Buscar proyectos" /></label>
          <input className="campo" defaultValue="Charla en Lugo" style={{ width: 160 }} />
          <input className="campo peq" defaultValue="Pequeño" style={{ width: 100 }} />
          <Desplegable className="campo" defaultValue="b" style={{ width: 140 }}><option value="a">Reels 9:16</option><option value="b">YouTube 16:9</option></Desplegable>
          <input className="campo" disabled defaultValue="Desactivado" style={{ width: 110 }} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <label className="casilla"><input type="checkbox" defaultChecked /> Zonas seguras</label>
          <label className="casilla"><input type="checkbox" /> Normalizar</label>
          <label className="casilla"><input type="radio" name="r" defaultChecked /> Reciente</label>
          <label className="casilla"><input type="radio" name="r" /> Nombre</label>
          <label className="casilla"><input type="checkbox" className="interruptor" defaultChecked /> Imán</label>
          <label className="casilla"><input type="checkbox" className="interruptor" /> Ondas</label>
          <input type="range" style={{ width: 120 }} defaultValue={30} />
        </div>
        <div className="etq mayus">Chips, avisos y progreso</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="chip">9:16 · 1080×1920 · 30 f/s</span><span className="chip azul">Proxy</span><span className="chip verde">−14 LUFS</span>
          <span className="chip arena">Música</span><span className="chip coral">Sin enlazar</span><span className="chip malva">Rótulo</span>
          <span className="etq">Etiqueta en gris</span><kbd>Ctrl+B</kbd>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div className="aviso" style={{ flex: 1 }}>Se preparan los proxies del vídeo.</div>
          <div className="aviso-ok" style={{ flex: 1 }}>Exportado en Vídeos.</div>
          <div className="aviso-mal" style={{ flex: 1 }}>No se ha podido leer el archivo.</div>
        </div>
        <div className="barra-p" style={{ width: 300 }}><div style={{ width: '62%' }} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn contorno" data-prueba="abrir-dialogo" onClick={() => setDlg(true)}>Abrir diálogo</button>
          <button className="btn contorno" data-prueba="abrir-confirmar" onClick={() => void confirmar({ titulo: '¿Vaciar la papelera?', texto: 'Se borran 3 proyectos para siempre. No se puede deshacer.', aceptar: 'Vaciar', peligro: true })}>Confirmar</button>
          <button className="btn contorno" onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); }}>Clic derecho</button>
        </div>
        <div className="toast" style={{ position: 'static', transform: 'none', alignSelf: 'flex-start', animation: 'none' }}>Clip borrado <button className="btn">Deshacer</button></div>
      </div>
      <aside style={{ borderLeft: '1px solid var(--linea)', overflow: 'auto' }}>
        <Seccion titulo="Transformación" extra={<button className="btn mini" aria-label="Restablecer" data-tip="Restablecer">{Ic.restaurar(14)}</button>}>
          <Fila nombre="Escala" valor={v.esc} min={0} max={400} paso={1} unidad="%" porDefecto={100} cambiar={(x) => setV({ ...v, esc: x })} prueba="escala" />
          <Fila nombre="Opacidad" valor={v.op} min={0} max={100} unidad="%" porDefecto={100} cambiar={(x) => setV({ ...v, op: x })} />
          <Fila nombre="Velocidad" valor={v.vel} min={0.25} max={4} paso={0.05} log texto={`${String(v.vel).replace('.', ',')}×`} porDefecto={1} cambiar={(x) => setV({ ...v, vel: x })} />
        </Seccion>
        <Seccion titulo="Audio">
          <Fila nombre="Volumen" valor={v.vol} min={-40} max={12} paso={0.5} unidad="dB" porDefecto={0} cambiar={(x) => setV({ ...v, vol: x })} />
          <Fila nombre="Estilo"><Desplegable className="campo peq"><option>Gigante</option></Desplegable></Fila>
        </Seccion>
        <Seccion titulo="Texto" inicial={false}><Fila nombre="Tamaño" valor={40} min={8} max={200} /></Seccion>
      </aside>
      {menu && (
        <Menu ancla={menu} onCerrar={() => setMenu(null)} prueba="menu-muestra">
          <div className="titulo-m">Clip</div>
          <button>{Ic.dividir(14)} Dividir en el cabezal <kbd>Ctrl+B</kbd></button>
          <button>{Ic.duplicar(14)} Duplicar <kbd>Ctrl+D</kbd></button>
          <button>{Ic.copiar(14)} Copiar <kbd>Ctrl+C</kbd></button>
          <button disabled>{Ic.pegar(14)} Pegar en el cabezal <kbd>Ctrl+V</kbd></button>
          <button className="marcado">{Ic.ok(14)} 9:16 Reels</button>
          <hr />
          <button className="peligro">{Ic.papelera(14)} Borrar <kbd>Supr</kbd></button>
        </Menu>
      )}
      {dlg && (
        <Dialogo titulo="Renombrar proyecto" ancho="estrecho" onCerrar={() => setDlg(false)} prueba="dialogo-muestra"
          pie={<><button className="btn izq">Más opciones</button><button className="btn alto" onClick={() => setDlg(false)}>Cancelar</button><button className="btn alto principal" onClick={() => setDlg(false)}>Guardar</button></>}>
          <p>El nombre se usa también para la carpeta del proyecto.</p>
          <input className="campo" defaultValue="Charla en Lugo" />
        </Dialogo>
      )}
    </div>
  );
}

export default function Muestrario({ que }: { que: string }) {
  return que === 'iconos' ? <Iconos /> : <Piezas />;
}
