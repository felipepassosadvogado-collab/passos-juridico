"use client";
// Tarefa aberta numa caixa (no estilo do ADVBOX): à esquerda a tarefa, as ações e a conversa;
// à direita o processo, as partes com WhatsApp e e-mail, e a publicação que gerou o prazo.
import { linkSeguro } from "@/lib/link";
import { WhatsappDoCliente } from "./whatsapp";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useDados } from "@/lib/dados";
import { bancoCurto, dataBR, dataHoraBR, foneWhatsapp, iniciais, nomeBonito } from "@/lib/formato";
import { hojeBR, isoData, paraData, proximoDiaUtil, situacaoPrazo } from "@/lib/prazos";
import { PROTOCOLO_ACAO, STATUS_NOME, atoPub, destinoProtocolo, faseCRM } from "@/lib/regras";
import type { Evento, Publicacao, Tarefa } from "@/lib/tipos";
import { ehTarefaDePeca, tarefaDeOrigem, versaoFinal } from "@/lib/tarefasAtivas";
import { FormEdicao, FormRevisao, ListaAnexos, useAcoesTarefa, useAnexarTarefa } from "./tarefas";
import { CorpoEvento } from "./processo";
import { useJanelas } from "./janelas";
import { useVisor } from "./visor";
import { JornadaAtendimento } from "./jornada";
import { ProtocolarCaso } from "./FichaCliente";
import { BlocoAviso, ConfirmacaoCliente, useCriarAviso } from "./avisos";
import { Avatar, Ic, RostoOuIniciais, SelResp, useConfirmar } from "./ui";

const diaSemana = (iso?: string | null) => (iso ? paraData(iso).toLocaleDateString("pt-BR", { timeZone: "UTC", weekday: "long" }).split("-")[0] + ", " + dataBR(iso) : "—");
function haQuanto(iso: string) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "agora"; if (m < 60) return `há ${m} min`; const h = Math.round(m / 60); if (h < 24) return `há ${h} ${h === 1 ? "hora" : "horas"}`;
  const d = Math.round(h / 24); return `há ${d} ${d === 1 ? "dia" : "dias"}`;
}
const S = (d: string) => <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: d }} />;

