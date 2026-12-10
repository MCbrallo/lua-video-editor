// Lua · la puerta para una IA. Lo que una IA, un guion o una prueba pueden
// hacer con el editor abierto sin hacer clic. Leer el proyecto como una tabla corta, cambiarlo con las mismas operaciones
// que la interfaz (en un paso de deshacer que el historial marca como de la IA), mirar fotogramas en una hoja de
// contacto, revisar lo que se puede medir y exportar. Se llega por window.lua.api
// con el puerto de depuración de WebView2 (ventana.py --ia) o por el servidor MCP (app\mcp\lua_mcp.py). La guía para
// asistentes está en app\mcp\guia (lua\SKILL.md y lua\referencias\api.md).
//
// Por qué así y no con clics. Un clic depende de dónde está cada botón, de que la ventana se vea (WebView2 deja de
// pintar si está tapada) y de esperar animaciones. Una operación con nombre no: hace lo mismo que el botón y dice qué
// pasó. Y por qué tan pocas funciones y tan ricas. Cada herramienta que una IA tiene que leer gasta contexto, y una
// tabla de 40 líneas le dice más del proyecto que un JSON de miles.
import { cambiosEntre, ponerPropuesta } from './propuestaIA';
import { api, urlMedia } from '../api';
import { fpsDe, type Clip, type Proyecto, type SecuenciaP } from '../proyecto/modelo';
import * as op from '../proyecto/ops';
import { ponerCurva, PREAJUSTES_VEL } from '../proyecto/velocidad_curva';
import * as W from '../proyecto/palabras';
import { cargarEstilos, IDS_ESTILOS } from '../proyecto/estilos';
import { importarSrt, leerSrt, type ResultadoSrt } from '../proyecto/srt';
import { estilosSrt } from './srtUI';
import { ErrorLua, errorPlano, proponer } from '../proyecto/errores';
import { esFijado } from '../proyecto/fijados';
import { iguales } from '../proyecto/parche';
import { quitarFondoDe, trabajosModelos } from './Modelos';
import { encajarVideos } from '../proyecto/entrega';
import { PintorAparte } from './VisorCompleto';
import { geometriaTexto, medidaTexto } from '../motor/texto';
import { cajaBloque } from '../motor/subtitulos';
import type { Secuencia } from '../motor/tipos';
import type { Reproductor } from '../motor/reproductor';
import { EFECTOS_VISIBLES } from '../motor/efectos';
import { FORMAS } from '../motor/formas';
import { cola, type Trabajo } from './ColaExportar';
import { cuantizadorDe } from '../proyecto/salidas';
import { masApi } from './api_ia_mas';

