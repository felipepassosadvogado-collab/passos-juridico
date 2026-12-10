-- 0035: foto no aviso em massa (com legenda ou só a foto)
alter table public.wa_disparos add column if not exists imagem      text;  -- caminho no bucket "documentos"
alter table public.wa_disparos add column if not exists imagem_mime text;
alter table public.wa_disparos add column if not exists imagem_nome text;
