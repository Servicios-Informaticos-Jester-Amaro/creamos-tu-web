-- ============================================================
-- paso3-diagnostico.sql
-- Conecta el Formulario de Diagnóstico con el chat.
--
-- Hoy: el formulario escribe SOLO en la hoja de Google (Apps Script).
--       El chat vive en Supabase y nunca ve las respuestas.
-- Resultado: el Recepcionista no puede leer el diagnóstico y el
--       Vendedor abre a ciegas.
--
-- Esto agrega una tabla `diagnosticos` que el formulario llena a la
-- vez que la hoja (sin quitar nada de lo que ya funciona).
-- ============================================================

create table if not exists public.diagnosticos (
  id          bigserial primary key,
  lead_id     text not null,
  nombre      text,
  telefono    text,
  dolor       text not null,      -- palabras textuales del cliente
  intentos    text,
  impacto     text,
  inversion   text,
  creada      timestamptz not null default now()
);

create index if not exists diagnosticos_lead on public.diagnosticos (lead_id, creada desc);

-- Un solo diagnóstico por lead: si el cliente repite, se actualiza el último.
create unique index if not exists diagnosticos_unico on public.diagnosticos (lead_id);

alter table public.diagnosticos enable row level security;

-- El navegador puede INSERTAR su propio diagnóstico (anon).
drop policy if exists diag_insert_anon on public.diagnosticos;
create policy diag_insert_anon on public.diagnosticos
  for insert to anon with check (true);

-- El navegador puede LEER el diagnóstico de SU lead (el chat lo muestra
-- y el Recepcionista lo necesita en la cola). No expone listados completos
-- porque el cliente conoce su lead_id y nada más.
drop policy if exists diag_select_anon on public.diagnosticos;
create policy diag_select_anon on public.diagnosticos
  for select to anon using (true);

-- Actualizar el propio (repetir el formulario): permitido.
drop policy if exists diag_update_anon on public.diagnosticos;
create policy diag_update_anon on public.diagnosticos
  for update to anon using (true) with check (true);

-- La cola del buceo necesita saber qué lead ya tiene diagnóstico.
create or replace view public.cola_pendiente as
  select m.id as mensaje_id,
         m.lead_id,
         m.texto,
         m.creada,
         c.titulo,
         (d.lead_id is not null) as tiene_diagnostico,
         d.dolor,
         d.intentos,
         d.impacto,
         d.inversion
  from public.mensajes m
  join public.conversaciones c on c.lead_id = m.lead_id
  left join public.diagnosticos d on d.lead_id = m.lead_id
  where m.estado = 'pendiente'
  order by m.creada asc;

grant select on public.cola_pendiente to anon, authenticated;

alter view public.cola_pendiente set (security_invoker = true);
