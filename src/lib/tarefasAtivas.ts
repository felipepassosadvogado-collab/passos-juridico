// Peça aprovada gera a tarefa "Protocolar" (com o prazo escolhido na aprovação). A tarefa de elaboração continua
// "aprovada" até o protocolo, mas não é mais trabalho a fazer: quem vale é a tarefa de protocolo. Sem isto, a agenda e
// os contadores mostravam o protocolo duas vezes, uma delas no vencimento antigo da elaboração (como atrasada).
type T = { id: string; status: string; origem_id?: string | null };

/** ids das tarefas aprovadas que já têm a tarefa de protocolo criada */
export function substituidasPorProtocolo(tarefas: Iterable<T>): Set<string> {
  const lista = [...tarefas]; const origens = new Set(lista.map((t) => t.origem_id).filter(Boolean) as string[]);
  return new Set(lista.filter((t) => t.status === "aprovada" && origens.has(t.id)).map((t) => t.id));
}

type TL = { id: string; status: string; processo_numero?: string | null; responsavel?: string | null; criado_por?: string | null; criado_em?: string | null; publicacao_id?: number | null; descricao: string; tipo?: string | null; vencimento?: string | null };

/**
 * Ao gerar a peça fora da tarefa: as tarefas MINHAS ainda abertas neste processo, a melhor primeiro (a da mesma
 * intimação, depois a criada por outra pessoa para mim, depois a de assunto parecido, depois a mais recente).
 * Assim a minuta segue na tarefa que já existe, em vez de criar uma tarefa duplicada.
 */
export function tarefasParaLigar<X extends TL>(tarefas: X[], numero: string, eu: string, publicacaoId?: number | null, assunto?: RegExp): X[] {
  const nota = (t: X) => (publicacaoId && t.publicacao_id === publicacaoId ? 0 : 4) + (t.criado_por && t.criado_por !== eu ? 0 : 2) + (assunto && assunto.test(t.descricao + " " + (t.tipo || "")) ? 0 : 1);
  return tarefas.filter((t) => t.processo_numero === numero && t.responsavel === eu && !["revisao", "feito", "aprovada"].includes(t.status) && !/^protocol/i.test(t.tipo || t.descricao))
    .sort((a, b) => nota(a) - nota(b) || (b.criado_em || "").localeCompare(a.criado_em || ""));
}

/**
 * Tarefa que deu origem a esta, quando ela foi criada separada ao gerar a peça (ex.: o titular criou "Recurso
 * inominado" para a Amanda; ela gerou a peça fora da tarefa e o sistema criou "Recurso Inominado: corrigir a minuta").
 */
export function tarefaDeOrigem<X extends TL>(t: TL, tarefas: X[]): X | null {
  if (!t.processo_numero || !t.criado_em || t.criado_por !== t.responsavel) return null; // criada pela própria pessoa ao gerar a peça
  const ini = Date.parse(t.criado_em), limite = ini - 60 * 86400000;
  const cands = tarefas.filter((x) => x.id !== t.id && x.processo_numero === t.processo_numero && x.responsavel === t.responsavel && x.criado_por && x.criado_por !== t.responsavel
    && x.criado_em && Date.parse(x.criado_em) < ini && Date.parse(x.criado_em) >= limite && !/^protocol/i.test(x.tipo || x.descricao));
  const mesmaPub = cands.filter((x) => t.publicacao_id && x.publicacao_id === t.publicacao_id);
  return (mesmaPub.length ? mesmaPub : cands).sort((a, b) => (b.criado_em || "").localeCompare(a.criado_em || ""))[0] || null;
}

/**
 * Peça aprovada → arquivos que vão para a tarefa de protocolo: só a ÚLTIMA leva de arquivos (a versão final),
 * não as versões de rodadas anteriores. Leva = arquivos guardados juntos (até 10 min do mais recente).
 * A pasta .zip da inicial vai sempre (a mais recente).
 */
export function versaoFinal<D extends { id: string; nome: string; em: string }>(docs: D[]): D[] {
  const pecas = docs.filter((d) => !/\.zip$/i.test(d.nome)).sort((a, b) => b.em.localeCompare(a.em));
  const zips = docs.filter((d) => /\.zip$/i.test(d.nome)).sort((a, b) => b.em.localeCompare(a.em));
  const lim = pecas.length ? Date.parse(pecas[0].em) - 10 * 60000 : 0;
  const leva = pecas.filter((d) => Date.parse(d.em) >= lim);
  // a peça (.docx) pode ter sido trocada antes e os anexos da juntada (PDF, fotos) enviados depois, junto com a correção:
  // a última leva de .docx também entra, mesmo que não esteja na última leva de arquivos
  const docx = pecas.filter((d) => /\.docx$/i.test(d.nome));
  const limDocx = docx.length ? Date.parse(docx[0].em) - 10 * 60000 : 0;
  const pecaFinal = docx.filter((d) => Date.parse(d.em) >= limDocx && !leva.includes(d));
  return [...leva, ...pecaFinal, ...zips.slice(0, 1)];
}

/**
 * Tarefa de peça (passa por correção do Dr. Felipe): o caminho é "Enviar para correção" → aprovar → protocolar,
 * e ela só fica concluída depois do protocolo — não tem botão "Concluir". As demais (ligar para o cliente, conferir,
 * tarefas autônomas, a própria tarefa de protocolo) têm só "Concluir".
 */
const PECA = /inicial|recurso|contrarraz|r[ée]plica|laudo|alega[çc]|cumprimento|c[áa]lculo|embargo|quesito|peti[çc][ãa]o|manifesta[çc]|impugna|contesta|pe[çc]a\b|minuta|apela|agravo|memoriais|juntada|presta[çc][ãa]o de contas|notifica[çc][ãa]o extrajudicial/i;
export function ehTarefaDePeca(t: { tipo?: string | null; descricao?: string | null; status?: string; enviado_em?: string | null; origem_id?: string | null }) {
  if (/^protocol|^conferir protocolo|^tarefa aut[ôo]noma/i.test(t.tipo || "") || /^protocolar\b|^protocolo d|^tarefa aut[ôo]noma/i.test(t.descricao || "")) return false;
  if (t.enviado_em || ["revisao", "ajustes", "aprovada"].includes(t.status || "")) return true; // já entrou no fluxo de correção
  return PECA.test(t.tipo || "") || PECA.test(t.descricao || "");
}
