import { auth } from './auth.js';
import { assinatura } from './subscription.js';

const DEMO_PRESTADOR_ID = 'demo-prestador';
export const DATA_VERSION = 4;
export const STATUS_OS = ['NOVO', 'AGENDADO', 'EM_ANDAMENTO', 'AGUARDANDO_PECA', 'CONCLUIDA', 'CANCELADA'];
export const UNIDADES_PECA = ['UNIDADE', 'METRO', 'QUILOGRAMA'];
export const CATEGORIAS_DESPESA = [
  'Peças e materiais', 'Combustível e deslocamento', 'Ferramentas e manutenção',
  'Serviços de terceiros', 'Aluguel e estrutura', 'Água, energia, telefone e internet',
  'Taxas e impostos', 'Pró-labore', 'Outras despesas',
];

const TERMO_GARANTIA_PADRAO = `1 – Asseguramos ao cliente acima identificado uma garantia sobre o objeto acima descrito, contada a partir da data de entrega do produto/serviço.
2 – Essa garantia cobre somente defeitos relacionados ao serviço executado, em condições normais de uso.
3 – Essa garantia ficará automaticamente cancelada se houver reparo por pessoas não autorizadas, mau uso, quedas, variações de tensão elétrica ou sobrecarga.`;

const MENSAGEM_FEEDBACK_PADRAO = `Obrigado pela confiança no serviço! \u{1F64F}\u{1F3FC}
Se puder, me ajuda deixando uma avaliação no Google. Isso fortalece muito o meu trabalho.
\u2B50 Link: https://share.google/OXjxf6f5XxAIKTkJT`;

const MENSAGENS_FEEDBACK_ANTERIORES = [
  'Olá {cliente}! O serviço {os} foi concluído. Ficamos muito felizes em atender você 🙌 Se puder, deixe um feedback rápido sobre o atendimento — isso ajuda muito o nosso trabalho!',
  'Olá {cliente}! Segue o comprovante do serviço realizado. Ficamos muito felizes em atender você 🙌 Se puder, deixe um feedback rápido sobre o atendimento — isso ajuda muito o nosso trabalho!',
];

const PRESTADOR_PADRAO = {
  nome: '', documento: '', endereco: '', telefone: '', chavePix: '', imagemPerfil: '',
  mensagemFeedback: MENSAGEM_FEEDBACK_PADRAO,
  termoGarantia: TERMO_GARANTIA_PADRAO,
};

function normalizarPrestador(dados = {}) {
  const normalizado = { ...PRESTADOR_PADRAO, ...dados };
  const mensagem = String(dados.mensagemFeedback || '');
  const avaliacaoCorrompida = mensagem.includes('avaliação no Google') && (mensagem.includes('\uFFFD') || mensagem.includes('ðŸ'));
  if (!mensagem || MENSAGENS_FEEDBACK_ANTERIORES.includes(mensagem) || avaliacaoCorrompida) {
    normalizado.mensagemFeedback = MENSAGEM_FEEDBACK_PADRAO;
  }
  return normalizado;
}

const dbKey = (id) => `mei-app-db:${id}`;
const prestadorKey = (id) => `mei-app-prestador:${id}`;
const backupKey = (id) => `mei-app-backup-anterior:${id}`;
const migrationBackupKey = (id) => `mei-app-backup-pre-migracao-v${DATA_VERSION}:${id}`;

function prestadorIdAtual() {
  const sessao = auth.getSessao();
  if (!sessao) throw new Error('Nenhuma sessão ativa — faça login antes de acessar os dados.');
  return sessao.prestadorId;
}

function uid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const agora = () => new Date().toISOString();
const texto = (valor) => String(valor ?? '').trim();
const possuiCampo = (registro, campo) => Object.prototype.hasOwnProperty.call(registro, campo);

export function arredondarMoeda(valor) {
  return Math.round((Number(valor) + Number.EPSILON) * 100) / 100;
}

function numeroNaoNegativo(valor, campo, { zero = true } = {}) {
  if (valor === '' || valor === null || valor === undefined) {
    if (zero) return 0;
    throw new Error(`Informe ${campo}.`);
  }
  const numero = Number(valor);
  if (!Number.isFinite(numero) || numero < 0 || (!zero && numero === 0)) {
    throw new Error(`${campo} deve ser um número ${zero ? 'igual ou maior que zero' : 'maior que zero'}.`);
  }
  return numero;
}

const dinheiro = (valor, campo) => arredondarMoeda(numeroNaoNegativo(valor, campo));

function numeroRegistrado(valor, campo, { zero = true } = {}) {
  return numeroNaoNegativo(valor, campo, { zero });
}

function quantidadeValida(valor) {
  const quantidade = numeroNaoNegativo(valor, 'uma quantidade válida', { zero: false });
  return Math.round((quantidade + Number.EPSILON) * 1000) / 1000;
}

function dataHoraValida(valor, campo = 'a data e hora') {
  const data = valor ? new Date(valor) : new Date();
  if (Number.isNaN(data.getTime())) throw new Error(`Informe ${campo}.`);
  return data.toISOString();
}

function dataHoraObrigatoria(valor, campo = 'a data e hora') {
  if (valor === '' || valor === null || valor === undefined) throw new Error(`Informe ${campo}.`);
  return dataHoraValida(valor, campo);
}

const normalizarUnidade = (valor) => UNIDADES_PECA.includes(valor) ? valor : 'UNIDADE';
const numeroOS = (numero) => `OS-${String(Math.max(1, Number(numero) || 1)).padStart(4, '0')}`;

function normalizarItem(item, catalogo = []) {
  const peca = catalogo.find((p) => p.id === item.pecaId);
  const quantidade = quantidadeValida(item.quantidade ?? 1);
  const custoUnitario = dinheiro(item.custoUnitario ?? item.custo ?? peca?.custo ?? 0, 'o custo unitário');
  const valorUnitario = dinheiro(item.valorUnitario ?? item.precoVenda ?? peca?.precoVenda ?? 0, 'o preço de venda');
  const nome = texto(item.nome || peca?.nome);
  if (!nome) throw new Error('Todo item da OS precisa ter um nome.');
  return {
    id: item.id || uid(), pecaId: item.pecaId || peca?.id || null, nome,
    codigo: texto(item.codigo ?? peca?.codigo), unidade: normalizarUnidade(item.unidade ?? peca?.unidade),
    quantidade, custoUnitario, valorUnitario, subtotal: arredondarMoeda(quantidade * valorUnitario),
  };
}

function normalizarItemRegistrado(item, catalogo = []) {
  const peca = catalogo.find((p) => p.id === item.pecaId);
  const quantidade = numeroRegistrado(item.quantidade, 'uma quantidade válida', { zero: false });
  const custoUnitario = numeroRegistrado(item.custoUnitario, 'o custo unitário');
  const valorUnitario = numeroRegistrado(item.valorUnitario, 'o preço de venda');
  const subtotal = numeroRegistrado(item.subtotal, 'o subtotal do item');
  const nome = texto(item.nome || peca?.nome);
  if (!nome) throw new Error('Todo item da OS precisa ter um nome.');
  return {
    id: item.id || uid(), pecaId: item.pecaId || peca?.id || null, nome,
    codigo: texto(item.codigo ?? peca?.codigo), unidade: normalizarUnidade(item.unidade ?? peca?.unidade),
    quantidade, custoUnitario, valorUnitario, subtotal,
  };
}

