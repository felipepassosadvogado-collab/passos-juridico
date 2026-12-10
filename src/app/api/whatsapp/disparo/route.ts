// Aviso para todos os clientes pelo WhatsApp (só o titular).
//  POST {acao:"criar", ...}            monta a lista e começa
//  POST {acao:"pausar"|"retomar"|"cancelar", id}
//  POST {acao:"melhorar", texto, instrucoes}  o Claude reescreve o texto seguindo as instruções
//  POST {acao:"variacoes", texto}      o Claude escreve 2 variações do texto (mesmo conteúdo, palavras diferentes)
//  GET                                 envia a próxima mensagem dos disparos ativos, se já for a hora (o sistema aberto
//                                      chama a cada ~30 s; um envio por vez, com o intervalo escolhido)
import { NextResponse, after } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { membroDaRota, erro } from "@/lib/rota";
import { medir } from "@/lib/operacao";
import { configurado, INSTANCIA, evo, chaveFone } from "@/lib/whatsapp";
import { conversaDe, enviarTextoNaConversa } from "@/lib/whatsappDb";
import { dentroDoHorario, diaBR, montarLista, montarTexto, proximoEnvio } from "@/lib/disparo";
import { pedirJson, MODELO } from "@/lib/claude";

export const preferredRegion = "gru1";
export const maxDuration = 60;
export const dynamic = "force-dynamic";
type Adm = Awaited<ReturnType<typeof supabaseAdmin>>;
type Disparo = { id: string; titulo: string; textos: string[]; intervalo_min: number; limite_dia: number; hora_ini: number; hora_fim: number; status: string; prox_em: string; criado_por: string | null; imagem?: string | null; imagem_mime?: string | null; imagem_nome?: string | null };

async function todos<T>(q: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = []; for (let de = 0; ; de += 1000) { const { data, error } = await q(de, de + 999); if (error) throw new Error(error.message); out.push(...(data || [])); if (!data || data.length < 1000) break; } return out;
}

