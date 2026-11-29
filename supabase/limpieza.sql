-- Limpieza de filas de prueba del chat (Supabase > SQL Editor > Run)
-- Borra los restos de la verificacion del paso 2.

delete from public.mensajes
 where lead_id in ('L-20261129-0815-CLAW', 'L-20261129-0740-PM8X');

delete from public.conversaciones
 where lead_id in ('L-20261129-0815-CLAW', 'L-20261129-0740-PM8X');

-- Comprobacion: ambas deben dar 0
select 'conversaciones' as tabla, count(*) as filas from public.conversaciones
union all
select 'mensajes', count(*) from public.mensajes;
