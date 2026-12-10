"use client";
// WhatsApp do escritório dentro do sistema: conversas, mensagens em tempo real, envio e conexão pelo QR-code.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useDados, msgErro } from "@/lib/dados";
import { dataHoraBR, nomeBonito, semAcento } from "@/lib/formato";
import { hojeBR } from "@/lib/prazos";
import { useVisor } from "./visor";
import { Ic } from "./ui";
import { Cronometro } from "./carregando";

export type WaConversa = { id: string; jid: string; telefone: string | null; nome: string | null; cliente_id: string | null; ultima_em: string; ultima_texto: string | null; nao_lidas: number; arquivada: boolean;
  atendimento?: "agente" | "equipe"; equipe_ate?: string | null; aguardando_equipe?: boolean; resumo?: string | null; rascunho?: string | null; rascunho_em?: string | null; saudado_em?: string | null };
export type WaMensagem = { id: string; conversa_id: string; wa_id: string | null; de_mim: boolean; texto: string | null; tipo: string; anexo: string | null; anexo_nome: string | null; anexo_mime: string | null; status: string | null; enviado_por: string | null; agente?: boolean; bruto?: { disparo?: string } | null; em: string };

// ───── conversas: uma só cópia para o menu e para a tela ─────
type SB = ReturnType<typeof useDados>["sb"];
const PAGINA_CONV = 800;
const loja = { lista: new Map<string, WaConversa>(), v: 0, ouvintes: new Set<() => void>(), iniciado: false, falhou: false, carregado: false, temMais: false, maisCarregando: false };
const avisar = () => { loja.v++; loja.ouvintes.forEach((f) => f()); };
function iniciar(sb: SB) {
  if (loja.iniciado) return; loja.iniciado = true;
  sb.from("wa_conversas").select("*").order("ultima_em", { ascending: false }).limit(PAGINA_CONV).then(({ data, error }: { data: WaConversa[] | null; error: unknown }) => {
    if (error) { loja.falhou = true; avisar(); return; }
    for (const c of data || []) loja.lista.set(c.id, c); loja.carregado = true; loja.temMais = (data || []).length === PAGINA_CONV; avisar();
  });
  sb.channel("wa-conversas").on("postgres_changes", { event: "*", schema: "public", table: "wa_conversas" }, (p: { eventType: string; new: WaConversa; old: { id: string } }) => {
    if (p.eventType === "DELETE") loja.lista.delete(p.old.id); else loja.lista.set(p.new.id, p.new); avisar();
  }).subscribe();
}
export function useWaConversas() {
  const { sb } = useDados();
  useEffect(() => { iniciar(sb); }, [sb]);
  const v = useSyncExternalStore((f) => { loja.ouvintes.add(f); return () => { loja.ouvintes.delete(f); }; }, () => loja.v, () => 0);
  const lista = useMemo(() => [...loja.lista.values()].sort((a, b) => b.ultima_em.localeCompare(a.ultima_em)), [v]); // eslint-disable-line react-hooks/exhaustive-deps
  const naoLidas = useMemo(() => lista.reduce((s, c) => s + (c.arquivada ? 0 : c.nao_lidas || 0), 0), [lista]);
  /** próxima página de conversas mais antigas, pelo cursor (data da última mensagem da conversa mais antiga na tela) */
  const carregarMais = async () => {
    if (loja.maisCarregando || !lista.length) return; loja.maisCarregando = true; avisar();
    try {
      const { data, error } = await sb.from("wa_conversas").select("*").lt("ultima_em", lista[lista.length - 1].ultima_em).order("ultima_em", { ascending: false }).limit(PAGINA_CONV);
      if (!error) { for (const c of (data || []) as WaConversa[]) if (!loja.lista.has(c.id)) loja.lista.set(c.id, c); loja.temMais = (data || []).length === PAGINA_CONV; }
    } finally { loja.maisCarregando = false; avisar(); }
  };
  return { lista, naoLidas, semTabela: loja.falhou, carregado: loja.carregado, temMais: loja.temMais, maisCarregando: loja.maisCarregando, carregarMais, atualizar: (c: WaConversa) => { loja.lista.set(c.id, c); avisar(); } };
}

/** nome para mostrar: o do cliente; senão o do WhatsApp; senão o telefone */
export function useNomeConversa() {
  const { clientes } = useDados();
  return (c: WaConversa) => (c.cliente_id && clientes.get(c.cliente_id) ? nomeBonito(clientes.get(c.cliente_id)!.nome) : c.nome || foneBR(c.telefone) || "Contato");
}
export function foneBR(t?: string | null) {
  const d = String(t || "").replace(/\D/g, ""); if (!d) return "";
  const n = d.startsWith("55") && d.length >= 12 ? d.slice(2) : d;
  return n.length === 11 ? `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}` : n.length === 10 ? `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}` : "+" + d;
}

