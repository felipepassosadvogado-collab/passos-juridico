// Tarefas devolvidas com ajustes e depois concluídas sem voltar para correção (os ajustes podem não ter sido feitos).
// Caso típico: quem corrigiu devolveu e, em seguida, clicou em "Concluir" achando que encerrava a correção.
import type { Tarefa } from "./tipos";

export type Suspeita = { t: Tarefa; minutos: number; porOutro: boolean };

export function devolvidasEConcluidas(ts: Iterable<Tarefa>): Suspeita[] {
  const out: Suspeita[] = [];
  for (const t of ts) {
    if (t.status !== "feito" || !t.devolvido_em || !t.feito_em) continue;
    if (t.enviado_em && t.enviado_em > t.devolvido_em) continue;      // voltou para correção depois de devolvida: fluxo seguiu
    if (t.aprovado_em && t.aprovado_em > t.devolvido_em) continue;    // foi aprovada depois
    if (t.protocolo_avisado_em) continue;                             // já protocolada
    if (t.feito_em < t.devolvido_em) continue;
    const minutos = Math.round((Date.parse(t.feito_em) - Date.parse(t.devolvido_em)) / 60000);
    out.push({ t, minutos, porOutro: !!t.feito_por && t.feito_por !== t.responsavel });
  }
  // primeiro as concluídas por outra pessoa logo depois de devolver (o engano mais provável)
  return out.sort((a, b) => Number(b.porOutro) - Number(a.porOutro) || a.minutos - b.minutos || b.t.feito_em!.localeCompare(a.t.feito_em!));
}
