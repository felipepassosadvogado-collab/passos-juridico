import { describe, expect, it } from "vitest";
import { atividadesDeTarefas } from "./produtividade";
import { calcularProdutividade, refTarefa } from "./produtividade";

it("usa o menor entre a referência e o tempo real; baixa em lote não infla", () => {
  expect(refTarefa("Manifestação ao laudo pericial")).toBe(60); expect(refTarefa("Contato com o cliente")).toBe(10); expect(refTarefa(null, "qualquer")).toBe(15);
  const d = "2026-10-23T";
  const ativ = [
    { em: d + "09:40:00-03:00", tipo: "tarefa" as const, ref: 60 },  // 40 min desde a entrada (09:00) → 40
    { em: d + "11:00:00-03:00", tipo: "tarefa" as const, ref: 60 },  // 80 min depois → 60 (referência)
    ...Array.from({ length: 10 }, (_, i) => ({ em: d + `15:00:${String(i * 5).padStart(2, "0")}-03:00`, tipo: "tarefa" as const, ref: 15 })), // lote: 5 s entre elas
  ];
  const p = calcularProdutividade(ativ, [{ dia: "2026-10-23", primeiro: d + "09:00:00-03:00", segundos: 6 * 3600 }], 480);
  expect(p.diasTrabalhados).toBe(1);
  expect(Math.round(p.mediaMin)).toBe(40 + 60 + 15 + 9); // a 1ª do lote conta 15 (bem depois das 11h), as outras 9 ≈ 1 min cada
  expect(p.emLote).toBe(9); expect(p.nota).toBe("Abaixo do esperado"); expect(p.mediaSistemaMin).toBe(360);
});


describe("tarefas na produtividade: envios e peças refeitas", () => {
  const t = (id: string, o: Record<string, unknown> = {}) => ({ id, status: "ajustes", tipo: "Manifestação ao laudo pericial", descricao: "x", feito_em: null, feito_por: null, responsavel: "amanda", ...o });
  it("1º envio vale a peça; reenvio depois dos ajustes conta como peça refeita; não conta em dobro com a conclusão", () => {
    const envs = [{ tarefa_id: "a", em: "2026-11-23T16:55:00Z" }, { tarefa_id: "a", em: "2026-12-03T17:21:00Z" }, { tarefa_id: "b", em: "2026-12-03T12:00:00Z" }];
    const r = atividadesDeTarefas([t("a"), t("b", { status: "feito", feito_em: "2026-12-03T13:00:00Z", feito_por: "amanda" }), t("c", { status: "feito", feito_em: "2026-12-03T14:00:00Z", feito_por: "amanda", tipo: "Juntada" })], envs, "amanda", "2026-12-01T03:00:00Z", "2026-12-04T02:59:59Z");
    expect(r.map((x) => [x.cat, x.ref])).toEqual([["Peças refeitas após correção", 30], ["Peças enviadas para correção", 60], ["Tarefas concluídas", 15]]);
  });
});
describe("peça refeita anexada e não reenviada", () => {
  it("conta na hora em que anexou; depois do reenvio, conta só o reenvio", () => {
    const t = { id: "a", status: "ajustes", tipo: "Manifestação ao laudo pericial", descricao: "x", feito_em: null, feito_por: null, responsavel: "amanda", devolvido_em: "2026-12-03T16:59:00Z" };
    const envs = [{ tarefa_id: "a", em: "2026-11-23T16:55:00Z" }];
    const anx = [{ tarefa_id: "a", por: "amanda", em: "2026-12-03T17:21:00Z" }, { tarefa_id: "a", por: "felipe", em: "2026-12-03T16:59:00Z" }];
    const r = atividadesDeTarefas([t], envs, "amanda", "2026-12-01T03:00:00Z", "2026-12-04T02:59:59Z", anx);
    expect(r.map((x) => [x.cat, x.em])).toEqual([["Peças refeitas após correção", "2026-12-03T17:21:00Z"]]);
    const r2 = atividadesDeTarefas([t], [...envs, { tarefa_id: "a", em: "2026-12-03T18:00:00Z" }], "amanda", "2026-12-01T03:00:00Z", "2026-12-04T02:59:59Z", anx);
    expect(r2.map((x) => x.em)).toEqual(["2026-12-03T18:00:00Z"]);
  });
});
