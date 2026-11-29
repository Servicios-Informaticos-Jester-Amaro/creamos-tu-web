/**
 * Conversaciones del chat privado.
 *
 * Dos modos, sin que los componentes se enteren:
 *
 *   SERVIDOR  hay VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY
 *             -> escribe en Supabase, cualquier dispositivo ve el hilo
 *
 *   LOCAL     faltan las variables o la base no responde
 *             -> usa localStorage, como antes
 *
 * Cada conversacion es independiente: 50 clientes = 50 hilos vivos.
 */

import { baseDisponible, supabase } from './supabase';

export type Autor = 'cliente' | 'cerebro';

export interface Mensaje {
  id: string;
  autor: Autor;
  texto: string;
  ts: number;
}

export interface Conversacion {
  /** lead_id con el que entro el cliente (viene del enlace del Partner) */
  lead: string;
  /** nombre o etiqueta visible en el panel */
  titulo: string;
  mensajes: Mensaje[];
  creada: number;
  actualizada: number;
}

const CLAVE = 'ctw_conversaciones_v1';
const CLAVE_ACTIVA = 'ctw_conversacion_activa';

/* ------------------------------------------------------------------ */
/* Modo local (respaldo)                                              */
/* ------------------------------------------------------------------ */

function leerTodas(): Record<string, Conversacion> {
  try {
    const crudo = localStorage.getItem(CLAVE);
    if (!crudo) return {};
    const datos = JSON.parse(crudo);
    return typeof datos === 'object' && datos !== null ? datos : {};
  } catch {
    return {};
  }
}

function guardarTodas(todas: Record<string, Conversacion>): void {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(todas));
  } catch {
    /* cuota llena o modo privado: la conversacion sigue en memoria */
  }
}

/* ------------------------------------------------------------------ */
/* Identificadores                                                     */
/* ------------------------------------------------------------------ */

/** Genera un lead_id con el mismo formato que usa el Recepcionista: L-AAAAMMDD-HHMM-XXXX */
export function nuevoLeadId(): string {
  const d = new Date();
  const dos = (n: number) => String(n).padStart(2, '0');
  const fecha = `${d.getUTCFullYear()}${dos(d.getUTCMonth() + 1)}${dos(d.getUTCDate())}`;
  const hora = `${dos(d.getUTCHours())}${dos(d.getUTCMinutes())}`;
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let azar = '';
  for (let i = 0; i < 4; i++) {
    azar += alfabeto[Math.floor(Math.random() * alfabeto.length)];
  }
  return `L-${fecha}-${hora}-${azar}`;
}

/** Valida el formato del lead_id que llega por la URL. */
export function leadValido(lead: string): boolean {
  return /^L-\d{8}-\d{4}-[A-Z0-9]{4}$/.test(lead);
}

/* ------------------------------------------------------------------ */
/* Lectura                                                             */
/* ------------------------------------------------------------------ */

interface FilaMensaje {
  id: number;
  lead_id: string;
  autor: Autor;
  texto: string;
  creada: string;
}

/** Trae el hilo completo desde Supabase. Devuelve null si falla. */
async function leerDeBase(lead: string): Promise<Conversacion | null> {
  if (!supabase) return null;

  const { data: cabecera, error: errCab } = await supabase
    .from('conversaciones')
    .select('lead_id, titulo, creada, actualizada')
    .eq('lead_id', lead)
    .maybeSingle();

  if (errCab) return null;

  if (!cabecera) {
    // El cliente entro con un enlace que aun no existe en la base.
    return null;
  }

  const { data: filas, error: errMsg } = await supabase
    .from('mensajes')
    .select('id, lead_id, autor, texto, creada')
    .eq('lead_id', lead)
    .order('creada', { ascending: true });

  if (errMsg) return null;

  const mensajes: Mensaje[] = (filas as FilaMensaje[] | null ?? []).map((f) => ({
    id: String(f.id),
    autor: f.autor,
    texto: f.texto,
    ts: new Date(f.creada).getTime(),
  }));

  return {
    lead: cabecera.lead_id,
    titulo: cabecera.titulo,
    mensajes,
    creada: new Date(cabecera.creada).getTime(),
    actualizada: new Date(cabecera.actualizada).getTime(),
  };
}

/** Obtiene la conversacion: primero la base, luego el navegador. */
export async function obtenerConversacionRemota(lead: string): Promise<Conversacion | null> {
  if (baseDisponible) {
    const deBase = await leerDeBase(lead);
    if (deBase) return deBase;
  }
  return leerTodas()[lead] ?? null;
}

/* ------------------------------------------------------------------ */
/* Escritura                                                           */
/* ------------------------------------------------------------------ */

/** Crea la conversacion con el saludo del cerebro. */
export async function crearConversacionRemota(
  lead: string,
  saludo: string,
): Promise<Conversacion> {
  const ahora = Date.now();

  if (baseDisponible && supabase) {
    const { error: errCab } = await supabase
      .from('conversaciones')
      .insert({ lead_id: lead, titulo: 'Visitante', origen: 'chat' });

    // 23505 = ya existe: el cliente recargo la pagina, no es un error.
    if (!errCab || errCab.code === '23505') {
      const { data: fila, error: errMsg } = await supabase
        .from('mensajes')
        .insert({ lead_id: lead, autor: 'cerebro', texto: saludo })
        .select('id, creada')
        .maybeSingle();

      if (!errMsg && fila) {
        return {
          lead,
          titulo: 'Visitante',
          mensajes: [
            { id: String(fila.id), autor: 'cerebro', texto: saludo, ts: new Date(fila.creada).getTime() },
          ],
          creada: ahora,
          actualizada: ahora,
        };
      }
    }
    // Si algo fallo, caemos al modo local mas abajo.
  }

  return crearConversacion(lead, saludo);
}

