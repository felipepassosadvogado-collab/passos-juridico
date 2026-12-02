-- Passos Juridico - etapa 0032: quem criou um agendamento/aviso ao cliente tambem pode exclui-lo
-- (ex.: audiencia ou coleta cadastrada em duplicidade). O titular ja podia excluir qualquer um.
-- Pode rodar mais de uma vez sem problema.
drop policy if exists criador_exclui_aviso on public.avisos_cliente;
create policy criador_exclui_aviso on public.avisos_cliente for delete to authenticated
  using (public.membro_ativo() and criado_por = auth.uid());
