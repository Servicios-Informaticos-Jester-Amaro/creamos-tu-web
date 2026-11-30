/**
 * Panel del CEO: ver los hilos del chat sin atenderlos.
 *
 * Seguridad en dos capas:
 *   1. La clave vive en la base (sha256) y solo la conoce el Jefe.
 *   2. `abrir_panel` devuelve un token de 12 h; todo lo demás (`panel_hilos`,
 *      `panel_hilo`) exige ese token como argumento.
 *
 * El navegador NUNCA lee `sesiones_panel` ni `panel_config`: no tiene permiso.
 * Si la base no responde, el panel dice que no puede abrirse (no hay modo local:
 * el panel sin base no tiene nada que mostrar).
 */

import { supabase, baseDisponible } from './supabase';

const CLAVE_TOKEN = 'ctw_panel_token';

export interface HiloPanel {
  lead_id: string;
  titulo: string;
  estado: string;
  creada: string;
  actualizada: string;
  total: number;
  ultimo_texto: string | null;
  ultimo_autor: 'cliente' | 'cerebro' | null;
  ultima_hora: string | null;
  tiene_diag: boolean;
}

export interface MensajePanel {
  id: number;
  autor: 'cliente' | 'cerebro';
  texto: string;
  creada: string;
}

export interface DiagnosticoPanel {
  lead_id: string;
  nombre: string | null;
  telefono: string | null;
  dolor: string;
  intentos: string | null;
  impacto: string | null;
  inversion: string | null;
  creada: string;
}

/** Abre sesión en el panel. Devuelve el token o null si la clave es mala. */
export async function abrirPanel(clave: string): Promise<string | null> {
  if (!baseDisponible || !supabase) return null;

  const { data, error } = await supabase.rpc('abrir_panel', { clave });
  if (error || !data) return null;

  const token = data as string;
  try {
    localStorage.setItem(CLAVE_TOKEN, token);
  } catch {
    /* modo privado: la sesión dura lo que dure la pestaña */
  }
  return token;
}

/** Token guardado de una sesión anterior. */
export function tokenGuardado(): string | null {
  try {
    return localStorage.getItem(CLAVE_TOKEN);
  } catch {
    return null;
  }
}

/** Cierra la sesión en la base y en el navegador. */
export async function cerrarPanel(): Promise<void> {
  const token = tokenGuardado();
  try {
    localStorage.removeItem(CLAVE_TOKEN);
  } catch {
    /* nada */
  }
  if (!token || !supabase) return;
  await supabase.rpc('cerrar_panel', { token_panel: token });
}

/** Lista de hilos, ordenados por actividad. Token inválido -> null. */
export async function listarHilos(token: string): Promise<HiloPanel[] | null> {
  if (!baseDisponible || !supabase) return null;

  const { data, error } = await supabase.rpc('panel_hilos', { token_panel: token });
  if (error) return null;
  return (data as HiloPanel[] | null) ?? [];
}

/** Un hilo completo. Token inválido -> null. */
export async function leerHilo(token: string, lead: string): Promise<MensajePanel[] | null> {
  if (!baseDisponible || !supabase) return null;

  const { data, error } = await supabase.rpc('panel_hilo', {
    token_panel: token,
    lead,
  });
  if (error) return null;
  return (data as MensajePanel[] | null) ?? [];
}

/**
 * El diagnóstico del lead.
 * Va por la tabla normal: su política permite `select` a cualquiera con el
 * lead_id, y solo la usa quien ya tiene sesión de panel abierta.
 */
export async function leerDiagnosticoPanel(lead: string): Promise<DiagnosticoPanel | null> {
  if (!baseDisponible || !supabase) return null;

  const { data, error } = await supabase
    .from('diagnosticos')
    .select('lead_id, nombre, telefono, dolor, intentos, impacto, inversion, creada')
    .eq('lead_id', lead)
    .maybeSingle();

  if (error || !data) return null;
  return data as DiagnosticoPanel;
}

/** Hora corta en la zona del Jefe (Venezuela), sin depender del navegador. */
export function horaVe(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('es-VE', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Caracas',
  });
}

/** "Hoy", "Ayer" o la fecha, en zona de Venezuela. */
export function diaVe(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';

  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const dia = fmt.format(d);
  const hoy = fmt.format(new Date());
  const ayer = fmt.format(new Date(Date.now() - 86400000));

  if (dia === hoy) return 'Hoy';
  if (dia === ayer) return 'Ayer';
  return d.toLocaleDateString('es-VE', {
    day: '2-digit',
    month: 'short',
    timeZone: 'America/Caracas',
  });
}
