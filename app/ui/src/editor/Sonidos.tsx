// Lua · pestaña Sonidos. El banco (420 archivos CC0 de Wyzowl y Kenney) y
// los de Biblioteca\Sonidos, ordenados para encontrar rápido (servidor/sonidos_es.py). Se entra por lo que se quiere
// hacer (Transición, Aparecer, Golpe...) y empieza en «Lo más usado». Un sonido con sus variantes es una sola fila:
// al abrirla se elige rapidez, fuerza o largo y suena al momento. Soltado cerca de un corte, pega justo en él con su
// punto de sincronía, y suena al nivel que el kit le da bajo la voz.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, puente, urlSonido } from '../api';
import { Ic } from './iconos';
import Desplegable from '../ui/Desplegable';
import { explicar, MostrarError, type ErrorPanel } from '../ui/explicar';

interface Variante { id: string; ruta: string; etiqueta: string; claves: string[]; duracion?: number | null; sync: number; volumen: number; buscar: string }
interface Grupo {
  id: string; uso: string; base: string; nombre: string; destacado: boolean; seccion: string | null; defecto: number;
  dims: { nombre: string; opciones: { clave: string; etiqueta: string }[] }[]; variantes: Variante[];
}
interface Uso { id: string; nombre: string; explica: string; n: number }
interface Banco { usos: Uso[]; grupos: Grupo[]; archivos: number; carpeta: string }

const seg = (s?: number | null) => (s == null ? '' : s < 10 ? `${s.toFixed(1).replace('.', ',')} s` : `${Math.round(s)} s`);
const sinTildes = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const MAS = 'mas';
/** «medio · medio» se dice «medio» */
const corta = (e: string) => { const p = e.split(' · '); return p.every((x) => x === p[0]) ? p[0] : e; };

