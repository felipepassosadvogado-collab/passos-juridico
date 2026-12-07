// Contato que chega só com o @lid: cai na conversa certa (pelo @lid guardado ou pelo telefone que veio junto).
import { describe, expect, it } from "vitest";
import { gravarMensagem } from "./whatsappDb";
import { bancoContado } from "./teste/bancoContado";

const msg = (id: string, key: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ key: { id, fromMe: false, ...key }, message: { conversation: "oi" }, messageTimestamp: 1796000000, pushName: "Maria Souza", ...extra });
describe("conversa pelo @lid", () => {
  it("lid + telefone: usa a conversa do telefone e guarda o lid; depois, só o lid cai na mesma conversa", async () => {
    const b = bancoContado({ wa_conversas: [{ id: "c1", jid: "5547999990000@s.whatsapp.net", telefone: "5547999990000", nome: "Maria Souza", lid: null, cliente_id: "k1", nao_lidas: 0 }], wa_mensagens: [], clientes: [] });
    await gravarMensagem(b.sb as never, msg("m1", { remoteJid: "45230921367600@lid", remoteJidAlt: "5547999990000@s.whatsapp.net" }));
    expect(b.db.wa_conversas.length).toBe(1); expect(b.db.wa_conversas[0].lid).toBe("45230921367600@lid");
    await gravarMensagem(b.sb as never, msg("m2", { remoteJid: "45230921367600@lid" }), { recuperada: true });
    expect(b.db.wa_conversas.length).toBe(1); expect(b.db.wa_mensagens.map((m) => m.conversa_id)).toEqual(["c1", "c1"]);
  });
  it("só o lid, nunca visto: liga pelo nome do WhatsApp quando há uma única conversa com esse nome", async () => {
    const b = bancoContado({ wa_conversas: [{ id: "c1", jid: "5547999990000@s.whatsapp.net", telefone: "5547999990000", nome: "Maria Souza", lid: null, cliente_id: "k1", nao_lidas: 0 }], wa_mensagens: [], clientes: [] });
    await gravarMensagem(b.sb as never, msg("m3", { remoteJid: "45230921367600@lid" }), { recuperada: true });
    expect(b.db.wa_conversas.length).toBe(1); expect(b.db.wa_conversas[0].lid).toBe("45230921367600@lid");
  });
});
