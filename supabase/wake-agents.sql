-- Acordar os agentes pelo Supabase (livro 5.5).
-- No plano gratuito do Render, uma chamada de um serviço do Render para outro que está dormindo
-- recebe 502 na hora e não o acorda; uma chamada vinda de fora do Render acorda. A vitrine pede ao
-- Supabase (pg_net) que faça essa chamada de fora. Só os endereços desta tabela podem ser chamados.
create extension if not exists pg_net;

create table if not exists public.vitrine_agent_urls (
  agent_id text primary key check (agent_id in ('agendamento', 'vendas', 'vitrine')),
  url text not null check (url ~ '^https://[a-z0-9.-]+\.onrender\.com$')
);
alter table public.vitrine_agent_urls enable row level security;

insert into public.vitrine_agent_urls (agent_id, url) values
  ('vendas', 'https://pedidos-chatbot.onrender.com'),
  ('agendamento', 'https://barbearia-chatbot-ce56.onrender.com'),
  -- O agente de vendas acorda a vitrine antes de mandar avisos de status (livro 5.7).
  ('vitrine', 'https://vitrine-instagram.onrender.com')
on conflict (agent_id) do update set url = excluded.url;

create or replace function public.wake_agent(p_agent text)
returns bigint
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  target text;
begin
  select url into target from public.vitrine_agent_urls where agent_id = p_agent;
  if target is null then return null; end if;
  -- Assíncrono: devolve o número do pedido na hora; a chamada sai do Supabase em seguida.
  return net.http_get(url := target || '/', timeout_milliseconds := 60000);
end;
$$;

revoke all on function public.wake_agent(text) from public, anon, authenticated;
grant execute on function public.wake_agent(text) to service_role;
grant select on public.vitrine_agent_urls to service_role;

-- Instalações anteriores ao livro 5.7: liberar a linha 'vitrine'.
alter table public.vitrine_agent_urls drop constraint if exists vitrine_agent_urls_agent_id_check;
alter table public.vitrine_agent_urls add constraint vitrine_agent_urls_agent_id_check check (agent_id in ('agendamento', 'vendas', 'vitrine'));