/** mensagens de uma conversa, em tempo real; as mais antigas vêm aos poucos ("Carregar mensagens anteriores") */
const PAGINA_MSG = 300;
export function useWaMensagens(conversaId: string | null) {
  const { sb } = useDados(); const [msgs, setMsgs] = useState<WaMensagem[]>([]); const [carregando, setCarregando] = useState(false);
  const [temMais, setTemMais] = useState(false); const [maisCarregando, setMaisCarregando] = useState(false); const [erro, setErro] = useState(""); const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    if (!conversaId) { setMsgs([]); setTemMais(false); setErro(""); return; }
    let vivo = true; setCarregando(true); setErro("");
    sb.from("wa_mensagens").select("*").eq("conversa_id", conversaId).order("em", { ascending: false }).limit(PAGINA_MSG).then(({ data, error }: { data: WaMensagem[] | null; error: { message?: string } | null }) => {
      if (!vivo) return;
      if (error) { setErro(msgErro(error, "Não consegui carregar as mensagens.")); setCarregando(false); return; }
      setMsgs((data || []).sort((a, b) => a.em.localeCompare(b.em))); setTemMais((data || []).length === PAGINA_MSG); setCarregando(false);
    }, (e: unknown) => { if (vivo) { setErro(msgErro(e, "Não consegui carregar as mensagens.")); setCarregando(false); } });
    // nome único: a mesma conversa pode estar aberta em dois lugares (painel de WhatsApp e janela do processo);
    // o Supabase não deixa duas telas assinarem o mesmo canal e derrubava a página
    const ch = sb.channel("wa-msg-" + conversaId + "-" + Math.random().toString(36).slice(2, 8)).on("postgres_changes", { event: "*", schema: "public", table: "wa_mensagens", filter: `conversa_id=eq.${conversaId}` }, (p: { eventType: string; new: WaMensagem }) => {
      if (p.eventType === "DELETE") return;
      setMsgs((l) => { const i = l.findIndex((x) => x.id === p.new.id); if (i >= 0) { const n = [...l]; n[i] = p.new; return n; } return [...l, p.new].sort((a, b) => a.em.localeCompare(b.em)); });
    }).subscribe();
    return () => { vivo = false; sb.removeChannel(ch); };
  }, [sb, conversaId, tentativa]);
  const juntar = (m: WaMensagem) => setMsgs((l) => (l.some((x) => x.id === m.id) ? l : [...l, m]));
  /** busca a página anterior pelo cursor (data da mensagem mais antiga já na tela) */
  const anteriores = async () => {
    if (!conversaId || !msgs.length || maisCarregando) return;
    setMaisCarregando(true); setErro("");
    try {
      const { data, error } = await sb.from("wa_mensagens").select("*").eq("conversa_id", conversaId).lt("em", msgs[0].em).order("em", { ascending: false }).limit(PAGINA_MSG);
      if (error) { setErro(msgErro(error, "Não consegui carregar as mensagens anteriores.")); return; }
      const novas = (data || []) as WaMensagem[];
      setMsgs((l) => { const ids = new Set(l.map((x) => x.id)); return [...novas.filter((x) => !ids.has(x.id)), ...l].sort((a, b) => a.em.localeCompare(b.em)); });
      setTemMais(novas.length === PAGINA_MSG);
    } catch (e) { setErro(msgErro(e, "Não consegui carregar as mensagens anteriores.")); }
    finally { setMaisCarregando(false); }
  };
  return { msgs, carregando, juntar, temMais, maisCarregando, anteriores, erro, tentar: () => setTentativa((x) => x + 1) };
}

