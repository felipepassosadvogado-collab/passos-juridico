// Ponte com a Evolution API (servidor próprio que mantém o WhatsApp do escritório conectado pelo QR-code).
// Só no servidor: a chave fica nas variáveis da Vercel (EVOLUTION_URL, EVOLUTION_API_KEY, EVOLUTION_INSTANCIA, WHATSAPP_WEBHOOK_SECRET).

import { estourouTempo } from "./operacao";
export const INSTANCIA = () => process.env.EVOLUTION_INSTANCIA || "escritorio";
export const configurado = () => !!(process.env.EVOLUTION_URL && process.env.EVOLUTION_API_KEY);

export class ErroWa extends Error { constructor(msg: string, public status = 502) { super(msg); } }

/** chamada à Evolution API */
export async function evo<T = unknown>(caminho: string, metodo: "GET" | "POST" | "DELETE" | "PUT" = "GET", corpo?: unknown): Promise<T> {
  if (!configurado()) throw new ErroWa("O WhatsApp ainda não foi configurado: falta cadastrar EVOLUTION_URL e EVOLUTION_API_KEY na Vercel.", 503);
  const base = process.env.EVOLUTION_URL!.replace(/\/+$/, "");
  let r: Response;
  try {
    // tempo-limite: se o servidor do WhatsApp travar (ex.: VPS em manutenção), a requisição não fica presa até o fim do prazo da Vercel
    const espera = Number(process.env.EVOLUTION_TIMEOUT_MS) || 30000 + (Number((corpo as { delay?: number } | undefined)?.delay) || 0);
    r = await fetch(base + caminho, { method: metodo, headers: { apikey: process.env.EVOLUTION_API_KEY!, "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined, cache: "no-store", signal: AbortSignal.timeout(espera) });
  } catch (e) {
    if (estourouTempo(e)) { console.warn("[operacao] " + JSON.stringify({ op: "evolution", caminho: caminho.split("/").slice(0, 3).join("/"), ok: false, erro: "tempo-limite" })); throw new ErroWa("O servidor do WhatsApp não respondeu a tempo. Tente de novo em instantes.", 504); }
    throw new ErroWa("Não consegui falar com o servidor do WhatsApp. Ele está ligado?");
  }
  const txt = await r.text(); let j: unknown = null; try { j = txt ? JSON.parse(txt) : null; } catch { j = txt; }
  if (!r.ok) {
    const m = JSON.stringify(j).slice(0, 300);
    if (r.status === 401 || r.status === 403) throw new ErroWa("O servidor do WhatsApp recusou a chave (EVOLUTION_API_KEY).", 503);
    throw new ErroWa(r.status === 404 ? "NAO_ENCONTRADO" : "O servidor do WhatsApp respondeu com erro: " + m, r.status);
  }
  return j as T;
}

/** só dígitos, com o 55 do Brasil */
export function soFone(s?: string | null) {
  let d = String(s || "").replace(/@.*$/, "").replace(/\D/g, "");
  if (!d) return "";
  if (d.length <= 11) d = "55" + d;
  return d;
}
/**
 * Para onde enviar: o telefone, se conhecido; senão o identificador interno do WhatsApp (@lid), que a Evolution
 * aceita como destino (contatos que escondem o número chegam só com ele).
 */
export function destinoWa(conv: { telefone?: string | null; jid: string }) {
  if (conv.telefone) return conv.telefone;
  if (/@s\.whatsapp\.net$/.test(conv.jid)) return soFone(conv.jid);
  if (/@lid$/.test(conv.jid)) return conv.jid;
  return "";
}
/** chave para comparar telefones brasileiros com ou sem o 9 extra: DDD + 8 últimos dígitos */
export function chaveFone(s?: string | null) {
  const d = soFone(s); if (d.length < 12 || !d.startsWith("55")) return d;
  return d.slice(2, 4) + d.slice(-8);
}

/** identifica de quem é a mensagem: o JID do telefone (@s.whatsapp.net), mesmo quando o WhatsApp manda o @lid */
export function telefoneDaChave(key: Record<string, unknown> | undefined) {
  const cands = [key?.remoteJid, key?.remoteJidAlt, key?.senderPn, key?.participantPn, key?.participant].map((x) => String(x || ""));
  const pn = cands.find((x) => /@s\.whatsapp\.net$/.test(x));
  return pn ? soFone(pn) : "";
}

/** identificador interno (@lid) do contato, se veio na mensagem */
export function lidDaChave(key: Record<string, unknown> | undefined) {
  const cands = [key?.remoteJid, key?.remoteJidAlt, key?.senderLid, key?.participantLid, key?.participant].map((x) => String(x || ""));
  return cands.find((x) => /@lid$/.test(x)) || "";
}

export type MsgWa = { tipo: string; texto: string; nome?: string; mime?: string };
/** texto e tipo de uma mensagem do WhatsApp (Baileys) */
export function lerMensagem(m: Record<string, any> | undefined): MsgWa { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!m) return { tipo: "outro", texto: "" };
  if (m.ephemeralMessage?.message) return lerMensagem(m.ephemeralMessage.message);
  if (m.viewOnceMessage?.message) return lerMensagem(m.viewOnceMessage.message);
  if (m.viewOnceMessageV2?.message) return lerMensagem(m.viewOnceMessageV2.message);
  if (m.documentWithCaptionMessage?.message) return lerMensagem(m.documentWithCaptionMessage.message);
  if (typeof m.conversation === "string") return { tipo: "texto", texto: m.conversation };
  if (m.extendedTextMessage) return { tipo: "texto", texto: m.extendedTextMessage.text || "" };
  if (m.imageMessage) return { tipo: "imagem", texto: m.imageMessage.caption || "", mime: m.imageMessage.mimetype };
  if (m.videoMessage) return { tipo: "video", texto: m.videoMessage.caption || "", mime: m.videoMessage.mimetype };
  if (m.audioMessage) return { tipo: "audio", texto: "", mime: m.audioMessage.mimetype };
  if (m.documentMessage) return { tipo: "documento", texto: m.documentMessage.caption || "", nome: m.documentMessage.fileName || m.documentMessage.title, mime: m.documentMessage.mimetype };
  if (m.stickerMessage) return { tipo: "figurinha", texto: "", mime: m.stickerMessage.mimetype };
  if (m.contactMessage) return { tipo: "outro", texto: "[contato] " + (m.contactMessage.displayName || "") };
  if (m.locationMessage) return { tipo: "outro", texto: "[localização]" };
  if (m.reactionMessage) return { tipo: "reacao", texto: m.reactionMessage.text || "" };
  if (m.buttonsResponseMessage) return { tipo: "texto", texto: m.buttonsResponseMessage.selectedDisplayText || "" };
  if (m.listResponseMessage) return { tipo: "texto", texto: m.listResponseMessage.title || "" };
  return { tipo: "outro", texto: "" };
}

export const RESUMO_TIPO: Record<string, string> = { imagem: "📷 Foto", video: "🎥 Vídeo", audio: "🎤 Áudio", documento: "📄 Documento", figurinha: "Figurinha", outro: "Mensagem" };
