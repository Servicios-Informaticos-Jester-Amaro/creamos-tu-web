-- ============================================================
-- PASO 4 · Panel: sesiones del CEO
-- Ejecutar por partes si se pega a mano.
-- ============================================================

-- 0. Configuracion del panel: la clave (en sha256, nunca en claro).
create table if not exists public.panel_config (
  nombre text primary key,
  valor  text not null
);

alter table public.panel_config enable row level security;

drop policy if exists panel_config_nada on public.panel_config;
create policy panel_config_nada on public.panel_config
  for all to anon, authenticated using (false) with check (false);

revoke all on public.panel_config from anon, authenticated;

-- 1. Sesiones del panel: una fila por token vivo.
create table if not exists public.sesiones_panel (
  token        text primary key,
  creada       timestamptz not null default now(),
  expira       timestamptz not null,
  ultimo_uso   timestamptz not null default now()
);

create index if not exists sesiones_panel_expira on public.sesiones_panel (expira);

alter table public.sesiones_panel enable row level security;

-- Nadie desde el navegador: solo la funcion de abajo (security definer) toca esta tabla.
drop policy if exists sesiones_panel_nada on public.sesiones_panel;
create policy sesiones_panel_nada on public.sesiones_panel
  for all to anon, authenticated using (false) with check (false);

revoke all on public.sesiones_panel from anon, authenticated;

-- 2. Funcion: valida la clave del panel y devuelve un token de 12 horas.
--    La clave NO vive en la base: llega como argumento y se compara con lo
--    que traiga el llamador. Aqui solo se emite el token si la clave es correcta.
create or replace function public.abrir_panel(clave text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  token_nuevo text;
  esperada    text;
begin
  -- La clave la guarda el propio CEO en la tabla, cifrada con sha256.
  -- Si aun no hay clave configurada, no se puede abrir el panel.
  select valor into esperada from public.panel_config where nombre = 'clave_sha256';
  if esperada is null or clave is null then
    return null;
  end if;
  if encode(sha256(clave::bytea), 'hex') <> esperada then
    return null;
  end if;
  token_nuevo := encode(sha256((random()::text || clock_timestamp()::text || gen_random_uuid()::text)::bytea), 'hex');
  insert into public.sesiones_panel (token, expira)
    values (token_nuevo, now() + interval '12 hours');
  return token_nuevo;
end;
$$;

revoke all on function public.abrir_panel(text) from anon, authenticated;
grant execute on function public.abrir_panel(text) to anon, authenticated;

-- 3. Funcion: el panel pide los hilos con su token.
create or replace function public.panel_hilos(token_panel text)
returns table (
  lead_id      text,
  titulo       text,
  estado       text,
  creada       timestamptz,
  actualizada  timestamptz,
  total        bigint,
  ultimo_texto text,
  ultimo_autor text,
  ultima_hora  timestamptz,
  tiene_diag   boolean
)
language sql
security definer
set search_path = public
as $$
  select c.lead_id, c.titulo, c.estado, c.creada, c.actualizada,
         count(m.id) as total,
         (select m2.texto from public.mensajes m2 where m2.lead_id = c.lead_id
            order by m2.creada desc limit 1) as ultimo_texto,
         (select m2.autor from public.mensajes m2 where m2.lead_id = c.lead_id
            order by m2.creada desc limit 1) as ultimo_autor,
         (select m2.creada from public.mensajes m2 where m2.lead_id = c.lead_id
            order by m2.creada desc limit 1) as ultima_hora,
         exists(select 1 from public.diagnosticos d where d.lead_id = c.lead_id) as tiene_diag
  from public.conversaciones c
  left join public.mensajes m on m.lead_id = c.lead_id
  where exists (select 1 from public.sesiones_panel s
                 where s.token = token_panel and s.expira > now())
  group by c.lead_id, c.titulo, c.estado, c.creada, c.actualizada
  order by c.actualizada desc;
$$;

revoke all on function public.panel_hilos(text) from anon, authenticated;
grant execute on function public.panel_hilos(text) to anon, authenticated;

-- 4. Funcion: el panel pide un hilo completo.
create or replace function public.panel_hilo(token_panel text, lead text)
returns table (
  id     bigint,
  autor  text,
  texto  text,
  creada timestamptz
)
language sql
security definer
set search_path = public
as $$
  select m.id, m.autor, m.texto, m.creada
  from public.mensajes m
  where m.lead_id = lead
    and exists (select 1 from public.sesiones_panel s
                 where s.token = token_panel and s.expira > now())
  order by m.creada asc;
$$;

revoke all on function public.panel_hilo(text, text) from anon, authenticated;
grant execute on function public.panel_hilo(text, text) to anon, authenticated;

-- 5. Funcion: cerrar sesion del panel.
create or replace function public.cerrar_panel(token_panel text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.sesiones_panel where token = token_panel;
$$;

revoke all on function public.cerrar_panel(text) from anon, authenticated;
grant execute on function public.cerrar_panel(text) to anon, authenticated;
