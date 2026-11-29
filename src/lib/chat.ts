/**
 * Conversaciones del chat privado.
 *
 * Camino B (decidido 2026-11-29): la landing NO habla directo con el VPS 2.
 * La landing escribe el mensaje en esta "cola" y recoge la respuesta.
 *
 * Por ahora la cola vive en localStorage para poder mostrar el chat
 * funcionando antes de tener el puente real con el VPS 2. Cuando exista
 * el backend, solo se cambia este archivo: los componentes no se tocan.
 *
 * Cada conversacion es independiente: 50 clientes = 50 hilos vivos.
 */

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

export function obtenerConversacion(lead: string): Conversacion | null {
  return leerTodas()[lead] ?? null;
}

export function crearConversacion(lead: string, saludo: string): Conversacion {
  const ahora = Date.now();
  const conv: Conversacion = {
    lead,
    titulo: 'Visitante',
    mensajes: [
      {
        id: `${ahora}-apertura`,
        autor: 'cerebro',
        texto: saludo,
        ts: ahora,
      },
    ],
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

  // Si el cliente dijo su nombre en los primeros mensajes, sirve de titulo en el panel.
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
function detectarNombre(texto: string): string | null {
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

/** Devuelve la clave de dia en hora de Venezuela (para separar "Hoy" / "Ayer"). */
export function diaDe(ts: number): string {
  const d = new Date(ts);
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
  return partes;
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