export async function enviarWhatsapp(corpo: { conversaId?: string; telefone?: string; nome?: string; avulso?: boolean; clienteId?: string; texto?: string; anexo?: { caminho: string; nome: string; mime: string }; origem?: "equipe" | "rascunho" | "aviso" }) {
  const r = await fetch("/api/whatsapp/enviar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || "Não consegui enviar pelo WhatsApp.");
  return j as { ok: true; mensagem: WaMensagem; conversaId: string };
}

// ───── conexão (QR-code) ─────
export function useConexaoWa() {
  const { config } = useDados(); const [st, setSt] = useState<{ configurado: boolean; estado: string; erro?: string; recebimento?: { ok: boolean; problema: string; ultimaRecebida: string | null } } | null>(null);
  const consultar = () => fetch("/api/whatsapp/conectar").then((r) => r.json()).then(setSt).catch(() => setSt({ configurado: true, estado: "erro", erro: "Sem resposta do sistema." }));
  useEffect(() => { consultar(); }, []);
  const doWebhook = (config.whatsapp || {}) as { estado?: string; qr?: string | null; em?: string };
  useEffect(() => { if (doWebhook.estado) setSt((s) => (s ? { ...s, estado: doWebhook.estado === "qr" ? s.estado : doWebhook.estado! } : s)); }, [doWebhook.estado, doWebhook.em]);
  return { st, consultar, qrWebhook: doWebhook.estado === "qr" ? doWebhook.qr : null, conectado: st?.estado === "open" };
}

export function PainelConexao({ compacto }: { compacto?: boolean }) {
  const { titular, aviso } = useDados(); const { st, consultar, qrWebhook, conectado } = useConexaoWa();
  const [qr, setQr] = useState<string | null>(null); const [ocupado, setOcupado] = useState(false);
  useEffect(() => { if (qrWebhook) setQr(qrWebhook); }, [qrWebhook]);
  useEffect(() => { if (conectado) setQr(null); }, [conectado]);
  useEffect(() => { if (!qr) return; const t = setInterval(consultar, 4000); return () => clearInterval(t); }, [qr]); // eslint-disable-line react-hooks/exhaustive-deps
  const acao = async (a: "conectar" | "desconectar" | "webhook") => {
    setOcupado(true);
    try {
      const r = await fetch("/api/whatsapp/conectar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ acao: a }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { aviso(j.erro || "Não consegui falar com o servidor do WhatsApp."); return; }
      if (a === "webhook") aviso(j.recebimento?.ok ? "Recebimento religado: as mensagens novas voltam a chegar aqui." : "Religuei, mas ainda há problema: " + (j.recebimento?.problema || "verifique de novo"));
      else if (a === "desconectar") { aviso("WhatsApp desconectado do sistema."); setQr(null); } else if (j.qr) setQr(j.qr); else if (j.estado === "open") aviso("WhatsApp já está conectado.");
      consultar();
    } finally { setOcupado(false); }
  };
  if (!st) return <div className="wa-con muted">Verificando a conexão do WhatsApp…</div>;
  if (!st.configurado) return (
    <div className="wa-con aviso"><strong>WhatsApp ainda não configurado.</strong> Falta o servidor da Evolution API e as variáveis na Vercel (EVOLUTION_URL, EVOLUTION_API_KEY e WHATSAPP_WEBHOOK_SECRET). Veja o passo a passo que o Claude passou.</div>);
  const rec = st.recebimento;
  if (conectado && rec && !rec.ok) return ( // conectado ao celular, mas as mensagens não chegam ao sistema (e o assistente não é acionado)
    <div className="wa-con aviso" role="alert">
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <strong>WhatsApp conectado, mas as mensagens não estão chegando ao sistema</strong>
        {titular ? <button className="btn primary" style={{ marginLeft: "auto" }} disabled={ocupado} onClick={() => acao("webhook")}>{ocupado ? "Religando…" : "Religar o recebimento"}</button>
          : <span className="muted s" style={{ marginLeft: "auto" }}>Peça ao titular para religar.</span>}
      </div>
      <div className="s" style={{ marginTop: 6 }}>Motivo: {rec.problema}. Por isso o assistente também não responde.{rec.ultimaRecebida ? ` Última mensagem recebida: ${new Date(rec.ultimaRecebida).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.` : ""} O botão grava de novo, no servidor do WhatsApp, o endereço do sistema; não desconecta o celular.</div>
    </div>);
  if (conectado) return compacto ? <VigiaWa compacto /> : (<>
    <div className="wa-con ok"><span className="ponto-on" style={{ position: "static" }} /> <strong>WhatsApp conectado</strong> <span className="muted s">· as mensagens chegam aqui em tempo real{rec?.ultimaRecebida ? ` · última recebida ${new Date(rec.ultimaRecebida).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : ""}</span>
      {titular && <button className="btn ghost" style={{ marginLeft: "auto" }} disabled={ocupado} title="Grava de novo o endereço de entrega das mensagens no servidor do WhatsApp (não desconecta)" onClick={() => acao("webhook")}>Religar o recebimento</button>}
      {titular && <button className="btn ghost" disabled={ocupado} onClick={() => acao("desconectar")}>Desconectar</button>}</div>
    <VigiaWa /></>);
  // o servidor da Evolution (Hostinger) não responde: não adianta QR-code, primeiro é preciso religar o servidor
  if (st.erro && /falar com o servidor|recusou a chave/i.test(st.erro)) return (
    <div className="wa-con aviso">
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <strong>{/chave/i.test(st.erro) ? "O servidor do WhatsApp recusou a chave" : "O servidor do WhatsApp não está respondendo"}</strong>
        <button className="btn" style={{ marginLeft: "auto" }} onClick={consultar}>Verificar de novo</button>
      </div>
      {/chave/i.test(st.erro) ? <div className="muted s">A chave EVOLUTION_API_KEY da Vercel não é a mesma do servidor. Confira as duas e faça um Redeploy na Vercel.</div>
        : <ol className="s" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
          <li>Entre na Hostinger (hPanel) → <b>VPS</b> e veja se o servidor está <b>Em execução</b>. Se estiver parado, clique em <b>Iniciar</b>; se estiver ligado, clique em <b>Reiniciar</b>.</li>
          <li>Espere 2 a 3 minutos e clique em <b>Verificar de novo</b>. Normalmente o WhatsApp volta sozinho, sem ler o QR-code.</li>
          <li>Se voltar como “desconectado”, aí sim aparece o botão para ler o QR-code de novo.</li>
          <li>Confira também se o plano/teste do VPS não venceu (Hostinger → Cobrança).</li>
        </ol>}
    </div>);
  return (
    <div className="wa-con aviso">
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <strong>WhatsApp desconectado</strong>{st.erro && <span className="muted s">{st.erro}</span>}
        {titular ? <button className="btn primary" style={{ marginLeft: "auto" }} disabled={ocupado} onClick={() => acao("conectar")}>{ocupado ? "Abrindo…" : qr ? "Gerar novo QR-code" : "Conectar pelo QR-code"}</button>
          : <span className="muted s" style={{ marginLeft: "auto" }}>Peça ao titular para conectar.</span>}
      </div>
      {qr && <div className="wa-qr"><img src={qr.startsWith("data:") ? qr : "data:image/png;base64," + qr} alt="QR-code do WhatsApp" width={240} height={240} />
        <ol><li>No celular do escritório, abra o WhatsApp.</li><li>Toque em <b>⋮ (ou Configurações) → Aparelhos conectados → Conectar um aparelho</b>.</li><li>Aponte a câmera para este QR-code. Ele muda a cada poucos segundos: se expirar, gere de novo.</li></ol></div>}
    </div>
  );
}

type EventoVigiaUi = { em: string; tipo: "ok" | "conserto" | "problema"; texto: string };
type VigiaUi = { em: string; estado: string; ok: boolean; resumo: string; sonda: string; ultimaRecebidaServidor: string | null; ultimaRecebidaSistema: string | null; ultimoReinicio: string | null; historico: EventoVigiaUi[] };
const hm = (s: string) => new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/**
 * Vigia do WhatsApp: a cada ~10 min o sistema confere se a conexão está viva de verdade (não só "conectada"),
 * conserta a entrega, reinicia a conexão travada e recupera mensagens que ficaram no servidor.
 * Compacto (tela do WhatsApp): só aparece se houver problema ou conserto nas últimas 2 horas.
 */
export function VigiaWa({ compacto }: { compacto?: boolean }) {
  const { config, titular, aviso } = useDados(); const v = config.whatsapp_vigia as VigiaUi | undefined; const sy = config.whatsapp_sync as { em?: string; recuperadasHoje?: number; dia?: string; erro?: string | null } | undefined;
  const syHoje = sy?.dia === new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }) ? sy?.recuperadasHoje || 0 : 0; const [rodando, setRodando] = useState(false);
  // minimizar (tela do WhatsApp): vira um selinho pequeno, lembrado neste navegador
  const [min, setMinS] = useState(() => { try { return localStorage.getItem("wa.vigia.min") === "1"; } catch { return false; } });
  const setMin = (x: boolean) => { setMinS(x); try { localStorage.setItem("wa.vigia.min", x ? "1" : "0"); } catch { /* sem armazenamento */ } };
  const reiniciar = async () => {
    setRodando(true);
    try {
      const r = await fetch("/api/whatsapp/conectar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ acao: "reiniciar" }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { aviso(j.erro || "Não consegui reiniciar a conexão."); return; }
      aviso("Conexão reiniciada. Em uns 20 segundos confiro se voltou e busco as mensagens que ficaram no servidor.");
      await new Promise((ok) => setTimeout(ok, 20000));
      const v2 = await fetch("/api/whatsapp/vigia?agora=1").then((x) => x.json()).catch(() => null);
      if (v2?.vigia) aviso(v2.vigia.ok ? "Conexão conferida: " + v2.vigia.resumo : "Atenção: " + v2.vigia.resumo);
    } finally { setRodando(false); }
  };
  const agora = async () => {
    setRodando(true);
    try { const r = await fetch("/api/whatsapp/vigia?agora=1"); const j = await r.json().catch(() => ({})); if (!r.ok) aviso(j.erro || "Não consegui verificar."); else if (j.vigia) aviso(j.vigia.ok ? "Verificado: " + j.vigia.resumo : "Atenção: " + j.vigia.resumo); }
    finally { setRodando(false); }
  };
  const botoes = titular && <span style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
    <button className="btn ghost" onClick={agora} disabled={rodando} title="Confere agora: estado, entrega das mensagens, resposta do WhatsApp e mensagens que ficaram no servidor. Se nenhuma mensagem chegou nos últimos 20 minutos, já reinicia a conexão.">{rodando ? "Verificando…" : "Verificar agora"}</button>
    <button className="btn ghost" onClick={reiniciar} disabled={rodando} title="Reinicia a conexão no servidor do WhatsApp. Não desconecta o celular e não pede QR-code. Use quando as mensagens chegam no celular e não aqui.">Reiniciar conexão</button>{compacto && <button className="btn ghost" onClick={() => setMin(true)} title="Minimizar o vigia e deixar mais espaço para as conversas" aria-label="Minimizar o vigia">▴</button>}</span>;
  if (!v) return compacto && !titular ? null : <div className="wa-vigia"><div className="wa-vigia-h"><span className="muted s">Vigia da conexão: ainda não rodou (roda sozinho a cada 10 minutos com o sistema aberto).</span>{botoes}</div></div>;
  const velho = Date.now() - new Date(v.em).getTime() > 40 * 60e3;
  if (compacto && min) {
    const rec2 = v.historico.filter((h) => Date.now() - new Date(h.em).getTime() < 2 * 3600e3 && h.tipo !== "ok").length;
    const cls = v.ok ? (rec2 ? "conserto" : "ok") : "problema";
    return <button className={"wa-vigia-mini " + cls} onClick={() => setMin(false)} title={(v.ok ? "Vigia: " : "Vigia: problema · ") + v.resumo + " · clique para abrir"} aria-label="Abrir o vigia da conexão">
      <span className="pt" /> Vigia {v.ok ? (rec2 ? "consertou" : "ok") : "com problema"} · {hm(v.em)} ▾</button>;
  }
  const recentes = v.historico.filter((h) => Date.now() - new Date(h.em).getTime() < 2 * 3600e3 && h.tipo !== "ok");
  if (compacto && v.ok && !recentes.length) return titular ? (
    <div className="wa-vigia slim"><div className="wa-vigia-h"><span className="ponto-on" style={{ position: "static" }} /><span className="muted s">Vigia: verificado {hm(v.em)}{v.ultimaRecebidaSistema ? " · última mensagem recebida " + hm(v.ultimaRecebidaSistema) : ""}</span>{botoes}</div></div>) : null;
  const ultimos = [...v.historico].reverse().slice(0, compacto ? 3 : 12);
  return (
    <div className={"wa-vigia " + (v.ok ? (recentes.length ? "conserto" : "ok") : "problema")} role={v.ok ? undefined : "alert"}>
      <div className="wa-vigia-h">
        <strong>{v.ok ? (recentes.length ? "Vigia: conexão consertada" : "Vigia: conexão viva") : "Vigia: problema na conexão"}</strong>
        <span className="muted s">verificado {hm(v.em)}{velho ? " (há mais de 40 min)" : ""}{v.sonda === "ok" ? " · WhatsApp respondendo" : v.sonda === "falhou" ? " · WhatsApp não respondeu" : ""}
          {v.ultimaRecebidaSistema ? " · última mensagem recebida " + hm(v.ultimaRecebidaSistema) : ""}{v.ultimoReinicio ? " · último reinício " + hm(v.ultimoReinicio) : ""}
          {sy?.em ? " · servidor conferido " + hm(sy.em) + (syHoje ? ` (${syHoje} buscada(s) hoje que a entrega automática não trouxe)` : "") : ""}{sy?.erro ? " · erro ao buscar: " + sy.erro : ""}</span>
        {botoes}
      </div>
      {!v.ok && <div className="s">{v.resumo}</div>}
      {ultimos.length > 0 && <details open={!v.ok || (compacto && recentes.length > 0)}><summary className="s">O que o vigia fez</summary>
        <ul className="s">{ultimos.map((h, i) => <li key={i} className={h.tipo}><span className="muted">{hm(h.em)}</span> {h.texto}</li>)}</ul></details>}
    </div>
  );
}

/** o sistema aberto chama o vigia a cada 10 minutos (o servidor decide se roda: no máx. a cada 8 min, para todos) */
export function useBatimentoWa() {
  useEffect(() => {
    const bate = () => { if (document.visibilityState === "visible") fetch("/api/whatsapp/vigia").catch(() => {}); };
    // a cada minuto, busca no servidor o que a entrega automática não trouxe (o servidor roda no máx. a cada 45 s, para todos)
    const sinc = () => { if (document.visibilityState === "visible") fetch("/api/whatsapp/sincronizar").catch(() => {}); };
    const t0 = setTimeout(bate, 20000); const t = setInterval(bate, 10 * 60e3);
    const s0 = setTimeout(sinc, 5000); const s1 = setInterval(sinc, 60e3);
    // aviso em massa: a cada 30 s pergunta se já é hora da próxima mensagem (o servidor decide e envia uma por vez)
    const dsp = () => { if (document.visibilityState === "visible") fetch("/api/whatsapp/disparo").catch(() => {}); };
    const d1 = setInterval(dsp, 30e3);
    return () => { clearTimeout(t0); clearInterval(t); clearTimeout(s0); clearInterval(s1); clearInterval(d1); };
  }, []);
}

// ───── mensagens ─────
const SINAL: Record<string, [string, string, string]> = { enviando: ["◷", "", "Enviando"], enviada: ["✓", "", "Enviada"], entregue: ["✓✓", "", "Entregue"], lida: ["✓✓", "lida", "Lida"], erro: ["⚠", "erro", "Não enviada"] };
const ROT_TIPO: Record<string, string> = { imagem: "📷 Ver foto", video: "🎥 Ver vídeo", audio: "🎤 Ouvir áudio", documento: "📄 Abrir documento", figurinha: "Ver figurinha", outro: "Ver" };

/** tocador de áudio na própria conversa: play/pausa, barra para ir a qualquer ponto, tempo e velocidade */
function PlayerAudio({ msgId }: { msgId: string }) {
  const { aviso } = useDados(); const ref = useRef<HTMLAudioElement>(null);
  const [src, setSrc] = useState<string | null>(null); const [carregando, setCarregando] = useState(false);
  const [tocando, setTocando] = useState(false); const [t, setT] = useState(0); const [dur, setDur] = useState(0); const [vel, setVel] = useState(1);
  const fmt = (x: number) => (isFinite(x) && x > 0 ? Math.floor(x / 60) + ":" + String(Math.floor(x % 60)).padStart(2, "0") : "0:00");
  const carregar = async (mp4: boolean) => {
    const r = await fetch("/api/whatsapp/midia", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: msgId, mp4 }) });
    const j = await r.json().catch(() => ({})); if (!r.ok || !j.url) throw new Error(j.erro || "Não consegui abrir o áudio.");
    return j.url as string;
  };
  // já busca o link ao aparecer na tela, para o "play" tocar na hora (o Safari só deixa tocar direto no clique)
  const preparar = async (forcarMp4 = false) => {
    const el = ref.current; if (!el) return null;
    const tocaOgg = !!el.canPlayType('audio/ogg; codecs="opus"');
    const u = await carregar(forcarMp4 || !tocaOgg); setSrc(u); el.src = u; el.load(); return u;
  };
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let vivo = true; const el = caixa.current; if (!el) return;
    // só baixa quando o áudio aparece na tela (conversas longas não puxam todos de uma vez)
    const ob = new IntersectionObserver((es) => { if (!es.some((x) => x.isIntersecting)) return; ob.disconnect(); setCarregando(true); preparar().catch(() => {}).finally(() => vivo && setCarregando(false)); });
    ob.observe(el); return () => { vivo = false; ob.disconnect(); };
  }, [msgId]); // eslint-disable-line react-hooks/exhaustive-deps
  const tocar = async () => {
    const el = ref.current; if (!el) return;
    if (!el.paused) { el.pause(); return; }
    el.playbackRate = vel;
    try { if (!src) await preparar(); await el.play(); }
    catch {
      // não tocou nesse formato: pede convertido e tenta de novo
      try { setCarregando(true); await preparar(true); el.playbackRate = vel; await el.play(); }
      catch (e) { aviso((e as Error)?.message && !/play\(\)|NotSupported|NotAllowed/i.test((e as Error).message) ? (e as Error).message : "Não consegui tocar este áudio aqui. Ouça pelo celular."); }
      finally { setCarregando(false); }
    }
  };
  const trocaVel = () => { const v = vel === 1 ? 1.5 : vel === 1.5 ? 2 : 1; setVel(v); if (ref.current) ref.current.playbackRate = v; };
  return (
    <div className="wa-audio" ref={caixa} onClick={(e) => e.stopPropagation()}>
      <button className="wa-play" title={tocando ? "Pausar o áudio" : "Ouvir o áudio"} aria-label={carregando ? "Carregando o áudio" : tocando ? "Pausar o áudio" : "Ouvir o áudio"} disabled={carregando} onClick={tocar}>{carregando ? "…" : tocando ? "❚❚" : "▶"}</button>
      <input type="range" min={0} max={dur || 0} step={0.1} value={t} disabled={!src || !dur} aria-label="Posição do áudio"
        onChange={(e) => { const v = +e.target.value; setT(v); if (ref.current) ref.current.currentTime = v; }}
        style={{ background: `linear-gradient(to right, currentColor ${dur ? (t / dur) * 100 : 0}%, rgba(128,128,128,.4) 0)` }} />
      <span className="wa-tempo">{src ? fmt(t) + " / " + fmt(dur) : "🎤 áudio"}</span>
      <button className="wa-vel" onClick={trocaVel} title="Velocidade do áudio: clique para trocar (1×, 1,5×, 2×)" aria-label={`Velocidade ${String(vel).replace(".", ",")} vezes. Trocar velocidade`}>{vel}×</button>
      <audio ref={ref} preload="metadata" onPlay={() => setTocando(true)} onPause={() => setTocando(false)} onEnded={() => { setTocando(false); setT(0); }}
        onTimeUpdate={(e) => { const c = e.currentTarget.currentTime; if (c < 1e6) setT(c); }} onLoadedMetadata={(e) => { const el = e.currentTarget; if (isFinite(el.duration)) setDur(el.duration); else { el.currentTime = 1e7; const fim = () => { el.removeEventListener("timeupdate", fim); if (isFinite(el.duration)) setDur(el.duration); el.currentTime = 0; setT(0); }; el.addEventListener("timeupdate", fim); } }} onDurationChange={(e) => isFinite(e.currentTarget.duration) && setDur(e.currentTarget.duration)} />
    </div>
  );
}

export function FioWa({ msgs, carregando, temMais, maisCarregando, onAnteriores, erro, onTentar }: { msgs: WaMensagem[]; carregando: boolean; temMais?: boolean; maisCarregando?: boolean; onAnteriores?: () => void; erro?: string; onTentar?: () => void }) {
  const { nome, aviso } = useDados(); const visor = useVisor(); const ref = useRef<HTMLDivElement>(null); const [abrindo, setAbrindo] = useState("");
  // mensagem nova no fim: desce até ela; mensagens antigas carregadas no topo: mantém o que a pessoa estava lendo no mesmo lugar
  const ultima = msgs.length ? msgs[msgs.length - 1].id : ""; const primeira = msgs.length ? msgs[0].id : "";
  const antes = useRef<{ primeira: string; altura: number; topo: number }>({ primeira: "", altura: 0, topo: 0 });
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return; const a = antes.current;
    if (a.primeira && primeira !== a.primeira && msgs.some((m) => m.id === a.primeira)) el.scrollTop = el.scrollHeight - a.altura + a.topo;
    else el.scrollTop = el.scrollHeight;
  }, [ultima, primeira]); // eslint-disable-line react-hooks/exhaustive-deps
  const pedirAnteriores = () => { const el = ref.current; if (el) antes.current = { primeira, altura: el.scrollHeight, topo: el.scrollTop }; onAnteriores?.(); };
  const abrir = async (m: WaMensagem) => {
    setAbrindo(m.id);
    try {
      const r = await fetch("/api/whatsapp/midia", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: m.id }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.caminho) { aviso(j.erro || "Não consegui abrir o arquivo."); return; }
      if (/^audio\//.test(j.mime || "") && j.url) { window.open(j.url, "_blank", "noopener"); return; }
      visor.verGuardado(j.caminho, j.nome || "arquivo", j.mime);
    } finally { setAbrindo(""); }
  };
  let dia = ""; const hoje = hojeBR();
  return (
    <div className="chat-fio" ref={ref}>
      {erro && <div className="banner erro" role="alert" style={{ margin: 8 }}>{erro} {onTentar && <button className="reflink" onClick={onTentar}>Tentar de novo</button>}</div>}
      {temMais && onAnteriores && !erro && <button className="btn ghost wa-anteriores" disabled={maisCarregando} aria-busy={maisCarregando} onClick={pedirAnteriores}>{maisCarregando ? "Carregando mensagens anteriores…" : "Carregar mensagens anteriores"}</button>}
      {carregando && !msgs.length && <div className="muted" style={{ margin: "auto" }} role="status">Carregando mensagens…</div>}
      {!carregando && !msgs.length && !erro && <div className="muted" style={{ margin: "auto" }}>Nenhuma mensagem ainda.</div>}
      {msgs.map((m) => {
        const d = new Date(m.em).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }); const sep = d !== dia; dia = d;
        const s = m.de_mim ? SINAL[m.status || "enviada"] : null;
        return [sep && <div key={"d" + m.id} className="chat-dia">{d === hoje ? "Hoje" : dataHoraBR(m.em).slice(0, 10)}</div>,
          <div key={m.id} className={"msg" + (m.de_mim ? " meu" : "")}><div className="bolha">
            {m.de_mim && <div className="mquem">{m.bruto?.disparo ? "📢 Aviso geral (enviado a todos os clientes)" : m.agente ? "🤖 Assistente" + (m.enviado_por ? " · enviado por " + nome(m.enviado_por).split(" ")[0] : "") : m.enviado_por ? nome(m.enviado_por).split(" ")[0] : "Celular / Atende Direito"}</div>}
            {m.tipo === "audio" && <PlayerAudio msgId={m.id} />}
            {m.tipo !== "texto" && m.tipo !== "audio" && <button className="reflink" disabled={abrindo === m.id} onClick={() => abrir(m)}>{abrindo === m.id ? "Abrindo…" : (m.anexo_nome && m.tipo === "documento" ? "📄 " + m.anexo_nome : ROT_TIPO[m.tipo] || "Ver")}</button>}
            {m.texto && <div className="mtexto">{m.texto}</div>}
            <div className="mhora">{dataHoraBR(m.em).slice(11)}{s && <span className={"msinal " + s[1]} title={s[2]}>{s[0]}</span>}</div>
          </div></div>];
      })}
    </div>
  );
}

export function CompositorWa({ conversaId, telefone, nome, avulso, clienteId, onEnviada, desativado, rascunho, onTexto, acaoExtra }: { conversaId: string | null; telefone?: string | null; nome?: string; avulso?: boolean; clienteId?: string; onEnviada: (m: WaMensagem, conversaId: string) => void; desativado?: string;
  /** texto escrito pelo Claude: entra na caixa para a pessoa conferir e enviar (n muda a cada nova versão) */ rascunho?: { texto: string; n: number }; onTexto?: (t: string) => void;
  /** botão extra ao lado do 📎 (ex.: escrever com o Claude) */ acaoExtra?: ReactNode }) {
  const { sb, eu, aviso } = useDados(); const [t, setT0] = useState(""); const caixa = useRef<HTMLTextAreaElement>(null);
  const [arqs, setArqs] = useState<File[]>([]); const [enviando, setEnviando] = useState(""); // "" = parado; senão, o que está indo
  const setT = (v: string) => { setT0(v); onTexto?.(v); };
  useEffect(() => { if (!rascunho?.n) return; setT(rascunho.texto); setTimeout(() => { const el = caixa.current; if (el) { el.focus(); el.style.height = "auto"; el.style.height = Math.min(320, Math.max(40, el.scrollHeight + 4)) + "px"; } }, 60); }, [rascunho?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  /** junta os arquivos escolhidos (vários de uma vez, ou em mais de uma escolha), sem repetir o mesmo arquivo */
  const juntar = (l: FileList | null) => {
    if (!l?.length) return; const novos = [...l]; const grandes = novos.filter((f) => f.size > 15 * 1024 * 1024);
    if (grandes.length) aviso((grandes.length > 1 ? "Ficaram de fora (maiores que 15 MB): " : "Ficou de fora (maior que 15 MB): ") + grandes.map((f) => f.name).join(", "));
    setArqs((v) => [...v, ...novos.filter((f) => f.size <= 15 * 1024 * 1024 && !v.some((x) => x.name === f.name && x.size === f.size && x.lastModified === f.lastModified))]);
  };
  // texto primeiro, depois cada arquivo numa mensagem (o WhatsApp manda um arquivo por mensagem); o que já foi sai da lista
  const envia = async () => {
    const x = t.trim(); if ((!x && !arqs.length) || enviando || desativado) return;
    let conv = conversaId; const fila = [...arqs];
    const manda = async (corpo: { texto?: string; anexo?: { caminho: string; nome: string; mime: string } }) => {
      const r = await enviarWhatsapp(conv ? { conversaId: conv, ...corpo } : { telefone: telefone || "", nome, avulso, clienteId, ...corpo });
      conv = r.conversaId; onEnviada(r.mensagem, r.conversaId);
    };
    try {
      if (x) { setEnviando(fila.length ? "texto" : "…"); await manda({ texto: x }); setT(""); }
      for (let i = 0; i < fila.length; i++) {
        const arq = fila[i]; setEnviando(fila.length > 1 ? `${i + 1}/${fila.length}` : "…");
        const caminho = `whatsapp/saida/${eu.id}/${Date.now()}-${arq.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w.\-]+/g, "_").slice(-80)}`;
        const up = await sb.storage.from("documentos").upload(caminho, arq, { contentType: arq.type || undefined });
        if (up.error) throw new Error("Não consegui enviar " + arq.name + ": " + up.error.message);
        await manda({ anexo: { caminho, nome: arq.name, mime: arq.type || "application/octet-stream" } });
        setArqs((v) => v.filter((f) => f !== arq));
      }
    } catch (e) { aviso(msgErro(e, (e as Error).message) + (arqs.length > 1 ? " Os arquivos que não foram continuam na lista; clique em Enviar de novo." : "")); }
    finally { setEnviando(""); }
  };
  return (
    <div className="chat-comp-w"><div className="chat-comp">
      <label className="icb" title="Anexar fotos ou documentos (pode escolher vários de uma vez)" aria-label="Anexar fotos ou documentos" role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget.querySelector("input") as HTMLInputElement | null)?.click(); } }}><span aria-hidden="true">📎</span><input type="file" multiple hidden onChange={(e) => { juntar(e.target.files); e.target.value = ""; }} /></label>
      {acaoExtra}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 4 }}>
        {arqs.length > 0 && <div className="wa-anexos">
          {arqs.map((arq, i) => <span key={i} className="anexo"><span className="an">{arq.name}</span><button className="btn ghost" disabled={!!enviando} title="Tirar este arquivo da mensagem" aria-label={"Tirar o anexo " + arq.name} onClick={() => setArqs((v) => v.filter((f) => f !== arq))}>Tirar</button></span>)}
          {arqs.length > 1 && <span className="muted s">{arqs.length} arquivos · vão um por mensagem{t.trim() ? ", depois do texto" : ""} <button className="reflink" disabled={!!enviando} onClick={() => setArqs([])}>tirar todos</button></span>}
        </div>}
        <textarea ref={caixa} rows={1} value={t} disabled={!!desativado} placeholder={desativado || "Mensagem pelo WhatsApp do escritório… (Enter envia, Shift+Enter quebra linha)"} onChange={(e) => setT(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); envia(); } }} style={{ resize: "vertical", minHeight: 40 }} />
      </div>
      <button className="btn primary" title="Enviar pelo WhatsApp do escritório (ou tecle Enter)" disabled={!!enviando || !!desativado || (!t.trim() && !arqs.length)} onClick={envia}>{enviando ? (/\//.test(enviando) ? "Enviando " + enviando + "…" : "Enviando…") : arqs.length > 1 ? `Enviar (${arqs.length} arquivos)` : "Enviar"}</button>
    </div></div>
  );
}

/** busca de cliente para ligar a conversa ou iniciar uma nova */
export function BuscaCliente({ onEscolher, placeholder, soComTelefone }: { onEscolher: (id: string) => void; placeholder: string; soComTelefone?: boolean }) {
  const { clientes } = useDados(); const [q, setQ] = useState("");
  const n = semAcento(q.trim());
  const res = n.length < 2 ? [] : [...clientes.values()].filter((c) => (!soComTelefone || c.telefone) && (semAcento(c.nome).includes(n) || (c.cpf || "").replace(/\D/g, "").includes(n.replace(/\D/g, "") || "#"))).slice(0, 8);
  return (
    <div className="wa-busca">
      <input autoFocus value={q} placeholder={placeholder} onChange={(e) => setQ(e.target.value)} />
      {res.length > 0 && <div className="wa-busca-res">{res.map((c) => <button key={c.id} onClick={() => { onEscolher(c.id); setQ(""); }}><b>{nomeBonito(c.nome)}</b><span className="muted s">{[c.cpf, foneBR(c.telefone)].filter(Boolean).join(" · ") || "sem telefone"}</span></button>)}</div>}
    </div>
  );
}

/** a conversa de WhatsApp de um cliente (na tarefa e no aviso): últimas mensagens e resposta rápida */
export function WhatsappDoCliente({ clienteId, inicioAberto }: { clienteId: string; inicioAberto?: boolean }) {
  const { clientes, config } = useDados(); const { lista } = useWaConversas(); const [aberto, setAberto] = useState(!!inicioAberto);
  const cli = clientes.get(clienteId);
  const doCliente = lista.filter((c) => c.cliente_id === clienteId); const [sel, setSel] = useState<string | null>(null);
  const conv = doCliente.find((c) => c.id === sel) || doCliente[0] || null;
  const { msgs, carregando, juntar } = useWaMensagens(aberto ? conv?.id || null : null);
  const ligado = (config.whatsapp as { estado?: string } | undefined)?.estado === "open";
  if (!cli) return null;
  return (
    <div className="tj-corr wa-cli">
      <div className="tj-corr-h" style={{ cursor: "pointer" }} onClick={() => setAberto(!aberto)}>
        <button type="button" className="wa-cli-tgl" aria-expanded={aberto} title={aberto ? "Esconder a conversa" : "Mostrar a conversa de WhatsApp deste cliente"} onClick={(e) => { e.stopPropagation(); setAberto(!aberto); }}><span aria-hidden="true">{aberto ? "▾" : "▸"}</span> WhatsApp do cliente</button>
        <span className="muted s">{conv ? (conv.ultima_texto ? "última: " + conv.ultima_texto.slice(0, 60) : "conversa aberta") : cli.telefone ? "nenhuma mensagem ainda · " + foneBR(cli.telefone) : "sem telefone na ficha"}</span>
        {doCliente.reduce((s, c) => s + (c.nao_lidas || 0), 0) > 0 && <span className="count hot">{doCliente.reduce((s, c) => s + (c.nao_lidas || 0), 0)}</span>}
        {conv && <a className="reflink" style={{ marginLeft: "auto" }} href={"/whatsapp?c=" + conv.id} title="Abrir esta conversa no painel de WhatsApp do escritório" onClick={(e) => e.stopPropagation()}>abrir no WhatsApp <span aria-hidden="true">↗</span></a>}
      </div>
      {aberto && doCliente.length > 1 && <div className="wa-chips">{doCliente.map((c) => <button key={c.id} className={"pill" + (c.id === conv?.id ? " acc" : "")} onClick={() => setSel(c.id)}>{c.nome || foneBR(c.telefone)}{c.nao_lidas ? ` (${c.nao_lidas})` : ""}</button>)}</div>}
      {aberto && <div className="wa-cli-corpo">
        {conv ? <FioWa msgs={msgs.slice(-8)} carregando={carregando} /> : <div className="muted s" style={{ padding: 8 }}>{cli.telefone ? "Ainda não há conversa com este cliente. A mensagem abaixo abre a conversa." : "Cadastre o telefone na ficha do cliente para conversar."}</div>}
        {(conv || cli.telefone) && <CompositorWa conversaId={conv?.id || null} telefone={cli.telefone} desativado={!ligado ? "WhatsApp do sistema desconectado." : undefined} onEnviada={(m) => { if (conv) juntar(m); }} />}
      </div>}
    </div>
  );
}

/** painel de WhatsApp: pedir ao Claude a resposta ("explique que o processo está na Turma Recursal e peça paciência");
 *  ele lê a conversa e, se for cliente, o processo; o texto vai para a caixa de mensagem para conferir e enviar */
const PEDIDOS_RAPIDOS: [string, string][] = [
  ["Responder a última mensagem", "Responder a última mensagem do cliente de forma clara e cordial."],
  ["Explicar o andamento", "Explicar em palavras simples como está o processo agora e o que vem a seguir."],
  ["Informar o nº do processo", "Informar o número do processo e onde ele tramita, em uma mensagem curta."],
  ["Pedir documentos", "Pedir que envie por aqui, em foto legível: [quais documentos]."],
  ["Sem novidades", "Dizer que ainda não há novidade no processo, que ele está andando normalmente e que avisaremos assim que houver."],
];
export function ClaudeNaConversa({ conversaId, textoAtual, onEscrito, onFechar }: { conversaId: string; textoAtual: string; onEscrito: (t: string) => void; onFechar: () => void }) {
  const { aviso } = useDados(); const [instr, setInstr] = useState(""); const [escrevendo, setEscrevendo] = useState(false);
  const [alertas, setAlertas] = useState<string[]>([]); const ref = useRef<HTMLTextAreaElement>(null);
  const usar = (t: string) => { setInstr(t); setTimeout(() => { const el = ref.current; if (!el) return; el.focus(); const i = t.indexOf("["); if (i >= 0) el.setSelectionRange(i, t.indexOf("]", i) + 1); }, 0); };
  const escrever = async () => {
    const x = instr.trim(); if (!x || escrevendo) return;
    if (/\[[^\]]+\]/.test(x)) { aviso("Complete o que está entre [colchetes] no pedido ao Claude."); return; }
    setEscrevendo(true); setAlertas([]);
    try {
      const r = await fetch("/api/claude/resposta-atendimento", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversaId, instrucoes: x, mensagemAtual: textoAtual }), signal: AbortSignal.timeout(110000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.mensagem) { aviso(j.erro || "Não consegui escrever a mensagem agora. Tente de novo."); return; }
      onEscrito(j.mensagem); setAlertas(j.alertas || []); aviso("O Claude escreveu a mensagem na caixa abaixo. Confira e clique em Enviar.");
    } catch (e) { aviso((e as Error).name === "TimeoutError" ? "O Claude demorou demais. Tente de novo." : msgErro(e, "Não consegui falar com o Claude agora.")); }
    finally { setEscrevendo(false); }
  };
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <div className="wa-claude">
      <div className="wa-claude-h">{Ic.claude}<b>O que o Claude deve escrever?</b><span className="muted s">ele lê a conversa e, se for cliente, o processo · a mensagem vai para a caixa abaixo para você conferir</span>
        <button className="btn ghost" style={{ marginLeft: "auto" }} onClick={onFechar}>Fechar</button></div>
      <div className="wa-chips">{PEDIDOS_RAPIDOS.map(([r, t]) => <button key={r} type="button" className="pill" onClick={() => usar(t)}>{r}</button>)}</div>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
        <textarea ref={ref} rows={2} value={instr} aria-label="Instruções para o Claude" placeholder="Ex.: explique que o processo está na Turma Recursal aguardando julgamento, sem data marcada, e informe o número do processo"
          onChange={(e) => setInstr(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); escrever(); } }} style={{ flex: 1, resize: "vertical" }} />
        <button className="btn primary" disabled={escrevendo || !instr.trim()} onClick={escrever}>{escrevendo ? <>Escrevendo… <Cronometro /></> : textoAtual.trim() ? "Reescrever" : "Escrever"}</button>
      </div>
      {alertas.length > 0 && <div className="banner" style={{ marginTop: 6 }}><b>Confira antes de enviar:</b> {alertas.join(" · ")}</div>}
    </div>
  );
}
