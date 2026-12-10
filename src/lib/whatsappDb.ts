// Gravação das conversas do WhatsApp no banco (lado do servidor).
import type { supabaseAdmin } from "@/lib/supabase/server";
import { RESUMO_TIPO, chaveFone, lerMensagem, lidDaChave, soFone, telefoneDaChave } from "./whatsapp";
import { padraoDigitos } from "./lista";

export type Adm = Awaited<ReturnType<typeof supabaseAdmin>>;

export async function guardarEstado(adm: Adm, v: { estado: string; qr: string | null }) {
  await adm.from("config").upsert({ chave: "whatsapp", valor: { ...v, em: new Date().toISOString() } }, { onConflict: "chave" });
}

/** acha (ou cria) a conversa do contato e liga ao cliente pelo telefone da ficha */
export async function conversaDe(adm: Adm, jid: string, telefone: string, nomeWa?: string | null, lid?: string) {
  let { data: c } = await adm.from("wa_conversas").select("*").eq("jid", jid).maybeSingle();
  if (!c && lid) {
    // o mesmo contato já conversou antes pelo telefone: o @lid ficou guardado na conversa
    const r = await adm.from("wa_conversas").select("*").eq("lid", lid).limit(1);
    if (!r.error) c = r.data?.[0] || null;
  }
  if (!c && telefone) {
    // o mesmo contato pode chegar com outro identificador (@lid ou com/sem o 9): procura pelo telefone
    const { data: l } = await adm.from("wa_conversas").select("*").not("telefone", "is", null);
    c = (l || []).find((x: { telefone: string }) => chaveFone(x.telefone) === chaveFone(telefone)) || null;
  }
  if (!c && !telefone && lid && nomeWa) {
    // só o @lid, sem telefone (ex.: mensagem recuperada do servidor): liga pelo nome do WhatsApp se houver uma única conversa com esse nome
    const { data: l } = await adm.from("wa_conversas").select("*").ilike("nome", nomeWa.trim()).not("telefone", "is", null).limit(3);
    if (l && l.length === 1 && !(l[0] as { lid?: string | null }).lid) c = l[0];
  }
  if (c) {
    const upd: Record<string, unknown> = {};
    if (telefone && !c.telefone) upd.telefone = telefone;
    if (nomeWa && nomeWa !== c.nome) upd.nome = nomeWa;
    if (lid && c.lid !== lid && "lid" in c) upd.lid = lid;
    if (!c.cliente_id && (telefone || c.telefone)) { const cli = await clientePorFone(adm, telefone || c.telefone); if (cli) upd.cliente_id = cli; }
    if (Object.keys(upd).length) { const { data } = await adm.from("wa_conversas").update(upd).eq("id", c.id).select().single(); if (data) c = data; }
    return c;
  }
  const cliente_id = telefone ? await clientePorFone(adm, telefone) : null;
  let ins = await adm.from("wa_conversas").insert({ jid, telefone: telefone || null, nome: nomeWa || null, cliente_id, ...(lid ? { lid } : {}) }).select().single();
  if (ins.error && /lid/.test(ins.error.message)) ins = await adm.from("wa_conversas").insert({ jid, telefone: telefone || null, nome: nomeWa || null, cliente_id }).select().single(); // etapa 0033 ainda não rodada
  if (ins.error && /duplicate/i.test(ins.error.message)) return (await adm.from("wa_conversas").select("*").eq("jid", jid).single()).data;
  return ins.data;
}

/**
 * Fichas que podem ter este telefone. O banco já filtra pelos 8 últimos dígitos (em qualquer formatação),
 * em vez de devolver todas as fichas com telefone; quem chama continua comparando exatamente, como antes.
 */
export async function fichasComFone<T = { id: string; telefone: string }>(adm: Adm, tel: string | null | undefined, colunas = "id,telefone"): Promise<T[]> {
  const d = soFone(tel); const pad = d.length >= 12 ? padraoDigitos(d.slice(-8)) : null;
  let q = adm.from("clientes").select(colunas).not("telefone", "is", null);
  if (pad) q = q.ilike("telefone", pad);
  const { data } = await q.limit(5000);
  return (data || []) as T[];
}

export async function clientePorFone(adm: Adm, tel: string): Promise<string | null> {
  const k = chaveFone(tel); if (!k) return null;
  const data = await fichasComFone(adm, tel);
  const achados = (data || []).filter((x: { telefone: string }) => String(x.telefone).split(/[\/,;]| e /).some((t) => chaveFone(t) === k));
  return achados.length === 1 ? achados[0].id : null; // dois clientes com o mesmo telefone: deixa para a equipe escolher
}