export function calcularTotalItens(itens = []) {
  return arredondarMoeda(itens.reduce((soma, item) => soma + arredondarMoeda(Number(item.quantidade || 0) * Number(item.valorUnitario || 0)), 0));
}

export function calcularTotalOrdem(valorServico, itens = []) {
  return arredondarMoeda(dinheiro(valorServico ?? 0, 'o valor da mão de obra') + calcularTotalItens(itens));
}

function diaEmSaoPaulo(iso) {
  if (!iso) return '';
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return '';
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(data);
  const get = (tipo) => partes.find((p) => p.type === tipo)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function estaNoPeriodo(iso, inicio, fim) {
  const dia = diaEmSaoPaulo(iso);
  return Boolean(dia && (!inicio || dia >= inicio) && (!fim || dia <= fim));
}

function seed() {
  const hoje = new Date();
  const subDias = (n) => new Date(hoje.getTime() - n * 86400000).toISOString();
  const addDias = (n) => new Date(hoje.getTime() + n * 86400000).toISOString();
  const clientes = [
    { id: uid(), nome: 'João Pereira', telefone: '(61) 99911-2233', endereco: 'Águas Claras' },
    { id: uid(), nome: 'Marcos Lima', telefone: '(61) 98822-1144', endereco: 'Taguatinga' },
    { id: uid(), nome: 'Ana Souza', telefone: '(61) 99733-5566', endereco: 'Guará' },
  ];
  const ordens = [
    { id: uid(), numero: 'OS-0001', clienteId: clientes[0].id, descricao: 'Troca de compressor', equipamento: 'Geladeira', marca: 'Electrolux', modelo: 'DC49X', defeitoRelatado: 'Não gelava', valorServico: 480, itens: [], valor: 480, status: 'CONCLUIDA', dataAbertura: subDias(20), dataConclusao: subDias(18), valorRecebidoLegado: 0 },
    { id: uid(), numero: 'OS-0002', clienteId: clientes[1].id, descricao: 'Manutenção de geladeira', valorServico: 220, itens: [], valor: 220, status: 'CONCLUIDA', dataAbertura: subDias(85), dataConclusao: subDias(85), valorRecebidoLegado: 0 },
    { id: uid(), numero: 'OS-0003', clienteId: clientes[2].id, descricao: 'Instalação de split', equipamento: 'Ar-condicionado split', valorServico: 650, itens: [], valor: 650, status: 'CONCLUIDA', dataAbertura: subDias(83), dataConclusao: subDias(83), valorRecebidoLegado: 0 },
    { id: uid(), numero: 'OS-0004', clienteId: clientes[1].id, descricao: 'Revisão preventiva', valorServico: 180, itens: [], valor: 180, status: 'NOVO', dataAbertura: subDias(1), dataConclusao: null, valorRecebidoLegado: 0 },
  ];
  const garantias = [
    { id: uid(), ordemServicoId: ordens[0].id, prazoDias: 20, dataInicio: ordens[0].dataConclusao, dataVencimento: addDias(2), status: 'VIGENTE' },
    { id: uid(), ordemServicoId: ordens[1].id, prazoDias: 90, dataInicio: ordens[1].dataConclusao, dataVencimento: addDias(5), status: 'VIGENTE' },
    { id: uid(), ordemServicoId: ordens[2].id, prazoDias: 90, dataInicio: ordens[2].dataConclusao, dataVencimento: addDias(7), status: 'VIGENTE' },
  ];
  const pecas = [
    { id: uid(), nome: 'Capacitor 35µF', codigo: '', unidade: 'UNIDADE', custo: 22, precoVenda: 45 },
    { id: uid(), nome: 'Relé de partida', codigo: '', unidade: 'UNIDADE', custo: 32, precoVenda: 65 },
    { id: uid(), nome: 'Carga de gás R-410A', codigo: '', unidade: 'QUILOGRAMA', custo: 90, precoVenda: 180 },
  ];
  return { versao: DATA_VERSION, proximoNumeroOS: 5, clientes, ordens, garantias, pecas, recebimentos: [], despesas: [] };
}

const vazio = () => ({ versao: DATA_VERSION, proximoNumeroOS: 1, clientes: [], ordens: [], garantias: [], pecas: [], recebimentos: [], despesas: [] });

function normalizarLegado(origem) {
  const data = origem && typeof origem === 'object' ? origem : {};
  const clientes = Array.isArray(data.clientes) ? data.clientes.map((c) => ({ id: c.id || uid(), nome: texto(c.nome), telefone: texto(c.telefone), endereco: texto(c.endereco) })) : [];
  const pecas = Array.isArray(data.pecas) ? data.pecas.map((p) => ({
    id: p.id || uid(), nome: texto(p.nome), codigo: texto(p.codigo), unidade: normalizarUnidade(p.unidade),
    custo: numeroRegistrado(p.custo, 'o custo'), precoVenda: numeroRegistrado(p.precoVenda, 'o preço de venda'),
  })) : [];
  const recebimentos = Array.isArray(data.recebimentos) ? data.recebimentos.map((r) => ({
    id: r.id || uid(), ordemServicoId: r.ordemServicoId, valor: numeroRegistrado(r.valor, 'o recebimento', { zero: false }),
    dataHora: dataHoraObrigatoria(r.dataHora ?? r.data, 'a data e hora do recebimento'), formaPagamento: texto(r.formaPagamento) || 'Não informada',
    observacao: texto(r.observacao), chaveIdempotencia: r.chaveIdempotencia || null,
  })) : [];
  let sequencia = 1;
  const baseOrdens = Array.isArray(data.ordens) ? [...data.ordens].sort((a, b) => new Date(a.dataAbertura || 0) - new Date(b.dataAbertura || 0)) : [];
  const ordens = baseOrdens.map((o) => {
    const itens = Array.isArray(o.itens) ? o.itens.map((item) => normalizarItemRegistrado(item, pecas)) : [];
    const valorServico = numeroRegistrado(o.valorServico, 'o valor da mão de obra');
    const valor = numeroRegistrado(o.valor, 'o valor total da OS');
    const numero = o.numero || numeroOS(sequencia);
    const numeroExtraido = Number(String(numero).replace(/\D/g, ''));
    sequencia = Math.max(sequencia + 1, (numeroExtraido || 0) + 1);
    const valorRecebidoLegado = numeroRegistrado(o.valorRecebidoLegado, 'o valor recebido legado');
    return {
      id: o.id || uid(), numero, clienteId: o.clienteId, descricao: texto(o.descricao),
      equipamento: texto(o.equipamento), marca: texto(o.marca), modelo: texto(o.modelo), numeroSerie: texto(o.numeroSerie), capacidade: texto(o.capacidade),
      defeitoRelatado: texto(o.defeitoRelatado ?? o.defeito), diagnostico: texto(o.diagnostico), servicoExecutado: texto(o.servicoExecutado),
      observacao: texto(o.observacao), observacoesMateriais: texto(o.observacoesMateriais), endereco: texto(o.endereco),
      valorServico, itens, valor, status: o.status === 'ABERTA' ? 'NOVO' : (STATUS_OS.includes(o.status) ? o.status : 'NOVO'),
      statusAntesCancelamento: o.statusAntesCancelamento || null, dataAbertura: dataHoraValida(o.dataAbertura),
      dataAgendada: o.dataAgendada ? dataHoraValida(o.dataAgendada) : null, dataConclusao: o.dataConclusao ? dataHoraValida(o.dataConclusao) : null,
      dataCancelamento: o.dataCancelamento ? dataHoraValida(o.dataCancelamento) : null, servicoGratuito: Boolean(o.servicoGratuito),
      valorRecebidoLegado, pagamentoLegadoPendenteRevisao: valorRecebidoLegado > 0,
    };
  });
  const garantias = Array.isArray(data.garantias) ? data.garantias.map((g) => ({ ...g, id: g.id || uid() })) : [];
  const despesas = Array.isArray(data.despesas) ? data.despesas.map((d) => ({
    id: d.id || uid(), descricao: texto(d.descricao), categoria: texto(d.categoria) || 'Outras despesas', valor: numeroRegistrado(d.valor, 'o valor da despesa', { zero: false }),
    dataHora: dataHoraObrigatoria(d.dataHora ?? d.dataPagamento, 'a data e hora da despesa'), formaPagamento: texto(d.formaPagamento) || 'Não informada', ordemServicoId: d.ordemServicoId || null, observacao: texto(d.observacao),
  })) : [];
  return { versao: DATA_VERSION, proximoNumeroOS: Math.max(Number(data.proximoNumeroOS) || 1, sequencia), clientes, ordens, garantias, pecas, recebimentos, despesas };
}

function emitirAlteracao() {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') window.dispatchEvent(new CustomEvent('bloquinho:dados-alterados'));
}

function save(prestadorId, data) {
  const normalizado = normalizarLegado(data);
  localStorage.setItem(dbKey(prestadorId), JSON.stringify(normalizado));
  emitirAlteracao();
  return normalizado;
}

function load(prestadorId) {
  const raw = localStorage.getItem(dbKey(prestadorId));
  if (!raw) {
    const initial = prestadorId === DEMO_PRESTADOR_ID ? seed() : vazio();
    localStorage.setItem(dbKey(prestadorId), JSON.stringify(initial));
    return initial;
  }
  let parsed;
  try { parsed = JSON.parse(raw); } catch { throw new Error('Os dados locais estão corrompidos. Restaure um backup antes de continuar.'); }
  if (parsed.versao !== DATA_VERSION) {
    if (!localStorage.getItem(migrationBackupKey(prestadorId))) localStorage.setItem(migrationBackupKey(prestadorId), raw);
    const migrado = normalizarLegado(migrarCamposFinanceirosLegados(parsed, Number(parsed.versao) || 1));
    localStorage.setItem(dbKey(prestadorId), JSON.stringify(migrado));
    return migrado;
  }
  return normalizarLegado(parsed);
}

function validarLimite(tipo, data) {
  const situacao = assinatura.situacao();
  if (situacao.expirado) throw new Error('Seu teste grátis terminou. Defina o modo de operação antes de continuar cadastrando.');
  const limite = tipo === 'cliente' ? situacao.planoInfo.limiteClientes : situacao.planoInfo.limiteOS;
  const total = tipo === 'cliente' ? data.clientes.length : data.ordens.length;
  if (total >= limite) throw new Error(`O limite de ${limite} ${tipo === 'cliente' ? 'clientes' : 'ordens de serviço'} do teste grátis foi atingido.`);
}

function obterDivergenciaFinanceiraHistorica(ordem) {
  const encerrada = Boolean(ordem.dataConclusao) || ['CONCLUIDA', 'CANCELADA'].includes(ordem.status);
  if (!encerrada) return null;
  const totalCalculadoAtual = calcularTotalOrdem(ordem.valorServico, ordem.itens);
  const itensDivergentes = ordem.itens.filter((item) => {
    const subtotalAtual = arredondarMoeda(Number(item.quantidade) * Number(item.valorUnitario));
    return Math.abs(Number(item.subtotal) - subtotalAtual) > 0.0000001;
  }).map((item) => item.id);
  if (Math.abs(Number(ordem.valor) - totalCalculadoAtual) <= 0.0000001 && itensDivergentes.length === 0) return null;
  return { totalRegistrado: ordem.valor, totalCalculadoAtual, itensDivergentes };
}

function enriquecerOrdem(ordem, data) {
  const recebimentos = data.recebimentos.filter((r) => r.ordemServicoId === ordem.id).sort((a, b) => new Date(b.dataHora) - new Date(a.dataHora));
  const valorRecebido = arredondarMoeda(recebimentos.reduce((s, r) => s + r.valor, 0) + Number(ordem.valorRecebidoLegado || 0));
  const saldoPendente = arredondarMoeda(Math.max(0, ordem.valor - valorRecebido));
  return {
    ...ordem, cliente: data.clientes.find((c) => c.id === ordem.clienteId), garantia: data.garantias.find((g) => g.ordemServicoId === ordem.id) || null,
    recebimentos, valorRecebido, saldoPendente, statusPagamento: valorRecebido <= 0 ? 'PENDENTE' : saldoPendente > 0 ? 'PARCIAL' : 'PAGO',
    divergenciaFinanceiraHistorica: obterDivergenciaFinanceiraHistorica(ordem),
  };
}

function validarPeriodo(inicio, fim) {
  if (inicio && fim && inicio > fim) throw new Error('A data inicial não pode ser posterior à data final.');
}

function montarBackup(prestadorId, data = load(prestadorId)) {
  const rawPrestador = localStorage.getItem(prestadorKey(prestadorId));
  return { formato: 'bloquinho-backup', versao: DATA_VERSION, exportadoEm: agora(), dados: normalizarLegado(data), prestador: rawPrestador ? normalizarPrestador(JSON.parse(rawPrestador)) : { ...PRESTADOR_PADRAO } };
}

function exigirColecao(dados, nome) {
  if (!Object.prototype.hasOwnProperty.call(dados, nome)) throw new Error(`O backup está incompleto: falta a coleção ${nome}.`);
  if (!Array.isArray(dados[nome])) throw new Error(`A coleção ${nome} do backup está corrompida.`);
}

function exigirTexto(valor, campo) {
  if (!texto(valor)) throw new Error(`O backup contém ${campo} ausente ou inválido.`);
}

function exigirNumero(valor, campo, { zero = true } = {}) {
  const numero = Number(valor);
  if (valor === '' || valor === null || valor === undefined || !Number.isFinite(numero) || numero < 0 || (!zero && numero === 0)) {
    throw new Error(`O backup contém ${campo} inválido.`);
  }
}

function exigirCampoNumero(registro, campo, rotulo, opcoes) {
  if (!possuiCampo(registro, campo)) throw new Error(`O backup contém o campo ${rotulo} ausente.`);
  exigirNumero(registro[campo], rotulo, opcoes);
}

function exigirData(valor, campo) {
  if (valor === '' || valor === null || valor === undefined || Number.isNaN(new Date(valor).getTime())) {
    throw new Error(`O backup contém ${campo} ausente ou inválida.`);
  }
}

function validarRegistrosBackup(dados, versao) {
  const atual = versao === DATA_VERSION;
  const colecoes = ['clientes', 'ordens', 'garantias', 'pecas', 'recebimentos', 'despesas'];
  for (const nome of colecoes) {
    for (const registro of dados[nome]) {
      if (!registro || typeof registro !== 'object' || Array.isArray(registro)) throw new Error(`A coleção ${nome} contém um registro corrompido.`);
      exigirTexto(registro.id, `identificador em ${nome}`);
    }
  }

  dados.clientes.forEach((cliente) => exigirTexto(cliente.nome, 'nome de cliente'));
  dados.pecas.forEach((peca) => {
    exigirTexto(peca.nome, 'nome de peça');
    if (atual) {
      exigirCampoNumero(peca, 'custo', 'custo de peça');
      exigirCampoNumero(peca, 'precoVenda', 'preço de peça');
    } else {
      if (possuiCampo(peca, 'custo')) exigirNumero(peca.custo, 'custo de peça');
      if (possuiCampo(peca, 'precoVenda')) exigirNumero(peca.precoVenda, 'preço de peça');
    }
  });
  dados.ordens.forEach((ordem) => {
    exigirTexto(ordem.clienteId, 'cliente vinculado à OS');
    exigirData(ordem.dataAbertura, 'data de abertura da OS');
    if (atual) {
      exigirCampoNumero(ordem, 'valorServico', 'valorServico (mão de obra)');
      exigirCampoNumero(ordem, 'valor', 'valor total');
      exigirCampoNumero(ordem, 'valorRecebidoLegado', 'valor recebido legado');
    } else {
      if (possuiCampo(ordem, 'valorServico')) exigirNumero(ordem.valorServico, 'valor de mão de obra');
      if (possuiCampo(ordem, 'valor')) exigirNumero(ordem.valor, 'valor total da OS');
      if (possuiCampo(ordem, 'valorRecebido')) exigirNumero(ordem.valorRecebido, 'valor recebido legado');
      if (possuiCampo(ordem, 'valorRecebidoLegado')) exigirNumero(ordem.valorRecebidoLegado, 'valor recebido legado');
    }
    ['dataAgendada', 'dataConclusao', 'dataCancelamento'].forEach((campo) => { if (ordem[campo]) exigirData(ordem[campo], campo); });
    if (!Array.isArray(ordem.itens)) throw new Error('O backup contém uma OS sem a coleção de itens.');
    (ordem.itens || []).forEach((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('O backup contém item de OS corrompido.');
      if (atual) exigirTexto(item.id, 'identificador de item da OS');
      exigirTexto(item.nome, 'nome de item da OS');
      if (atual) {
        exigirCampoNumero(item, 'quantidade', 'quantidade', { zero: false });
        exigirCampoNumero(item, 'custoUnitario', 'custo unitário');
        exigirCampoNumero(item, 'valorUnitario', 'preço unitário');
        exigirCampoNumero(item, 'subtotal', 'subtotal');
      } else {
        if (possuiCampo(item, 'quantidade')) exigirNumero(item.quantidade, 'quantidade de item', { zero: false });
        if (possuiCampo(item, 'custoUnitario')) exigirNumero(item.custoUnitario, 'custo unitário de item');
        if (possuiCampo(item, 'custo')) exigirNumero(item.custo, 'custo unitário de item');
        if (possuiCampo(item, 'valorUnitario')) exigirNumero(item.valorUnitario, 'preço unitário de item');
        if (possuiCampo(item, 'precoVenda')) exigirNumero(item.precoVenda, 'preço unitário de item');
        if (possuiCampo(item, 'subtotal')) exigirNumero(item.subtotal, 'subtotal do item');
      }
    });
  });
  dados.garantias.forEach((garantia) => {
    exigirTexto(garantia.ordemServicoId, 'OS vinculada à garantia');
    exigirNumero(garantia.prazoDias, 'prazo de garantia', { zero: false });
    exigirData(garantia.dataInicio, 'data inicial da garantia');
    exigirData(garantia.dataVencimento, 'data final da garantia');
  });
  dados.recebimentos.forEach((recebimento) => {
    exigirTexto(recebimento.ordemServicoId, 'OS vinculada ao recebimento');
    exigirNumero(recebimento.valor, 'valor de recebimento', { zero: false });
    exigirData(recebimento.dataHora ?? recebimento.data, 'data do recebimento');
    exigirTexto(recebimento.formaPagamento, 'forma de pagamento do recebimento');
  });
  dados.despesas.forEach((despesa) => {
    exigirTexto(despesa.descricao, 'descrição de despesa');
    exigirTexto(despesa.categoria, 'categoria de despesa');
    exigirNumero(despesa.valor, 'valor de despesa', { zero: false });
    exigirData(despesa.dataHora ?? despesa.dataPagamento, 'data da despesa');
    exigirTexto(despesa.formaPagamento, 'forma de pagamento da despesa');
  });
}

function migrarCamposFinanceirosLegados(origem, versao) {
  if (versao >= DATA_VERSION) return origem;
  const dados = structuredClone(origem);
  if (!Array.isArray(dados.ordens) || !Array.isArray(dados.pecas)) throw new Error('Os dados antigos não possuem as coleções necessárias para migração.');
  if (!Array.isArray(dados.recebimentos)) dados.recebimentos = [];
  if (!Array.isArray(dados.despesas)) dados.despesas = [];

  dados.pecas = dados.pecas.map((peca) => {
    exigirCampoNumero(peca, 'custo', 'custo de peça');
    exigirCampoNumero(peca, 'precoVenda', 'preço de peça');
    return peca;
  });
  dados.ordens = dados.ordens.map((ordem) => {
    if (!Array.isArray(ordem.itens)) throw new Error('Uma OS antiga não possui a coleção de itens necessária para migração.');
    const itens = ordem.itens.map((item) => {
      exigirCampoNumero(item, 'quantidade', 'quantidade', { zero: false });
      const custoUnitario = possuiCampo(item, 'custoUnitario') ? item.custoUnitario : item.custo;
      const valorUnitario = possuiCampo(item, 'valorUnitario') ? item.valorUnitario : item.precoVenda;
      exigirNumero(custoUnitario, 'custo unitário de item');
      exigirNumero(valorUnitario, 'preço unitário de item');
      const subtotal = possuiCampo(item, 'subtotal')
        ? item.subtotal
        : arredondarMoeda(Number(item.quantidade) * Number(valorUnitario));
      exigirNumero(subtotal, 'subtotal do item');
      return { ...item, id: item.id || uid(), custoUnitario, valorUnitario, subtotal };
    });

    let valorServico;
    if (possuiCampo(ordem, 'valorServico')) valorServico = ordem.valorServico;
    else if (itens.length === 0 && possuiCampo(ordem, 'valor')) valorServico = ordem.valor;
    else throw new Error('Uma OS antiga não informa o valor da mão de obra e ele não pode ser inferido.');
    exigirNumero(valorServico, 'valor de mão de obra');

    const valor = possuiCampo(ordem, 'valor') ? ordem.valor : calcularTotalOrdem(valorServico, itens);
    exigirNumero(valor, 'valor total da OS');
    let valorRecebidoLegado;
    if (possuiCampo(ordem, 'valorRecebidoLegado')) valorRecebidoLegado = ordem.valorRecebidoLegado;
    else if (possuiCampo(ordem, 'valorRecebido')) valorRecebidoLegado = ordem.valorRecebido;
    else if (ordem.statusPagamento === 'PAGO') valorRecebidoLegado = valor;
    else if (ordem.statusPagamento === 'PARCIAL') throw new Error('Uma OS antiga com pagamento parcial não informa o valor recebido.');
    else valorRecebidoLegado = 0;
    exigirNumero(valorRecebidoLegado, 'valor recebido legado');
    return { ...ordem, itens, valorServico, valor, valorRecebidoLegado };
  });
  return { ...dados, versao: DATA_VERSION };
}

function migrarDadosBackup(backup) {
  const versao = Number(backup.versao);
  if (!Number.isInteger(versao) || versao < 1) throw new Error('O backup não informa uma versão válida.');
  if (versao > DATA_VERSION) throw new Error('O backup foi criado por uma versão mais nova do Bloquinho. Atualize o aplicativo antes de restaurar.');
  if (!backup.dados || typeof backup.dados !== 'object' || Array.isArray(backup.dados)) throw new Error('Este arquivo não é um backup válido do Bloquinho.');

  let dados = structuredClone(backup.dados);
  ['clientes', 'ordens', 'garantias', 'pecas'].forEach((nome) => exigirColecao(dados, nome));
  if (versao === DATA_VERSION) {
    ['recebimentos', 'despesas'].forEach((nome) => exigirColecao(dados, nome));
  } else {
    for (const nome of ['recebimentos', 'despesas']) {
      if (Object.prototype.hasOwnProperty.call(dados, nome) && !Array.isArray(dados[nome])) throw new Error(`A coleção ${nome} do backup está corrompida.`);
      if (!Object.prototype.hasOwnProperty.call(dados, nome)) dados[nome] = [];
    }
  }
  validarRegistrosBackup(dados, versao);
  if (versao < DATA_VERSION) dados = migrarCamposFinanceirosLegados(dados, versao);
  validarRegistrosBackup(dados, DATA_VERSION);
  return { versao, dados };
}

export function validarBackup(entrada) {
  let backup;
  try { backup = typeof entrada === 'string' ? JSON.parse(entrada) : entrada; } catch { throw new Error('O arquivo não contém JSON válido.'); }
  if (!backup || backup.formato !== 'bloquinho-backup' || !backup.dados) throw new Error('Este arquivo não é um backup válido do Bloquinho.');
  const migrado = migrarDadosBackup(backup);
  const dados = normalizarLegado(migrado.dados);
  const semDuplicados = (registros) => new Set(registros.map((r) => r.id)).size === registros.length;
  if (![dados.clientes, dados.ordens, dados.pecas, dados.garantias, dados.recebimentos, dados.despesas].every(semDuplicados)) throw new Error('O backup contém identificadores duplicados.');
  const clientes = new Set(dados.clientes.map((c) => c.id));
  const ordens = new Set(dados.ordens.map((o) => o.id));
  if (dados.ordens.some((o) => !clientes.has(o.clienteId))) throw new Error('O backup contém OS sem cliente válido.');
  if (dados.recebimentos.some((r) => !ordens.has(r.ordemServicoId))) throw new Error('O backup contém recebimento sem OS válida.');
  if (dados.garantias.some((g) => !ordens.has(g.ordemServicoId))) throw new Error('O backup contém garantia sem OS válida.');
  if (dados.despesas.some((d) => d.ordemServicoId && !ordens.has(d.ordemServicoId))) throw new Error('O backup contém despesa vinculada a uma OS inválida.');
  return { backup, dados };
}

export const db = {
  subscribe(callback) {
    if (typeof window === 'undefined') return () => {};
    const local = () => callback();
    const storage = (event) => { if (!event.key || event.key.startsWith('mei-app-db:')) callback(); };
    window.addEventListener('bloquinho:dados-alterados', local); window.addEventListener('storage', storage);
    return () => { window.removeEventListener('bloquinho:dados-alterados', local); window.removeEventListener('storage', storage); };
  },

  getPrestador() {
    const id = prestadorIdAtual();
    const raw = localStorage.getItem(prestadorKey(id));
    if (!raw) return { ...PRESTADOR_PADRAO };
    const salvo = JSON.parse(raw);
    const normalizado = normalizarPrestador(salvo);
    if (normalizado.mensagemFeedback !== salvo.mensagemFeedback) localStorage.setItem(prestadorKey(id), JSON.stringify(normalizado));
    return normalizado;
  },
  salvarPrestador(dados) {
    const id = prestadorIdAtual();
    const novo = { ...db.getPrestador(), ...dados };
    localStorage.setItem(prestadorKey(id), JSON.stringify(novo)); emitirAlteracao(); return novo;
  },

  listClientes() {
    const data = load(prestadorIdAtual());
    return data.clientes.map((c) => ({ ...c, totalOS: data.ordens.filter((o) => o.clienteId === c.id).length })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  },
  criarCliente({ nome, telefone = '', endereco = '' }) {
    const id = prestadorIdAtual(); const data = load(id); validarLimite('cliente', data);
    if (!texto(nome)) throw new Error('Informe o nome do cliente.');
    const novo = { id: uid(), nome: texto(nome), telefone: texto(telefone), endereco: texto(endereco) };
    data.clientes.push(novo); save(id, data); return novo;
  },
  atualizarCliente(clienteId, dados) {
    const id = prestadorIdAtual(); const data = load(id); const cliente = data.clientes.find((c) => c.id === clienteId);
    if (!cliente) throw new Error('Cliente não encontrado.');
    if (dados.nome !== undefined && !texto(dados.nome)) throw new Error('Informe o nome do cliente.');
    Object.assign(cliente, { nome: dados.nome === undefined ? cliente.nome : texto(dados.nome), telefone: dados.telefone === undefined ? cliente.telefone : texto(dados.telefone), endereco: dados.endereco === undefined ? cliente.endereco : texto(dados.endereco) });
    save(id, data); return cliente;
  },
  historicoCliente(clienteId) {
    const data = load(prestadorIdAtual());
    return { cliente: data.clientes.find((c) => c.id === clienteId), ordens: data.ordens.filter((o) => o.clienteId === clienteId).map((o) => enriquecerOrdem(o, data)).sort((a, b) => new Date(b.dataAbertura) - new Date(a.dataAbertura)) };
  },

  listPecas() { return load(prestadorIdAtual()).pecas.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')); },
  criarPeca({ nome, codigo = '', unidade = 'UNIDADE', custo = 0, precoVenda = 0 }) {
    const id = prestadorIdAtual(); const data = load(id);
    if (!texto(nome)) throw new Error('Informe o nome da peça.');
    const peca = { id: uid(), nome: texto(nome), codigo: texto(codigo), unidade: normalizarUnidade(unidade), custo: dinheiro(custo, 'o custo'), precoVenda: dinheiro(precoVenda, 'o preço de venda') };
    data.pecas.push(peca); save(id, data); return peca;
  },
  atualizarPeca(pecaId, dados) {
    const id = prestadorIdAtual(); const data = load(id); const peca = data.pecas.find((p) => p.id === pecaId);
    if (!peca) throw new Error('Peça não encontrada.');
    if (dados.nome !== undefined && !texto(dados.nome)) throw new Error('Informe o nome da peça.');
    Object.assign(peca, { nome: dados.nome === undefined ? peca.nome : texto(dados.nome), codigo: dados.codigo === undefined ? peca.codigo : texto(dados.codigo), unidade: dados.unidade === undefined ? peca.unidade : normalizarUnidade(dados.unidade), custo: dados.custo === undefined ? peca.custo : dinheiro(dados.custo, 'o custo'), precoVenda: dados.precoVenda === undefined ? peca.precoVenda : dinheiro(dados.precoVenda, 'o preço de venda') });
    save(id, data); return peca;
  },
  excluirPeca(pecaId) {
    const id = prestadorIdAtual(); const data = load(id);
    if (!data.pecas.some((p) => p.id === pecaId)) throw new Error('Peça não encontrada.');
    data.pecas = data.pecas.filter((p) => p.id !== pecaId); save(id, data);
  },

  listOrdens({ status } = {}) {
    const data = load(prestadorIdAtual());
    return data.ordens.filter((o) => !status || o.status === status).map((o) => enriquecerOrdem(o, data)).sort((a, b) => new Date(b.dataAbertura) - new Date(a.dataAbertura));
  },
  getOrdem(ordemId) {
    const data = load(prestadorIdAtual()); const ordem = data.ordens.find((o) => o.id === ordemId); return ordem ? enriquecerOrdem(ordem, data) : null;
  },
  criarOrdem(dados) {
    const id = prestadorIdAtual(); const data = load(id); validarLimite('ordem', data);
    if (!data.clientes.some((c) => c.id === dados.clienteId)) throw new Error('Selecione um cliente válido.');
    if (!texto(dados.descricao)) throw new Error('Informe o serviço solicitado.');
    const itens = (dados.itens || []).map((item) => normalizarItem(item, data.pecas));
    const valorServico = dinheiro(dados.valorServico ?? 0, 'o valor da mão de obra');
    const nova = {
      id: uid(), numero: numeroOS(data.proximoNumeroOS), clienteId: dados.clienteId, descricao: texto(dados.descricao), equipamento: texto(dados.equipamento), marca: texto(dados.marca), modelo: texto(dados.modelo),
      numeroSerie: texto(dados.numeroSerie), capacidade: texto(dados.capacidade), defeitoRelatado: texto(dados.defeitoRelatado ?? dados.defeito), diagnostico: texto(dados.diagnostico), servicoExecutado: texto(dados.servicoExecutado),
      observacao: texto(dados.observacao), observacoesMateriais: texto(dados.observacoesMateriais), endereco: texto(dados.endereco), valorServico, itens, valor: calcularTotalOrdem(valorServico, itens),
      status: dados.dataAgendada ? 'AGENDADO' : (['NOVO', 'AGENDADO'].includes(dados.status) ? dados.status : 'NOVO'), dataAbertura: agora(), dataConclusao: null, dataCancelamento: null,
      dataAgendada: dados.dataAgendada ? dataHoraValida(dados.dataAgendada, 'uma data de agendamento válida') : null, servicoGratuito: false, valorRecebidoLegado: 0, pagamentoLegadoPendenteRevisao: false,
    };
    data.proximoNumeroOS += 1; data.ordens.push(nova); save(id, data); return enriquecerOrdem(nova, data);
  },
  atualizarOrdem(ordemId, dados) {
    const id = prestadorIdAtual(); const data = load(id); const ordem = data.ordens.find((o) => o.id === ordemId);
    if (!ordem) throw new Error('Ordem de serviço não encontrada.');
    if (['CONCLUIDA', 'CANCELADA'].includes(ordem.status)) throw new Error('Itens e valores de uma OS concluída ou cancelada não podem ser editados.');
    if (dados.clienteId !== undefined && !data.clientes.some((c) => c.id === dados.clienteId)) throw new Error('Selecione um cliente válido.');
    if (dados.descricao !== undefined && !texto(dados.descricao)) throw new Error('Informe o serviço solicitado.');
    ['descricao', 'equipamento', 'marca', 'modelo', 'numeroSerie', 'capacidade', 'defeitoRelatado', 'diagnostico', 'servicoExecutado', 'observacao', 'observacoesMateriais', 'endereco'].forEach((campo) => { if (dados[campo] !== undefined) ordem[campo] = texto(dados[campo]); });
    if (dados.clienteId !== undefined) ordem.clienteId = dados.clienteId;
    if (dados.valorServico !== undefined) ordem.valorServico = dinheiro(dados.valorServico, 'o valor da mão de obra');
    if (dados.itens !== undefined) ordem.itens = dados.itens.map((item) => normalizarItem(item, data.pecas));
    if (dados.dataAgendada !== undefined) {
      ordem.dataAgendada = dados.dataAgendada ? dataHoraValida(dados.dataAgendada, 'uma data de agendamento válida') : null;
      if (ordem.status === 'NOVO' && ordem.dataAgendada) ordem.status = 'AGENDADO';
      if (ordem.status === 'AGENDADO' && !ordem.dataAgendada) ordem.status = 'NOVO';
    }
    ordem.valor = calcularTotalOrdem(ordem.valorServico, ordem.itens); save(id, data); return enriquecerOrdem(ordem, data);
  },
  atualizarStatusOrdem(ordemId, status) {
    const id = prestadorIdAtual(); const data = load(id); const ordem = data.ordens.find((o) => o.id === ordemId);
    if (!ordem) throw new Error('Atendimento não encontrado.');
    if (!['NOVO', 'AGENDADO', 'EM_ANDAMENTO', 'AGUARDANDO_PECA'].includes(status)) throw new Error('Use o fluxo específico para concluir ou cancelar a OS.');
    if (['CONCLUIDA', 'CANCELADA'].includes(ordem.status)) throw new Error('Esta OS já foi encerrada.');
    ordem.status = status; save(id, data); return enriquecerOrdem(ordem, data);
  },
  excluirOrdem(ordemId) {
    const id = prestadorIdAtual(); const data = load(id); const ordem = data.ordens.find((o) => o.id === ordemId);
    if (!ordem) throw new Error('Atendimento não encontrado.');
    const possuiFinanceiro = data.recebimentos.some((r) => r.ordemServicoId === ordemId) || data.despesas.some((d) => d.ordemServicoId === ordemId) || Number(ordem.valorRecebidoLegado || 0) > 0;
    if (ordem.dataConclusao || possuiFinanceiro || data.garantias.some((g) => g.ordemServicoId === ordemId)) throw new Error('Esta OS possui histórico operacional ou financeiro. Cancele-a para preservar os registros.');
    data.ordens = data.ordens.filter((o) => o.id !== ordemId); data.garantias = data.garantias.filter((g) => g.ordemServicoId !== ordemId); save(id, data);
  },
  cancelarOrdem(ordemId, motivo = '') {
    const id = prestadorIdAtual(); const data = load(id); const ordem = data.ordens.find((o) => o.id === ordemId);
    if (!ordem) throw new Error('Atendimento não encontrado.');
    if (ordem.status === 'CANCELADA') return enriquecerOrdem(ordem, data);
    ordem.statusAntesCancelamento = ordem.status; ordem.status = 'CANCELADA'; ordem.dataCancelamento = agora(); ordem.motivoCancelamento = texto(motivo);
    data.garantias = data.garantias.map((g) => g.ordemServicoId === ordemId ? { ...g, status: 'CANCELADA' } : g); save(id, data); return enriquecerOrdem(ordem, data);
  },
  concluirOrdem(ordemId, { prazoDiasGarantia = null, valorServico, itens, servicoGratuito = false, confirmarTotal = false, pagamentoInicial = null } = {}) {
    const id = prestadorIdAtual(); const data = load(id); const ordem = data.ordens.find((o) => o.id === ordemId);
    if (!ordem) throw new Error('Ordem de serviço não encontrada.');
    if (ordem.dataConclusao) { const existente = enriquecerOrdem(ordem, data); return { ordem: existente, garantia: existente.garantia, cliente: existente.cliente, jaConcluida: true }; }
    if (ordem.status === 'CANCELADA') throw new Error('Uma OS cancelada não pode ser concluída.');
    const novosItens = (itens === undefined ? ordem.itens : itens).map((item) => normalizarItem(item, data.pecas));
    const novaMaoDeObra = dinheiro(valorServico ?? ordem.valorServico, 'o valor da mão de obra');
    const total = calcularTotalOrdem(novaMaoDeObra, novosItens);
    if (!confirmarTotal) throw new Error('Confirme o valor total da OS antes de concluir.');
    if (total === 0 && !servicoGratuito) throw new Error('Informe um valor ou marque explicitamente que o serviço é gratuito.');
    if (total > 0 && servicoGratuito) throw new Error('Um serviço marcado como gratuito deve ter total igual a zero.');
    let pagamento = null;
    if (pagamentoInicial) {
      const valor = pagamentoInicial.receberTotal === true ? total : dinheiro(pagamentoInicial.valor, 'o valor recebido');
      if (valor <= 0) throw new Error('O valor recebido deve ser maior que zero.');
      if (valor > total) throw new Error('O recebimento não pode ser maior que o total da OS.');
      if (!texto(pagamentoInicial.formaPagamento)) throw new Error('Informe a forma de pagamento.');
      pagamento = { id: uid(), ordemServicoId: ordem.id, valor, dataHora: dataHoraValida(pagamentoInicial.dataHora), formaPagamento: texto(pagamentoInicial.formaPagamento), observacao: texto(pagamentoInicial.observacao), chaveIdempotencia: pagamentoInicial.chaveIdempotencia || `conclusao:${ordem.id}` };
    }
    const dataConclusao = agora();
    Object.assign(ordem, { status: 'CONCLUIDA', dataConclusao, valorServico: novaMaoDeObra, itens: novosItens, valor: total, servicoGratuito: Boolean(servicoGratuito) });
    if (pagamento && !data.recebimentos.some((r) => r.chaveIdempotencia === pagamento.chaveIdempotencia)) data.recebimentos.push(pagamento);
    let garantia = data.garantias.find((g) => g.ordemServicoId === ordem.id) || null;
    if (prazoDiasGarantia !== null && prazoDiasGarantia !== '' && Number(prazoDiasGarantia) > 0 && !garantia) {
      const prazo = Math.round(numeroNaoNegativo(prazoDiasGarantia, 'o prazo de garantia', { zero: false }));
      garantia = { id: uid(), ordemServicoId: ordem.id, prazoDias: prazo, dataInicio: dataConclusao, dataVencimento: new Date(new Date(dataConclusao).getTime() + prazo * 86400000).toISOString(), status: 'VIGENTE' }; data.garantias.push(garantia);
    }
    save(id, data); const completa = enriquecerOrdem(ordem, data); return { ordem: completa, garantia, cliente: completa.cliente, jaConcluida: false };
  },

  registrarRecebimento(ordemId, { valor, dataHora, formaPagamento, observacao = '', chaveIdempotencia = null }) {
    const id = prestadorIdAtual(); const data = load(id); const ordem = data.ordens.find((o) => o.id === ordemId);
    if (!ordem || !ordem.dataConclusao) throw new Error('Só é possível registrar recebimentos para uma OS concluída.');
    if (chaveIdempotencia) { const existente = data.recebimentos.find((r) => r.chaveIdempotencia === chaveIdempotencia); if (existente) return existente; }
    const valorValidado = dinheiro(valor, 'o valor recebido');
    if (valorValidado <= 0) throw new Error('O recebimento deve ser maior que zero.');
    const saldo = enriquecerOrdem(ordem, data).saldoPendente;
    if (valorValidado > saldo) throw new Error(`O recebimento não pode ultrapassar o saldo de R$ ${saldo.toFixed(2).replace('.', ',')}.`);
    if (!texto(formaPagamento)) throw new Error('Informe a forma de pagamento.');
    const recebimento = { id: uid(), ordemServicoId: ordemId, valor: valorValidado, dataHora: dataHoraValida(dataHora), formaPagamento: texto(formaPagamento), observacao: texto(observacao), chaveIdempotencia };
    data.recebimentos.push(recebimento); save(id, data); return recebimento;
  },
  regularizarRecebimentoLegado(ordemId, { dataHora, formaPagamento, observacao = '' } = {}) {
    const id = prestadorIdAtual(); const data = load(id); const ordem = data.ordens.find((o) => o.id === ordemId);
    if (!ordem) throw new Error('Ordem de serviço não encontrada.');
    const chaveIdempotencia = `legado:${ordemId}`;
    const existente = data.recebimentos.find((r) => r.chaveIdempotencia === chaveIdempotencia);
    if (existente) return existente;
    const valor = dinheiro(ordem.valorRecebidoLegado, 'o valor recebido legado');
    if (valor <= 0) throw new Error('Esta OS não possui recebimento legado pendente de revisão.');
    const dataValidada = dataHoraObrigatoria(dataHora, 'a data e hora reais do recebimento');
    if (!texto(formaPagamento)) throw new Error('Informe a forma de pagamento.');
    const recebimento = {
      id: uid(), ordemServicoId: ordemId, valor, dataHora: dataValidada,
      formaPagamento: texto(formaPagamento), observacao: texto(observacao), chaveIdempotencia,
    };
    data.recebimentos.push(recebimento);
    ordem.valorRecebidoLegado = 0;
    ordem.pagamentoLegadoPendenteRevisao = false;
    save(id, data);
    return recebimento;
  },
  listRecebimentos({ inicio = '', fim = '' } = {}) {
    validarPeriodo(inicio, fim); const data = load(prestadorIdAtual());
    return data.recebimentos.filter((r) => estaNoPeriodo(r.dataHora, inicio, fim)).map((r) => { const ordem = data.ordens.find((o) => o.id === r.ordemServicoId); return { ...r, ordem, cliente: data.clientes.find((c) => c.id === ordem?.clienteId) }; }).sort((a, b) => new Date(b.dataHora) - new Date(a.dataHora));
  },

  criarDespesa({ descricao, categoria, valor, dataHora, formaPagamento, ordemServicoId = null, observacao = '' }) {
    const id = prestadorIdAtual(); const data = load(id);
    if (!texto(descricao)) throw new Error('Informe a descrição da despesa.');
    if (!CATEGORIAS_DESPESA.includes(categoria)) throw new Error('Selecione uma categoria válida.');
    const valorValidado = dinheiro(valor, 'o valor da despesa'); if (valorValidado <= 0) throw new Error('A despesa deve ser maior que zero.');
    if (!texto(formaPagamento)) throw new Error('Informe a forma de pagamento.');
    if (ordemServicoId && !data.ordens.some((o) => o.id === ordemServicoId)) throw new Error('A OS vinculada não foi encontrada.');
    const despesa = { id: uid(), descricao: texto(descricao), categoria, valor: valorValidado, dataHora: dataHoraValida(dataHora), formaPagamento: texto(formaPagamento), ordemServicoId: ordemServicoId || null, observacao: texto(observacao) };
    data.despesas.push(despesa); save(id, data); return despesa;
  },
  atualizarDespesa(despesaId, dados) {
    const id = prestadorIdAtual(); const data = load(id); const despesa = data.despesas.find((d) => d.id === despesaId);
    if (!despesa) throw new Error('Despesa não encontrada.');
    const nova = { ...despesa, ...dados };
    if (!texto(nova.descricao)) throw new Error('Informe a descrição da despesa.');
    if (!CATEGORIAS_DESPESA.includes(nova.categoria)) throw new Error('Selecione uma categoria válida.');
    nova.valor = dinheiro(nova.valor, 'o valor da despesa'); if (nova.valor <= 0) throw new Error('A despesa deve ser maior que zero.');
    nova.dataHora = dataHoraValida(nova.dataHora); nova.formaPagamento = texto(nova.formaPagamento);
    if (!nova.formaPagamento) throw new Error('Informe a forma de pagamento.');
    nova.descricao = texto(nova.descricao); nova.observacao = texto(nova.observacao);
    if (nova.ordemServicoId && !data.ordens.some((o) => o.id === nova.ordemServicoId)) throw new Error('A OS vinculada não foi encontrada.');
    Object.assign(despesa, nova); save(id, data); return despesa;
  },
  excluirDespesa(despesaId) {
    const id = prestadorIdAtual(); const data = load(id); if (!data.despesas.some((d) => d.id === despesaId)) throw new Error('Despesa não encontrada.');
    data.despesas = data.despesas.filter((d) => d.id !== despesaId); save(id, data);
  },
  listDespesas({ inicio = '', fim = '' } = {}) {
    validarPeriodo(inicio, fim); const data = load(prestadorIdAtual());
    return data.despesas.filter((d) => estaNoPeriodo(d.dataHora, inicio, fim)).map((d) => ({ ...d, ordem: data.ordens.find((o) => o.id === d.ordemServicoId) || null })).sort((a, b) => new Date(b.dataHora) - new Date(a.dataHora));
  },
  resumoFinanceiro({ inicio = '', fim = '' } = {}) {
    validarPeriodo(inicio, fim); const data = load(prestadorIdAtual()); const ordens = data.ordens.map((o) => enriquecerOrdem(o, data));
    const concluidas = ordens.filter((o) => o.dataConclusao && estaNoPeriodo(o.dataConclusao, inicio, fim));
    const recebimentos = data.recebimentos.filter((r) => estaNoPeriodo(r.dataHora, inicio, fim)).map((r) => {
      const ordem = data.ordens.find((o) => o.id === r.ordemServicoId);
      return { ...r, ordem, cliente: data.clientes.find((c) => c.id === ordem?.clienteId) };
    });
    const despesas = data.despesas.filter((d) => estaNoPeriodo(d.dataHora, inicio, fim)).map((d) => ({ ...d, ordem: data.ordens.find((o) => o.id === d.ordemServicoId) || null }));
    const recebido = arredondarMoeda(recebimentos.reduce((s, r) => s + r.valor, 0)); const despesasPagas = arredondarMoeda(despesas.reduce((s, d) => s + d.valor, 0));
    const recebimentosLegadosPendentes = ordens.filter((o) => o.pagamentoLegadoPendenteRevisao);
    return {
      osAbertas: ordens.filter((o) => !o.dataConclusao && o.status !== 'CANCELADA').length, concluidasNoPeriodo: concluidas.length,
      valorServicosConcluidos: arredondarMoeda(concluidas.reduce((s, o) => s + o.valor, 0)), recebidoNoPeriodo: recebido, despesasNoPeriodo: despesasPagas,
      saldoMovimentacao: arredondarMoeda(recebido - despesasPagas), totalAReceber: arredondarMoeda(ordens.filter((o) => o.dataConclusao).reduce((s, o) => s + o.saldoPendente, 0)),
      margemBrutaPecas: arredondarMoeda(concluidas.reduce((s, o) => s + o.itens.reduce((m, item) => m + (item.valorUnitario - item.custoUnitario) * item.quantidade, 0), 0)),
      pendenciasLegadas: recebimentosLegadosPendentes.length, recebimentosLegadosPendentes, ordensConcluidas: concluidas, recebimentos, despesas,
    };
  },
  metricasDoMes() {
    const hoje = diaEmSaoPaulo(agora()); const r = db.resumoFinanceiro({ inicio: `${hoje.slice(0, 7)}-01`, fim: hoje });
    return { osAbertas: r.osAbertas, concluidasNoMes: r.concluidasNoPeriodo, faturamentoDoMes: r.valorServicosConcluidos, aReceber: r.totalAReceber, lucroPecasDoMes: r.margemBrutaPecas };
  },

  garantiasVencendo(dias = 7) {
    const data = load(prestadorIdAtual()); const limite = Date.now() + Number(dias) * 86400000;
    return data.garantias.filter((g) => g.status === 'VIGENTE' && new Date(g.dataVencimento).getTime() <= limite).map((g) => {
      const ordem = data.ordens.find((o) => o.id === g.ordemServicoId); return { ...g, diasRestantes: Math.ceil((new Date(g.dataVencimento).getTime() - Date.now()) / 86400000), ordem, cliente: data.clientes.find((c) => c.id === ordem?.clienteId) };
    }).sort((a, b) => a.diasRestantes - b.diasRestantes);
  },
  acionarGarantia(garantiaId) {
    const id = prestadorIdAtual(); const data = load(id); const garantia = data.garantias.find((g) => g.id === garantiaId);
    if (!garantia) throw new Error('Garantia não encontrada.'); garantia.status = 'ACIONADA'; save(id, data); return garantia;
  },

  exportarBackup() {
    const backup = montarBackup(prestadorIdAtual());
    validarBackup(backup);
    return JSON.stringify(backup, null, 2);
  },
  inspecionarBackup(entrada) {
    const { backup, dados } = validarBackup(entrada); return { exportadoEm: backup.exportadoEm || null, clientes: dados.clientes.length, ordens: dados.ordens.length, pecas: dados.pecas.length, recebimentos: dados.recebimentos.length, despesas: dados.despesas.length };
  },
  restaurarBackup(entrada) {
    const id = prestadorIdAtual(); const { backup, dados } = validarBackup(entrada);
    localStorage.setItem(backupKey(id), JSON.stringify(montarBackup(id))); localStorage.setItem(dbKey(id), JSON.stringify(dados));
    if (backup.prestador && typeof backup.prestador === 'object') localStorage.setItem(prestadorKey(id), JSON.stringify(normalizarPrestador(backup.prestador)));
    emitirAlteracao(); return db.inspecionarBackup({ ...backup, dados });
  },
  restaurarBackupAnterior() {
    const id = prestadorIdAtual(); const raw = localStorage.getItem(backupKey(id));
    if (!raw) throw new Error('Não há backup anterior disponível neste navegador.'); return db.restaurarBackup(raw);
  },
  diagnosticoPersistencia() {
    return { modo: 'LOCAL', compartilhadoEntreDispositivos: false, autenticacaoReal: false, possuiBackupAnterior: Boolean(localStorage.getItem(backupKey(prestadorIdAtual()))) };
  },
};
