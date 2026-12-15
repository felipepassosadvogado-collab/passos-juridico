/** quem pode excluir um anexo da tarefa: o titular sempre; quem enviou o arquivo, enquanto a tarefa não está concluída */
export function podeExcluirAnexo(d: { por: string | null }, t: { status: string }, eu: string, titular: boolean) {
  if (titular) return true;
  return !!d.por && d.por === eu && t.status !== "feito";
}
