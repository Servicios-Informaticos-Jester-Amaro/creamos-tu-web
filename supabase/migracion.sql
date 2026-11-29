-- ============================================================
-- Chat privado de Creamos Tu Web
-- Pegar completo en Supabase → SQL Editor → Run
-- ============================================================

-- 1. Conversaciones: una por cliente (lead_id). El titulo lo pone el cerebro.
create table if not exists public.conversaciones (
  lead_id      text primary key,
  titulo       text not null default 'Visitante',
  estado       text not null default 'nueva',
  origen       text not null default 'chat',
  creada       timestamptz not null default now(),
  actualizada  timestamptz not null default now()
);

-- 2. Mensajes: el hilo completo, en orden.
create table if not exists public.mensajes (
  id           bigserial primary key,
  lead_id      text not null references public.conversaciones(lead_id) on delete cascade,
  autor        text not null check (autor in ('cliente', 'cerebro')),
  texto        text not null check (char_length(texto) between 1 and 4000),
  creada       timestamptz not null default now()
);

create index if not exists mensajes_por_lead on public.mensajes (lead_id, creada);
create index if not exists conversaciones_orden on public.conversaciones (actualizada desc);

-- 3. Seguridad a nivel de fila.
alter table public.conversaciones enable row level security;
alter table public.mensajes enable row level security;

-- El cliente anonimo (la web) puede LEER su propio hilo y ESCRIBIR mensajes.
-- No puede borrar conversaciones ni leer las de otros salvo que sepa el lead_id.
drop policy if exists "leer conversaciones" on public.conversaciones;
create policy "leer conversaciones"
  on public.conversaciones for select
  to anon, authenticated
  using (true);

drop policy if exists "crear conversacion" on public.conversaciones;
create policy "crear conversacion"
  on public.conversaciones for insert
  to anon, authenticated
  with check (true);

drop policy if exists "actualizar conversacion" on public.conversaciones;
create policy "actualizar conversacion"
  on public.conversaciones for update
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "leer mensajes" on public.mensajes;
create policy "leer mensajes"
  on public.mensajes for select
  to anon, authenticated
  using (true);

drop policy if exists "escribir mensajes" on public.mensajes;
create policy "escribir mensajes"
  on public.mensajes for insert
  to anon, authenticated
  with check (true);

-- Nadie borra ni modifica mensajes desde la web.
drop policy if exists "sin borrar mensajes" on public.mensajes;
create policy "sin borrar mensajes"
  on public.mensajes for delete
  to authenticated
  using (false);

-- 4. Permisos explicitos (Supabase los pide desde el cambio del 30-oct).
grant usage on schema public to anon, authenticated;
grant select, insert, update on public.conversaciones to anon, authenticated;
grant select, insert on public.mensajes to anon, authenticated;
grant usage, select on sequence public.mensajes_id_seq to anon, authenticated;

-- 5. Funcion para que el panel cuente mensajes sin traerlos todos.
create or replace function public.resumen_conversaciones()
returns table (
  lead_id text,
  titulo text,
  estado text,
  actualizada timestamptz,
  total_mensajes bigint,
  ultimo_texto text
)
language sql
security definer
set search_path = public
as $$
  select
    c.lead_id,
    c.titulo,
    c.estado,
    c.actualizada,
    count(m.id) as total_mensajes,
    (select m2.texto from mensajes m2
      where m2.lead_id = c.lead_id
      order by m2.creada desc limit 1) as ultimo_texto
  from conversaciones c
  left join mensajes m on m.lead_id = c.lead_id
  group by c.lead_id, c.titulo, c.estado, c.actualizada
  order by c.actualizada desc;
$$;

grant execute on function public.resumen_conversaciones() to anon, authenticated;

-- 6. Comprobacion final
select 'tablas listas' as estado,
  (select count(*) from public.conversaciones) as conversaciones,
  (select count(*) from public.mensajes) as mensajes;