/**
 * Agrega un mensaje. Devuelve la conversacion actualizada o null.
 * `tituloSugerido` lo usa el detector de nombres para el panel.
 */
export async function agregarMensajeRemoto(
  lead: string,
  autor: Autor,
  texto: string,
  tituloSugerido?: string | null,
): Promise<Conversacion | null> {
  if (baseDisponible && supabase) {
    const { data: fila, error } = await supabase
      .from('mensajes')
      .insert({ lead_id: lead, autor, texto })
      .select('id, creada')
      .maybeSingle();

    if (!error && fila) {
      const parche: Record<string, unknown> = { actualizada: new Date().toISOString() };
      if (tituloSugerido) parche.titulo = tituloSugerido;

      await supabase.from('conversaciones').update(parche).eq('lead_id', lead);

      const completa = await leerDeBase(lead);
      if (completa) return completa;
    }
    // Si fallo, escribimos tambien en local para no perder el texto.
  }

  return agregarMensaje(lead, autor, texto);
}

/** Lista de conversaciones para el panel: primero la base, luego el navegador. */
export async function listarConversacionesRemotas(): Promise<Conversacion[]> {
  if (baseDisponible && supabase) {
    const { data, error } = await supabase
      .from('conversaciones')
      .select('lead_id, titulo, creada, actualizada')
      .order('actualizada', { ascending: false })
      .limit(200);

    if (!error && data) {
      return data.map((c) => ({
        lead: c.lead_id,
        titulo: c.titulo,
        mensajes: [],
        creada: new Date(c.creada).getTime(),
        actualizada: new Date(c.actualizada).getTime(),
      }));
    }
  }
  return listarConversaciones();
}

/* ------------------------------------------------------------------ */
/* Modo local (compatibilidad con el codigo anterior)                  */
/* ------------------------------------------------------------------ */

export function obtenerConversacion(lead: string): Conversacion | null {
  return leerTodas()[lead] ?? null;
}

export function crearConversacion(lead: string, saludo: string): Conversacion {
  const ahora = Date.now();
  const conv: Conversacion = {
    lead,
    titulo: 'Visitante',
    mensajes: [{ id: `${ahora}-apertura`, autor: 'cerebro', texto: saludo, ts: ahora }],
    creada: ahora,
    actualizada: ahora,
  };
  const todas = leerTodas();
  todas[lead] = conv;
  guardarTodas(todas);
  return conv;
}

export function agregarMensaje(lead: string, autor: Autor, texto: string): Conversacion | null {
  const todas = leerTodas();
  const conv = todas[lead];
  if (!conv) return null;

  const ts = Date.now();
  conv.mensajes.push({ id: `${ts}-${autor}`, autor, texto, ts });
  conv.actualizada = ts;

  if (autor === 'cliente' && conv.titulo === 'Visitante') {
    const nombre = detectarNombre(texto);
    if (nombre) conv.titulo = nombre;
  }

  todas[lead] = conv;
  guardarTodas(todas);
  return conv;
}

export function listarConversaciones(): Conversacion[] {
  return Object.values(leerTodas()).sort((a, b) => b.actualizada - a.actualizada);
}

export function marcarActiva(lead: string): void {
  try {
    localStorage.setItem(CLAVE_ACTIVA, lead);
  } catch {
    /* ignorado */
  }
}

export function conversacionActiva(): string | null {
  try {
    return localStorage.getItem(CLAVE_ACTIVA);
  } catch {
    return null;
  }
}

/**
 * Deteccion simple del nombre: "me llamo Juan", "soy Juan Perez",
 * o un primer mensaje corto que parece solo un nombre.
 * No pretende ser perfecto: es solo la etiqueta del panel.
 */
export function detectarNombre(texto: string): string | null {
  const limpio = texto.trim().replace(/[.,!¡¿?]/g, '');
  const patrones = [
    /(?:me llamo|mi nombre es|soy)\s+([A-Za-zÁÉÍÓÚÑáéíóúñ]+(?:\s+[A-Za-zÁÉÍÓÚÑáéíóúñ]+)?)/i,
  ];
  for (const p of patrones) {
    const m = limpio.match(p);
    if (m && m[1]) return capitalizar(m[1]);
  }
  if (limpio.length <= 30 && limpio.split(/\s+/).length <= 3 && /^[A-Za-zÁÉÍÓÚÑáéíóúñ\s]+$/.test(limpio)) {
    return capitalizar(limpio);
  }
  return null;
}

function capitalizar(s: string): string {
  return s
    .toLowerCase()
    .split(/\s+/)
    .map((p) => (p ? p[0].toUpperCase() + p.slice(1) : p))
    .join(' ');
}

/* ------------------------------------------------------------------ */
/* Fechas en hora de Venezuela                                         */
/* ------------------------------------------------------------------ */

/** Devuelve la clave de dia en hora de Venezuela (para separar "Hoy" / "Ayer"). */
export function diaDe(ts: number): string {
  const d = new Date(ts);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/** Hora corta HH:MM en hora de Venezuela. */
export function horaDe(ts: number): string {
  return new Intl.DateTimeFormat('es-VE', {
    timeZone: 'America/Caracas',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(ts));
}

/** Etiqueta del separador: "Hoy", "Ayer" o la fecha larga. */
export function etiquetaDia(clave: string): string {
  const hoy = diaDe(Date.now());
  const ayer = diaDe(Date.now() - 86400000);
  if (clave === hoy) return 'Hoy';
  if (clave === ayer) return 'Ayer';
  const [a, m, d] = clave.split('-');
  return `${d}/${m}/${a}`;
}
