// Lua · lo que la IA de fuera puede hacer además de la línea de tiempo. La IA llega a todo
// lo que una persona puede hacer en la app: la voz y el texto, el sonido, la biblioteca y las fotos. Son las mismas llamadas al
// servidor y las mismas funciones que usa la interfaz, con su deshacer. Lo largo (transcribir, mejorar la voz, bajar
// de YouTube, medir una foto en 3D) se espera aquí, así la IA recibe el resultado y no tiene que vigilar nada.
import { api } from '../api';
import type { Proyecto, SecuenciaP } from '../proyecto/modelo';
import * as W from '../proyecto/palabras';
import { ErrorLua } from '../proyecto/errores';
import { MOVIMIENTOS_3D, type Movimiento3D } from '../motor/foto3d';

type HacerIA = <T>(et: string, fn: (s: SecuenciaP, P: Proyecto) => T) => T;
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const r2 = (x: number) => Math.round(x * 100) / 100;
/** sin mayúsculas ni tildes, para buscar como escribe la gente («transición» encuentra «transicion») */
const sin = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Espera a un trabajo del servidor: pide `lista` hasta que el de `id` acabe. Devuelve el trabajo final */
async function esperar<T extends { id: string; estado: string; error?: string | null }>(lista: string, id: string, max = 30 * 60_000): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const L = await api<{ trabajos: T[] }>(lista);
    const x = L.trabajos.find((t) => t.id === id);
    if (!x) throw new ErrorLua('TRABAJO_PERDIDO', 'El trabajo ya no está en el servidor', 'Vuelve a pedirlo');
    if (x.estado === 'error') throw new ErrorLua('TRABAJO_FALLO', String(x.error ?? 'falló'), 'Mira el mensaje y prueba otra vez');
    if (['hecho', 'parado'].includes(x.estado)) return x;
    if (Date.now() - t0 > max) throw new ErrorLua('TARDA', 'Tarda demasiado', 'Mira lua_trabajos y vuelve a mirar luego');
    await dormir(1000);
  }
}

