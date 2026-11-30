insert into public.panel_config (nombre, valor) values ('clave_sha256', encode(sha256('TU_CLAVE_AQUI'::bytea), 'hex')) on conflict (nombre) do update set valor = excluded.valor;
