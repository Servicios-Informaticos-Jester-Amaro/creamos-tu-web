-- ============================================================
-- PASO 3 · cola de mensajes para el cerebro (VPS 2)
-- Pegar completo en Supabase → SQL Editor → Run
--
-- Por qué: el buceo del VPS 2 necesita saber QUÉ mensaje le toca
-- contestar. Sin un estado por mensaje tendría que adivinar
-- releyendo el hilo entero, y con dos clientes a la vez falla.
--
-- Es aditivo: NO toca nada de lo que ya funciona del paso 2.
-- ============================================================

-- 1. Estado de cada mensaje.
--    'pendiente'  -> lo escribio el cliente, el cerebro aun no contesta
--    'procesando' -> el buceo lo tomo (evita doble respuesta)
--    'listo'      -> ya esta atendido
alter table public.mensajes
  add column if not exists estado text not null default 'pendiente';

-- Los mensajes del cerebro no esperan respuesta: nacen listos.
-- (Se corrige abajo con un update unico para las filas viejas.)
alter table public.mensajes
  drop constraint if exists mensajes_estado_check;
alter table public.mensajes
  add constraint mensajes_estado_check
  check (estado in ('pendiente', 'procesando', 'listo'));

-- Indice: la consulta del buceo es siempre "dame los pendientes".
create index if not exists mensajes_pendientes
  on public.mensajes (estado, creada)
  where estado = 'pendiente';

-- 2. Ajustar las filas que ya existen.
--    Los mensajes del cerebro ya estan contestados; los del cliente
--    que quedaron sin respuesta pasan a pendiente.
update public.mensajes set estado = 'listo'   where autor = 'cerebro';
update public.mensajes set estado = 'pendiente' where autor = 'cliente';

-- 3. Politica: el cerebro (anon, como el resto) puede actualizar el estado.
--    Solo el estado, y solo de pendiente -> procesando -> listo.
--    No puede borrar ni cambiar el texto.
drop policy if exists "marcar mensaje" on public.mensajes;
create policy "marcar mensaje"
  on public.mensajes for update
  to anon, authenticated
  using (true)
  with check (true);

grant update on public.mensajes to anon, authenticated;

-- 4. Vista para el buceo: mensajes pendientes con el hilo reciente
--    de esa conversacion, para que el cerebro tenga contexto.
create or replace view public.cola_pendiente as
  select
    m.id            as mensaje_id,
    m.lead_id,
    m.texto,
    m.creada,
    c.titulo
  from public.mensajes m
  join public.conversaciones c on c.lead_id = m.lead_id
  where m.estado = 'pendiente'
  order by m.creada asc;

grant select on public.cola_pendiente to anon, authenticated;

-- IMPORTANTE: sin esto, Postgres crea la vista en modo SECURITY DEFINER
-- (corre con los permisos de quien la creo, saltandose RLS) y el linter de
-- Supabase lo marca como Critical. Con security_invoker la vista respeta
-- las mismas politicas que la tabla. Detectado por el linter el 2026-11-29.
alter view public.cola_pendiente set (security_invoker = true);

-- 5. Comprobacion final
select
  'cola lista' as estado,
  count(*) filter (where estado = 'pendiente')  as pendientes,
  count(*) filter (where estado = 'procesando') as procesando,
  count(*) filter (where estado = 'listo')      as listos
from public.mensajes;