export function masApi(o: { P: () => Proyecto; hacer: HacerIA; ensayo?: boolean }) {
  const sec = () => o.P().secuencias[0];
  const fps = () => { const q = sec().formato.fps; return q[0] / q[1]; };
  const fuera = (que: string) => { if (o.ensayo) throw new ErrorLua('EN_ENSAYO', `En un ensayo no se puede ${que}`, 'Hazlo fuera del ensayo'); };
  /** la pista de voz: la pedida, o la primera con voz transcrita, o la primera de voz */
  const pistaVoz = (id?: string) => {
    const s = sec(), P = o.P();
    if (id) { if (!s.pistas.some((p) => p.id === id)) throw new ErrorLua('PISTA_DESCONOCIDA', `No hay pista ${id}`, `Pistas: ${s.pistas.map((p) => p.id).join(', ')}`); return id; }
    const voz = s.pistas.filter((p) => p.tipo === 'audio' && p.papel === 'voz');
    const p = voz.find((q) => W.palabrasEn(s, P, q.id).length) ?? voz[0] ?? s.pistas.find((q) => q.tipo === 'audio' && W.palabrasEn(s, P, q.id).length);
    if (!p) throw new ErrorLua('SIN_VOZ', 'No hay una pista de voz', 'Pon el vídeo con su sonido en la principal o una pista de voz');
    return p.id;
  };
  // la energía de la voz de cada medio, para que los cortes caigan en las pausas como los del usuario
  const energias = new Map<string, ReturnType<typeof W.leerEnergia> | null>();
  const cargarEnergias = async (pid: string) => {
    const rids = [...new Set(W.palabrasEn(sec(), o.P(), pid).map((w) => w.rid))];
    for (const r of rids) if (!energias.has(r)) {
      try { energias.set(r, W.leerEnergia(await api<{ paso: number; suelo: number; db120: string }>(`/api/recurso/${r}/energia`))); } catch { energias.set(r, null); }
    }
    return (rid: string) => energias.get(rid) ?? undefined;
  };

  const texto = {
    /** Transcribe la voz de un medio, o de todos los que suenan y no la tienen. idioma es, gl, en… */
    async transcribir(q: { rid?: string; idioma?: string } = {}) {
      fuera('transcribir');
      const P = o.P();
      const rids = q.rid ? [q.rid] : Object.entries(P.recursos).filter(([r, x]) => x.tipo !== 'imagen' && x.medidas?.tiene_audio !== false && !P.transcripciones?.[r]).map(([r]) => r);
      const hechos: string[] = [];
      for (const rid of rids) {
        if (!o.P().recursos[rid]) throw new ErrorLua('MEDIO_DESCONOCIDO', `No hay medio ${rid}`, 'Mira los medios con lua_ver');
        let e = await api<{ hecho?: boolean; error?: string; transcripcion?: unknown }>(`/api/recurso/${rid}/transcribir`, { idioma: q.idioma ?? 'es' });
        const t0 = Date.now();
        while (!e.hecho) {
          if (e.error) throw new ErrorLua('TRANSCRIBIR_FALLO', `No se pudo transcribir ${rid}: ${String(e.error).slice(-200)}`, 'Prueba otra vez o con otro idioma');
          if (Date.now() - t0 > 40 * 60_000) throw new ErrorLua('TARDA', 'La transcripción tarda demasiado', 'Vuelve a pedirla luego');
          await dormir(1500);
          e = await api(`/api/recurso/${rid}/transcripcion`);
        }
        if (!e.transcripcion) e = await api(`/api/recurso/${rid}/transcripcion`);
        const T = e.transcripcion;
        if (!T) throw new ErrorLua('SIN_PALABRAS', `La transcripción de ${rid} acabó sin palabras`, 'Comprueba que el medio tiene voz');
        o.hacer('Transcripción', (_s, PP) => { PP.transcripciones = { ...(PP.transcripciones ?? {}), [rid]: T as never }; });
        hechos.push(rid);
      }
      return { transcritos: hechos, ya_estaban: Object.keys(o.P().transcripciones ?? {}).filter((r) => !hechos.includes(r)) };
    },
    /** Lo que se dice en la pista de voz, en frases con su tiempo en la secuencia (segundos). Con desde y hasta, solo
     *  ese tramo. Las palabras llevan su número (n) para quitar o devolver palabras sueltas */
    leer(q: { pista?: string; desde?: number; hasta?: number; palabras?: boolean } = {}) {
      const pid = pistaVoz(q.pista), L = W.palabrasEn(sec(), o.P(), pid);
      const dentro = L.map((w, n) => ({ w, n })).filter(({ w }) => (q.desde === undefined || w.start >= q.desde) && (q.hasta === undefined || w.start < q.hasta));
      const frases: { desde: number; hasta: number; texto: string }[] = [];
      let act: { desde: number; hasta: number; partes: string[] } | null = null;
      for (const { w } of dentro) {
        if (!act) act = { desde: r2(w.start), hasta: r2(w.end), partes: [] };
        act.partes.push(w.w.t.trim()); act.hasta = r2(w.end);
        if (/[.?!…]$/.test(w.w.t.trim()) || act.partes.length >= 24) { frases.push({ desde: act.desde, hasta: act.hasta, texto: act.partes.join(' ') }); act = null; }
      }
      if (act) frases.push({ desde: act.desde, hasta: act.hasta, texto: act.partes.join(' ') });
      return { pista: pid, frases, ...(q.palabras ? { palabras: dentro.map(({ w, n }) => `${n}:${w.w.t.trim()}@${r2(w.start)}`) } : {}) };
    },
    /** Dónde se dice algo en la secuencia (sin mayúsculas ni tildes) */
    buscar(q: { frase: string; pista?: string }) {
      if (!q?.frase?.trim()) throw new ErrorLua('FALTA_FRASE', 'No has dicho qué buscar', 'Pon lo que se dice en frase');
      const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
      const pid = pistaVoz(q.pista), L = W.palabrasEn(sec(), o.P(), pid), f = norm(q.frase).split(' ');
      const out: { desde: number; hasta: number; contexto: string }[] = [];
      for (let i = 0; i + f.length <= L.length; i++) {
        if (f.every((p, k) => norm(L[i + k].w.t) === p)) out.push({ desde: r2(L[i].start), hasta: r2(L[i + f.length - 1].end),
          contexto: L.slice(Math.max(0, i - 5), i + f.length + 5).map((w) => w.w.t.trim()).join(' ') });
      }
      return { pista: pid, veces: out.length, donde: out.slice(0, 30) };
    },
    /** Subtítulos de la voz que siguen a los cortes. estilo: uno de los de subtítulos (lua_ayuda rotulos) */
    subtitulos(q: { estilo?: string; pista?: string } = {}) {
      const pid = pistaVoz(q.pista);
      if (!W.palabrasEn(sec(), o.P(), pid).length) throw new ErrorLua('SIN_TRANSCRIPCION', 'La voz no está transcrita', 'Usa lua_texto con accion transcribir');
      const pista = o.hacer('Crear subtítulos', (s) => W.crearSubtitulos(s, pid, q.estilo ?? 'mayusculas'));
      if (q.estilo) o.hacer('Estilo de los subtítulos', (s) => W.cambiarEstiloSubtitulos(s, pista, q.estilo!));
      return { pista };
    },
    /** Quita las muletillas (eh, em, mm…) de la voz, cortando en las pausas */
    async quitarMuletillas(q: { pista?: string } = {}) {
      const pid = pistaVoz(q.pista), en = await cargarEnergias(pid);
      const claves = W.palabrasEn(sec(), o.P(), pid).filter((x) => W.MULETILLAS.has(W.limpiar(x.w.t))).map((x) => x.clave);
      if (!claves.length) return { quitadas: 0 };
      o.hacer(`Quitar ${claves.length} muletillas`, (s, P) => W.quitarPalabras(s, P, pid, claves, en as never, true));
      return { quitadas: claves.length };
    },
    /** Acorta las pausas largas de la voz. mas: lo que se deja de pausa, en segundos (0,3 por defecto) */
    async acortarPausas(q: { pista?: string; mas?: number } = {}) {
      const pid = pistaVoz(q.pista), en = await cargarEnergias(pid);
      const n = W.pausasLargas(sec(), o.P(), pid, en as never, q.mas ?? 0.3).length;
      if (!n) return { acortadas: 0 };
      o.hacer(`Acortar ${n} pausas`, (s, P) => W.acortarPausas(s, P, pid, en as never, q.mas ?? 0.3));
      return { acortadas: n };
    },
    /** Quita lo que se dice entre desde y hasta (segundos de la secuencia), o las palabras por su número (leer con palabras) */
    async quitar(q: { desde?: number; hasta?: number; palabras?: number[]; pista?: string }) {
      const pid = pistaVoz(q.pista), en = await cargarEnergias(pid), L = W.palabrasEn(sec(), o.P(), pid);
      const sel = q.palabras?.length ? q.palabras.map((n) => L[n]).filter(Boolean) : L.filter((w) => q.desde !== undefined && q.hasta !== undefined && w.start >= q.desde && w.end <= q.hasta);
      if (!sel.length) throw new ErrorLua('NADA_QUE_QUITAR', 'No hay palabras en ese tramo', 'Mira el texto con lua_texto accion leer');
      o.hacer(`Quitar ${sel.length} palabras`, (s, P) => W.quitarPalabras(s, P, pid, sel.map((w) => w.clave), en as never));
      return { quitadas: sel.length, texto: sel.map((w) => w.w.t.trim()).join(' ') };
    },
  };

  const audio = {
    /** Los modos de la mejora de voz y si está instalada */
    modos: () => api<{ disponible: boolean; modos: { id: string; nombre: string; resumen?: string }[] }>('/api/mejora_voz'),
    /** Mejora la voz de un medio o de todos los de una pista con un modo, o la deja original (modo null) */
    async mejorarVoz(q: { rid?: string; pista?: string; modo: string | null }) {
      fuera('mejorar la voz');
      const s = sec();
      const rids = q.rid ? [q.rid] : [...new Set(s.clips.filter((c) => c.pista === pistaVoz(q.pista) && c.recurso).map((c) => c.recurso!))];
      if (!rids.length) throw new ErrorLua('SIN_VOZ', 'No hay tomas de voz', 'Di el medio con rid');
      if (q.modo) for (const rid of rids) {
        const T = await api<{ id: string; estado: string; error?: string | null }>('/api/mejora_voz/mejorar', { rid, modo: q.modo });
        if (T.estado !== 'hecho') await esperar('/api/mejora_voz/trabajos', T.id);
      }
      o.hacer(q.modo ? `Mejora de voz ${q.modo}` : 'Voz original', (_s, P) => { for (const r of rids) { const R = P.recursos[r]; if (!R) continue; if (q.modo) R.mejoraVoz = q.modo; else delete R.mejoraVoz; } });
      return { medios: rids, modo: q.modo };
    },
  };

  const biblioteca = {
    /** La música de la biblioteca. Con q, las que se llaman así; con descripcion, ordenadas por cómo suenan */
    async musica(q: { q?: string; descripcion?: string; n?: number } = {}) {
      const L = await api<{ piezas: { ruta: string; nombre: string; duracion?: number; tempo?: number; origen?: { titulo?: string } }[] }>('/api/musica');
      let piezas = L.piezas;
      if (q.descripcion) {
        const r = await api<{ orden?: { ruta: string; parecido?: number }[]; rutas?: string[] }>('/api/musica/describir', { texto: q.descripcion });
        const orden = (r.orden?.map((x) => x.ruta) ?? r.rutas ?? []);
        piezas = orden.map((ru) => piezas.find((p) => p.ruta === ru)).filter(Boolean) as typeof piezas;
      } else if (q.q) piezas = piezas.filter((p) => sin(`${p.nombre} ${p.origen?.titulo ?? ''}`).includes(sin(q.q!)));
      return piezas.slice(0, q.n ?? 15).map((p) => ({ ruta: p.ruta, nombre: p.origen?.titulo || p.nombre, segundos: p.duracion ? r2(p.duracion) : undefined, tempo: p.tempo }));
    },
    /** Los sonidos (golpes, transiciones, ambientes) por grupos, con sus variantes y su punto de golpe (sync, segundos).
     *  Con q, filtrados. Para ponerlos, lua_hacer con un clip de audio cuya ruta sea la de la variante */
    async sonidos(q: { q?: string; n?: number } = {}) {
      type V = { id: string; ruta: string; etiqueta: string; duracion?: number; sync: number; volumen: number; buscar: string };
      const L = await api<{ grupos: { nombre: string; uso: string; variantes: V[] }[] }>('/api/sonidos');
      const t = q.q ? sin(q.q) : undefined;
      const gs = L.grupos.filter((g) => !t || sin(`${g.nombre} ${g.uso}`).includes(t) || g.variantes.some((v) => sin(v.buscar).includes(t)));
      return gs.slice(0, q.n ?? 20).map((g) => ({ nombre: g.nombre, uso: g.uso,
        variantes: g.variantes.slice(0, 4).map((v) => ({ ruta: v.ruta, etiqueta: v.etiqueta, segundos: v.duracion ? r2(v.duracion) : undefined, golpe: v.sync, volumen_db: v.volumen })) }));
    },
    /** Las imágenes guardadas en la biblioteca */
    async imagenes(q: { q?: string; n?: number } = {}) {
      const L = await api<{ imagenes: { ruta: string; nombre: string; carpeta?: string; nota?: string }[] }>('/api/imagenes');
      return L.imagenes.filter((x) => !q.q || sin(`${x.nombre} ${x.carpeta ?? ''} ${x.nota ?? ''}`).includes(sin(q.q!))).slice(0, q.n ?? 30);
    },
    /** Busca en YouTube (texto) o mira un enlace (url) */
    async youtube(q: { texto?: string; url?: string }) {
      if (q.url) return [await api('/api/youtube/info', { url: q.url })];
      return (await api<{ resultados: unknown[] }>('/api/youtube/buscar', { texto: q.texto ?? '', n: 6 })).resultados;
    },
    /** Baja de YouTube a la biblioteca: música en FLAC o, con video, el vídeo en MP4. desde y hasta, un tramo. Espera */
    async bajar(q: { url: string; video?: boolean; desde?: string; hasta?: string; titulo?: string }) {
      fuera('bajar');
      const T = await api<{ id: string; estado: string }>('/api/youtube/bajar', { url: q.url, video: !!q.video, desde: q.desde, hasta: q.hasta, titulo: q.titulo });
      const F = T.estado === 'hecho' ? T as { archivos?: string[] } : await esperar<{ id: string; estado: string; archivos?: string[] }>('/api/youtube/trabajos', T.id);
      return { archivos: F.archivos ?? [], siguiente: 'Para usarlo, lua_proyecto accion importar con esas rutas' };
    },
  };

  const imagen = {
    /** Foto en 3D: la cámara se mueve dentro de una foto. La primera vez mide la foto (unos segundos). movimiento:
     *  acercar, alejar, izquierda, derecha, subir, bajar, orbita, vertigo o quieta. Sin movimiento, quita el 3D */
    async foto3d(q: { clip: string; movimiento?: Movimiento3D | null; cantidad?: number; foco?: 'sujeto' | 'cerca' | 'lejos' | 'cambio'; desenfoque?: number; suave?: number }) {
      const s = sec(), c = s.clips.find((x) => x.id === q.clip);
      if (!c?.recurso) throw new ErrorLua('CLIP_DESCONOCIDO', `No hay clip ${q.clip}`, 'Mira los clips con lua_ver');
      const R = o.P().recursos[c.recurso];
      if (R?.tipo !== 'imagen') throw new ErrorLua('NO_ES_FOTO', 'La foto en 3D es para clips de imagen', 'Elige un clip de foto');
      if (q.movimiento === null) { o.hacer('Foto plana', (sq) => { const x = sq.clips.find((k) => k.id === q.clip); if (x) delete x.foto3d; }); return { foto3d: false }; }
      if (q.movimiento && !MOVIMIENTOS_3D.some((m) => m[0] === q.movimiento)) throw new ErrorLua('MOVIMIENTO', `No hay movimiento ${q.movimiento}`, `Movimientos: ${MOVIMIENTOS_3D.map((m) => m[0]).join(', ')}`);
      let g = R.foto3d;
      if (!g) {
        fuera('medir una foto');
        const T = await api<{ id: string; huella: string; estado: string; info: { sujeto: number } | null }>('/api/foto3d/preparar', { ruta: R.ruta });
        const F = T.estado === 'hecho' ? T : await esperar<typeof T & { error?: string | null }>('/api/foto3d/trabajos', T.id, 15 * 60_000);
        g = { huella: F.huella, sujeto: F.info!.sujeto, v: Date.now() };
      }
      const geo = g;
      o.hacer('Foto en 3D', (sq, P) => {
        const RR = P.recursos[c.recurso!]; if (RR && !RR.foto3d) RR.foto3d = geo;
        const x = sq.clips.find((k) => k.id === q.clip); if (!x) return;
        const a = x.foto3d ?? { mov: 'acercar' as Movimiento3D, cantidad: 0.5, foco: 'sujeto' as const, desenfoque: 0, suave: 0.6 };
        x.foto3d = { ...a, ...(q.movimiento ? { mov: q.movimiento } : {}), ...(q.cantidad !== undefined ? { cantidad: Math.max(0, Math.min(1, q.cantidad)) } : {}),
          ...(q.foco ? { foco: q.foco } : {}), ...(q.desenfoque !== undefined ? { desenfoque: Math.max(0, Math.min(1, q.desenfoque)) } : {}), ...(q.suave !== undefined ? { suave: q.suave } : {}) };
      });
      return { clip: q.clip, foto3d: o.P().secuencias[0].clips.find((k) => k.id === q.clip)?.foto3d };
    },
    /** Amplía una foto pequeña (Real-ESRGAN, en este ordenador). Devuelve la ruta de la ampliada */
    async ampliar(q: { ruta: string }) {
      fuera('ampliar');
      return api('/api/imagenes/ampliar', { ruta: q.ruta });
    },
  };

  return { texto, audio, biblioteca, imagen, fps };
}
