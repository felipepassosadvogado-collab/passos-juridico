import { describe, expect, it } from "vitest";
import { dentroDoHorario, diasPrevistos, montarLista, montarTexto, PEDIDO_SAIR, proximoEnvio } from "./disparo";

describe("disparo de aviso", () => {
  it("nome do cliente no texto", () => {
    expect(montarTexto("Olá, {nome}! Tudo bem?", "MARIA DA SILVA")).toBe("Olá, Maria! Tudo bem?");
    expect(montarTexto("Olá, {nome}! Tudo bem?", "")).toBe("Olá! Tudo bem?");
  });
  it("intervalo sorteado entre 70% e 130%, só em horário comercial", () => {
    const qua10h = new Date("2026-12-09T13:00:00Z");
    expect(proximoEnvio(qua10h, 3, 8, 19, 0).getTime() - qua10h.getTime()).toBe(126e3);
    expect(proximoEnvio(qua10h, 3, 8, 19, 1).getTime() - qua10h.getTime()).toBe(234e3);
    // quarta 19h30 → quinta 8h; sexta 20h → segunda 8h; sábado → segunda
    expect(dentroDoHorario(new Date("2026-12-09T22:30:00Z"), 8, 19, 0).toISOString()).toBe("2026-12-10T11:00:00.000Z");
    expect(dentroDoHorario(new Date("2026-12-11T23:00:00Z"), 8, 19, 0).toISOString()).toBe("2026-12-14T11:00:00.000Z");
    expect(dentroDoHorario(new Date("2026-12-12T15:00:00Z"), 8, 19, 0).toISOString()).toBe("2026-12-14T11:00:00.000Z");
    expect(dentroDoHorario(new Date("2026-12-10T09:00:00Z"), 8, 19, 0).toISOString()).toBe("2026-12-10T11:00:00.000Z"); // 6h → 8h do mesmo dia
  });
  it("lista: um por telefone, sem quem saiu, quem já conversa primeiro", () => {
    const l = montarLista([
      { id: "a", nome: "Zé", telefone: "(47) 99999-0001" }, { id: "b", nome: "Ana", telefone: "47999990001" },
      { id: "c", nome: "Bia", telefone: "47999990002", nao_receber_avisos: true }, { id: "d", nome: "Caio", telefone: "47 99999-0003 / 47 3333-0000" }, { id: "e", nome: "Sem", telefone: null },
    ], new Set(["47999990003"]), (t) => t.slice(-11));
    expect(l.map((x) => x.cliente_id)).toEqual(["d", "a"]);
  });
  it("pedido para sair e dias previstos", () => {
    expect(["SAIR", "sair.", "Parar", "não quero mais receber"].every((x) => PEDIDO_SAIR.test(x))).toBe(true);
    expect(PEDIDO_SAIR.test("vou sair agora para o banco")).toBe(false);
    expect(diasPrevistos(1000, 120, 3)).toBe(9);
  });
});