export function Sonidos({ q, importar, arrastrar, cabeza }: {
  q: string;
  importar: (rutas: string[], colocar?: 'orden' | 'cabezal' | number, sonido?: { sync: number; volumen: number }) => Promise<void>;
  arrastrar: (dato: object) => (e: React.DragEvent) => void;
  cabeza: JSX.Element;
}) {
  const [banco, setBanco] = useState<Banco | null>(null);
  const [error, setError] = useState<ErrorPanel>(null);
  const [uso, setUso] = useState<string>(MAS);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [eleccion, setEleccion] = useState<Record<string, number>>({});
  const [suena, setSuena] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => { api<Banco>('/api/sonidos').then(setBanco).catch((e) => setError(explicar(e, 'leer los sonidos'))); }, []);
  useEffect(() => () => audio.current?.pause(), []);

  const actual = (g: Grupo) => g.variantes[eleccion[g.id] ?? g.defecto] ?? g.variantes[0];
  const escuchar = (v: Variante, siempre = false) => {
    if (!audio.current) { audio.current = new Audio(); audio.current.onended = () => setSuena(null); }
    const a = audio.current;
    if (suena === v.id && !siempre) { a.pause(); setSuena(null); return; }
    a.src = urlSonido(v.id); a.currentTime = 0; void a.play(); setSuena(v.id);
  };
  // elegir una opción de una de sus elecciones: la variante que mejor casa con las demás ya elegidas, y suena
  const elegir = (g: Grupo, dim: number, clave: string) => {
    const cl = [...actual(g).claves]; cl[dim] = clave;
    let mejor = 0, puntos = -1;
    g.variantes.forEach((v, i) => {
      if (v.claves[dim] !== clave) return;
      const p = v.claves.reduce((a, c, k) => a + (c === cl[k] ? 1 : 0), 0);
      if (p > puntos) { puntos = p; mejor = i; }
    });
    setEleccion((e) => ({ ...e, [g.id]: mejor }));
    escuchar(g.variantes[mejor], true);
  };
  const poner = (g: Grupo) => { const v = actual(g); void importar([v.ruta], 'cabezal', { sync: v.sync, volumen: v.volumen }); };

  const qq = sinTildes(q.trim());
  const lista = useMemo(() => {
    const G = banco?.grupos ?? [];
    if (qq) return G.filter((g) => sinTildes([g.nombre, g.seccion ?? '', banco!.usos.find((u) => u.id === g.uso)?.nombre ?? '', ...g.variantes.map((v) => `${v.etiqueta} ${v.buscar}`)].join(' ')).includes(qq));
    if (uso === MAS) return G.filter((g) => g.destacado);
    return G.filter((g) => g.uso === uso);
  }, [banco, uso, qq]);
  const usoActual = banco?.usos.find((u) => u.id === uso);

  // apartados: en «Lo más usado» y al buscar, por uso; dentro de un uso, por sus secciones
  let ultimo: string | null = null;
  const titulo = (g: Grupo) => (qq || uso === MAS ? banco!.usos.find((u) => u.id === g.uso)?.nombre ?? '' : g.seccion);

  return (
    <div className="panel">
      {cabeza}
      {banco?.archivos !== 0 && <div className="so-para">
        <span className="so-para-n">Para</span>
        <Desplegable className="campo peq" aria-label="Para qué es el sonido" data-prueba="uso-sonidos" value={uso} onChange={(e) => { setUso(e.target.value); setAbierto(null); }}>
          <option value={MAS}>Los más usados</option>
          {banco?.usos.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
        </Desplegable>
      </div>}
      {/* una línea como mucho: la lista es lo que importa y tiene que caber (HOJA 0.20) */}
      {(qq || uso !== MAS) && <p className="usos-explica cortar" data-tip={!qq ? usoActual?.explica : undefined}>{qq ? `${lista.length} sonidos para «${q.trim()}»` : `${usoActual?.explica}. ${usoActual?.n} sonidos`}</p>}
      <div className="panel-cuerpo so-cuerpo">
        <MostrarError v={error} />
        {banco && !banco.archivos && (
          <div className="vacio-p" data-prueba="sonidos-vacio">
            <span className="vacio-p-ic">{Ic.sonidos(18)}</span>
            <b>Sin sonidos todavía</b>
            <span>Copia tus efectos de sonido en la carpeta de sonidos de Lua y saldrán aquí.</span>
            <button className="btn contorno" disabled={!puente()} onClick={() => void puente()?.mostrar_en_carpeta(banco.carpeta)}>{Ic.carpeta(14)} Enseñar la carpeta</button>
          </div>
        )}
        {banco && banco.archivos > 0 && !lista.length && <span className="nota">Ningún sonido es así. Prueba con golpe, clic, dinero o en inglés, whoosh o pop.</span>}
        <div className="lista so-lista">
          {lista.map((g) => {
            const v = actual(g), ab = abierto === g.id, t = titulo(g), cab = t && t !== ultimo ? t : null;
            ultimo = t ?? ultimo;
            return (
              <div key={g.id} className="so-bloque">
                {cab && <div className="so-sec">{cab}</div>}
                <div className={`fila-mu fila-so ${suena && g.variantes.some((x) => x.id === suena) ? 'suena' : ''} ${ab ? 'abierta' : ''}`} draggable data-prueba="sonido"
                  onDragStart={arrastrar({ tipo: 'sonido', ruta: v.ruta, sync: v.sync, volumen: v.volumen, segundos: v.duracion })}
                  onClick={(e) => { if (!(e.target as HTMLElement).closest('button')) setAbierto(ab ? null : g.id); }}
                  onDoubleClick={() => poner(g)}>
                  <button className="mu-play so-play" aria-label={suena === v.id ? 'Parar' : `Escuchar ${g.nombre}`} data-prueba="sonido-oir" onClick={() => escuchar(v)}>
                    <span className="mu-play-ic">{suena === v.id ? Ic.pausa(11) : Ic.play(11)}</span>
                  </button>
                  <div className="mu-t">
                    <span className="mu-n">{g.nombre}</span>
                    <span className="mu-d num" data-tip={g.variantes.length > 1 ? `${corta(v.etiqueta)}. Ábrelo para elegir otra` : undefined}>{seg(v.duracion)}{g.variantes.length > 1 ? ` · ${g.variantes.length} variantes` : ''}</span>
                  </div>
                  {g.dims.length > 0 && <span className={`so-chev ${ab ? 'ab' : ''}`} aria-hidden>{Ic.chevronAbajo(11)}</span>}
                  <button className="anadir" aria-label={`Añadir ${g.nombre}`} data-tip="En el cabezal, pegando en su punto de sincronía" data-prueba="sonido-anadir"
                    onClick={() => poner(g)}>{Ic.mas(13)}</button>
                </div>
                {ab && g.dims.length > 0 && (
                  <div className="so-dims" data-prueba="sonido-variantes" data-tip-off>
                    {g.dims.map((d, i) => (
                      <div key={i} className="so-dim">
                        <span className="so-dim-n">{d.nombre}</span>
                        <Desplegable className="campo peq" aria-label={d.nombre} value={v.claves[i]} onChange={(e) => elegir(g, i, e.target.value)}>
                          {d.opciones.map((o) => (
                            <option key={o.clave} value={o.clave} disabled={!g.variantes.some((x) => x.claves[i] === o.clave)}>{o.etiqueta}</option>
                          ))}
                        </Desplegable>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {/* fuera de lo que se desplaza y en una línea: antes quedaba cortada al final de la lista (cierre) */}
      {banco && banco.archivos > 0 && <span className="nota so-pie cortar" data-tip="Suéltalo cerca de un corte y pega justo en él. Los tuyos van en tu carpeta de sonidos">{Ic.info(11)} Ábrelo para elegir cómo suena</span>}
    </div>
  );
}
