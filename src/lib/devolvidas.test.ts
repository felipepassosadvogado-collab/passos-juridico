import { describe, expect, it } from "vitest";
import { devolvidasEConcluidas } from "./devolvidas";
import type { Tarefa } from "./tipos";
const t = (o: Partial<Tarefa>) => ({ id: "x", status: "feito", responsavel: "amanda", enviado_em: "2026-11-26T12:13:00Z", devolvido_em: "2026-12-01T11:23:00Z", feito_em: "2026-12-01T11:23:30Z", feito_por: "felipe", aprovado_em: null, protocolo_avisado_em: null, ...o } as Tarefa);
describe("devolvida e concluída", () => {
  it("acha a concluída logo depois de devolver", () => { const r = devolvidasEConcluidas([t({})]); expect(r.length).toBe(1); expect(r[0].porOutro).toBe(true); expect(r[0].minutos).toBe(1); });
  it("não acha quando voltou para correção, foi aprovada, protocolada ou não está concluída", () => {
    expect(devolvidasEConcluidas([t({ enviado_em: "2026-12-01T15:00:00Z" }), t({ aprovado_em: "2026-12-01T16:00:00Z" }), t({ protocolo_avisado_em: "2026-12-01T17:00:00Z" }), t({ status: "ajustes" }), t({ devolvido_em: null })])).toEqual([]);
  });
});
