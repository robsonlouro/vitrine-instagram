-- Vitrine do Instagram: com qual agente cada pessoa está falando.
-- Fica no projeto Supabase do agente de vendas (comercio-chatbot), em tabela própria.
create table if not exists public.vitrine_sessions (
  channel_user_id text primary key,
  mode text not null default 'menu' check (mode in ('menu', 'agendamento', 'vendas', 'contato')),
  updated_at timestamptz not null default now()
);

alter table public.vitrine_sessions enable row level security;

-- Só o servidor (service_role) acessa; sem isto a API responde "permission denied".
grant usage on schema public to service_role;
grant select, insert, update, delete on public.vitrine_sessions to service_role;
