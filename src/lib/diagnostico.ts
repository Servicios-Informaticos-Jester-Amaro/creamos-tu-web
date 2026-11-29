/**
 * Guardar y leer el diagnóstico del formulario en la base del chat.
 *
 * Antes el diagnóstico vivía solo en la hoja de Google (Apps Script),
 * que nadie lee desde el chat. Ahora también se guarda aquí, junto al
 * `lead_id`, para que el Recepcionista lo tenga dentro del hilo y el
 * Vendedor pueda abrir citando las palabras del cliente.
 *
 * Si Supabase no está disponible, no pasa nada: la hoja sigue igual.
 */

import { supabase, baseDisponible } from './supabase';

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

  const fila = {
    lead_id: leadId,
    nombre: datos.nombre || null,
    telefono: datos.telefono || null,
    dolor: datos.dolor,
    intentos: datos.intentos || null,
    impacto: datos.impacto || null,
    inversion: datos.inversion || null,
    creada: new Date().toISOString(),
  };

  // Un diagnóstico por lead: onConflict actualiza si ya lo llenó antes.
  const { error } = await supabase
    .from('diagnosticos')
    .upsert(fila, { onConflict: 'lead_id' });

  return !error;
}

/** Lee el diagnóstico del lead que se está atendiendo en el chat. */
export async function leerDiagnostico(leadId: string): Promise<Diagnostico | null> {
  if (!baseDisponible || !supabase) return null;

  const { data, error } = await supabase
    .from('diagnosticos')
    .select('lead_id, nombre, telefono, dolor, intentos, impacto, inversion, creada')
    .eq('lead_id', leadId)
    .maybeSingle();

  if (error || !data) return null;
  return data as Diagnostico;
}