export function JanelaTarefa({ id, onFechar }: { id: string; onFechar: () => void }) {
  const { tarefas, processos, clientes, casos, anexos, avisos, sb, eu, titular, nome, aviso, registrar } = useDados(); const j = useJanelas();
  const acoes = useAcoesTarefa(); const confirmar = useConfirmar(); const anexarTarefa = useAnexarTarefa();
  const t = tarefas.get(id);
  const [form, setForm] = useState<"" | "enviar" | "devolver" | "editar" | "protocolo" | "aprovar" | "semPeca">(""); const [motivoSemPeca, setMotivoSemPeca] = useState(""); const [prot, setProt] = useState({ numero: "", obs: "" }); const [salvando, setSalvando] = useState(false);
  const [aba, setAba] = useState<"atividade" | "historico">("atividade");
  const [vaiProt, setVaiProt] = useState<string[] | null>(null); // arquivos escolhidos para o protocolo (null = a versão final sugerida)
  const [protAte, setProtAte] = useState(() => isoData(proximoDiaUtil(paraData(hojeBR()))));
  const [evs, setEvs] = useState<Evento[]>([]); const [pub, setPub] = useState<Publicacao | null>(null); const [txt, setTxt] = useState("");
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onFechar(); };
    document.addEventListener("keydown", k); document.body.classList.add("sem-rolagem");
    return () => { document.removeEventListener("keydown", k); document.body.classList.remove("sem-rolagem"); };
  }, [onFechar]);
  useEffect(() => {
    sb.from("eventos").select("*").eq("tarefa_id", id).order("em").then(({ data }: { data: unknown }) => setEvs((data as Evento[]) || []));
  }, [id, sb, t?.status, t?.editado_em, t?.protocolo_avisado_em]);
  useEffect(() => {
    if (t?.publicacao_id) sb.from("publicacoes").select("id,data,tipo_doc,tipo_com,orgao,link,processo_numero").eq("id", t.publicacao_id).maybeSingle().then(({ data }: { data: unknown }) => setPub(data as Publicacao | null));
  }, [t?.publicacao_id, sb]);
  if (!t) return <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onFechar()}><div className="modal" style={{ height: "auto" }}><div className="empty">Tarefa não encontrada (talvez tenha sido excluída). <button className="reflink" onClick={onFechar}>Fechar</button></div></div></div>;
  const p = t.processo_numero ? processos.get(t.processo_numero) : undefined; const caso = t.caso_id ? casos.get(t.caso_id) : undefined;
  const cli = p?.cliente_id ? clientes.get(p.cliente_id) : caso?.cliente_id ? clientes.get(caso.cliente_id) : undefined;
  const done = t.status === "feito"; const souResp = t.responsavel === eu.id; const souCriador = t.criado_por === eu.id;
  // quem pode mover a tarefa: o responsável, quem a criou e o titular (aprovar/devolver continua só com quem corrige)
  const movo = souResp || souCriador || titular; const souRev = t.status === "revisao" && t.revisor === eu.id;
  const dest = destinoProtocolo(t, eu.id); const podeEditar = titular || t.criado_por === eu.id; const s = situacaoPrazo(t.vencimento);
  const alterna = (x: typeof form) => setForm(form === x ? "" : x);
  // arquivos que vão para a tarefa de protocolo: a versão final já vem marcada; as anteriores ficam desmarcadas
  const docsPeca = [...anexos.values()].filter((a) => a.tarefa_id === t.id).sort((a, b) => b.em.localeCompare(a.em));
  const finais = new Set(versaoFinal(docsPeca).map((d) => d.id));
  const marcados = vaiProt ?? [...finais];
  const aprovar = async () => { setSalvando(true); try { if (await acoes.aprovar(t, protAte, marcados)) { setForm(""); setVaiProt(null); } } finally { setSalvando(false); } };
  const ehProtocolo = t.tipo === "Protocolo da inicial" || t.tipo === "Protocolo da peça";
  // peça: Enviar para correção → aprovada → protocolada (conclui). Tarefa simples: só Concluir. Nunca os dois juntos.
  const peca = ehTarefaDePeca(t);
  // devolvida e quem corrigiu já anexou a versão corrigida: dá para aprovar com ela ou protocolar direto
  const correcaoPronta = t.status === "ajustes" && [...anexos.values()].some((d) => d.tarefa_id === t.id && d.etapa === "devolucao" && !!t.devolvido_em && Date.parse(d.em) >= Date.parse(t.devolvido_em) - 5 * 60e3);
  const podeProtocolar = movo && !t.protocolo_avisado_em && (!["revisao", "ajustes"].includes(t.status) || correcaoPronta);
  const registrarProtocolo = async () => {
    if (!prot.numero.trim() && !confirmar("p" + t.id, aviso, "Sem o nº do protocolo? Clique de novo em “Registrar” para salvar assim mesmo.")) return;
    setSalvando(true); const ok = await acoes.protocolo(t, true, prot.numero, prot.obs); setSalvando(false);
    if (ok) { setForm(""); setProt({ numero: "", obs: "" }); }
  };
  const comentar = async () => {
    const v = txt.trim(); if (!v) return; setTxt("");
    const ev = await registrar({ processo_numero: t.processo_numero, caso_id: t.processo_numero ? null : t.caso_id, tarefa_id: t.id, tipo: "comentario", dados: { texto: v.slice(0, 4000) } });
    if (ev) setEvs((l) => [...l, ev]); else { setTxt(v); aviso("O comentário não foi salvo. Tente de novo."); }
  };
  const comentarios = evs.filter((e) => e.tipo === "comentario").slice().reverse();
  // com fluxo de correção na tela, a aba mostra só o que ele não mostra (edições, atribuições, anexos avulsos…)
  const temFluxo = !!t.caso_id || evs.some((e) => e.tipo === "correcao_enviada") || ["revisao", "ajustes", "aprovada"].includes(t.status);
  const NO_FLUXO = ["tarefa_criada", "correcao_enviada", "correcao_devolvida", "correcao_aprovada", "protocolo_avisado", "tarefa_concluida"];
  const historico = evs.filter((e) => e.tipo !== "comentario" && (!temFluxo || !NO_FLUXO.includes(e.tipo))).slice().reverse();
  const wa = foneWhatsapp(cli?.telefone);
  const situacao = done ? <span className="pill ok">Cumprida{t.feito_em ? " em " + dataHoraBR(t.feito_em) : ""}</span>
    : <><span className={"pill " + (t.status === "aberto" ? s.cor : t.status === "aprovada" ? "ok" : t.status === "andamento" ? "acc" : "soon")}>{STATUS_NOME[t.status]}</span> <span className={"pill " + s.cor}>{s.texto}</span></>;
  return (
    <div className="modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onFechar(); }}>
      <div className="modal largo tj" role="dialog" aria-modal="true" aria-label={"Tarefa: " + t.descricao}>
        <div className="tj-barra">
          {movo && t.status !== "revisao" && (done || !peca) && (() => {
            // devolvida com ajustes e quem clica não é o responsável: a tarefa está com ele para corrigir — concluir pede confirmação
            const comOutro = t.status === "ajustes" && !souResp;
            // reabrir uma tarefa que foi concluída logo depois de devolvida: volta para "ajustes" (com o responsável), não para o começo
            const voltaAjustes = !!t.devolvido_em && (!t.enviado_em || t.devolvido_em >= t.enviado_em);
            return <button className={done || comOutro ? "btn" : "btn primary"} title={done ? (voltaAjustes ? "Reabrir: volta para " + nome(t.responsavel).split(" ")[0] + " fazer os ajustes pedidos" : "Reabrir a tarefa") : comOutro ? "A tarefa está com " + nome(t.responsavel).split(" ")[0] + " para os ajustes; concluir encerra sem eles" : "Concluir a tarefa"}
              onClick={() => {
                if (done) { acoes.status(t, voltaAjustes ? "ajustes" : "aberto"); return; }
                if (comOutro && !confirmar("cc" + t.id, aviso, "A tarefa está com " + nome(t.responsavel).split(" ")[0] + " para fazer os ajustes que você pediu. Concluir agora encerra a tarefa sem os ajustes. Clique de novo em “Concluir” para confirmar.")) return;
                acoes.status(t, "feito");
              }}>{done ? "↺ Reabrir" : "✓ Concluir"}</button>;
          })()}
          {movo && t.status === "aberto" && <button className="btn" onClick={() => acoes.status(t, "andamento")}>Iniciar</button>}
          {movo && !done && peca && ["aberto", "andamento"].includes(t.status) && <button className="btn ghost" title="Quando não há peça a fazer (ex.: o cliente não tem o documento, a juntada já foi feita, a tarefa perdeu o objeto). Pede o motivo, que fica no histórico." onClick={() => alterna("semPeca")}>{form === "semPeca" ? "Cancelar" : "Encerrar sem peça…"}</button>}
          {movo && !done && peca && !["revisao", "aprovada"].includes(t.status) && <button className={form === "enviar" ? "btn" : "btn primary"} title="Peça pronta: vai para correção. A tarefa só fica concluída depois de aprovada e protocolada." onClick={() => alterna("enviar")}>{form === "enviar" ? "Cancelar envio" : "Enviar p/ correção"}</button>}
          {souRev && <button className="btn primary" onClick={() => alterna("aprovar")}>{form === "aprovar" ? "Cancelar" : "Aprovar"}</button>}
          {correcaoPronta && (t.revisor === eu.id || titular) && <button className="btn" title="Você mesmo já corrigiu e anexou a versão final: aprova com ela e cria a tarefa de protocolo" onClick={() => acoes.aprovar(t)}>✓ Aprovar com a versão que corrigi</button>}
          {souRev && <button className="btn" onClick={() => alterna("devolver")}>{form === "devolver" ? "Cancelar" : "Devolver com ajustes"}</button>}
          {podeProtocolar && <button className={t.status === "aprovada" ? "btn primary" : "btn"} onClick={() => alterna("protocolo")}>{form === "protocolo" ? "Cancelar protocolo" : <>{S('<path d="M4 10.5l4 4 8-9"/>')}Protocolado</>}</button>}
          {t.processo_numero && !done && (movo || souRev) && <button className="btn" onClick={() => /presta[cç][aã]o de contas/i.test((t.tipo || "") + " " + t.descricao) ? j.gerarPrestacao({ numero: t.processo_numero!, tarefaId: t.id }) : /cumprimento/i.test((t.tipo || "") + " " + t.descricao) ? j.gerarCumprimento({ numero: t.processo_numero!, tarefaId: t.id }) : j.gerarPeca({ numero: t.processo_numero!, publicacaoId: t.publicacao_id, tarefaId: t.id, tipo: t.tipo })}>{Ic.claude}{/presta[cç][aã]o de contas/i.test((t.tipo || "") + " " + t.descricao) ? "Gerar prestação de contas" : /cumprimento/i.test((t.tipo || "") + " " + t.descricao) ? "Gerar cumprimento" : "Gerar petição"}</button>}
          <button className="btn ghost" onClick={async () => { const u = location.origin + "/agenda?tarefa=" + t.id; try { await navigator.clipboard.writeText(u); aviso("Link da tarefa copiado."); } catch { aviso(u); } }}>{S('<path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-.9.9M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l.9-.9"/>')}Copiar link</button>
          {podeEditar && <button className="btn ghost" title={form === "editar" ? "Fechar a edição sem salvar" : "Editar prazo, responsável e descrição desta tarefa"} aria-expanded={form === "editar"} onClick={() => alterna("editar")}>{S('<path d="M13.5 3.5l3 3L7 16H4v-3z"/>')}{form === "editar" ? "Fechar edição" : "Editar"}</button>}
          {podeEditar && <button className="btn ghost" title="Excluir esta tarefa (pede um segundo clique para confirmar)" onClick={() => { if (confirmar("x" + t.id, aviso, "Clique de novo em “Excluir” para confirmar.")) { acoes.excluir(t); onFechar(); } }}>{S('<path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10"/>')}Excluir</button>}
          <button className="icb tj-x" title="Fechar" aria-label="Fechar" onClick={onFechar}>✕</button>
        </div>
        <div className="tj-corpo">
          <div className="tj-esq">
            <h2 className="tj-tit">{t.urgente && <span className="selo urg">Urgente</span>}{t.importante && <span className="selo imp">Importante</span>}{t.descricao}</h2>
            <dl className="tj-kv">
              <dt>Responsável</dt><dd><span className="chip"><Avatar id={t.responsavel} pequeno />{t.responsavel ? nome(t.responsavel) : "Sem responsável"}</span>
                {!t.responsavel && titular && !done && <SelResp valor={null} vazio="— atribuir a —" onChange={(v) => v && acoes.atribuir(t, v)} />}</dd>
              {t.revisor && <><dt>Corrige</dt><dd><span className="chip"><Avatar id={t.revisor} pequeno />{nome(t.revisor)}</span>{(t.status === "revisao" || t.status === "ajustes") && t.correcao_ate && <span className={"pill " + situacaoPrazo(t.correcao_ate).cor} style={{ marginLeft: 8 }}>{t.status === "revisao" ? "corrigir" : "ajustar"} até {dataBR(t.correcao_ate)}</span>}</dd></>}
              <dt>Situação</dt><dd>{situacao}</dd>
              <dt>Prazo fatal</dt><dd>{S('<rect x="3" y="4.5" width="14" height="12" rx="2"/><path d="M3 8.5h14M7 3v3M13 3v3"/>')} {diaSemana(t.vencimento)}{t.dias ? <span className="muted"> · {t.dias} dias úteis</span> : null}</dd>
              <dt>Anexos</dt><dd><ListaAnexos t={t} />
                <label className="btn ghost tj-anexar" title="Juntar arquivos a esta tarefa (PDF, Word, Excel, fotos), sem enviar para correção">+ Anexar<input type="file" hidden multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.xlsm,.csv,.ods,.odt,.txt,.jpg,.jpeg,.png,.webp,.heic,.zip" onChange={async (e) => {
                  const fs = Array.from(e.target.files || []).filter((f) => { if (!/\.(pdf|docx?|xlsx?|xlsm|csv|ods|odt|txt|jpe?g|png|webp|heic|zip)$/i.test(f.name)) { aviso(f.name + ": use PDF, Word, Excel, foto ou .zip."); return false; } if (f.size > 20 * 1048576) { aviso(f.name + " passa de 20 MB."); return false; } return true; });
                  e.target.value = ""; if (fs.length && await anexarTarefa([t.id], fs)) aviso(fs.length > 1 ? fs.length + " arquivos anexados." : "Arquivo anexado.");
                }} /></label></dd>
              <dt>Criado por</dt><dd><span className="chip"><Avatar id={t.criado_por} pequeno />{nome(t.criado_por)}</span> <span className="muted">{dataHoraBR(t.criado_em)} ({haQuanto(t.criado_em)})</span></dd>
              {t.protocolo_avisado_em && <><dt>Protocolo</dt><dd className="tj-prot"><span className="pill ok">✓ protocolado em {dataHoraBR(t.protocolo_avisado_em)}</span>
                {t.protocolo_numero && <span>nº <strong className="mono">{t.protocolo_numero}</strong> <button className="icb-q mini" title="Copiar o nº do protocolo" aria-label="Copiar o número do protocolo" onClick={async () => { try { await navigator.clipboard.writeText(t.protocolo_numero!); aviso("Nº do protocolo copiado."); } catch { aviso(t.protocolo_numero!); } }}>{S('<rect x="6.5" y="6.5" width="10" height="10" rx="2"/><path d="M13.5 6.5V4.5a1 1 0 0 0-1-1h-8a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h2"/>')}</button></span>}
                {t.protocolo_obs && <span className="muted" style={{ flexBasis: "100%" }}>“{t.protocolo_obs}”</span>}</dd></>}
            </dl>
            {cli && <WhatsappDoCliente key={cli.id} clienteId={cli.id} inicioAberto={!!t.aviso_id || /contato|retorno|avisar/i.test((t.tipo || "") + " " + t.descricao)} />}
            {t.aviso_id && avisos.get(t.aviso_id) && (() => { const av = avisos.get(t.aviso_id!)!; return <div className="tj-corr">
              <div className="tj-corr-h"><strong>Aviso ao cliente</strong><span className="muted s">{av.tipo_evento || "Ato"}{av.data_evento ? " · " + dataBR(av.data_evento) + (av.hora ? " às " + av.hora.slice(0, 5) : "") : ""}{av.local ? " · " + av.local : ""}</span></div>
              <div className="muted s">Registre aqui o retorno do cliente; ao confirmar, esta conferência é concluída sozinha.</div>
              <ConfirmacaoCliente av={av} />
              <div><button className="reflink" onClick={() => j.abrirAviso(av.id)}>Abrir o aviso (mensagem e WhatsApp)</button></div>
            </div>; })()}
            {t.tipo === "Protocolo da inicial" && <AvisoProtocolo numero={t.processo_numero || caso?.processo_numero || null} />}
            {t.tipo === "Protocolo da inicial" && caso && !caso.processo_numero && !done && <div className="tj-corr">
              <div className="tj-corr-h"><strong>Protocolo da inicial</strong><span className="muted s">a peça e a pasta estão nos anexos acima</span></div>
              <ol className="tj-passos"><li>Protocole no eproc com os arquivos da pasta.</li><li>Cole abaixo o nº do processo: o atendimento vira processo judicial e as publicações passam a ser acompanhadas.</li><li>Depois, “Protocolado” registra o protocolo e conclui esta tarefa.</li></ol>
              <ProtocolarCaso casoId={caso.id} voltar />
            </div>}
            {souRev && <div className="tj-corr">
              <div className="tj-corr-h"><strong>Você está corrigindo esta peça</strong><span className="muted s">enviada por {nome(t.responsavel)}{t.enviado_em ? " em " + dataHoraBR(t.enviado_em) : ""}</span></div>
              <ol className="tj-passos">
                <li>Abra os anexos, na linha “Anexos” acima: clique para ver ao lado; o Word você baixa e corrige.</li>
                <li>Confira a documentação{t.nota_correcao && /[✓✗]/.test(t.nota_correcao) ? " pela lista do recado" : ""}{(cli || caso) ? <> ou abra a <button className="reflink" onClick={() => j.abrirInicial({ clienteId: cli?.id || null, banco: p?.banco || caso?.banco || "", numero: t.processo_numero, casoId: t.caso_id })}>pasta para protocolo</button></> : null}.</li>
                <li><b>Aprovar</b> {t.tipo === "Elaboração de inicial" && !t.processo_numero ? "cria a tarefa “Protocolo da inicial” para " : "cria a tarefa de protocolo (com a data que você escolher) para "}{nome(t.responsavel).split(" ")[0]}; <b>Devolver com ajustes</b> manda de volta com o seu recado e, se quiser, a versão corrigida.</li>
              </ol>
              <div className="tools"><button className="btn primary" onClick={() => alterna("aprovar")}>{form === "aprovar" ? "Cancelar" : "✓ Aprovar"}</button><button className="btn" onClick={() => alterna("devolver")}>{form === "devolver" ? "Cancelar" : "Devolver com ajustes"}</button></div>
            </div>}
            {ehProtocolo && t.status !== "feito" && docsPeca.filter((d) => !/\.zip$/i.test(d.nome)).length > 1 && <div className="banner erro" role="alert">
              <b>Atenção: esta tarefa tem {docsPeca.filter((d) => !/\.zip$/i.test(d.nome)).length} arquivos anexados.</b> Antes de protocolar, confira qual é a <b>versão final aprovada</b>; pode haver versão anterior junto.
              {t.origem_id && tarefas.get(t.origem_id) && <> <button className="reflink" onClick={() => j.abrirTarefa(t.origem_id!)}>Ver as rodadas de correção</button></>}</div>}
            {correcaoPronta && souResp && !form && <div className="tj-falta-env" role="status">
              <span><b>{nome(t.revisor).split(" ")[0]} já anexou a versão corrigida.</b> Se não falta mais nada, protocole essa versão (botão <b>Protocolado</b>) — a tarefa é concluída. Se ainda há ajustes seus, faça e use <b>Enviar p/ correção</b>.</span>
              <button className="btn primary" onClick={() => alterna("protocolo")}>Protocolado</button>
            </div>}
            {(() => {
              // inicial duplicada: a petição foi enviada para correção por outra tarefa da mesma inicial (criada depois);
              // esta ficou parada sem a peça — dá para encerrá-la como duplicada
              if (t.tipo !== "Elaboração de inicial" || !["aberto", "andamento"].includes(t.status) || t.enviado_em) return null;
              const outra = [...tarefas.values()].find((x) => x.id !== t.id && x.tipo === "Elaboração de inicial" && x.criado_em > t.criado_em
                && ["revisao", "ajustes", "aprovada", "feito"].includes(x.status) && (t.processo_numero ? x.processo_numero === t.processo_numero : !!t.caso_id && x.caso_id === t.caso_id));
              if (!outra || !(movo || souRev)) return null;
              return <div className="tj-falta-env" role="status">
                <span>A petição desta inicial foi enviada por outra tarefa: <button className="reflink" onClick={() => j.abrirTarefa(outra.id)}><b>{outra.descricao}</b></button> ({STATUS_NOME[outra.status]?.toLowerCase()}). Esta ficou duplicada, sem a peça.</span>
                <button className="btn primary" onClick={async () => {
                  if (await acoes.status(t, "feito")) registrar({ tarefa_id: t.id, processo_numero: t.processo_numero, caso_id: t.caso_id, tipo: "comentario", dados: { texto: "Tarefa encerrada como duplicada: a inicial seguiu pela tarefa “" + outra.descricao + "”." } });
                }}>Encerrar esta (duplicada)</button>
              </div>;
            })()}
            {(() => {
              // devolvida com ajustes e já tem arquivo novo do responsável, mas ainda não voltou para correção
              if (t.status !== "ajustes" || !t.devolvido_em) return null;
              const novos = [...anexos.values()].filter((d) => d.tarefa_id === t.id && d.em > t.devolvido_em! && d.por === t.responsavel);
              if (!novos.length) return null;
              const ult = novos.sort((a, b) => b.em.localeCompare(a.em))[0];
              return <div className="tj-falta-env" role="status">
                <span><b>{souResp ? "Você anexou" : nome(t.responsavel).split(" ")[0] + " anexou"} a versão corrigida</b> ({ult.nome}, {dataHoraBR(ult.em)}), mas ela <b>ainda não voltou para correção</b>{souResp ? "." : ": a tarefa continua com " + nome(t.responsavel).split(" ")[0] + "."}</span>
                {souResp && <button className="btn primary" onClick={() => setForm("enviar")}>Enviar para correção</button>}
              </div>;
            })()}
            {t.caso_id ? <JornadaAtendimento t={t} eu={eu.id} /> : <FluxoCorrecao t={t} evs={evs} nome={nome} eu={eu.id} />}
            {t.nota_correcao && ["revisao", "ajustes"].includes(t.status) && <div className="ai tj-nota"><span className="muted">{(() => { const ult = [...evs].reverse().find((e) => e.tipo === (t.status === "revisao" ? "correcao_enviada" : "correcao_devolvida")); const quem = ult ? ` por ${ult.por === eu.id ? "você" : nome(ult.por).split(" ")[0]} em ${dataHoraBR(ult.em)}` : ""; return t.status === "revisao" ? `Recado de quem enviou${quem}:` : `Ajustes pedidos${quem}. O que fazer agora:`; })()}</span>
              <div>{t.nota_correcao.split("\n").map((l, i) => <div key={i} className={/^✓/.test(l) ? "ok-l" : /^✗/.test(l) ? "falta-l" : ""}>{l || "\u00a0"}</div>)}</div></div>}
            {!movo && !souRev && !done && t.responsavel && <div className="muted" style={{ fontSize: 12.5 }}>Só {nome(t.responsavel)} ou quem criou a tarefa ({nome(t.criado_por)}) pode iniciar ou concluir esta tarefa.</div>}
            {form === "semPeca" && <div className="tj-falta-env" role="group" aria-label="Encerrar sem peça">
              <label className="f" style={{ flex: 1, minWidth: 260 }}>Por que esta tarefa termina sem peça? <span className="muted s">(obrigatório — fica no histórico e o Dr. Felipe vê)</span>
                <input value={motivoSemPeca} autoFocus placeholder="Ex.: a cliente não tem atestado; a juntada foi feita junto com a manifestação" onChange={(e) => setMotivoSemPeca(e.target.value)} /></label>
              <button className="btn primary" disabled={motivoSemPeca.trim().length < 8} title={motivoSemPeca.trim().length < 8 ? "Escreva o motivo" : "Encerrar a tarefa"} onClick={async () => {
                const motivo = motivoSemPeca.trim();
                if (await acoes.status(t, "feito")) {
                  registrar({ tarefa_id: t.id, processo_numero: t.processo_numero, caso_id: t.caso_id, tipo: "comentario", dados: { texto: "Encerrada sem peça: " + motivo } });
                  setMotivoSemPeca(""); setForm("");
                }
              }}>Encerrar a tarefa</button>
            </div>}
            {form === "enviar" && t.tipo === "Elaboração de inicial" && (t.caso_id || t.processo_numero) && <div className="tj-falta-env" role="note">
              <span>Petição inicial: o jeito mais fácil é enviar pela <b>Pasta para protocolo</b> do cliente — vai a inicial em Word e a pasta (.zip) <b>nesta mesma tarefa</b>, sem precisar baixar e escolher os arquivos.</span>
              <button className="btn" onClick={() => { setForm(""); if (t.caso_id) j.abrirCaso(t.caso_id); else if (t.processo_numero) j.abrirProcesso(t.processo_numero); }}>Abrir a pasta do cliente</button>
            </div>}
            {form === "enviar" && <FormRevisao t={t} modo="enviar" onFim={() => setForm("")} />}
            {form === "devolver" && <FormRevisao t={t} modo="devolver" onFim={() => setForm("")} />}
            {form === "aprovar" && <div className="triage edit-t">
              <div className="wide" style={{ fontWeight: 600 }}>Aprovar {ehProtocolo ? "" : "e criar a tarefa de protocolo"}</div>
              {!ehProtocolo && <label className="f">Protocolar até<input type="date" value={protAte} min={hojeBR()} onChange={(e) => setProtAte(e.target.value)} /></label>}
              <div className="muted wide" style={{ fontSize: 12.5 }}>{ehProtocolo ? "" : `Cria a tarefa “${t.tipo === "Elaboração de inicial" && !t.processo_numero ? "Protocolo da inicial" : "Protocolar"}” para ${nome(t.responsavel).split(" ")[0]}, com a versão final da peça anexada (confira abaixo), vencendo no dia escolhido.`}{t.vencimento ? ` Prazo fatal da peça: ${dataBR(t.vencimento)}.` : ""}{t.vencimento && protAte > t.vencimento ? " Atenção: a data escolhida passa do prazo fatal." : ""}</div>
              {!ehProtocolo && docsPeca.length > 0 && <div className="wide tj-vai">
                <div style={{ fontWeight: 600, marginBottom: 4 }}>Vai para a tarefa de protocolo <span className="muted" style={{ fontWeight: 400 }}>· só o que estiver marcado</span></div>
                {docsPeca.map((d) => <label key={d.id} className={"chk" + (finais.has(d.id) ? "" : " antiga")}><input type="checkbox" checked={marcados.includes(d.id)} onChange={(e) => setVaiProt(e.target.checked ? [...marcados, d.id] : marcados.filter((x) => x !== d.id))} />
                  <span className="an">{d.nome}</span> <span className="muted s">· {nome(d.por).split(" ")[0]} · {dataHoraBR(d.em)}</span> {finais.has(d.id) ? <span className="pill ok">versão final</span> : <span className="pill soon">versão anterior</span>}</label>)}
                {!marcados.length && <div className="s late">Nenhum arquivo marcado: a tarefa de protocolo vai sem a peça.</div>}
              </div>}
              <div className="wide tools"><button className="btn primary" disabled={salvando} onClick={aprovar}>{salvando ? "Aprovando…" : "✓ Confirmar aprovação"}</button></div>
            </div>}
            {form === "editar" && <FormEdicao t={t} onFim={() => setForm("")} />}
            {form === "protocolo" && <div className="triage edit-t">
              <div className="wide" style={{ fontWeight: 600 }}>Informar o protocolo{dest ? " a " + nome(dest) : ""}</div>
              <label className="f wide">Nº do protocolo / evento no eproc<input autoFocus value={prot.numero} placeholder="ex.: evento 52 · protocolo 7200123456789" onChange={(e) => setProt({ ...prot, numero: e.target.value })}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); registrarProtocolo(); } }} /></label>
              <label className="f wide">Observação (opcional)<textarea rows={2} value={prot.obs} placeholder="ex.: juntei também o comprovante de residência" onChange={(e) => setProt({ ...prot, obs: e.target.value })} /></label>
              <div className="muted wide" style={{ fontSize: 12.5 }}>A data e o horário ficam registrados no momento do clique. O protocolo aparece nesta tarefa e na linha do tempo do processo{dest ? `, e ${nome(dest).split(" ")[0]} recebe o aviso no sino` : ""}.</div>
              <div className="tools wide"><button className="btn primary" disabled={salvando} onClick={registrarProtocolo}>{salvando ? "Registrando…" : done ? "Registrar protocolo" : "Registrar protocolo e concluir"}</button>
                <button className="btn ghost" onClick={() => setForm("")}>Cancelar</button></div>
            </div>}
            <div className="tj-abas" role="tablist">
              <button role="tab" aria-selected={aba === "atividade"} onClick={() => setAba("atividade")}>Atividade{comentarios.length ? ` (${comentarios.length})` : ""}</button>
              {(!temFluxo || historico.length > 0) && <button role="tab" aria-selected={aba === "historico"} onClick={() => setAba("historico")}>{temFluxo ? `Outras alterações (${historico.length})` : "Histórico completo"}</button>}
            </div>
            {aba === "atividade" ? <>
              <div className="tj-comp">
                <textarea rows={3} value={txt} placeholder={`Adicione um comentário para ${t.responsavel && t.responsavel !== eu.id ? nome(t.responsavel).split(" ")[0] : "a equipe"}…  (Ctrl+Enter envia)`} onChange={(e) => setTxt(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); comentar(); } }} />
                <div className="tools"><button className="btn primary" onClick={comentar}>Comentar</button><span className="muted" style={{ fontSize: 12 }}>O comentário fica na tarefa e na linha do tempo do processo; o Claude também lê ao gerar a petição.</span></div>
              </div>
              <div className="tlw" style={{ padding: 0 }}>{comentarios.length ? comentarios.map((e) => (
                <div key={e.id} className={"tl com" + (e.por === eu.id ? " meu" : "")}><div className="av"><RostoOuIniciais id={e.por} /></div>
                  <div className="bub"><div className="bh"><strong>{nome(e.por)}</strong> · {dataHoraBR(e.em)}</div><CorpoEvento e={e} nome={nome} /></div></div>)) : <div className="muted" style={{ fontSize: 13 }}>Nenhum comentário ainda.</div>}</div>
            </> : <div className="tlw" style={{ padding: 0 }}>{historico.length ? historico.map((e) => (
              <div key={e.id} className="tl"><div className={"av" + (e.por ? "" : " sys")}>{e.por ? <RostoOuIniciais id={e.por} /> : "—"}</div>
                <div className="bub"><div className="bh"><strong>{e.por ? nome(e.por) : "Sistema"}</strong> · {dataHoraBR(e.em)}</div><CorpoEvento e={e} t={t} nome={nome} /></div></div>)) : <div className="muted" style={{ fontSize: 13 }}>Sem histórico.</div>}</div>}
          </div>
          <aside className="tj-dir">
            {p ? <>
              <div className="tj-bloco"><div className="tj-rot">Processo</div>
                <div className="mono">{p.mascara} <button className="icb-q mini" title="Copiar o número do processo" aria-label="Copiar o número do processo" onClick={async () => { try { await navigator.clipboard.writeText(p.mascara); aviso("Número copiado."); } catch { aviso(p.mascara); } }}>{S('<rect x="6.5" y="6.5" width="10" height="10" rx="2"/><path d="M13.5 6.5V4.5a1 1 0 0 0-1-1h-8a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h2"/>')}</button></div>
                <button className="reflink" onClick={() => j.abrirProcesso(p.numero, { aba: "tarefas", alvo: "tar-" + t.id })}>Visualizar processo</button></div>
              <div className="tj-bloco"><div className="tj-rot">Partes envolvidas</div>
                <div style={{ fontWeight: 600 }}>{nomeBonito(cli?.nome || p.cliente_nome || "—")}</div>
                {wa && cli && <Link className="tj-wa" title="Abrir a conversa no WhatsApp do escritório" aria-label={"Abrir a conversa com o cliente no WhatsApp do escritório" + (cli.telefone ? ", " + cli.telefone : "")} href={"/whatsapp?cliente=" + cli.id} onClick={onFechar}>{S('<path d="M4 16l1-3.2A6.5 6.5 0 1 1 7.3 15z"/>')}{cli.telefone}</Link>}
                {cli?.email && <div className="s">{cli.email} <button className="icb-q mini" title="Copiar o e-mail do cliente" aria-label="Copiar o e-mail do cliente" onClick={async () => { try { await navigator.clipboard.writeText(cli.email!); aviso("E-mail copiado."); } catch { aviso(cli.email!); } }}>{S('<rect x="6.5" y="6.5" width="10" height="10" rx="2"/><path d="M13.5 6.5V4.5a1 1 0 0 0-1-1h-8a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h2"/>')}</button></div>}
                {cli && <Link className="reflink" href={"/clientes/" + cli.id} onClick={onFechar}>Ficha do cliente</Link>}
                {(p.reus || []).map((r, i) => <div key={i} className="s" style={{ color: "var(--fg)" }}>{i === 0 ? "vs " : ""}{nomeBonito(r)}</div>)}</div>
              <div className="tj-bloco"><div className="tj-rot">Juízo</div><div>{p.orgao || "—"}</div>{p.classe && <div className="s">{nomeBonito(p.classe)}</div>}
                {linkSeguro(pub?.link) && <a className="reflink" href={linkSeguro(pub?.link)} target="_blank" rel="noopener noreferrer">Visualizar no tribunal ↗</a>}</div>
              {faseCRM(p.fase) && <div className="tj-bloco"><div className="tj-rot">Fase</div><div>{faseCRM(p.fase)}</div></div>}
              {pub && <div className="tj-bloco"><div className="tj-rot">Publicação que gerou o prazo</div><div>{atoPub(pub)} · {dataBR(pub.data)}</div>
                <button className="reflink" onClick={() => j.abrirProcesso(p.numero, { aba: "intimacoes", alvo: "pub-" + pub.id })}>Ver a publicação</button></div>}
              <div className="tj-bloco"><div className="tj-rot">Responsável pelo processo</div><span className="chip"><Avatar id={p.responsavel} pequeno />{p.responsavel ? nome(p.responsavel) : "Sem responsável"}</span></div>
              <div className="tj-bloco"><div className="tj-rot">Réu principal</div><div>{bancoCurto(p.banco)}</div></div>
            </> : caso ? <>
              <div className="tj-bloco"><div className="tj-rot">Atendimento pré-processual</div><div style={{ fontWeight: 600 }}>{nomeBonito(caso.nome)}</div><div className="s">x {caso.banco || "banco a definir"}</div><div className="s">Etapa: {caso.etapa}</div>
                <button className="reflink" onClick={() => j.abrirCaso(caso.id)}>Abrir atendimento</button></div>
              {cli && <div className="tj-bloco"><div className="tj-rot">Cliente</div>{wa && <Link className="tj-wa" title="Abrir a conversa no WhatsApp do escritório" aria-label={"Abrir a conversa com o cliente no WhatsApp do escritório" + (cli.telefone ? ", " + cli.telefone : "")} href={"/whatsapp?cliente=" + cli.id} onClick={onFechar}>{cli.telefone}</Link>}{cli.email && <div className="s">{cli.email}</div>}</div>}
            </> : <div className="muted">Tarefa sem processo.</div>}
          </aside>
        </div>
      </div>
    </div>
  );
}

