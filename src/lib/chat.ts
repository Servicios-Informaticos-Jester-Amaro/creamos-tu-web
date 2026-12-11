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
/* Token secreto del hilo (paso 5, 2026-12-11)                         */
/*                                                                     */
/* La clave publica de Supabase ya NO da acceso a las tablas. Para     */
/* leer o escribir hay que mandar el chat_token, que lo emite la base  */
/* al crear el hilo y solo se muestra a quien lo creo.                 */
/* Se guarda en localStorage porque el enlace pasa por el formulario   */
/* y puede volver sin el.                                              */
/* ------------------------------------------------------------------ */

const CLAVE_TOKENS = 'ctw_chat_tokens_v1';

function leerTokens(): Record<string, string> {
  try {
    const crudo = localStorage.getItem(CLAVE_TOKENS);
    if (!crudo) return {};
    const datos = JSON.parse(crudo);
    return typeof datos === 'object' && datos !== null ? datos : {};
  } catch {
    return {};
  }
}

export function guardarToken(lead: string, token: string): void {
  try {
    const todos = leerTokens();
    todos[lead] = token;
    localStorage.setItem(CLAVE_TOKENS, JSON.stringify(todos));
  } catch {
    /* modo privado: el token vive solo en la URL */
  }
}

export function tokenDe(lead: string): string | null {
  return leerTokens()[lead] ?? null;
}

/** Marca de "no hay acceso": distinta de "fallo de red". */
export class SinAcceso extends Error {
  constructor() {
    super('sin acceso a este hilo');
    this.name = 'SinAcceso';
  }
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
/** Trae el hilo con lead + token. Lanza SinAcceso si el token no vale. */
async function leerDeBase(lead: string, token: string): Promise<Conversacion | null> {
  if (!supabase) return null;

  const { data, error } = await supabase.rpc('chat_hilo', {
    p_lead: lead,
    p_token: token,
  });

  // 42501 = la base nego el acceso: el llamador no tiene el token.
  if (error) {
    if ((error as { code?: string }).code === '42501') throw new SinAcceso();
    return null;
  }

  const filas = (data as FilaMensaje[] | null) ?? [];
  const mensajes: Mensaje[] = filas.map((f) => ({
    id: String(f.id),
    autor: f.autor,
    texto: f.texto,
    ts: new Date(f.creada).getTime(),
  }));

  return {
    lead,
    titulo: 'Visitante',
    mensajes,
    creada: mensajes[0]?.ts ?? Date.now(),
    actualizada: mensajes[mensajes.length - 1]?.ts ?? Date.now(),
  };
}

/** Obtiene la conversacion: primero la base (con token), luego el navegador. */
export async function obtenerConversacionRemota(lead: string): Promise<Conversacion | null> {
  if (baseDisponible) {
    const token = tokenDe(lead);
    if (token) {
      const deBase = await leerDeBase(lead, token);
      if (deBase) return deBase;
    }
  }
  return leerTodas()[lead] ?? null;
}

/* ------------------------------------------------------------------ */
/* Escritura                                                           */
/* ------------------------------------------------------------------ */

/**
 * Abre el hilo. Devuelve el token nuevo si acaba de crearse.
 * Si el hilo ya existe, la base exige su token: sin el, lanza SinAcceso.
 */
export async function abrirHilo(lead: string): Promise<string | null> {
  if (!baseDisponible || !supabase) return null;

  const { data, error } = await supabase.rpc('chat_abrir', {
    p_lead: lead,
    p_token: tokenDe(lead),
  });

  if (error) {
    if ((error as { code?: string }).code === '42501') throw new SinAcceso();
    return null;
  }

  const fila = (Array.isArray(data) ? data[0] : data) as
    | { chat_token?: string; es_nueva?: boolean }
    | null;

  const token = fila?.chat_token;
  if (token) guardarToken(lead, token);
  return token ?? null;
}

/**
 * Agrega un mensaje. Devuelve la conversacion actualizada o null.
 * `tituloSugerido` lo usa el detector de nombres para el panel.
 */
export async function agregarMensajeRemoto(
  lead: string,
  autor: Autor,
  texto: string,
  _tituloSugerido?: string | null,
): Promise<Conversacion | null> {
  if (baseDisponible && supabase) {
    const token = tokenDe(lead);
    if (!token) throw new SinAcceso();

    const { error } = await supabase.rpc('chat_escribir', {
      p_lead: lead,
      p_token: token,
      p_texto: texto,
    });

    if (error) {
      if ((error as { code?: string }).code === '42501') throw new SinAcceso();
      return null;
    }

    // La base fuerza autor='cliente'. Si quien escribe es el cerebro,
    // se usa el modo local hasta que el buceo lo recoja de la cola.
    if (autor === 'cerebro') return agregarMensaje(lead, autor, texto);

    const completa = await leerDeBase(lead, token);
    if (completa) return completa;
  }

  return agregarMensaje(lead, autor, texto);
}

/**
 * El listado de hilos ya no esta abierto a la clave publica.
 * El panel del CEO lo obtiene por su propia sesion (lib/panel.ts).
 */
export async function listarConversacionesRemotas(): Promise<Conversacion[]> {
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
