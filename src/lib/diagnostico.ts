/**
 * Guardar y leer el diagnóstico del formulario en la base del chat.
 *
 * Antes el diagnóstico vivía solo en la hoja de Google (Apps Script),
 * que nadie lee desde el chat. Ahora también se guarda aquí, junto al
 * `lead_id`, para que el Recepcionista lo tenga dentro del hilo y el
 * Vendedor pueda abrir citando las palabras del cliente.
 *
 * Si Supabase no está disponible, no pasa nada: la hoja sigue igual.
 *
 * 2026-12-12 (paso 6): la tabla ya NO acepta select/insert/update desde
 * el navegador. Se guarda y se lee por función, con el token del hilo.
 */

import { supabase, baseDisponible } from './supabase';
import { tokenDe, SinAcceso } from './chat';

export interface Diagnostico {
  lead_id: string;
  nombre: string | null;
  telefono: string | null;
  dolor: string;
  intentos: string | null;
  impacto: string | null;
  inversion: string | null;
  creada: string;
}

export interface DatosDiagnostico {
  nombre: string;
  telefono: string;
  dolor: string;
  intentos?: string;
  impacto?: string;
  inversion?: string;
}

/** Guarda (o reemplaza) el diagnóstico de un lead. No bloquea el envío. */
export async function guardarDiagnostico(
  leadId: string,
  datos: DatosDiagnostico,
): Promise<boolean> {
  if (!baseDisponible || !supabase) return false;

  const token = tokenDe(leadId);
  // Sin token no hay forma de probar que este navegador es el del hilo.
  if (!token) return false;

  const { error } = await supabase.rpc('diag_guardar', {
    p_lead: leadId,
    p_token: token,
    p_nombre: datos.nombre || '',
    p_telefono: datos.telefono || '',
    p_dolor: datos.dolor,
    p_intentos: datos.intentos || null,
    p_impacto: datos.impacto || null,
    p_inversion: datos.inversion || null,
  });

  // La hoja de Google sigue siendo el registro oficial: si la base falla,
  // el envío no se cancela.
  return !error;
}

/** Lee el diagnóstico del lead que se está atendiendo en el chat. */
export async function leerDiagnostico(leadId: string): Promise<Diagnostico | null> {
  if (!baseDisponible || !supabase) return null;

  const token = tokenDe(leadId);
  if (!token) return null;

  const { data, error } = await supabase.rpc('diag_leer', {
    p_lead: leadId,
    p_token: token,
  });

  if (error) {
    if ((error as { code?: string }).code === '42501') throw new SinAcceso();
    return null;
  }

  const fila = (Array.isArray(data) ? data[0] : data) as Omit<Diagnostico, 'lead_id'> | null;
  if (!fila) return null;
  return { lead_id: leadId, ...fila };
}
