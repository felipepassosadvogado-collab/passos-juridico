import { describe, expect, it } from "vitest";
import { podeExcluirAnexo } from "./anexoTarefa";
describe("excluir anexo da tarefa", () => {
  it("quem enviou exclui enquanto não está concluída; titular sempre; outro membro não", () => {
    expect(podeExcluirAnexo({ por: "amanda" }, { status: "revisao" }, "amanda", false)).toBe(true);
    expect(podeExcluirAnexo({ por: "amanda" }, { status: "feito" }, "amanda", false)).toBe(false);
    expect(podeExcluirAnexo({ por: "felipe" }, { status: "andamento" }, "amanda", false)).toBe(false);
    expect(podeExcluirAnexo({ por: "amanda" }, { status: "feito" }, "felipe", true)).toBe(true);
  });
});
