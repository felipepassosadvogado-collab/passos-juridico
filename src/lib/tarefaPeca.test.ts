import { describe, expect, it } from "vitest";
import { ehTarefaDePeca } from "./tarefasAtivas";
describe("tarefa de peça x tarefa simples", () => {
  it("peças passam por correção", () => {
    for (const tipo of ["Elaboração de inicial", "Recurso inominado", "Réplica", "Manifestação ao laudo pericial", "Contrarrazões", "Cumprimento de sentença / cálculos", "Embargos de declaração", "Petição simples", "Juntada"]) expect(ehTarefaDePeca({ tipo })).toBe(true);
    expect(ehTarefaDePeca({ tipo: "Outra", descricao: "Fazer petição de juntada do histórico de crédito" })).toBe(true);
  });
  it("simples só concluem", () => {
    for (const tipo of ["Protocolo da peça", "Protocolo da inicial", "Contato com o cliente", "Agendar coleta", "Confirmar comparecimento", "Enviar mensagem"]) expect(ehTarefaDePeca({ tipo })).toBe(false);
    expect(ehTarefaDePeca({ tipo: "Tarefa autônoma", descricao: "Tarefa autônoma: Verificar cada processo individualmente" })).toBe(false);
    expect(ehTarefaDePeca({ tipo: "Protocolo da peça", descricao: "Protocolar: Recurso inominado" })).toBe(false);
  });
  it("o que já foi para correção continua no fluxo", () => { expect(ehTarefaDePeca({ tipo: "Outra", descricao: "x", status: "ajustes" })).toBe(true); });
});
