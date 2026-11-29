/**
 * Cliente de Supabase para el chat privado.
 *
 * La anon key es publica por diseno: viaja dentro del JavaScript de la web.
 * Lo que impide abusos es RLS en la base (ver supabase/migracion.sql),
 * no el secreto de esta llave.
 *
 * Si faltan las variables, `baseDisponible` queda en false y el chat
 * se comporta como antes (solo navegador). Nada se rompe.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const URL_BASE = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const LLAVE = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

export const baseDisponible = Boolean(URL_BASE && LLAVE);

export const supabase: SupabaseClient | null = baseDisponible
  ? createClient(URL_BASE, LLAVE, {
      auth: { persistSession: false },
      global: { headers: { 'x-cliente': 'chat-landing' } },
    })
  : null;

/** Espera maxima por peticion. Si no responde, caemos al modo local. */
export const TIEMPO_MAX_MS = 8000;
