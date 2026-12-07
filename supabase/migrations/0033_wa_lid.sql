-- Passos Juridico - etapa 0033: identificador interno do WhatsApp (@lid) na conversa.
-- Alguns contatos chegam só com o @lid (sem o telefone). Guardando o @lid de cada conversa quando ele vem junto
-- com o telefone, as mensagens seguintes (e as recuperadas pelo vigia) caem na conversa certa, com o cliente ligado.
-- Pode rodar mais de uma vez sem problema.
alter table public.wa_conversas add column if not exists lid text;
create index if not exists wa_conversas_lid on public.wa_conversas (lid);
-- conversas que foram abertas com o próprio @lid como identificador
update public.wa_conversas set lid = jid where lid is null and jid like '%@lid';