/** Hace un paso con deshacer y devuelve su id (nada si no cambió nada) */
type Hacer = (etiqueta: string, fn: (s: SecuenciaP, P: Proyecto) => void, unir?: string) => string | undefined | void;
export interface CtxApi {
  P: () => Proyecto; hacer: Hacer; irA: (f: number) => void; cabezal: () => number;
  /** la secuencia compilada tal como se pinta (para mirar, revisar y exportar) */
  compilar?: () => Secuencia;
  /** la de cualquier proyecto, para el ensayo (que trabaja sobre una copia) */
  compilarDe?: (P: Proyecto) => Secuencia;
  rep?: () => Reproductor | null;
  /** deshace lo último de este autor, o el paso con ese id */
  deshacer?: (q?: { id: string }) => { ok: boolean; motivo?: string };
  /** aviso en la interfaz de lo que hizo la IA, con el id de su paso para que su Deshacer deshaga justo ese */
  aviso?: (t: string, id?: string) => void;
  /** quién escribe: la IA respeta lo que el usuario fijó a mano, como el chat (ia_chat_ops.esFijado) */
  autor?: 'usuario' | 'ia';
  /** un ensayo: trabaja sobre una copia y no lanza nada fuera (fondos, exportar, importar) */
  ensayo?: boolean;
  /** importar como lo hace la interfaz, y cuántos medios siguen preparándose (proxy, audio) */
  importar?: (rutas: string[]) => Promise<void>;
  pendientes?: () => number;
  /** pasos que hay en el historial, para deshacer lo de un ensayo */
  pasos?: () => number;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const seg = (x: number) => x.toFixed(2);

export function crearApi(x: CtxApi) {
  const sec = () => x.P().secuencias[0];
  const fps = () => { const q = sec().formato.fps; return q[0] / q[1]; };
  const F = (s: number) => Math.round(s * fps());
  /** hacer() con lo que devuelve la función y sus errores: la interfaz no los devuelve, aquí sí. Si escribe la IA, lo
   *  que el usuario fijó a mano no se toca salvo con { fijados: true }, la misma regla que el chat de dentro */
  const hacer = <T,>(et: string, fn: (s: SecuenciaP, P: Proyecto) => T, o: { fijados?: boolean } = {}): T => {
    let out: T | undefined, error: unknown = null;
    const id = x.hacer(et, (s, P) => {
      const guardados = x.autor === 'ia' && !o.fijados ? fijadosDe(P) : null;
      const antes = x.autor === 'ia' ? new Map(s.clips.map((c) => [c.id, `${c.estilo}|${c.pista}|${c.recurso}`])) : null;
      try { out = fn(s, P); if (antes) comprobarClips(s, P, antes); } catch (e) { error = e; throw e; }
      if (guardados) {
        const tocados = tocadosDe(guardados, P);
        if (tocados.length) { error = new ErrorLua('FIJADO', `Esto toca lo que el usuario fijó a mano (${tocados.slice(0, 3).join(', ')})`, 'Déjalo como está, o pregúntale y repite con api.hacer(etiqueta, fn, { fijados: true })'); throw error; }
      }
    });
    if (error) throw error;
    if (id) x.aviso?.(et, id);
    return out as T;
  };
  const queEs = (c: Clip, P: Proyecto) => {
    const r = c.recurso ? P.recursos[c.recurso.split('@')[0]] : undefined;
    if (c.texto !== undefined) return `texto «${c.texto.replace(/\n/g, ' / ')}»${c.estilo ? ` (${c.estilo})` : ''}`;
    if (c.forma) return `forma ${c.forma.tipo}`;
    if (c.ajuste) return 'capa de ajuste';
    if (r) return `${r.tipo} «${r.nombre}» desde ${seg(c.desde ? c.desde[0] / c.desde[1] : 0)} s${c.congelado ? ', congelado' : ''}${c.velocidad && c.velocidad !== 1 ? `, x${c.velocidad}` : ''}`;
    return 'clip';
  };
  const resumenClip = (c: Clip, s: SecuenciaP, P: Proyecto) => {
    const p = s.pistas.find((q) => q.id === c.pista), r = c.recurso ? P.recursos[c.recurso.split('@')[0]] : undefined;
    return {
      id: c.id, pista: c.pista, en: r3(c.en / fps()), dur: r3(c.dur / fps()),
      ...(r ? { medio: r.nombre, rid: c.recurso, desde: r3(c.desde ? c.desde[0] / c.desde[1] : 0) } : {}),
      ...(c.texto !== undefined ? { texto: c.texto } : {}), ...(c.forma ? { forma: c.forma.tipo } : {}), ...(c.ajuste ? { ajuste: true } : {}),
      ...(c.congelado ? { congelado: true } : {}), ...(c.foto3d ? { foto3d: c.foto3d.mov } : {}), ...(c.efectos?.length ? { efectos: c.efectos.map((e) => e.tipo) } : {}),
      ...(c.modelos?.fondo ? { fondo: c.modelos.fondo.hecho ? 'hecho' : 'pendiente' } : {}), tipo: p?.tipo,
    };
  };
  const compilada = () => { if (!x.compilar) throw new ErrorLua('SIN_MOTOR', 'Esta API no tiene el motor a mano'); return x.compilar(); };

  // La voz y el texto, el sonido, la biblioteca y las fotos (api_ia_mas.ts)
  const mas = masApi({ P: x.P, hacer: (et, fn) => hacer(et, fn), ensayo: x.ensayo });
  const yo = {
    version: 3,
    texto: mas.texto, audio: mas.audio, biblioteca: mas.biblioteca, imagen: mas.imagen,

    /** Lo primero que hay que leer. Sin tema, qué es Lua y cómo se trabaja; con tema, el detalle */
    ayuda(tema?: string) { return ayuda(tema); },

    /** El proyecto como texto corto. detalle 0, un resumen; 1, la tabla de clips; 2, con la transformación y los
     *  parámetros de cada clip */
    ver(detalle = 1) {
      const P = x.P(), s = sec(), f = fps();
      const dur = Math.max(0, ...s.clips.map((c) => c.en + c.dur));
      const L: string[] = [`Proyecto «${P.nombre}», ${s.formato.ancho}x${s.formato.alto} a ${r3(f)} f/s, dura ${seg(dur / f)} s, cabezal en ${seg(x.cabezal() / f)} s`];
      L.push(`Pistas de arriba abajo: ${s.pistas.map((p) => `${p.id} ${p.nombre} (${p.tipo}${p.principal ? ', principal' : ''}${p.papel ? `, ${p.papel}` : ''})`).join('; ')}`);
      const medios = Object.entries(P.recursos);
      L.push(`Medios: ${medios.map(([rid, r]) => `${rid} «${r.nombre}» ${r.tipo} ${seg(r.medidas.duracion)} s${r.tipo === 'video' ? ` ${r.medidas.ancho}x${r.medidas.alto}` : ''}${r.musica?.tempo ? ` ${Math.round(r.musica.tempo)} bpm` : ''}`).join('; ') || 'ninguno'}`);
      if (detalle <= 0) { L.push(`${s.clips.length} clips. Pide ver(1) para la tabla`); return L.join('\n'); }
      L.push('id | pista | de s | a s | qué | efectos');
      for (const c of [...s.clips].sort((a, b) => a.en - b.en || a.pista.localeCompare(b.pista))) {
        const ef = (c.efectos ?? []).map((e) => `${e.tipo} ${r3(e.intensidad)}`).join(', ');
        L.push(`${c.id} | ${c.pista} | ${seg(c.en / f)} | ${seg((c.en + c.dur) / f)} | ${queEs(c, P)} | ${ef}${c.modelos?.fondo?.activo ? `${ef ? ', ' : ''}fondo quitado${c.modelos.fondo.hecho ? '' : ' (pendiente)'}` : ''}${c.foto3d ? `${ef || c.modelos?.fondo?.activo ? ', ' : ''}en 3D ${c.foto3d.mov} ${r3(c.foto3d.cantidad)}` : ''}`);
        if (detalle >= 2) {
          const extra: Record<string, unknown> = {};
          for (const k of ['transform', 'rotulo', 'forma', 'animTexto', 'animacion', 'correccion', 'mascaras', 'foto3d'] as const) if ((c as any)[k]) extra[k] = (c as any)[k];
          if (c.efectos?.length) extra.efectos = c.efectos;
          if (Object.keys(extra).length) L.push(`   ${JSON.stringify(extra)}`);
        }
      }
      return L.join('\n');
    },

    /** El proyecto en segundos como objeto: formato, pistas de arriba abajo, medios y clips */
    estado() {
      const P = x.P(), s = sec();
      return {
        proyecto: P.nombre, formato: { ancho: s.formato.ancho, alto: s.formato.alto, fps: r3(fps()) }, cabezal: r3(x.cabezal() / fps()),
        duracion: r3(Math.max(0, ...s.clips.map((c) => c.en + c.dur)) / fps()),
        pistas: s.pistas.map((p) => ({ id: p.id, tipo: p.tipo, nombre: p.nombre, ...(p.principal ? { principal: true } : {}), ...(p.papel ? { papel: p.papel } : {}) })),
        medios: Object.entries(P.recursos).map(([rid, r]) => ({ rid, nombre: r.nombre, tipo: r.tipo, duracion: r3(r.medidas.duracion), ancho: r.medidas.ancho, alto: r.medidas.alto, ...(r.musica ? { tempo: r.musica.tempo, compases: r.musica.downbeats?.length } : {}) })),
        clips: [...s.clips].sort((a, b) => a.en - b.en).map((c) => resumenClip(c, s, P)),
      };
    },
    /** Un clip entero, tal como está en el proyecto */
    clip: (id: string) => { const c = op.clip(sec(), id); if (!c) throw new ErrorLua('CLIP_DESCONOCIDO', `No hay ningún clip «${id}»`, proponer(id, sec().clips.map((q) => q.id))); return structuredClone(c); },
    /** Cambia el proyecto con una función (s, P) => …, en un paso de deshacer. Lo que devuelve, vuelve */
    hacer,
    /** Las operaciones de la interfaz (proyecto/ops.ts), para usarlas dentro de hacer() */
    op,
    /** tráiler: velocidad en curva de un clip de vídeo o de audio, con un preajuste (montaje, heroe, bala, salto,
     *  destello_entrada, destello_salida, frenazo) o puntos [u, velocidad] propios. null la quita. Antes solo se podía
     *  desde la interfaz, y el frenazo de cinta de una canción había que hacerlo fuera y meterlo cocinado */
    curvaVelocidad(id: string, curva: string | { puntos: [number, number][] } | null) {
      const pre = typeof curva === 'string' ? PREAJUSTES_VEL.find((p) => p.id === curva) : null;
      if (typeof curva === 'string' && !pre) throw new ErrorLua('CURVA_DESCONOCIDA', `No hay la curva «${curva}»`, proponer(curva, PREAJUSTES_VEL.map((p) => p.id)));
      return hacer(curva ? `Velocidad en curva${pre ? ` (${pre.nombre.toLowerCase()})` : ''}` : 'Quitar la curva de velocidad', (s, P) => {
        if (!op.clip(s, id)) throw new ErrorLua('CLIP_DESCONOCIDO', `No hay ningún clip «${id}»`, proponer(id, s.clips.map((q) => q.id)));
        ponerCurva(s, id, curva === null ? null : { tipo: pre ? pre.id : 'mano', puntos: pre ? pre.puntos : (curva as { puntos: [number, number][] }).puntos }, P.recursos, fpsDe(s));
        const c = op.clip(s, id)!;
        return { id, dur: c.dur, curva: c.curvaVel?.tipo ?? null };
      });
    },
    /** Subtítulos de un SRT o un VTT, por su ruta o su texto. Con la voz transcrita se casan con las
     *  palabras (lo distinto queda como corrección); sin ella van como frases en una pista de texto. `voz`, la pista */
    async importarSrt(o: { ruta?: string; texto?: string; voz?: string }) {
      if (x.ensayo) throw new ErrorLua('EN_ENSAYO', 'En un ensayo no se importa', 'Importa fuera del ensayo');
      const texto = o.texto ?? (o.ruta ? (await api<{ texto: string }>(`/api/srt?ruta=${encodeURIComponent(o.ruta)}`)).texto : '');
      const cues = leerSrt(texto);
      if (!cues.length) throw new ErrorLua('SRT_VACIO', 'No hay subtítulos que se puedan leer', 'Pasa la ruta de un .srt o un .vtt, o su texto en texto');
      const s = sec(), P = x.P();
      const voz = o.voz ?? s.subtitulos?.[0]?.de ?? s.pistas.find((p) => p.papel === 'voz' && W.palabrasEn(s, P, p.id).length)?.id;
      const E = await cargarEstilos();
      let r: ResultadoSrt | null = null;
      hacer(`Importar subtítulos (${cues.length})`, (sq, PP) => { r = importarSrt(sq, PP, cues, { voz, ...estilosSrt(E) }); });
      return r;
    },
    /** Importa archivos del disco por su ruta (vídeo, audio, imagen) y espera a que estén listos. Devuelve sus rid */
    async importar(rutas: string[]) {
      if (x.ensayo) throw new ErrorLua('EN_ENSAYO', 'En un ensayo no se importa', 'Importa fuera del ensayo y luego ensaya');
      if (!x.importar) throw new ErrorLua('SIN_IMPORTAR', 'Esta API no puede importar');
      const antes = new Set(Object.keys(x.P().recursos));
      await x.importar(rutas);
      const t0 = Date.now();
      while ((x.pendientes?.() ?? 0) > 0 && Date.now() - t0 < 600000) await new Promise((r) => setTimeout(r, 500));
      const P = x.P();
      return Object.entries(P.recursos).filter(([rid]) => !antes.has(rid)).map(([rid, r]) => ({ rid, nombre: r.nombre, tipo: r.tipo, duracion: r3(r.medidas.duracion), ancho: r.medidas.ancho, alto: r.medidas.alto, ...(r.musica?.tempo ? { tempo: r.musica.tempo } : {}) }));
    },
    /** Cambia el formato de la secuencia (ancho, alto, fps) */
    formato(o: { ancho: number; alto: number; fps: number }) {
      return hacer(`Formato ${o.ancho}x${o.alto} a ${o.fps}`, (s) => op.cambiarFormato(s, o.ancho, o.alto, { fps: [Math.round(o.fps * 1000), 1000] }));
    },
    /** Cuántos pasos hay en el historial */
    pasos: () => x.pasos?.() ?? 0,
    /** Deshace el último paso tuyo (lo del usuario no lo toca aunque sea posterior). Si lo de después cambió lo mismo,
     *  no se deshace y se dice por qué */
    deshacer: () => {
      if (x.ensayo) throw new ErrorLua('EN_ENSAYO', 'Dentro de un ensayo no hay historial', 'El ensayo ya no deja nada hecho');
      const r = x.deshacer?.(); if (r && !r.ok) throw new ErrorLua('NO_SE_DESHACE', r.motivo ?? 'No se pudo deshacer');
      return yo.ver(0);
    },
    /** Prueba sin tocar el proyecto del usuario. cuerpo recibe una api igual que esta sobre una copia; lo que haga ahí
     *  no se ve ni entra en el historial. Devuelve lo que devolvió, cómo quedaría (ver(1)) y lo que revisar() vería.
     *  Dentro se puede mirar (las hojas salen de la copia). No se puede importar, exportar ni quitar fondos */
    async ensayar<T>(cuerpo: (api: any) => Promise<T> | T) {
      let Q = structuredClone(x.P());
      const pasos: string[] = [];
      const caja = crearApi({
        P: () => Q, cabezal: x.cabezal, irA: () => {}, autor: x.autor, ensayo: true,
        hacer: (et, fn) => { const n = structuredClone(Q); fn(n.secuencias[0], n); Q = n; pasos.push(et); return `ensayo${pasos.length}`; },
        compilar: x.compilarDe ? () => x.compilarDe!(Q) : undefined, compilarDe: x.compilarDe,
      });
      let valor: T | undefined, error: ReturnType<typeof errorPlano> | null = null;
      try { valor = await cuerpo(caja); } catch (e) { error = errorPlano(e); }
      const rev = (() => { try { return caja.revisar().problemas; } catch { return []; } })();
      return { ensayo: true, pasos, valor, error, quedaria: caja.ver(1), revision: rev.slice(0, 10) };
    },
    /** Proponer en vez de hacer: lo mismo que ensayar, pero lo que quedaría se le enseña al usuario en el visor
     *  con Aceptar y Descartar. Nada entra en el proyecto hasta que acepta. Una propuesta nueva quita la anterior */
    async proponer<T>(nombre: string, cuerpo: (api: any) => Promise<T> | T) {
      if (x.ensayo) throw new ErrorLua('EN_ENSAYO', 'Dentro de un ensayo no se propone', 'Llama a proponer fuera de ensayar');
      const correr = async () => {
        let Q = structuredClone(x.P());
        const pasos: string[] = [];
        const caja = crearApi({ P: () => Q, cabezal: x.cabezal, irA: () => {}, autor: x.autor, ensayo: true,
          hacer: (et, fn) => { const n = structuredClone(Q); fn(n.secuencias[0], n); Q = n; pasos.push(et); return `ensayo${pasos.length}`; },
          compilar: x.compilarDe ? () => x.compilarDe!(Q) : undefined, compilarDe: x.compilarDe });
        const valor = await cuerpo(caja);
        return { Q, pasos, valor };
      };
      const base = JSON.stringify(x.P().secuencias[0]);
      const r = await correr();
      const cambios = cambiosEntre(x.P(), r.Q);
      ponerPropuesta({ id: `p${Date.now()}`, pid: x.P().id, nombre, pasos: r.pasos, Q: r.Q, base, cambios, rehacer: async () => (await correr()).Q });
      return { propuesta: nombre, pasos: r.pasos, cambios, valor: r.valor, nota: 'El usuario la ve en el visor y la acepta o la descarta' };
    },
    irA: (s: number) => x.irA(F(s)),
    segundosAFotogramas: F,

    /** Una hoja de contacto de los segundos pedidos, como imagen JPEG en data URL. Cada fotograma con su segundo
     *  escrito. ancho es el de cada fotograma (320 por defecto). Es lo que se ve y lo que sale al exportar */
    async mirar(o: { segundos: number[]; ancho?: number; columnas?: number }) {
      const sq = compilada(), S = o.segundos ?? [];
      if (!S.length) throw new ErrorLua('SIN_SEGUNDOS', 'Di qué segundos mirar', 'mirar({ segundos: [1, 4.2, 4.4] })');
      if (S.length > 24) throw new ErrorLua('DEMASIADOS', `Son ${S.length} fotogramas. Como mucho 24 por hoja`, 'Pide varias hojas o menos segundos');
      const w = Math.max(96, Math.min(960, Math.round(o.ancho ?? 320))), h = Math.round((w * sq.alto) / sq.ancho);
      const cols = Math.max(1, Math.min(S.length, o.columnas ?? Math.min(6, S.length))), filas = Math.ceil(S.length / cols);
      const lz = document.createElement('canvas'), pa = new PintorAparte(lz, w, h, (rid) => urlMedia(rid, 'proxy'));
      const hoja = document.createElement('canvas'); hoja.width = cols * w; hoja.height = filas * (h + 18);
      const g = hoja.getContext('2d')!; g.fillStyle = '#111'; g.fillRect(0, 0, hoja.width, hoja.height);
      try {
        for (let i = 0; i < S.length; i++) {
          const f = Math.max(0, Math.min(sq.duracion_f - 1, Math.round(S[i] * sq.fps)));
          await pa.pintar(sq, f);
          const cx = (i % cols) * w, cy = Math.floor(i / cols) * (h + 18);
          g.drawImage(lz, cx, cy, w, h);
          g.fillStyle = '#fff'; g.font = '12px sans-serif'; g.fillText(`${seg(f / sq.fps)} s`, cx + 4, cy + h + 13);
        }
      } finally { pa.cerrar(); }
      return hoja.toDataURL('image/jpeg', 0.82);
    },

    /** Lo que se puede medir sin mirar: medios que faltan, fondos por quitar, textos fuera del cuadro o pequeños,
     *  golpes fuera del compás, huecos negros en la principal y bordes de vídeo a la vista. Cada problema con su
     *  arreglo */
    /** modo: la puerta de calidad de la skill director (directo, animado o ultra). Con modo, lo que no llega al suelo de
     *  ese modo es un error y la respuesta trae puerta { modo, pasa, faltan } */
    revisar(o: { modo?: string; pausas?: boolean; muletillas?: boolean; subtitulos?: boolean } = {}) {
      const P = x.P(), s = sec(), f = fps(), W = s.formato.ancho, H = s.formato.alto;
      const out: { codigo: string; gravedad: 'error' | 'aviso'; mensaje: string; arreglo?: string; en?: number; clip?: string }[] = [];
      const dur = Math.max(0, ...s.clips.map((c) => c.en + c.dur));
      if (!dur) out.push({ codigo: 'VACIO', gravedad: 'error', mensaje: 'El proyecto está vacío', arreglo: 'Importa un medio o aplica una receta' });
      for (const c of s.clips) {
        const rid = c.recurso?.split('@')[0];
        if (rid && !P.recursos[rid]) out.push({ codigo: 'MEDIO_FALTA', gravedad: 'error', mensaje: `El clip ${c.id} usa un medio que no está`, clip: c.id, en: r3(c.en / f) });
        if (c.modelos?.fondo?.activo && !c.modelos.fondo.hecho) out.push({ codigo: 'FONDO_PENDIENTE', gravedad: 'error', mensaje: `Al clip ${c.id} le falta quitar el fondo: se vería el fondo de la toma`, arreglo: `quitarFondo(['${c.id}']) y esperar a que trabajos() acabe`, clip: c.id, en: r3(c.en / f) });
        if (c.dur <= 1 && !c.ajuste) out.push({ codigo: 'CLIP_DE_UN_FOTOGRAMA', gravedad: 'aviso', mensaje: `El clip ${c.id} dura un fotograma: un parpadeo`, arreglo: 'Bórralo o alárgalo', clip: c.id, en: r3(c.en / f) });
      }
      // textos dentro del cuadro y legibles
      if (x.compilar) {
        // Medidas sin dibujos (texto.ts, medidaTexto) y una sola vez por rótulo para las dos comprobaciones
        const sq = x.compilar(), T = { dibujado: (t: Parameters<typeof medidaTexto>[0], w: number, h: number) => medidaTexto(t, w, h) };
        for (const t of sq.textos) {
          try {
            const d = T.dibujado(t, W, H), g = geometriaTexto(t, d, 0, W, H).bloque;
            const m = 0.02, fuera = g.cx - g.w / 2 < W * m || g.cx + g.w / 2 > W * (1 - m) || g.cy - g.h / 2 < H * m || g.cy + g.h / 2 > H * (1 - m);
            if (fuera) out.push({ codigo: 'TEXTO_FUERA', gravedad: 'aviso', mensaje: `El texto ${t.id} se sale del cuadro o roza el borde`, arreglo: 'Muévelo hacia dentro, achícalo o pon rotulo.anchoMax', clip: t.id, en: r3(t.en / f) });
            if (d.px < H * 0.022) out.push({ codigo: 'TEXTO_PEQUENO', gravedad: 'aviso', mensaje: `El texto ${t.id} mide ${Math.round(d.px)} px de alto: en un móvil no se lee`, arreglo: 'Súbelo a más del 2,5 % del alto', clip: t.id, en: r3(t.en / f) });
          } catch { /* un estilo sin cargar no se mide */ }
        }
        // Comprobaciones de rótulos y de montaje que piden las reglas medibles de la skill. Todas
        // son avisos
        const nPal = (s0: string) => (s0 ?? '').trim().split(/\s+/).filter(Boolean).length;
        const claves = (k: unknown): number[] => (Array.isArray(k) ? (k as unknown[]).map((p) => (Array.isArray(p) ? Number(p[1]) : Number(p))).filter((v) => Number.isFinite(v)) : []);
        const vertical = H / W > 1.5;
        let ultimo: { id: string; fin: number; dur: number } | null = null;
        for (const t of sq.textos) {
          const n = nPal(t.texto ?? ''), ss = t.dur / f, etq = (t.texto ?? '').replace(/\s+/g, ' ').slice(0, 28);
          if (!n) continue;
          if (n > 8) out.push({ codigo: 'ROTULO_LARGO', gravedad: 'aviso', mensaje: `El rótulo «${etq}» tiene ${n} palabras: no se lee`, arreglo: 'Déjalo en 3 a 5 palabras y parte el resto en otro plano', clip: t.id, en: r3(t.en / f) });
          if (ss < Math.max(0.5, 0.4 * n) - 0.02) out.push({ codigo: 'ROTULO_CORTO', gravedad: 'aviso', mensaje: `El rótulo «${etq}» dura ${ss.toFixed(2).replace('.', ',')} s para ${n} palabras: no da tiempo a leerlo`, arreglo: `Alárgalo a ${Math.max(0.5, 0.4 * n).toFixed(1).replace('.', ',')} s como mínimo (0,4 s por palabra)`, clip: t.id, en: r3(t.en / f) });
          const ent = (t as any).anim?.entra;
          if (ent && ent.curva === 'lineal' && ent.tipo !== 'maquina' && ent.tipo !== 'palabras') out.push({ codigo: 'ENTRADA_SIN_CURVA', gravedad: 'aviso', mensaje: `El rótulo «${etq}» entra con curva lineal: se ve mecánico`, arreglo: "Pon curva 'ease_out_expo' o 'salida_rapida' en animTexto.entra", clip: t.id, en: r3(t.en / f) });
          let g: { cx: number; cy: number; w: number; h: number }, d: { px: number };
          try { d = T.dibujado(t, W, H); g = geometriaTexto(t, d as any, 0, W, H).bloque; } catch { continue; }
          if (vertical) {
            const ar = g.cy - g.h / 2 < H * 0.13, ab = g.cy + g.h / 2 > H * 0.8, la = g.cx - g.w / 2 < W * 0.06 || g.cx + g.w / 2 > W * 0.94;
            if (ar || ab || la) out.push({ codigo: 'ZONA_SEGURA', gravedad: 'aviso', mensaje: `El rótulo «${etq}» cae en ${ar ? 'el 13 % de arriba' : ab ? 'el 20 % de abajo' : 'el 6 % de los lados'}, donde la red social pone sus botones`, arreglo: 'Muévelo hacia dentro o achícalo. Los márgenes son un criterio de la skill, no una cifra oficial de la red', clip: t.id, en: r3(t.en / f) });
          }
          // rótulo plano: cuatro ejes que se pueden medir (la relación con el plano se mira en la hoja de contacto)
          const aj: any = (t as any).ajustes ?? {}, xs = claves((t as any).transform?.x), ys = claves((t as any).transform?.y);
          const ejes = [
            !!(ent && ent.tipo !== 'aparecer') || !!(t.estilo as any)?.entrada,
            Math.abs(g.cx / W - 0.5) > 0.08 || Math.abs(g.cy / H - 0.5) > 0.08 || xs.length > 1 || ys.length > 1,
            d.px >= H * 0.11,
            !!(aj.inclinar || aj.contorno || aj.extrusion || aj.fuente || aj.degradado || aj.ultima),
          ].filter(Boolean).length;
          if (ejes < 2) out.push({ codigo: 'ROTULO_PLANO', gravedad: 'aviso', mensaje: `El rótulo «${etq}» es plano: solo cambia ${ejes} de 4 ejes (entrada, posición, escala, aspecto)`, arreglo: 'Dale otra entrada (animTexto), sácalo del centro, ponlo más grande o cambia su aspecto. Mira el banco de recursos de la skill director', clip: t.id, en: r3(t.en / f) });
          if (!ultimo || t.en + t.dur > ultimo.fin) ultimo = { id: t.id, fin: t.en + t.dur, dur: t.dur };
        }
        if (ultimo && ultimo.fin >= dur - Math.round(0.1 * f) && ultimo.dur < 1.5 * f) out.push({ codigo: 'FINAL_CORTO', gravedad: 'aviso', mensaje: `El último rótulo dura ${(ultimo.dur / f).toFixed(2).replace('.', ',')} s: la tarjeta final tiene que quedarse entre 1,5 y 3 s`, arreglo: 'Alarga el rótulo final', clip: ultimo.id, en: r3((ultimo.fin - ultimo.dur) / f) });
        // varios elementos que empiezan en el mismo fotograma: nada de entrar todo a la vez
        const ini = s.clips.filter((c) => (c.texto || (c as any).forma) && !c.ajuste).map((c) => ({ id: c.id, en: c.en })).sort((a, b) => a.en - b.en);
        for (let i = 0; i < ini.length;) {
          let j = i; while (j + 1 < ini.length && ini[j + 1].en - ini[i].en <= 2) j++;
          if (j - i + 1 > 3) out.push({ codigo: 'TODO_A_LA_VEZ', gravedad: 'aviso', mensaje: `${j - i + 1} elementos empiezan a la vez en ${seg(ini[i].en / f).replace('.', ',')} s`, arreglo: 'Escalónalos de 0,07 a 0,2 s (2 a 6 fotogramas) y que no entren más de 3 a la vez', clip: ini[i].id, en: r3(ini[i].en / f) });
          i = j + 1;
        }
        // un rótulo que pisa el subtítulo a la vez y en el mismo sitio (los
        // rótulos gigantes tapaban la frase). Un aviso por rótulo, en el primer bloque que pisa
        const cajas = new Map<string, ReturnType<typeof cajaBloque>>();
        for (const t of sq.textos) {
          let g: { cx: number; cy: number; w: number; h: number };
          try { g = geometriaTexto(t, T.dibujado(t, W, H), 0, W, H).bloque; } catch { continue; }
          hecho: for (const capa of sq.subtitulos ?? []) {
            for (let k = 0; k < capa.bloques.length; k++) {
              const B = capa.bloques[k];
              if (B.f1 <= t.en || B.f0 >= t.en + t.dur) continue;
              const ck = `${capa.id}:${k}`;
              let b = cajas.get(ck);
              if (!b) { try { b = cajaBloque(B.i.map((i) => capa.palabras[i].t), capa.estilo, W, H); } catch { continue; } cajas.set(ck, b); }
              const sx = Math.min(g.cx + g.w / 2, b.cx + b.w / 2) - Math.max(g.cx - g.w / 2, b.cx - b.w / 2);
              const sy = Math.min(g.cy + g.h / 2, b.cy + b.h / 2) - Math.max(g.cy - g.h / 2, b.cy - b.h / 2);
              if (sx > 0 && sy > 0) {
                const a = Math.max(B.f0, t.en);
                out.push({ codigo: 'ROTULO_TAPA_SUBTITULO', gravedad: 'aviso', mensaje: `El rótulo «${(t.texto ?? '').replace(/\s+/g, ' ').slice(0, 28)}» tapa el subtítulo «${B.i.map((i) => capa.palabras[i].t).join(' ')}» en ${seg(a / f).replace('.', ',')} s`,
                  arreglo: 'Sube el rótulo, mueve los subtítulos o acorta el rótulo para que no coincidan', clip: t.id, en: r3(a / f) });
                break hecho;
              }
            }
          }
        }
      }
      // golpes en el compás de la música
      const compases: number[] = [];
      for (const c of s.clips) {
        const p = s.pistas.find((q) => q.id === c.pista); if (p?.tipo !== 'audio' || !c.recurso) continue;
        const r = P.recursos[c.recurso.split('@')[0]], db = r?.musica?.downbeats ?? [], d = c.desde ? c.desde[0] / c.desde[1] : 0, v = c.velocidad ?? 1;
        for (const t of db) { const fr = c.en + ((t - d) / v) * f; if (fr >= c.en && fr < c.en + c.dur) compases.push(fr); }
      }
      for (const c of s.clips) for (const e of c.efectos ?? []) if (e.tipo === 'golpe' && compases.length) {
        const corte = Number(e.p?.corte?.[0]?.[1] ?? 0.12), g = c.en + corte * f;
        const cerca = compases.reduce((a, b) => (Math.abs(b - g) < Math.abs(a - g) ? b : a), compases[0]), ms = ((g - cerca) / f) * 1000;
        if (Math.abs(ms) > 60) out.push({ codigo: 'GOLPE_FUERA_DE_COMPAS', gravedad: 'aviso', mensaje: `El golpe del clip ${c.id} cae ${Math.round(ms)} ms ${ms > 0 ? 'después' : 'antes'} del compás`, arreglo: 'Corre el clip del golpe hasta el compás', clip: c.id, en: r3(g / f) });
      }
      // huecos negros en la principal
      const pp = s.pistas.find((p) => p.principal);
      if (pp) {
        const cs = s.clips.filter((c) => c.pista === pp.id).sort((a, b) => a.en - b.en);
        let fin = 0;
        for (const c of cs) { if (c.en - fin > 1) out.push({ codigo: 'HUECO_EN_PRINCIPAL', gravedad: 'aviso', mensaje: `De ${seg(fin / f)} a ${seg(c.en / f)} s no hay nada en la principal`, arreglo: 'Si no hay nada encima, se ve negro', en: r3(fin / f) }); fin = Math.max(fin, c.en + c.dur); }
      }
      for (const c of s.clips) if (c.modelos?.fondo?.activo && c.modelos.fondo.bordes === 0) out.push({ codigo: 'BORDES_A_LA_VISTA', gravedad: 'aviso', mensaje: `El clip ${c.id} tiene el fondo quitado y los bordes del vídeo sin fundir`, arreglo: 'Pon modelos.fondo.bordes en 0.06', clip: c.id });
      const puerta = o.modo ? puertaModo(o, s, P, f, out) : undefined;
      return { ok: !out.some((p) => p.gravedad === 'error'), problemas: out, ...(puerta ? { puerta } : {}) };
    },

    /** Exporta el proyecto entero y espera a que acabe. destino youtube (al tamaño de la secuencia), redes o revisión.
     *  Devuelve la ruta y lo medido (sonoridad, picos, pistas) */
    /** desde y hasta, en segundos de la secuencia, exportan solo ese tramo */
    async exportar(o: { nombre?: string; destino?: 'youtube' | 'redes' | 'revision'; calidad?: 'recomendada' | 'alta' | 'maxima'; desde?: number; hasta?: number } = {}) {
      if (x.ensayo) throw new ErrorLua('EN_ENSAYO', 'En un ensayo no se exporta', 'Exporta cuando el cambio esté hecho de verdad');
      const P = x.P(), s = sec(), sq = compilada();
      if (!x.rep) throw new ErrorLua('SIN_REPRODUCTOR', 'Esta API no puede exportar');
      const total = Math.max(0, ...s.clips.map((c) => c.en + c.dur));
      if (!total) throw new ErrorLua('VACIO', 'No hay nada que exportar');
      // Una ruta en destino pasaba sin aviso y el vídeo acababa en exportado\ del proyecto
      if (o.destino && !['youtube', 'redes', 'revision'].includes(o.destino))
        throw new ErrorLua('DESTINO_RARO', `destino es youtube, redes o revision, no «${o.destino}»`, 'Para dejarlo en una carpeta, lua_exportar tiene carpeta');
      const destino = o.destino ?? 'youtube', rev = destino === 'revision';
      // Desde y hasta van en segundos. Antes, un desde pasado del final subía el hasta por encima del total y salían 12 minutos de negro
      const dsd = Math.max(0, Math.min(total - 1, F(o.desde ?? 0)));
      const lado = Math.max(s.formato.ancho, s.formato.alto);
      const nombre = (o.nombre ?? `${P.nombre} IA`).replace(/[\\/:*?"<>|]+/g, ' ').trim();
      const id = cola.encolar({ pid: P.id, nombre, destino: { id: destino, nombre: destino }, secuencia: s.nombre, sid: s.id, sec: sq, ancho: s.formato.ancho, alto: s.formato.alto,
        desde: dsd, hasta: o.hasta !== undefined ? Math.min(total, Math.max(dsd + 1, F(o.hasta))) : total,
        cuantizador: cuantizadorDe(o.calidad ?? 'alta', 'h264', lado, rev), rep: x.rep });
      const t = await new Promise<Trabajo>((listo) => { const off = cola.alTerminar((q) => { if (q.id === id) { off(); listo(q); } }); });
      if (t.estado !== 'hecho' || !t.hecho) throw new ErrorLua('EXPORTAR_FALLO', `No se pudo exportar: ${t.error ?? t.fase}`);
      const h = t.hecho;
      return { ruta: h.ruta, segundos: r3(h.segundos), sonoridad: h.sonoridad, video: h.video, audio: h.audio, errores: h.errores || null };
    },

    /** Vídeos de otra forma que la secuencia (vertical en horizontal): enteros con bandas o llenando el cuadro */
    encajar: (ids: string[], modo: 'encajar' | 'llenar' = 'encajar') => hacer(modo === 'encajar' ? 'Vídeo entero, con bandas' : 'Vídeo llenando el cuadro', (s, P) => encajarVideos(s, ids, P.recursos, modo)),
    /** Quita el fondo de esos clips (como el botón de la pestaña Modelos) */
    async quitarFondo(ids: string[], esperar = false) {
      if (x.ensayo) throw new ErrorLua('EN_ENSAYO', 'En un ensayo no se quita el fondo', 'El fondo se quita con el cambio de verdad');
      const P = x.P(), s = sec();
      const r = await Promise.all(ids.map((id) => { const c = op.clip(s, id); if (!c?.recurso) throw new ErrorLua('CLIP_DESCONOCIDO', `No hay clip de vídeo ${id}`); return quitarFondoDe(c, P.recursos[c.recurso.split('@')[0]], fps()); }));
      if (esperar) await esperarModelos(r.map((t) => t.id));
      return r.map((t) => ({ id: t.id, estado: t.estado }));
    },
    /** Los trabajos de los modelos (quitar fondo, limpiar…), para esperar a que acaben */
    trabajos: () => trabajosModelos().map((t) => ({ id: t.id, tipo: t.tipo, estado: t.estado, avance: t.avance, error: t.error })),
    /** Un error como objeto plano (codigo, mensaje, arreglo), para quien llama por el puerto de depuración */
    errorPlano,
  };
  return yo;
}

/** Lo fijado a mano (ia_chat_ops.esFijado), como texto, para ver si un paso de la IA lo tocó */
/** La puerta de calidad de la skill director. Cada modo tiene un suelo y lo que no llega es un error, no un aviso.
 *  directo: vídeo hablado limpio (sin aire muerto, sin muletillas, con subtítulos). animado: además rótulos con
 *  intención (fuente elegida, entrada que no sea solo aparecer) y sonido. ultra: lo mismo, y el tablero lo aprueba el usuario */
type ProblemaP = { codigo: string; gravedad: 'error' | 'aviso'; mensaje: string; arreglo?: string; en?: number; clip?: string };
function puertaModo(o: { modo?: string; pausas?: boolean; muletillas?: boolean; subtitulos?: boolean }, s: any, P: any, f: number, out: ProblemaP[]) {
  const modo = String(o.modo), E = (codigo: string, mensaje: string, arreglo: string, en?: number) => { out.push({ codigo, gravedad: 'error', mensaje, arreglo, ...(en !== undefined ? { en: r3(en) } : {}) }); };
  if (!['directo', 'animado', 'ultra'].includes(modo)) { E('MODO_DESCONOCIDO', `No hay modo «${modo}»`, 'Los modos son directo, animado y ultra'); return { modo, pasa: false, faltan: ['MODO_DESCONOCIDO'] }; }
  const coma = (n: number) => n.toFixed(1).replace('.', ',');
  const pistas: any[] = s.pistas ?? [], clips: any[] = (s.clips ?? []).filter((c: any) => !c.desactivado);
  const pv = pistas.find((p) => p.papel === 'voz' && W.palabrasEn(s, P, p.id).length)?.id ?? pistas.find((p) => W.palabrasEn(s, P, p.id).length)?.id;
  const pal = pv ? W.palabrasEn(s, P, pv) : [];
  if (modo === 'directo' && !pal.length) E('SIN_VOZ', 'El modo directo es para vídeo hablado y aquí no hay voz transcrita', 'lua_texto con accion transcribir. Si no hay voz, usa el modo animado');
  if (pal.length) {
    // el suelo del vídeo hablado: 0,45 s hasta la primera palabra y ninguna pausa de más de 0,9 s (a partir de ahí el subtítulo palabra a palabra se queda quieto)
    if (o.pausas !== false) {
      if (pal[0].start > 0.45) E('ARRANQUE_LENTO', `La primera palabra llega a los ${coma(pal[0].start)} s: el gancho se pierde`, 'lua_texto con accion acortar_pausas, o recorta el principio', 0);
      let n = 0, peor = 0, donde = 0;
      for (let i = 1; i < pal.length; i++) { const g = pal[i].start - pal[i - 1].end; if (g > 0.9) { n++; if (g > peor) { peor = g; donde = pal[i - 1].end; } } }
      if (n) E('PAUSA_LARGA', `Quedan ${n} pausas de más de 0,9 s (la peor, ${coma(peor)} s)`, 'lua_texto con accion acortar_pausas', donde);
    }
    if (o.muletillas !== false) { const m = pal.filter((w) => W.MULETILLAS.has(W.limpiar(w.w.t))); if (m.length) E('MULETILLAS', `Quedan ${m.length} muletillas`, 'lua_texto con accion quitar_muletillas', m[0].start); }
    if (o.subtitulos !== false && !(s.subtitulos ?? []).length) E('SIN_SUBTITULOS', 'Hay voz y no hay subtítulos: mucha gente ve sin sonido', 'lua_texto con accion subtitulos');
  }
  if (modo !== 'directo') {
    for (const p of out) if (['ROTULO_PLANO', 'FINAL_CORTO', 'ZONA_SEGURA', 'TEXTO_FUERA', 'TEXTO_PEQUENO', 'ROTULO_CORTO', 'ENTRADA_SIN_CURVA'].includes(p.codigo)) p.gravedad = 'error';
    const T = clips.filter((c) => typeof c.texto === 'string' && c.texto.trim()).sort((a, b) => a.en - b.en);
    const fuente = (c: any) => String(c.rotulo?.fuente ?? c.estilo ?? 'defecto'), fuentes = new Set(T.map(fuente)), entradas = new Set(T.map((c) => String(c.animTexto?.entra?.tipo ?? 'ninguna')));
    if (!T.length && !pal.length && modo === 'animado') E('NADA_ANIMADO', 'No hay ni rótulos ni voz: no hay nada que animar', 'Pon rótulos del banco de recursos (direccion/recursos)');
    // Un vídeo sobrio con una sola entrada y una sola fuente bien elegidas está bien. Lo que no pasa es lo que nadie eligió
    const A = (codigo: string, mensaje: string, arreglo: string) => { out.push({ codigo, gravedad: 'aviso', mensaje, arreglo }); };
    const sinElegir = T.filter((c) => !c.rotulo?.fuente && !c.estilo);
    if (sinElegir.length) E('FUENTE_SIN_ELEGIR', `${sinElegir.length} rótulos van con la fuente por defecto`, 'Elige la fuente por lo que es la marca (direccion/propuesta)', sinElegir[0].en / f);
    if (T.length >= 3 && entradas.size < 2) { const u = [...entradas][0]; if (u === 'aparecer' || u === 'ninguna') E('SIN_ANIMAR', `Los ${T.length} rótulos solo aparecen`, 'Dales una entrada con intención. Puede ser la misma en todos si es el sistema del vídeo'); else A('POCA_VARIEDAD', `Los ${T.length} rótulos entran igual (${u})`, 'Está bien si es a propósito. Si no, cambia alguna'); }
    if (T.length >= 2 && fuentes.size < 2) A('UNA_SOLA_FUENTE', 'Todos los rótulos llevan la misma fuente', 'Está bien si es a propósito. Un segundo papel (cursiva, mono) suele dar aire');
    if (fuentes.size > 3) E('DEMASIADAS_FUENTES', `Hay ${fuentes.size} fuentes: más de tres se ve desordenado`, 'Quédate con titular, apoyo y, como mucho, una de acento');
    const firma = (c: any) => [fuente(c), c.rotulo?.tam ?? 1, c.transform?.x?.[0]?.[1] ?? 0.5, c.transform?.y?.[0]?.[1] ?? 0.5, c.animTexto?.entra?.tipo ?? ''].join('|');
    for (let i = 2; i < T.length; i++) if (firma(T[i]) === firma(T[i - 1]) && firma(T[i]) === firma(T[i - 2])) { A('TRES_IGUALES', 'Tres rótulos seguidos con la misma fuente, tamaño, sitio y entrada', 'Está bien si es el sistema del vídeo. Si no, cambia uno'); break; }
    const esAudio = (c: any) => pistas.find((p) => p.id === c.pista)?.tipo === 'audio';
    const tieneAudio = clips.some((c) => esAudio(c) && c.recurso) || clips.some((c) => c.recurso && P.recursos?.[String(c.recurso).split('@')[0]]?.tipo === 'video' && !c.silenciado && pal.length);
    if (!tieneAudio) E('SIN_SONIDO', 'No hay voz, música ni efectos', 'Pon una pista de efectos o música. Un vídeo mudo no llega al suelo de este modo');
  }
  // ultra no pide 3D. Pide lo mismo que animado y además que el tablero lo haya aprobado el usuario, que aquí no se puede medir
  const faltan = [...new Set(out.filter((p) => p.gravedad === 'error').map((p) => p.codigo))];
  return { modo, pasa: !faltan.length, faltan };
}

/** Lo nuevo que deja una IA tiene que existir. Un rótulo con un estilo inventado se aceptaba y no se veía */
function comprobarClips(s: SecuenciaP, P: Proyecto, antes: Map<string, string>) {
  const pistas = new Set(s.pistas.map((p) => p.id));
  for (const c of s.clips) {
    if (antes.get(c.id) === `${c.estilo}|${c.pista}|${c.recurso}`) continue;
    if (!pistas.has(c.pista)) throw new ErrorLua('PISTA_DESCONOCIDA', `El clip ${c.id} va en la pista «${c.pista}», que no existe`, `Pistas: ${[...pistas].join(', ')}`);
    if (c.recurso && !P.recursos[c.recurso.split('@')[0]]) throw new ErrorLua('MEDIO_DESCONOCIDO', `El clip ${c.id} usa el medio «${c.recurso}», que no está en el proyecto`, 'Impórtalo con lua_proyecto o usa un rid de lua_ver');
    if (c.estilo && IDS_ESTILOS.size && !IDS_ESTILOS.has(c.estilo)) throw new ErrorLua('ESTILO_DESCONOCIDO', `No hay ningún estilo «${c.estilo}»`, `${proponer(c.estilo, [...IDS_ESTILOS])}. Estilos: ${[...IDS_ESTILOS].join(', ')}`);
    if (!(c.dur > 0) || !(c.en >= 0)) throw new ErrorLua('TIEMPO_MAL', `El clip ${c.id} empieza en ${c.en} y dura ${c.dur} fotogramas`, 'en tiene que ser 0 o más y dur más de 0');
  }
}
function fijadosDe(P: Proyecto) {
  const m = new Map<string, string>();
  for (const s of P.secuencias) for (const c of s.clips) if (esFijado(c)) m.set(c.id, JSON.stringify(c));
  return m;
}
function tocadosDe(antes: Map<string, string>, P: Proyecto) {
  const ahora = new Map<string, Clip>();
  for (const s of P.secuencias) for (const c of s.clips) ahora.set(c.id, c);
  const out: string[] = [];
  for (const [id, j] of antes) {
    const c = ahora.get(id);
    if (!c) out.push(`${id}, que se quitaría`);
    else if (!iguales(JSON.parse(j), c)) out.push(c.texto !== undefined ? `${id} «${c.texto.slice(0, 24)}»` : id);
  }
  return out;
}

/** Espera a que acaben esos trabajos de los modelos (como mucho 10 min) y a que su resultado entre en el proyecto */
async function esperarModelos(ids?: string[], max = 600) {
  const t0 = Date.now();
  while (Date.now() - t0 < max * 1000) {
    const T = trabajosModelos().filter((t) => !ids || ids.includes(t.id));
    if (T.every((t) => t.estado === 'hecho' || t.estado === 'error') && (!ids || T.length >= ids.length)) { await new Promise((r) => setTimeout(r, 400)); return T; }
    await new Promise((r) => setTimeout(r, 700));
  }
  throw new ErrorLua('MODELOS_LENTOS', 'Los modelos siguen trabajando después de 10 minutos', 'Mira trabajos() y espera');
}

// ---- la ayuda, que sale del propio código para no quedarse vieja ---------------------------------------------------

const TEMAS: Record<string, () => string> = {
  operaciones: () => `Operaciones. Todo cambio va en hacer('qué hice', (s, P) => { … }). s es la secuencia, P el proyecto. Los tiempos dentro van en fotogramas (segundosAFotogramas). Si la función lanza un error no cambia nada.
Funciones de op: ${Object.keys(op).filter((k) => typeof (op as any)[k] === 'function').slice(0, 80).join(', ')}.
Un clip tiene id, pista, en y dur (fotogramas), recurso y desde ([num, den] segundos de la fuente) si es un medio, texto y estilo si es un rótulo, forma si es una forma, ajuste si es una capa de ajuste, efectos [{ tipo, intensidad, p }] y transform { x, y, escala, rot, opacidad } con claves [[fotograma, valor]].`,
  efectos: () => `Efectos (tipo, para qué, parámetros con su valor por defecto):\n${EFECTOS_VISIBLES.map((e) => `- ${e.id}: ${e.explica}${e.params?.length ? `. ${e.params.map((p) => `${p.id}=${p.defecto}`).join(' ')}` : ''}`).join('\n')}\nSe ponen en clip.efectos como { tipo, intensidad, p: { param: [[0, valor]] } }.`,
  formas: () => `Formas (clips de una pista de texto sin texto, con forma): ${FORMAS.map((f) => `${f.id} (${f.explica}) ${JSON.stringify(f.forma)}`).join('; ')}.`,
  rotulos: () => `Rótulos. Un clip con texto y estilo (un estilo de Lua, como anton_impacto). Lo que cambia el aspecto va en clip.rotulo: color, fuente (ruta, «montaxe/Archivo-Estrecha-Negra.ttf»), tam, alinear, anclar, degradado (color de abajo), inclinar (grados), espaciado, contorno { px, color }, contorno2 { px, color }, extrusion { px, angulo, color, degradado }, sombra { dx, dy, blur, alpha, color }, anchoMax (fracción del ancho), separacion y ultima { … } para la última línea. Los píxeles van con 1080 de alto.`,
  errores: () => `Errores. Cada error trae codigo, mensaje y arreglo. Haz lo que dice el arreglo. Si dice «¿Querías decir…?», usa ese nombre. No inventes nombres de campos: pide ayuda('rotulos') o ayuda('efectos').`,
  calidad: () => `Calidad. Antes de dar algo por bueno: revisar() mide lo que se puede medir, mirar({ segundos }) enseña los fotogramas (pide los del golpe y uno asentado por entrada) y exportar() devuelve la sonoridad (el objetivo es −14 LUFS y menos de −1 dBTP). Mira siempre la hoja de contacto antes de exportar. Para vídeos de producto, reels o anuncios, la dirección (ideas, tablero, rótulos que no sean planos) está en el tema direccion de lua_ayuda. revisar() avisa además de ROTULO_CORTO, ROTULO_LARGO, ROTULO_PLANO, ENTRADA_SIN_CURVA, ZONA_SEGURA (solo en vertical), FINAL_CORTO y TODO_A_LA_VEZ.`,
};

function ayuda(tema?: string) {
  if (tema) {
    const t = TEMAS[tema];
    if (!t) throw new ErrorLua('TEMA_DESCONOCIDO', `No hay ayuda de «${tema}»`, proponer(tema, Object.keys(TEMAS)));
    return t();
  }
  return `Lua es un editor de vídeo con línea de tiempo, el mismo que el usuario maneja a mano. Lo que cambias aparece en su pantalla y entra en su historial como de la IA. Cada uno deshace lo suyo: tu deshacer() no toca lo del usuario. Para probar sin tocar su proyecto, ensayar(async (api) => …) trabaja sobre una copia. Lo que el usuario fijó a mano no se toca salvo que te lo pida (hacer(et, fn, { fijados: true })).
Cómo trabajar, de lo más rápido a lo más fino:
1) ver() para saber qué hay (una tabla corta). 2) texto, audio, biblioteca e imagen para la voz, el sonido, la música y las fotos. 3) hacer() con las operaciones para todo lo demás. 4) revisar() y mirar({ segundos }) antes de dar nada por bueno. 5) exportar().
Temas de ayuda: ${Object.keys(TEMAS).join(', ')}.`;
}
