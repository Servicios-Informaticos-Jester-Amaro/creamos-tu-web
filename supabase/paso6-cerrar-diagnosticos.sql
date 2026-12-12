-- ============================================================
-- PASO 6 — Cerrar la tabla diagnosticos (2026-12-12)
-- Pegar completo en Supabase -> SQL Editor -> Run
--
-- Que arregla:
--   El formulario guardaba con la clave publica y RLS no filtraba nada:
--   cualquiera podia LEER todos los diagnosticos (nombres, telefonos,
--   dolores de negocio) y ESCRIBIR filas falsas.
--
-- Como queda:
--   - El navegador ya NO tiene select/insert/update directo.
--   - Se guarda y se lee solo por funcion, con el token del hilo.
--   - El buceo y el panel siguen igual (service_role / su propio token).
-- ============================================================

-- ------------------------------------------------------------
-- 1. Guardar el diagnostico: exige el token del hilo
--    Si el lead ya tiene diagnostico, se reemplaza (mismo criterio
--    que el upsert que hacia el navegador).
-- ------------------------------------------------------------
create or replace function public.diag_guardar(
  p_lead   text,
  p_token  text,
  p_nombre text,
  p_telefono text,
  p_dolor  text,
  p_intentos text default null,
  p_impacto text default null,
  p_inversion text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.conversaciones c
     where c.lead_id = p_lead and c.chat_token is not null
       and c.chat_token = p_token
  ) then
    raise exception 'sin acceso' using errcode = '42501';
  end if;

  if p_dolor is null or length(trim(p_dolor)) = 0 then
    raise exception 'falta el dolor' using errcode = '22023';
  end if;

  insert into public.diagnosticos (lead_id, nombre, telefono, dolor, intentos, impacto, inversion)
    values (p_lead, nullif(trim(p_nombre), ''), nullif(trim(p_telefono), ''), p_dolor,
            nullif(trim(p_intentos), ''), nullif(trim(p_impacto), ''), nullif(trim(p_inversion), ''))
    on conflict (lead_id) do update
      set nombre    = excluded.nombre,
          telefono  = excluded.telefono,
          dolor     = excluded.dolor,
          intentos  = excluded.intentos,
          impacto   = excluded.impacto,
          inversion = excluded.inversion,
          creada    = now();

  return true;
end;
$$;

revoke all on function public.diag_guardar(text, text, text, text, text, text, text, text) from anon, authenticated;
grant execute on function public.diag_guardar(text, text, text, text, text, text, text, text) to anon, authenticated;

-- ------------------------------------------------------------
-- 2. Leer el diagnostico del propio lead: exige el token del hilo
-- ------------------------------------------------------------
create or replace function public.diag_leer(p_lead text, p_token text)
returns table (nombre text, telefono text, dolor text, intentos text, impacto text, inversion text, creada timestamptz)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.conversaciones c
     where c.lead_id = p_lead and c.chat_token is not null
       and c.chat_token = p_token
  ) then
    raise exception 'sin acceso' using errcode = '42501';
  end if;

  return query
    select d.nombre, d.telefono, d.dolor, d.intentos, d.impacto, d.inversion, d.creada
      from public.diagnosticos d
     where d.lead_id = p_lead;
end;
$$;

revoke all on function public.diag_leer(text, text) from anon, authenticated;
grant execute on function public.diag_leer(text, text) to anon, authenticated;

-- ------------------------------------------------------------
-- 3. Cerrar la tabla
--    (el buceo usa service_role y no le afecta: se salta RLS)
-- ------------------------------------------------------------
drop policy if exists diag_insert_anon on public.diagnosticos;
drop policy if exists diag_select_anon on public.diagnosticos;
drop policy if exists diag_update_anon on public.diagnosticos;

revoke select, insert, update on public.diagnosticos from anon, authenticated;

-- ------------------------------------------------------------
-- 4. Comprobacion
-- ------------------------------------------------------------
select 'paso 6 aplicado' as estado,
       (select count(*) from public.diagnosticos) as diagnosticos;
