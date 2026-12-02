"use client";
// Painel (titular): tarefas devolvidas com ajustes e depois concluídas sem voltar para correção.
// Lista para conferir e devolver de verdade (volta para o responsável como "ajustes").
import { useMemo, useState } from "react";
import { useDados } from "@/lib/dados";
import { dataHoraBR } from "@/lib/formato";
import { devolvidasEConcluidas } from "@/lib/devolvidas";
import { useAcoesTarefa } from "@/components/tarefas";
import { useJanelas } from "@/components/janelas";

export function DevolvidasConcluidas() {
  const { tarefas, titular, nome, processos, v } = useDados(); const acoes = useAcoesTarefa(); const j = useJanelas();
  const lista = useMemo(() => devolvidasEConcluidas(tarefas.values()), [tarefas, v]); // eslint-disable-line react-hooks/exhaustive-deps
  const [ocultas, setOcultas] = useState<Set<string>>(() => { try { return new Set(JSON.parse(localStorage.getItem("devolvidas.ok") || "[]")); } catch { return new Set(); } });
  const [ocupado, setOcupado] = useState(false);
  const vis = lista.filter((s) => !ocultas.has(s.t.id));
  if (!titular || !vis.length) return null;
  const ok = (id: string) => { const n = new Set(ocultas); n.add(id); setOcultas(n); try { localStorage.setItem("devolvidas.ok", JSON.stringify([...n])); } catch { /* sem armazenamento */ } };
  const devolver = async (ids: string[]) => { setOcupado(true); try { for (const id of ids) { const t = tarefas.get(id); if (t) await acoes.status(t, "ajustes"); } } finally { setOcupado(false); } };
  return (
    <div className="panel dvc" role="alert">
      <div className="dvc-h"><strong>{vis.length} tarefa(s) devolvida(s) com ajustes e concluída(s) sem voltar para correção</strong>
        <span className="muted s">Os ajustes pedidos podem não ter sido feitos. Confira cada uma: “Devolver para os ajustes” faz a tarefa voltar para o responsável com o seu recado.</span>
        {vis.length > 1 && <button className="btn" disabled={ocupado} onClick={() => devolver(vis.map((s) => s.t.id))}>Devolver todas para os ajustes</button>}</div>
      <ul className="dvc-l">{vis.map(({ t, minutos, porOutro }) => { const p = t.processo_numero ? processos.get(t.processo_numero) : undefined; return (
        <li key={t.id}>
          <button className="reflink dvc-t" onClick={() => j.abrirTarefa(t.id)}><b>{t.descricao}</b>{p && <span className="muted s"> · {p.cliente_nome} · {p.mascara}</span>}</button>
          <span className="s muted">devolvida {dataHoraBR(t.devolvido_em)} · concluída {dataHoraBR(t.feito_em)}{minutos < 60 ? ` (${minutos} min depois)` : ""} por {nome(t.feito_por)}{porOutro ? "" : " (o próprio responsável)"}
            {t.nota_correcao ? <> · recado: “{t.nota_correcao.slice(0, 140)}{t.nota_correcao.length > 140 ? "…" : ""}”</> : null}</span>
          <span className="dvc-a"><button className="btn primary" disabled={ocupado} onClick={() => devolver([t.id])}>Devolver para os ajustes</button>
            <button className="btn ghost" title="Os ajustes já foram feitos ou não são mais necessários: sai desta lista" onClick={() => ok(t.id)}>Está certo assim</button></span>
        </li>); })}</ul>
    </div>
  );
}
