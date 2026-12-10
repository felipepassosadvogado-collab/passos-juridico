"use client";
// Aviso para todos os clientes pelo WhatsApp (só o titular): escrever o aviso (com variações), escolher o intervalo
// e acompanhar o envio, com pausar / retomar / cancelar.
import { useEffect, useMemo, useState } from "react";
import { useDados, msgErro } from "@/lib/dados";
import { nomeBonito } from "@/lib/formato";
import { chaveFone } from "@/lib/whatsapp";
import { TEXTO_GOLPE, diasPrevistos, montarLista, montarTexto } from "@/lib/disparo";
import { useConfirmar } from "@/components/ui";

type Disparo = { id: string; titulo: string; imagem?: string | null; intervalo_min: number; limite_dia: number; status: string; prox_em: string; motivo_pausa: string | null; criado_em: string };
type Cont = Record<string, number>;
const hm = (s: string) => new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export function DisparoWa({ onFechar }: { onFechar: () => void }) {
  const { sb, clientes, aviso } = useDados(); const confirmar = useConfirmar();
  const [ds, setDs] = useState<Disparo[] | null>(null); const [cont, setCont] = useState<Record<string, Cont>>({}); const [erroBd, setErroBd] = useState("");
  const [novo, setNovo] = useState(false);
  const carregar = async () => {
    const r = await sb.from("wa_disparos").select("*").order("criado_em", { ascending: false }).limit(10);
    if (r.error) { setErroBd(/wa_disparos/.test(r.error.message) ? "Falta rodar a etapa 0034 (0034_disparos.sql) no Supabase." : msgErro(r.error)); setDs([]); return; }
    setDs(r.data as Disparo[]); setErroBd("");
    const c: Record<string, Cont> = {};
    for (const d of (r.data as Disparo[]).filter((x) => ["ativo", "pausado"].includes(x.status) || Date.now() - Date.parse(x.criado_em) < 30 * 86400e3)) {
      const x: Cont = {};
      for (const st of ["pendente", "enviado", "sem_whatsapp", "falhou", "pulado"]) { const q = await sb.from("wa_disparo_itens").select("id", { count: "exact", head: true }).eq("disparo_id", d.id).eq("status", st); x[st] = q.count || 0; }
      c[d.id] = x;
    }
    setCont(c);
  };
  useEffect(() => { carregar(); const t = setInterval(carregar, 20000); return () => clearInterval(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const acao = async (acao: string, id: string) => {
    const r = await fetch("/api/whatsapp/disparo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ acao, id }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) aviso(j.erro || "Não consegui."); await carregar();
  };
  const ativo = ds?.find((d) => ["ativo", "pausado"].includes(d.status));
  return (
    <div className="panel dsp">
      <div className="dsp-h"><strong>Aviso para todos os clientes</strong><span className="muted s">um por vez, com intervalo, só em horário comercial (seg–sex, 8h–19h)</span>
        <button className="btn ghost" style={{ marginLeft: "auto" }} onClick={onFechar}>Fechar</button></div>
      {erroBd && <div className="banner erro">{erroBd}</div>}
      {ds && ds.length > 0 && <div className="dsp-lista">{ds.slice(0, 5).map((d) => { const c = cont[d.id] || {}; const total = Object.values(c).reduce((a, b) => a + b, 0); const feitos = total - (c.pendente || 0);
        return <div key={d.id} className={"dsp-item " + d.status}>
          <div className="dsp-l1"><b>{d.titulo}</b><span className={"pill " + (d.status === "ativo" ? "ok" : d.status === "pausado" ? "soon" : "")}>{{ ativo: "enviando", pausado: "pausado", concluido: "concluído", cancelado: "cancelado" }[d.status] || d.status}</span>
            <span className="muted s">{d.imagem ? "📷 com foto · " : ""}criado {hm(d.criado_em)} · a cada {d.intervalo_min} min · até {d.limite_dia}/dia</span></div>
          {total > 0 && <div className="prc-barra" style={{ minWidth: 0 }}><div style={{ width: (feitos / total) * 100 + "%" }} /><span>{c.enviado || 0} enviadas de {total}{c.sem_whatsapp ? ` · ${c.sem_whatsapp} sem WhatsApp` : ""}{c.falhou ? ` · ${c.falhou} falharam` : ""}{c.pulado ? ` · ${c.pulado} fora (pediram para sair)` : ""}</span></div>}
          {d.status === "ativo" && <div className="s muted">Próximo envio: {hm(d.prox_em)} — enquanto o sistema estiver aberto em algum computador. Faltam {c.pendente || 0} (cerca de {diasPrevistos(c.pendente || 0, d.limite_dia, d.intervalo_min)} dia(s) útil(eis)).</div>}
          {d.status === "pausado" && d.motivo_pausa && <div className="s" style={{ color: "var(--late)" }}>{d.motivo_pausa}</div>}
          {["ativo", "pausado"].includes(d.status) && <div className="tools">
            {d.status === "ativo" ? <button className="btn" onClick={() => acao("pausar", d.id)}>Pausar</button> : <button className="btn primary" onClick={() => acao("retomar", d.id)}>Retomar</button>}
            <button className="btn ghost" onClick={() => { if (confirmar("cdsp" + d.id, aviso, "Clique de novo em Cancelar para parar de vez (quem ainda não recebeu não recebe).")) acao("cancelar", d.id); }}>Cancelar</button></div>}
        </div>; })}</div>}
      {!ativo && !novo && ds && <button className="btn primary" style={{ alignSelf: "flex-start" }} onClick={() => setNovo(true)}>Novo aviso para os clientes</button>}
      {ativo && !novo && <div className="muted s">Só um aviso em massa por vez: termine, pause ou cancele o atual antes de começar outro.</div>}
      {novo && <NovoDisparo clientes={[...clientes.values()]} onFim={() => { setNovo(false); carregar(); }} />}
    </div>
  );
}

function NovoDisparo({ clientes, onFim }: { clientes: { id: string; nome: string; telefone: string | null; nao_receber_avisos?: boolean | null }[]; onFim: () => void }) {
  const { aviso, sb } = useDados(); const confirmar = useConfirmar();
  const [foto, setFoto] = useState<{ caminho: string; mime: string; nome: string; url: string } | null>(null); const [subindo, setSubindo] = useState(false); const [soFoto, setSoFoto] = useState(false);
  const [instr, setInstr] = useState(""); const [melhorando, setMelhorando] = useState(false); const [anterior, setAnterior] = useState<string | null>(null);
  const escolherFoto = async (f: File | undefined) => {
    if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { aviso("Use uma foto JPG, PNG ou WEBP (foto do iPhone em HEIC: exporte como JPG antes)."); return; }
    if (f.size > 5 * 1024 * 1024) { aviso("A foto passa de 5 MB: diminua antes de enviar (fica mais leve para os clientes também)."); return; }
    setSubindo(true);
    try {
      const caminho = `disparos/${crypto.randomUUID()}.${f.type === "image/png" ? "png" : f.type === "image/webp" ? "webp" : "jpg"}`;
      const up = await sb.storage.from("documentos").upload(caminho, f, { contentType: f.type });
      if (up.error) { aviso("Não consegui subir a foto: " + up.error.message); return; }
      setFoto({ caminho, mime: f.type, nome: f.name || "foto.jpg", url: URL.createObjectURL(f) });
    } finally { setSubindo(false); }
  };
  const melhorar = async () => {
    setMelhorando(true);
    try {
      const r = await fetch("/api/whatsapp/disparo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ acao: "melhorar", texto: textos[0], instrucoes: instr }) });
      const j = await r.json().catch(() => ({})); if (!r.ok || !j.texto) { aviso(j.erro || "Não consegui melhorar o texto."); return; }
      setAnterior(textos[0]); setTextos([j.texto]); // variações antigas saem: geram-se de novo a partir do texto novo
    } finally { setMelhorando(false); }
  };
  const [titulo, setTitulo] = useState("Golpe do falso advogado"); const [textos, setTextos] = useState<string[]>([TEXTO_GOLPE]);
  const [intervalo, setIntervalo] = useState(3); const [limite, setLimite] = useState(120); const [publico, setPublico] = useState("todos");
  const [gerando, setGerando] = useState(false); const [criando, setCriando] = useState(false);
  const n = useMemo(() => montarLista(clientes, new Set(), (t) => chaveFone(t)).length, [clientes]);
  const variar = async () => {
    setGerando(true);
    try { const r = await fetch("/api/whatsapp/disparo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ acao: "variacoes", texto: textos[0] }) });
      const j = await r.json(); if (!r.ok || !j.variacoes?.length) aviso(j.erro || "Não consegui gerar as variações."); else setTextos([textos[0], ...j.variacoes]); }
    finally { setGerando(false); }
  };
  const criar = async () => {
    if (!confirmar("ndsp", aviso, `Clique de novo em Começar: o aviso vai para cerca de ${n} clientes, um a cada ${intervalo} minuto(s) (com variação), em horário comercial.`)) return;
    setCriando(true);
    try { const r = await fetch("/api/whatsapp/disparo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ acao: "criar", titulo, textos: soFoto ? [] : textos, imagem: foto ? { caminho: foto.caminho, mime: foto.mime, nome: foto.nome } : null, intervalo, limite, publico }) });
      const j = await r.json().catch(() => ({})); if (!r.ok) { aviso(j.erro || "Não consegui começar."); return; }
      aviso(`Aviso começou: ${j.total} clientes na fila. Quem já conversa com o escritório recebe primeiro.`); onFim(); }
    finally { setCriando(false); }
  };
  return (
    <div className="dsp-novo">
      <label className="f">Nome do aviso (só para você)<input value={titulo} onChange={(e) => setTitulo(e.target.value)} /></label>
      <div className="dsp-foto">
        <span className="muted s">Foto (opcional)</span>
        {foto ? <div className="dsp-foto-l"><img src={foto.url} alt="" /><div><div className="s">{foto.nome}</div>
            <label className="s"><input type="checkbox" checked={soFoto} onChange={(e) => setSoFoto(e.target.checked)} /> Enviar só a foto, sem texto</label>
            <button className="reflink s" onClick={() => { setFoto(null); setSoFoto(false); }}>tirar a foto</button></div></div>
          : <label className="btn" style={{ alignSelf: "flex-start" }}>{subindo ? "Subindo…" : "📷 Escolher foto"}<input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={subindo} onChange={(e) => { escolherFoto(e.target.files?.[0]); e.target.value = ""; }} /></label>}
      </div>
      {!soFoto && <div className="dsp-claude">
        <label className="f">Instruções para o Claude <span className="muted s">— escreva o que quer dizer (ou como mudar o texto) e peça para ele melhorar</span>
          <textarea rows={3} value={instr} placeholder="Ex.: deixe mais curto; diga que o escritório nunca liga de número desconhecido pedindo dinheiro; tom mais acolhedor" onChange={(e) => setInstr(e.target.value)} /></label>
        <div className="tools"><button className="btn" disabled={melhorando || (!textos[0].trim() && !instr.trim())} onClick={melhorar}>{melhorando ? "O Claude está escrevendo…" : "★ Melhorar o texto com o Claude"}</button>
          {anterior !== null && <button className="reflink s" onClick={() => { setTextos([anterior]); setAnterior(null); }}>desfazer (voltar ao texto anterior)</button>}</div>
      </div>}
      {!soFoto && textos.map((t, i) => <label key={i} className="f">{i === 0 ? "Texto do aviso" : `Variação ${i}`} <span className="muted s">— {"{nome}"} vira o primeiro nome do cliente</span>
        <textarea rows={i === 0 ? 12 : 8} value={t} onChange={(e) => setTextos(textos.map((x, j) => (j === i ? e.target.value : x)))} />
        {i > 0 && <button className="reflink s" style={{ alignSelf: "flex-start" }} onClick={() => setTextos(textos.filter((_, j) => j !== i))}>tirar esta variação</button>}</label>)}
      {!soFoto && textos.length === 1 && <button className="btn" style={{ alignSelf: "flex-start" }} disabled={gerando || !textos[0].trim()} onClick={variar} title="Textos diferentes (mesmo conteúdo) diminuem o risco de bloqueio">{gerando ? "Escrevendo…" : "★ Gerar 2 variações com o Claude"}</button>}
      <div className="dsp-prev"><span className="muted s">Como chega para a cliente Maria da Silva:</span><div className="dsp-bolha">{foto && <img src={foto.url} alt="" />}{!soFoto && montarTexto(textos[0], "MARIA DA SILVA")}</div></div>
      <div className="dsp-opc">
        <label className="f">Intervalo entre mensagens<select value={intervalo} onChange={(e) => setIntervalo(+e.target.value)}><option value={1}>1 minuto (mais rápido, mais risco)</option><option value={3}>3 minutos (recomendado)</option><option value={5}>5 minutos (mais seguro)</option></select></label>
        <label className="f">Máximo por dia<input type="number" min={10} max={400} value={limite} onChange={(e) => setLimite(+e.target.value || 120)} /></label>
        <label className="f">Para quem<select value={publico} onChange={(e) => setPublico(e.target.value)}><option value="todos">Todos os clientes com telefone</option><option value="com_processo">Só clientes com processo</option></select></label>
      </div>
      <div className="muted s">Cerca de <b>{n}</b> clientes com telefone (cada número recebe uma vez; quem pediu para sair fica de fora) · leva uns <b>{diasPrevistos(n, limite, intervalo)}</b> dia(s) útil(eis). O intervalo varia sozinho uns 30% para não parecer robô, e o envio pausa sozinho se o WhatsApp desconectar ou falhar 3 vezes seguidas.</div>
      <div className="tools"><button className="btn primary" disabled={criando || subindo || (soFoto ? !foto : !textos[0].trim())} onClick={criar}>{criando ? "Montando a lista…" : "Começar"}</button><button className="btn ghost" onClick={onFim}>Cancelar</button></div>
    </div>
  );
}