/** envia um texto numa conversa e grava a mensagem (usado pelo agente) */
export async function enviarTextoNaConversa(adm: Adm, conv: { id: string; jid: string; telefone: string | null }, texto: string, op: { agente?: boolean; por?: string | null; semSubir?: boolean; bruto?: Record<string, unknown>; imagem?: { caminho: string; mime: string; nome: string } } = {}) {
  const { INSTANCIA, evo, destinoWa } = await import("./whatsapp");
  const numero = destinoWa(conv);
  if (!numero) throw new Error("Contato sem telefone nem identificador do WhatsApp.");
  let r: { key?: { id?: string } };
  if (op.imagem) {
    // foto (com legenda opcional): o servidor do WhatsApp baixa por um link temporário
    const { data: link } = await adm.storage.from("documentos").createSignedUrl(op.imagem.caminho, 900);
    if (!link?.signedUrl) throw new Error("Não consegui preparar a foto para envio.");
    r = await evo<{ key?: { id?: string } }>(`/message/sendMedia/${INSTANCIA()}`, "POST", { number: numero, mediatype: "image", mimetype: op.imagem.mime, caption: texto || undefined, media: link.signedUrl, fileName: op.imagem.nome });
  } else r = await evo<{ key?: { id?: string } }>(`/message/sendText/${INSTANCIA()}`, "POST", { number: numero, text: texto });
  const em = new Date().toISOString();
  const { data } = await adm.from("wa_mensagens").upsert({ conversa_id: conv.id, wa_id: r?.key?.id || null, de_mim: true, texto: texto || null, tipo: op.imagem ? "imagem" : "texto", ...(op.imagem ? { anexo: op.imagem.caminho, anexo_nome: op.imagem.nome, anexo_mime: op.imagem.mime } : {}), status: "enviada", enviado_por: op.por || null, agente: !!op.agente, bruto: { key: r?.key || null, ...(op.bruto || {}) }, em }, { onConflict: "wa_id" }).select().single();
  if (!op.semSubir) await adm.from("wa_conversas").update({ ultima_em: em, ultima_texto: (texto || (op.imagem ? "📷 Foto" : "")).slice(0, 200) }).eq("id", conv.id); // aviso em massa não sobe a conversa na lista
  return data;
}

/** fones da ficha (pode haver mais de um no campo) batem com o da conversa? */
export function foneBate(telefoneFicha: string | null | undefined, telefoneConversa: string | null | undefined) {
  if (!telefoneFicha || !telefoneConversa) return false;
  const k = chaveFone(telefoneConversa);
  return String(telefoneFicha).split(/[\/,;]| e /).some((t) => chaveFone(t) === k);
}

const STATUS: Record<string, string> = { PENDING: "enviando", SERVER_ACK: "enviada", DELIVERY_ACK: "entregue", READ: "lida", PLAYED: "lida", ERROR: "erro" };
export const statusWa = (s: unknown) => STATUS[String(s || "")];

/**
 * Grava uma mensagem do WhatsApp (evento do webhook ou mensagem recuperada do servidor pelo vigia).
 * Devolve null quando não é para gravar (grupo, reação…) ou quando já estava gravada.
 */
export async function gravarMensagem(adm: Adm, d: Record<string, any>, op: { recuperada?: boolean; fresca?: boolean } = {}) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const key = d?.key || {}; const jid = String(key.remoteJid || "");
  if (!jid || /@g\.us$|@broadcast$|@newsletter$|^status@/.test(jid)) return null; // grupos, status e canais ficam de fora
  const m = lerMensagem(d.message);
  if (m.tipo === "reacao" || (m.tipo === "outro" && !m.texto && !d.message?.contactMessage)) return null; // reações e mensagens de sistema
  const deMim = !!key.fromMe;
  if (op.recuperada && key.id) { const { data: ja } = await adm.from("wa_mensagens").select("id").eq("wa_id", key.id).maybeSingle(); if (ja) return null; }
  const tel = telefoneDaChave(key);
  // conversa pelo telefone sempre que ele vier (mesmo que a mensagem chegue pelo @lid)
  const conv = await conversaDe(adm, tel && /@lid$/.test(jid) ? tel + "@s.whatsapp.net" : jid, tel, deMim ? null : d.pushName || null, lidDaChave(key) || undefined);
  if (!conv) return null;
  const em = d.messageTimestamp ? new Date(Number(d.messageTimestamp) * 1000).toISOString() : new Date().toISOString();
  const st = deMim ? statusWa(d.status ?? d.MessageUpdate?.[d.MessageUpdate.length - 1]?.status) || "enviada" : null;
  const { data: ins } = await adm.from("wa_mensagens").upsert({
    conversa_id: conv.id, wa_id: key.id || null, de_mim: deMim, texto: m.texto || null, tipo: m.tipo, anexo_nome: m.nome || null, anexo_mime: m.mime || null,
    status: st, bruto: { key, messageType: d.messageType || null, ...(op.recuperada ? { recuperada: true } : {}) }, em,
  }, { onConflict: "wa_id", ignoreDuplicates: true }).select();
  if (!ins?.length) return null; // já recebida (o sistema mesmo enviou)
  const maisNova = !conv.ultima_em || em >= conv.ultima_em; // mensagem recuperada pode ser mais antiga que a última da conversa
  await adm.from("wa_conversas").update({
    ...(maisNova ? { ultima_em: em, ultima_texto: (m.texto || RESUMO_TIPO[m.tipo] || "").slice(0, 200) } : {}), arquivada: false,
    ...(deMim ? {} : { nao_lidas: (conv.nao_lidas || 0) + 1, ...(op.recuperada && !op.fresca ? { aguardando_equipe: true } : {}) }), // recuperada antiga: fica para a equipe; fresca: o assistente responde
  }).eq("id", conv.id);
  return { conv, msgId: ins[0].id as string, waId: key.id as string | undefined, deMim, em };
}
