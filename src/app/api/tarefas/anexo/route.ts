// Excluir um anexo de tarefa: quem subiu o arquivo pode excluir (ex.: versão errada da minuta), enquanto a tarefa
// não estiver concluída; o titular pode excluir qualquer um. O registro fica na linha do tempo.
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { membroDaRota, erro } from "@/lib/rota";
import { podeExcluirAnexo } from "@/lib/anexoTarefa";

export const dynamic = "force-dynamic";

export async function DELETE(req: Request) {
  const m = await membroDaRota(); if (!m) return erro("Entre no sistema de novo.", 401);
  const id = new URL(req.url).searchParams.get("id") || ""; if (!id) return erro("Anexo não informado.");
  const adm = await supabaseAdmin();
  const { data: d } = await adm.from("documentos").select("*").eq("id", id).maybeSingle();
  if (!d?.tarefa_id) return erro("Anexo não encontrado.", 404);
  const { data: t } = await adm.from("tarefas").select("id,status,processo_numero").eq("id", d.tarefa_id).maybeSingle();
  if (!t) return erro("Tarefa não encontrada.", 404);
  if (!podeExcluirAnexo({ por: d.por }, t, m.user.id, m.perfil.papel === "titular")) return erro("Só quem enviou o arquivo pode excluí-lo, e só enquanto a tarefa não está concluída.", 403);
  await adm.storage.from("documentos").remove([d.caminho]).catch(() => {});
  const { error } = await adm.from("documentos").delete().eq("id", id);
  if (error) return erro(error.message, 500);
  await adm.from("eventos").insert({ processo_numero: t.processo_numero, tarefa_id: t.id, tipo: "comentario", por: m.user.id, dados: { texto: `Anexo excluído da tarefa: ${d.nome}` } }).then(() => {}, () => {});
  return NextResponse.json({ ok: true });
}
