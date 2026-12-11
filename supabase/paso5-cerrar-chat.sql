-- ============================================================
-- PASO 5 — Cerrar el chat a la clave publica (2026-12-11)
-- Pegar completo en Supabase -> SQL Editor -> Run
--
-- Que arregla:
--   Las politicas anteriores usaban `using (true)`: cualquiera con la
--   clave publica (va en el JavaScript de la web) podia leer TODOS los
--   hilos y escribir mensajes falsos. El filtro por lead_id vivia en el
--   navegador, no en la base.
--
-- Como queda:
--   - El navegador ya NO tiene select/insert/update directo.
--   - El hilo solo se obtiene con su lead_id + token secreto.
--   - El token lo emite `chat_abrir` al crear el hilo y solo se muestra
--     al visitante que lo creo.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Token secreto por conversacion
-- ------------------------------------------------------------
alter table public.conversaciones
  add column if not exists chat_token text;

create unique index if not exists conversaciones_chat_token
  on public.conversaciones (chat_token)
  where chat_token is not null;

-- ------------------------------------------------------------
-- 2. Abrir o crear el hilo
--    - Si el hilo existe: solo lo abre quien trae su token.
--      Excepcion: un hilo SIN token (creado por el Recepcionista o por la
--      version anterior) se adopta al pedirlo con el lead_id, y se le
--      emite token. Esos hilos nacieron sin enlace publico: solo se llega
--      a ellos escribiendo el lead_id a mano.
--    - Si no existe: se crea y se devuelve el token nuevo.
--    - Si existe y no hay token (enlace directo /chat?lead=X): NO se abre.
-- ------------------------------------------------------------
create or replace function public.chat_abrir(p_lead text, p_token text default null)
returns table (chat_token text, creada timestamptz, es_nueva boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token text;
begin
  select c.chat_token, c.creada into v_token, creada
    from public.conversaciones c
    where c.lead_id = p_lead;

  if found then
    if v_token is null then
      -- Hilo heredado: se le emite token ahora y se devuelve.
      v_token := encode(sha256((random()::text || clock_timestamp()::text ||
                                gen_random_uuid()::text || p_lead)::bytea), 'hex');
      update public.conversaciones c set chat_token = v_token where c.lead_id = p_lead;
      es_nueva := false;
      chat_token := v_token;
      return next;
      return;
    end if;

    if p_token is distinct from v_token then
      raise exception 'sin acceso' using errcode = '42501';
    end if;
    es_nueva := false;
    chat_token := v_token;
    return next;
    return;
  end if;

  v_token := encode(sha256((random()::text || clock_timestamp()::text ||
                            gen_random_uuid()::text || p_lead)::bytea), 'hex');

  insert into public.conversaciones (lead_id, titulo, origen, chat_token)
    values (p_lead, 'Visitante', 'chat', v_token)
    on conflict (lead_id) do nothing;

  -- Si otro proceso lo creo en paralelo, se rechaza igual que un token malo.
  if not found then
    raise exception 'sin acceso' using errcode = '42501';
  end if;

  es_nueva := true;
  chat_token := v_token;
  select c.creada into creada from public.conversaciones c where c.lead_id = p_lead;
  return next;
end;
$$;

revoke all on function public.chat_abrir(text, text) from anon, authenticated;
grant execute on function public.chat_abrir(text, text) to anon, authenticated;

-- ------------------------------------------------------------
-- 3. Leer el hilo: exige lead_id + token
-- ------------------------------------------------------------
create or replace function public.chat_hilo(p_lead text, p_token text)
returns table (id bigint, autor text, texto text, creada timestamptz)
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
    select m.id, m.autor, m.texto, m.creada
      from public.mensajes m
     where m.lead_id = p_lead
     order by m.creada asc;
end;
$$;

revoke all on function public.chat_hilo(text, text) from anon, authenticated;
grant execute on function public.chat_hilo(text, text) to anon, authenticated;

-- ------------------------------------------------------------
-- 4. Escribir un mensaje del cliente: exige lead_id + token
--    El autor SIEMPRE es 'cliente': la web no puede hacerse pasar
--    por el cerebro.
-- ------------------------------------------------------------
create or replace function public.chat_escribir(p_lead text, p_token text, p_texto text)
returns table (id bigint, creada timestamptz)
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
    insert into public.mensajes (lead_id, autor, texto)
    values (p_lead, 'cliente', p_texto)
    returning mensajes.id, mensajes.creada;

  update public.conversaciones c
     set actualizada = now()
   where c.lead_id = p_lead;
end;
$$;

revoke all on function public.chat_escribir(text, text, text) from anon, authenticated;
grant execute on function public.chat_escribir(text, text, text) to anon, authenticated;

-- ------------------------------------------------------------
-- 5. Cerrar el acceso directo a las tablas
--    (el buceo usa service_role y no le afecta: se salta RLS)
-- ------------------------------------------------------------
drop policy if exists "leer conversaciones"     on public.conversaciones;
drop policy if exists "crear conversacion"      on public.conversaciones;
drop policy if exists "actualizar conversacion" on public.conversaciones;
drop policy if exists "leer mensajes"           on public.mensajes;
drop policy if exists "escribir mensajes"       on public.mensajes;

revoke select, insert, update on public.conversaciones from anon, authenticated;
revoke select, insert          on public.mensajes      from anon, authenticated;

-- (no se revoca resumen_conversaciones: esa funcion no existe en esta base.
--  El panel usa panel_hilos/panel_hilo con su propio token.)

-- ------------------------------------------------------------
-- 6. Comprobacion
-- ------------------------------------------------------------
select 'paso 5 aplicado' as estado,
       (select count(*) from public.conversaciones) as conversaciones,
       (select count(*) from public.conversaciones where chat_token is not null) as con_token;
