// Aviso para todos os clientes pelo WhatsApp (disparo com intervalo): regras puras, testáveis.
// Proteções contra bloqueio: um envio por vez com intervalo (1, 3 ou 5 min) + sorteio de ±30%, só em horário
// comercial (seg–sex), limite por dia, texto variado e com o nome de cada cliente, quem já conversa com o escritório
// primeiro, número que não tem WhatsApp é pulado, quem pediu para sair fica de fora, e pausa sozinho com falhas seguidas.

export const INTERVALOS = [1, 3, 5] as const;
export const PEDIDO_SAIR = /^\s*(sair|parar|pare|stop|n[ãa]o quero (mais )?receber)\s*[.!]*\s*$/i;

/** {nome} vira o primeiro nome do cliente (com a primeira letra maiúscula); sem nome, some com a vírgula/espaço */
export function montarTexto(modelo: string, nome: string | null | undefined) {
  const primeiro = (nome || "").trim().split(/\s+/)[0] || "";
  const bonito = primeiro ? primeiro[0].toUpperCase() + primeiro.slice(1).toLowerCase() : "";
  return (bonito ? modelo.replace(/\{nome\}/gi, bonito) : modelo.replace(/,?\s*\{nome\}/gi, "")).replace(/[ \t]+\n/g, "\n").trim();
}

/** próximo envio: intervalo ± 30% (sorteado), empurrado para o horário comercial; sorteio entra como parâmetro para testar */
export function proximoEnvio(agora: Date, intervaloMin: number, horaIni = 8, horaFim = 19, sorteio = Math.random()) {
  const ms = intervaloMin * 60e3 * (0.7 + 0.6 * sorteio);
  return dentroDoHorario(new Date(agora.getTime() + ms), horaIni, horaFim);
}

const BR = 3 * 3600e3; // Brasília = UTC−3
/** se cair fora de seg–sex, horaIni–horaFim (Brasília), passa para o próximo início de expediente (com uns minutos sorteados) */
export function dentroDoHorario(d: Date, horaIni = 8, horaFim = 19, sorteio = Math.random()) {
  const b = new Date(d.getTime() - BR); const dia = b.getUTCDay(), h = b.getUTCHours() + b.getUTCMinutes() / 60;
  if (dia >= 1 && dia <= 5 && h >= horaIni && h < horaFim) return d;
  const x = new Date(b); x.setUTCHours(horaIni, Math.floor(sorteio * 20), 0, 0);
  if (h >= horaIni || dia === 0 || dia === 6) x.setUTCDate(x.getUTCDate() + 1);
  while (x.getUTCDay() === 0 || x.getUTCDay() === 6) x.setUTCDate(x.getUTCDate() + 1);
  return new Date(x.getTime() + BR);
}

export const diaBR = (d: Date) => new Date(d.getTime() - BR).toISOString().slice(0, 10);

type Cli = { id: string; nome: string; telefone: string | null; nao_receber_avisos?: boolean | null };
/**
 * Lista do disparo: um item por telefone (o mesmo número em duas fichas recebe uma vez), sem quem pediu para sair,
 * e primeiro quem já tem conversa com o escritório no WhatsApp (menos risco de bloqueio).
 */
export function montarLista(clientes: Cli[], jaConversam: Set<string>, chave: (tel: string) => string) {
  const vistos = new Set<string>(); const out: { cliente_id: string; nome: string; telefone: string; conversa: boolean }[] = [];
  for (const c of clientes) {
    if (c.nao_receber_avisos || !c.telefone) continue;
    const tel = String(c.telefone).split(/[\/,;]| e /)[0].replace(/\D/g, "");
    if (tel.length < 10) continue;
    const k = chave(tel); if (!k || vistos.has(k)) continue;
    vistos.add(k); out.push({ cliente_id: c.id, nome: c.nome, telefone: tel, conversa: jaConversam.has(k) });
  }
  return out.sort((a, b) => Number(b.conversa) - Number(a.conversa) || a.nome.localeCompare(b.nome));
}

/** quantos dias úteis o disparo leva (com o limite por dia) — para mostrar antes de começar */
export const diasPrevistos = (n: number, limiteDia: number, intervaloMin: number, horaIni = 8, horaFim = 19) =>
  Math.max(1, Math.ceil(n / Math.max(1, Math.min(limiteDia, Math.floor(((horaFim - horaIni) * 60) / intervaloMin)))));

export const TEXTO_GOLPE = `Olá, {nome}! Aqui é do escritório Passos Advocacia, do Dr. Felipe dos Passos Silva.

⚠️ *Cuidado com o golpe do falso advogado.* Criminosos estão usando nomes de escritórios e de advogados, com foto e dados do processo, para pedir dinheiro, PIX ou "taxas" para liberar valores.

Fique atento(a):
• O escritório *nunca* pede PIX, depósito ou pagamento de taxa para liberar valores do seu processo.
• Nosso único WhatsApp é este número: (47) 99642-4673.
• Recebeu mensagem ou ligação de outro número falando do seu processo? *Não pague nada* e fale com a gente por aqui antes.

Qualquer dúvida, é só responder esta mensagem. Se não quiser mais receber avisos como este, responda SAIR.`;