/** depois do protocolo da inicial: avisar o cliente (número do processo, juízo), na caixa padrão de aviso */
function AvisoProtocolo({ numero }: { numero: string | null }) {
  const { avisos, processos } = useDados(); const criar = useCriarAviso(); const [criando, setCriando] = useState(false);
  if (!numero || !processos.get(numero)) return <div className="tj-corr min"><div className="tj-corr-h"><strong>Avisar o cliente</strong><span className="muted s">cole o nº do processo abaixo e clique em “Transformar em processo judicial”: a mensagem ao cliente aparece aqui</span></div></div>;
  const av = [...avisos.values()].find((a) => a.processo_numero === numero && a.tipo_evento === PROTOCOLO_ACAO);
  if (av) return <BlocoAviso av={av} inicioAberto={av.status !== "avisado" && av.status !== "dispensado"} />;
  return <div className="tj-corr">
    <div className="tj-corr-h"><strong>Avisar o cliente do protocolo</strong><span className="muted s">mensagem com o nº do processo e o juízo, pelo WhatsApp</span></div>
    <div className="tools"><button className="btn primary" disabled={criando} onClick={async () => { setCriando(true); await criar({ processo_numero: numero, tipo_evento: PROTOCOLO_ACAO, data_evento: hojeBR() }); setCriando(false); }}>{criando ? "Abrindo…" : "Avisar o cliente"}</button></div>
  </div>;
}