export async function POST(req: Request) {
  const m = await membroDaRota(); if (!m) return erro("Entre no sistema de novo.", 401);
  if (m.perfil.papel !== "titular") return erro("Só o titular pode enviar avisos para todos os clientes.", 403);
  const adm = await supabaseAdmin();
  const b = await req.json().catch(() => ({})) as Record<string, unknown>;
  if (b.acao === "variacoes") return medir("whatsapp.disparo.variacoes", async () => {
    const texto = String(b.texto || "").slice(0, 3000);
    const r = await pedirJson<{ variacoes?: string[] }>([{ type: "text", text: `Reescreva a mensagem de WhatsApp abaixo de 2 jeitos diferentes, para um escritório de advocacia avisar seus clientes (aposentados e pensionistas). Mantenha EXATAMENTE as mesmas informações, o mesmo tom, os mesmos números de telefone, o marcador {nome} e a frase final sobre responder SAIR; mude a ordem das frases e as palavras, para as mensagens não ficarem idênticas. Linguagem simples. Responda só com JSON: {"variacoes": ["...", "..."]}\n\nMENSAGEM:\n${texto}` }], 3000, MODELO);
    return NextResponse.json({ variacoes: (r.variacoes || []).filter((x) => typeof x === "string" && x.includes("{nome}")).slice(0, 2) });
  });
  if (b.acao === "melhorar") return medir("whatsapp.disparo.melhorar", async () => {
    const texto = String(b.texto || "").slice(0, 4000); const instr = String(b.instrucoes || "").slice(0, 2000);
    if (!texto.trim() && !instr.trim()) return erro("Escreva o texto ou diga ao Claude o que o aviso deve dizer.");
    const partes = [
      "Você escreve mensagens de WhatsApp para a Passos Advocacia (escritório de advocacia em Joinville/SC, Dr. Felipe dos Passos Silva) avisarem todos os seus clientes de uma vez. Os clientes são, em boa parte, aposentados e pensionistas: use linguagem simples, frases curtas, tom cordial e de confiança, poucos emojis e parágrafos curtos. A mensagem começa cumprimentando pelo marcador {nome} (será trocado pelo primeiro nome do cliente): mantenha {nome} exatamente assim. Termine com uma linha curta dizendo que, se a pessoa não quiser receber avisos gerais, basta responder SAIR. Não invente telefones, valores, datas nem fatos que não estejam no texto ou nas instruções; o único telefone oficial do escritório é (47) 99642-4673. Não use Markdown; pode usar *negrito* do WhatsApp quando ajudar.",
      texto.trim() ? "TEXTO ATUAL (melhore):\n" + texto : "Ainda não há texto: escreva a mensagem a partir das instruções.",
      instr.trim() ? "INSTRUÇÕES DO DR. FELIPE (siga):\n" + instr : "",
      'Responda só com JSON: {"texto": "..."}',
    ];
    const r = await pedirJson<{ texto?: string }>([{ type: "text", text: partes.filter(Boolean).join("\n\n") }], 3000, MODELO);
    const novo = String(r.texto || "").trim();
    if (!novo) return erro("O Claude não devolveu o texto. Tente de novo.", 502);
    return NextResponse.json({ texto: novo.includes("{nome}") ? novo : novo.replace(/^(Olá|Oi|Bom dia|Boa tarde)[,!]?\s*/i, "$1, {nome}! ") });
  });
  if (b.acao === "criar") {
    const textos = (Array.isArray(b.textos) ? b.textos : []).map(String).map((x) => x.trim()).filter(Boolean).slice(0, 4);
    const img = b.imagem as { caminho?: string; mime?: string; nome?: string } | undefined;
    const imagem = img?.caminho && /^disparos\//.test(img.caminho) && /^image\//.test(img.mime || "") ? { imagem: img.caminho, imagem_mime: img.mime, imagem_nome: String(img.nome || "foto.jpg").slice(0, 120) } : null;
    if (!textos.length && !imagem) return erro("Escreva o texto do aviso ou escolha uma foto.");
    const intervalo = [1, 3, 5].includes(Number(b.intervalo)) ? Number(b.intervalo) : 3;
    const limite = Math.min(400, Math.max(10, Number(b.limite) || 120));
    const clientes = await todos<{ id: string; nome: string; telefone: string | null; nao_receber_avisos?: boolean }>((de, ate) => adm.from("clientes").select("id,nome,telefone,nao_receber_avisos").range(de, ate));
    let base = clientes;
    if (b.publico === "com_processo") {
      const comProc = new Set((await todos<{ cliente_id: string | null }>((de, ate) => adm.from("processos").select("cliente_id").not("cliente_id", "is", null).range(de, ate))).map((p) => p.cliente_id));
      base = clientes.filter((c) => comProc.has(c.id));
    }
    const conv = await todos<{ telefone: string | null }>((de, ate) => adm.from("wa_conversas").select("telefone").not("telefone", "is", null).range(de, ate));
    const lista = montarLista(base, new Set(conv.map((c) => chaveFone(c.telefone || ""))), chaveFone);
    if (!lista.length) return erro("Nenhum cliente com telefone para avisar.");
    const { data: d, error } = await adm.from("wa_disparos").insert({ titulo: String(b.titulo || "Aviso aos clientes").slice(0, 120), textos, intervalo_min: intervalo, limite_dia: limite, criado_por: m.user.id, prox_em: dentroDoHorario(new Date()).toISOString(), ...(imagem || {}) }).select().single();
    if (error || !d) return erro(/imagem/.test(error?.message || "") ? "Para enviar foto, falta rodar a etapa 0035 (0035_disparo_foto.sql) no Supabase." : /wa_disparos/.test(error?.message || "") ? "Falta rodar a etapa 0034 (0034_disparos.sql) no Supabase." : error?.message || "erro", 500);
    for (let i = 0; i < lista.length; i += 500) {
      const r = await adm.from("wa_disparo_itens").insert(lista.slice(i, i + 500).map((x, j) => ({ disparo_id: d.id, ordem: i + j, cliente_id: x.cliente_id, nome: x.nome, telefone: x.telefone })));
      if (r.error) { await adm.from("wa_disparos").delete().eq("id", d.id); return erro(r.error.message, 500); }
    }
    return NextResponse.json({ id: d.id, total: lista.length });
  }
  const id = String(b.id || ""); if (!id) return erro("Disparo não informado.");
  if (b.acao === "pausar") await adm.from("wa_disparos").update({ status: "pausado", motivo_pausa: "Pausado pelo titular." }).eq("id", id).eq("status", "ativo");
  else if (b.acao === "retomar") await adm.from("wa_disparos").update({ status: "ativo", motivo_pausa: null, prox_em: dentroDoHorario(new Date(Date.now() + 30e3)).toISOString() }).eq("id", id).eq("status", "pausado");
  else if (b.acao === "cancelar") { await adm.from("wa_disparos").update({ status: "cancelado" }).eq("id", id).in("status", ["ativo", "pausado"]); await adm.from("wa_disparo_itens").update({ status: "pulado", erro: "disparo cancelado" }).eq("disparo_id", id).eq("status", "pendente"); }
  else return erro("Ação desconhecida.");
  return NextResponse.json({ ok: true });
}

