create table public.diagnosticos (
  id bigserial primary key,
  lead_id text not null,
  nombre text,
  telefono text,
  dolor text not null,
  intentos text,
  impacto text,
  inversion text,
  creada timestamptz not null default now()
);