/** fluxo da peça entre quem elabora e quem corrige: com quem está agora, o que falta e cada ida e volta, em ordem */
function FluxoCorrecao({ t, evs, nome, eu }: { t: Tarefa; evs: Evento[]; nome: (id: string | null | undefined) => string; eu: string }) {
  const { tarefas, anexos } = useDados(); const j = useJanelas(); const visor = useVisor();
  const anexosDaTarefa = [...anexos.values()].filter((a) => a.tarefa_id === t.id);
  // o arquivo que foi junto em cada ida/volta (pelo nome gravado no evento; se repetir o nome, o mais próximo da hora)
  const arquivosDe = (e: Evento) => (((e.dados || {}) as { arquivos?: string[] }).arquivos || []).map((n) => anexosDaTarefa.filter((a) => a.nome === n)
    .sort((a, b) => Math.abs(Date.parse(a.em) - Date.parse(e.em)) - Math.abs(Date.parse(b.em) - Date.parse(e.em)))[0] || { nome: n, caminho: "", mime: "" });
  const pri = (id: string | null | undefined) => (id === eu ? "você" : nome(id).split(" ")[0]);
  const origem = tarefaDeOrigem(t, [...tarefas.values()]); // tarefa que pediu esta peça, quando esta foi criada separada ao gerar a minuta
  const idas = evs.filter((e) => ["tarefa_criada", "correcao_enviada", "correcao_devolvida", "correcao_aprovada", "protocolo_avisado", "tarefa_concluida"].includes(e.tipo));
  const rodadas = idas.filter((e) => e.tipo === "correcao_enviada").length;
  // a nota da última ida/volta aparece inteira na caixa logo abaixo (com quem pediu e quando); aqui não repete
  const ultimaNota = t.nota_correcao && ["revisao", "ajustes"].includes(t.status) ? [...idas].reverse().find((e) => e.tipo === "correcao_enviada" || e.tipo === "correcao_devolvida")?.id : undefined;
  if (!rodadas && !["revisao", "ajustes", "aprovada"].includes(t.status)) {
    // tarefa original: a minuta foi gerada fora dela e corre em outra tarefa
    const derivada = t.status !== "feito" ? [...tarefas.values()].find((x) => x.id !== t.id && tarefaDeOrigem(x, [...tarefas.values()])?.id === t.id) : undefined;
    if (!derivada) return null;
    return <div className="tj-fluxo soon"><div className="tj-fluxo-agora"><span className="pill soon">A minuta desta tarefa está em outra tarefa</span>
      <div className="s">{pri(derivada.responsavel).replace(/^./, (c) => c.toUpperCase())} gerou a peça fora desta tarefa e o sistema abriu <b>“{derivada.descricao}”</b> ({STATUS_NOME[derivada.status]?.toLowerCase()}). <button className="reflink" onClick={() => j.abrirTarefa(derivada.id)}>Abrir a tarefa da minuta</button>. Quando a peça for protocolada, conclua esta para não ficar duplicada.</div></div></div>;
  }
  const resp = t.responsavel, rev = t.revisor;
  const agora: [string, string, string] = t.status === "revisao" ? ["acc", `Com ${pri(rev)} para corrigir`, `${pri(resp) === "você" ? "Você enviou" : pri(resp) + " enviou"} a peça; ${pri(rev) === "você" ? "você precisa" : pri(rev) + " precisa"} aprovar ou devolver com ajustes.`]
    : t.status === "ajustes" ? ["soon", `Voltou para ${pri(resp)} ajustar`, `${pri(rev) === "você" ? "Você pediu" : pri(rev) + " pediu"} ajustes; ${pri(resp) === "você" ? "você precisa" : pri(resp) + " precisa"} corrigir e reenviar para correção.`]
    : t.status === "aprovada" ? ["ok", `Aprovada · com ${pri(resp)} para protocolar`, "A peça foi aprovada; falta protocolar e informar o protocolo."]
    : t.status === "feito" ? ["ok", "Concluída", "Fluxo encerrado."]
    : ["acc", `Com ${pri(resp)} elaborando`, "Ainda não foi enviada para correção."];
  const passo = (e: Evento) => {
    const d = (e.dados || {}) as Record<string, string>;
    switch (e.tipo) {
      case "tarefa_criada": return { cor: "", rot: origem && e.por === resp ? `${pri(e.por)} gerou a minuta e o sistema abriu esta tarefa para a correção` : (d.responsavel || resp) === e.por ? `${pri(e.por)} criou a tarefa` : `${pri(e.por)} criou a tarefa para ${pri(d.responsavel || resp)}`, nota: "" };
      case "correcao_enviada": return { cor: "acc", rot: `${pri(e.por)} enviou para correção`, nota: d.nota || "" };
      case "correcao_devolvida": return { cor: "soon", rot: `${pri(e.por)} devolveu com ajustes`, nota: d.nota || "" };
      case "correcao_aprovada": return { cor: "ok", rot: `${pri(e.por)} aprovou`, nota: "" };
      case "protocolo_avisado": return { cor: "ok", rot: `${pri(e.por)} protocolou`, nota: d.numero || "" };
      default: return { cor: "ok", rot: `${pri(e.por)} concluiu`, nota: "" };
    }
  };
  return (
    <div className={"tj-fluxo " + agora[0]}>
      <div className="tj-fluxo-agora"><span className={"pill " + agora[0]}>{agora[1]}</span>{rodadas > 1 && <span className="muted s">{rodadas}ª rodada de correção</span>}
        <div className="s">{agora[2]}</div></div>
      <ol className="tj-fluxo-passos" aria-label="Idas e voltas da peça">
        {origem && <li className="orig"><span className="pt" aria-hidden="true" /><div><b>{pri(origem.criado_por).replace(/^./, (c) => c.toUpperCase())} criou a tarefa “{origem.descricao}” para {pri(origem.responsavel)}</b> <span className="muted s">· {origem.criado_em ? dataHoraBR(origem.criado_em) : ""}{origem.publicacao_id ? " · da intimação" : ""}</span>
          <div className="s">{origem.status === "feito" ? <span className="muted">tarefa original concluída</span>
            : <><span className="pill soon">tarefa original ainda aberta</span> <button className="reflink" onClick={() => j.abrirTarefa(origem.id)}>abrir</button> <span className="muted">· conclua ou exclua para não ficar duplicada</span></>}</div></div></li>}
        {idas.map((e) => { const x = passo(e); return (
          <li key={e.id} className={x.cor}><span className="pt" aria-hidden="true" /><div><b>{x.rot.replace(/^./, (c) => c.toUpperCase())}</b> <span className="muted s">· {dataHoraBR(e.em)}</span>
            {x.nota && e.id !== ultimaNota && <div className="s nota">“{x.nota.length > 160 ? x.nota.slice(0, 160) + "…" : x.nota}”</div>}
            {(e.tipo === "correcao_enviada" || e.tipo === "correcao_devolvida") && arquivosDe(e).length > 0 && <div className="tj-fluxo-arqs">{arquivosDe(e).map((a, k) =>
              a.caminho ? <button key={k} className="anexo mini" title="Ver este documento ao lado" onClick={() => visor.verGuardado(a.caminho, a.nome, a.mime)}><span className="ext">{(a.nome.split(".").pop() || "").toUpperCase()}</span><span className="an">{a.nome}</span></button>
                : <span key={k} className="muted s">{a.nome}</span>)}</div>}</div></li>); })}
        {!["feito"].includes(t.status) && <li className="prox"><span className="pt" aria-hidden="true" /><div className="muted"><b>Próximo passo:</b> {t.status === "revisao" ? `${pri(rev)} aprova ou devolve` : t.status === "ajustes" ? `${pri(resp)} ajusta e reenvia para ${pri(rev)}` : t.status === "aprovada" ? `${pri(resp)} protocola` : `${pri(resp)} envia para correção`}</div></li>}
      </ol>
    </div>
  );
}
