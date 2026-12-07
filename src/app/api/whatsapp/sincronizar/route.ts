// Sincronizador do WhatsApp: com o sistema aberto, a cada minuto busca no servidor (Evolution) as mensagens das últimas
// horas e grava as que a entrega automática (webhook) não trouxe. Assim, mesmo quando a entrega falha, a mensagem do
// cliente aparece em até ~1 minuto. Roda no máximo a cada 45 s (para todos os computadores juntos).
// Mensagem recuperada com menos de 10 min: o assistente responde normalmente; mais antiga: fica marcada para a equipe.
import { after, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { membroDaRota } from "@/lib/rota";
import { medir } from "@/lib/operacao";
import { configurado, INSTANCIA, evo } from "@/lib/whatsapp";
import { gravarMensagem } from "@/lib/whatsappDb";
import { rodarAgente } from "@/lib/agente";

export const preferredRegion = "gru1";
export const maxDuration = 60;
export const dynamic = "force-dynamic";
const INTERVALO = 45e3, FRESCA = 10 * 60e3;
type Sync = { em: string; recuperadasHoje: number; dia: string; ultimaRecuperada: string | null; erro?: string | null };

export async function GET() {
  const m = await membroDaRota(); if (!m) return NextResponse.json({ erro: "Entre no sistema de novo." }, { status: 401 });
  if (!configurado()) return NextResponse.json({ ok: false });
  const adm = await supabaseAdmin();
  const { data: c } = await adm.from("config").select("valor").eq("chave", "whatsapp_sync").maybeSingle();
  const ant = (c?.valor || null) as Sync | null;
  if (ant?.em && Date.now() - Date.parse(ant.em) < INTERVALO) return NextResponse.json({ rodou: false });
  const agora = new Date(); const hoje = agora.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  // marca já (trava simples contra dois computadores ao mesmo tempo)
  await adm.from("config").upsert({ chave: "whatsapp_sync", valor: { ...(ant || {}), em: agora.toISOString() } }, { onConflict: "chave" });
  return medir("whatsapp.sincronizar", async () => {
    let novas = 0, erro: string | null = null; let ultima = ant?.ultimaRecuperada || null;
    try {
      const desde = new Date(Math.max(Date.now() - 2 * 3600e3, ant?.em ? Date.parse(ant.em) - 10 * 60e3 : 0)).toISOString();
      const recs: Record<string, any>[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
      for (let page = 1; page <= 3; page++) {
        const r = await evo<{ messages?: { records?: Record<string, any>[]; pages?: number } }>(`/chat/findMessages/${INSTANCIA()}`, "POST", // eslint-disable-line @typescript-eslint/no-explicit-any
          { where: { messageTimestamp: { gte: desde, lte: agora.toISOString() } }, page, offset: 100 });
        const l = r?.messages?.records || []; recs.push(...l); if (l.length < 100 || page >= (r?.messages?.pages || 1)) break;
      }
      for (const d of recs) {
        const ts = Number(d?.messageTimestamp) * 1000; const fresca = !!ts && Date.now() - ts < FRESCA;
        const g = await gravarMensagem(adm, d, { recuperada: true, fresca }).catch(() => null);
        if (!g) continue;
        novas++; ultima = g.em;
        if (!g.deMim && fresca) after(() => medir("whatsapp.agente", () => rodarAgente(adm, g.conv.id, g.msgId), { conversa: g.conv.id, origem: "sincronizador" }).catch(() => {}));
      }
    } catch (e) { erro = (e as Error).message.slice(0, 200); }
    const val: Sync = { em: agora.toISOString(), dia: hoje, recuperadasHoje: (ant?.dia === hoje ? ant.recuperadasHoje || 0 : 0) + novas, ultimaRecuperada: ultima, erro };
    await adm.from("config").upsert({ chave: "whatsapp_sync", valor: val }, { onConflict: "chave" });
    if (novas) {
      // anota no histórico do vigia (é o sinal de que a entrega automática falhou)
      const { data: v } = await adm.from("config").select("valor").eq("chave", "whatsapp_vigia").maybeSingle();
      const vg = (v?.valor || null) as { historico?: unknown[] } | null;
      if (vg) await adm.from("config").upsert({ chave: "whatsapp_vigia", valor: { ...vg, historico: [...(vg.historico || []), { em: agora.toISOString(), tipo: "conserto", texto: `Busquei no servidor ${novas} mensagem(ns) que a entrega automática não trouxe.` }].slice(-40) } }, { onConflict: "chave" });
    }
    return NextResponse.json({ rodou: true, novas, erro });
  }, {}, () => ({}));
}