/** envia a próxima mensagem de cada disparo ativo que já esteja na hora */
export async function GET() {
  const m = await membroDaRota(); if (!m) return erro("Entre no sistema de novo.", 401);
  if (!configurado()) return NextResponse.json({ ok: false });
  const adm = await supabaseAdmin();
  const agora = new Date();
  const { data: ds, error } = await adm.from("wa_disparos").select("*").eq("status", "ativo").lte("prox_em", agora.toISOString());
  if (error || !ds?.length) return NextResponse.json({ enviados: 0 });
  let enviados = 0;
  for (const d of ds as Disparo[]) { if (await passo(adm, d, agora)) enviados++; }
  return NextResponse.json({ enviados });
}

async function passo(adm: Adm, d: Disparo, agora: Date) {
  const pausa = (motivo: string) => adm.from("wa_disparos").update({ status: "pausado", motivo_pausa: motivo }).eq("id", d.id);
  const adiar = (quando: Date) => adm.from("wa_disparos").update({ prox_em: quando.toISOString() }).eq("id", d.id).eq("prox_em", d.prox_em);
  // fora do horário: só empurra
  const certo = dentroDoHorario(agora, d.hora_ini, d.hora_fim); if (certo.getTime() !== agora.getTime()) { await adiar(certo); return false; }
  // trava: quem conseguir mudar o prox_em leva este passo (dois computadores abertos não enviam em dobro)
  const { data: trava } = await adm.from("wa_disparos").update({ prox_em: new Date(agora.getTime() + 90e3).toISOString() }).eq("id", d.id).eq("prox_em", d.prox_em).select("id");
  if (!trava?.length) return false;
  // limite do dia
  const hoje = diaBR(agora);
  const { count } = await adm.from("wa_disparo_itens").select("id", { count: "exact", head: true }).eq("disparo_id", d.id).eq("status", "enviado").gte("enviado_em", hoje + "T03:00:00Z");
  if ((count || 0) >= d.limite_dia) { await adm.from("wa_disparos").update({ prox_em: dentroDoHorario(new Date(Date.parse(hoje + "T03:00:00Z") + 24 * 3600e3), d.hora_ini, d.hora_fim).toISOString() }).eq("id", d.id); return false; }
  // WhatsApp conectado?
  try { const r = await evo<{ instance?: { state?: string } }>(`/instance/connectionState/${INSTANCIA()}`); if (r?.instance?.state !== "open") { await pausa("WhatsApp desconectado: reconecte e clique em Retomar."); return false; } }
  catch { await pausa("O servidor do WhatsApp não respondeu: confira a conexão e clique em Retomar."); return false; }
  // próximo da fila
  const { data: it } = await adm.from("wa_disparo_itens").select("*").eq("disparo_id", d.id).eq("status", "pendente").order("ordem").limit(1);
  const item = it?.[0] as { id: string; nome: string | null; telefone: string; cliente_id: string | null } | undefined;
  if (!item) { await adm.from("wa_disparos").update({ status: "concluido" }).eq("id", d.id); return false; }
  // quem pediu para sair depois que a lista foi montada
  if (item.cliente_id) { const { data: c } = await adm.from("clientes").select("nao_receber_avisos").eq("id", item.cliente_id).maybeSingle(); if (c?.nao_receber_avisos) { await adm.from("wa_disparo_itens").update({ status: "pulado", erro: "pediu para não receber avisos" }).eq("id", item.id); await adiar(new Date(agora.getTime() + 5e3)); return false; } }
  await adm.from("wa_disparo_itens").update({ status: "enviando" }).eq("id", item.id);
  try {
    const num = item.telefone.length <= 11 ? "55" + item.telefone : item.telefone;
    const w = await evo<{ exists?: boolean; jid?: string }[]>(`/chat/whatsappNumbers/${INSTANCIA()}`, "POST", { numbers: [num] });
    const ok = Array.isArray(w) ? w.find((x) => x.exists) : undefined;
    if (!ok?.jid) { await adm.from("wa_disparo_itens").update({ status: "sem_whatsapp", erro: "número sem WhatsApp" }).eq("id", item.id); await adm.from("wa_disparos").update({ prox_em: new Date(agora.getTime() + 20e3).toISOString() }).eq("id", d.id); return false; }
    const conv = await conversaDe(adm, ok.jid, ok.jid.replace(/@.*/, ""), null);
    if (!conv) throw new Error("não consegui abrir a conversa");
    // conversa esperando a equipe ou com mensagem não lida: não manda aviso geral por cima — vai para o fim da fila (uma vez)
    if ((conv.aguardando_equipe || conv.nao_lidas > 0) && (item as { erro?: string | null }).erro !== "adiado") {
      await adm.from("wa_disparo_itens").update({ status: "pendente", ordem: (item as unknown as { ordem: number }).ordem + 1_000_000, erro: "adiado" }).eq("id", item.id);
      await adm.from("wa_disparos").update({ prox_em: new Date(agora.getTime() + 5e3).toISOString() }).eq("id", d.id); return false;
    }
    // a caixa de conversas não muda: quem já conversa fica no mesmo lugar; quem nunca conversou fica arquivado até responder
    const { count: jaTem } = await adm.from("wa_mensagens").select("id", { count: "exact", head: true }).eq("conversa_id", conv.id);
    const antes = jaTem ? { ultima_em: conv.ultima_em, ultima_texto: conv.ultima_texto, arquivada: conv.arquivada } : null;
    const v = d.textos.length ? Math.floor(Math.random() * d.textos.length) : 0; const texto = d.textos.length ? montarTexto(d.textos[v], item.nome) : "";
    const enviadoEm = new Date().toISOString();
    await enviarTextoNaConversa(adm, conv, texto, { por: d.criado_por, semSubir: true, bruto: { disparo: d.id }, ...(d.imagem ? { imagem: { caminho: d.imagem, mime: d.imagem_mime || "image/jpeg", nome: d.imagem_nome || "foto.jpg" } } : {}) });
    const arrumar = async () => {
      // o "eco" da mensagem enviada pode ter subido a conversa: volta como estava, se o cliente não respondeu nesse meio-tempo
      const { count: resp } = await adm.from("wa_mensagens").select("id", { count: "exact", head: true }).eq("conversa_id", conv.id).eq("de_mim", false).gte("em", enviadoEm);
      if (resp) return;
      await adm.from("wa_conversas").update(antes || { ultima_em: "2000-01-01T00:00:00Z", ultima_texto: (texto || "📷 Foto").slice(0, 200), arquivada: true }).eq("id", conv.id);
    };
    await arrumar(); after(async () => { await new Promise((ok) => setTimeout(ok, 8000)); await arrumar(); });
    await adm.from("wa_disparo_itens").update({ status: "enviado", enviado_em: new Date().toISOString(), variacao: v, erro: null }).eq("id", item.id);
    await adm.from("wa_disparos").update({ prox_em: proximoEnvio(new Date(), d.intervalo_min, d.hora_ini, d.hora_fim).toISOString() }).eq("id", d.id);
    return true;
  } catch (e) {
    await adm.from("wa_disparo_itens").update({ status: "falhou", erro: (e as Error).message.slice(0, 200) }).eq("id", item.id);
    // 3 falhas seguidas: pausa (pode ser bloqueio ou conexão caindo)
    const { data: ult } = await adm.from("wa_disparo_itens").select("status").eq("disparo_id", d.id).in("status", ["enviado", "falhou"]).order("ordem", { ascending: false }).limit(3);
    if ((ult || []).length === 3 && ult!.every((x: { status: string }) => x.status === "falhou")) await pausa("3 envios seguidos falharam: confira o WhatsApp do escritório antes de retomar.");
    else await adm.from("wa_disparos").update({ prox_em: proximoEnvio(new Date(), d.intervalo_min, d.hora_ini, d.hora_fim).toISOString() }).eq("id", d.id);
    return false;
  }
}
