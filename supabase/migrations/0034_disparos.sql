-- Passos Juridico - etapa 0034: aviso para todos os clientes pelo WhatsApp (disparo com intervalo).
-- Um disparo envia o mesmo aviso (com variacoes de texto e o nome de cada cliente) para uma lista, um por vez,
-- com intervalo de 1, 3 ou 5 minutos (mais um sorteio de segundos), so em horario comercial e com limite por dia.
-- Cliente que responder SAIR deixa de receber avisos em massa. So o titular ve e controla.
-- Pode rodar mais de uma vez sem problema.
create table if not exists public.wa_disparos (
  id            uuid primary key default gen_random_uuid(),
  titulo        text not null,
  textos        jsonb not null default '[]'::jsonb,   -- variacoes do texto (podem usar {nome})
  intervalo_min int  not null default 3,
  limite_dia    int  not null default 120,
  hora_ini      int  not null default 8,
  hora_fim      int  not null default 19,
  status        text not null default 'ativo' check (status in ('ativo','pausado','concluido','cancelado')),
  prox_em       timestamptz not null default now(),
  motivo_pausa  text,
  criado_por    uuid default auth.uid(),
  criado_em     timestamptz not null default now()
);
create table if not exists public.wa_disparo_itens (
  id          uuid primary key default gen_random_uuid(),
  disparo_id  uuid not null references public.wa_disparos (id) on delete cascade,
  ordem       int  not null,
  cliente_id  uuid references public.clientes (id) on delete set null,
  nome        text,
  telefone    text not null,
  status      text not null default 'pendente' check (status in ('pendente','enviando','enviado','falhou','sem_whatsapp','pulado')),
  variacao    int,
  enviado_em  timestamptz,
  erro        text
);
create index if not exists wa_disparo_itens_fila on public.wa_disparo_itens (disparo_id, status, ordem);
alter table public.clientes add column if not exists nao_receber_avisos boolean not null default false;

alter table public.wa_disparos enable row level security;
alter table public.wa_disparo_itens enable row level security;
drop policy if exists titular_disparos on public.wa_disparos;
create policy titular_disparos on public.wa_disparos for all to authenticated using (public.eh_titular()) with check (public.eh_titular());
drop policy if exists titular_disparo_itens on public.wa_disparo_itens;
create policy titular_disparo_itens on public.wa_disparo_itens for all to authenticated using (public.eh_titular()) with check (public.eh_titular());
revoke all on public.wa_disparos from anon; revoke all on public.wa_disparo_itens from anon;
grant select, insert, update, delete on public.wa_disparos to authenticated;
grant select, insert, update, delete on public.wa_disparo_itens to authenticated;
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'wa_disparos') then
    alter publication supabase_realtime add table public.wa_disparos;
  end if;
exception when undefined_object then null; end $$;
