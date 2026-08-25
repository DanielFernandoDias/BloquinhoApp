// Camada de dados local (localStorage), no mesmo formato do schema Prisma
// do backend (Prestador, Cliente, OrdemServico, Garantia). A ideia é que,
// quando o backend em /mei-app estiver no ar, só seja preciso trocar essas
// funções por chamadas fetch() para a API — as telas não mudam.
//
// Os dados ficam escopados por prestador logado (auth.getSessao().prestadorId),
// simulando o isolamento multi-tenant que o backend vai garantir de verdade.

import { auth } from './auth.js';
import { assinatura } from './subscription.js';

const DEMO_PRESTADOR_ID = 'demo-prestador';

function dbKey(prestadorId) {
  return `mei-app-db:${prestadorId}`;
}

function prestadorKey(prestadorId) {
  return `mei-app-prestador:${prestadorId}`;
}

function prestadorIdAtual() {
  const sessao = auth.getSessao();
  if (!sessao) throw new Error('Nenhuma sessão ativa — faça login antes de acessar os dados.');
  return sessao.prestadorId;
}

const TERMO_GARANTIA_PADRAO = `1 – Asseguramos ao cliente acima identificado uma garantia sobre o objeto acima descrito, contada a partir da data de entrega do produto/serviço.
2 – Essa garantia cobre somente defeitos relacionados ao serviço executado, em condições normais de uso.
3 – Essa garantia ficará automaticamente cancelada se houver reparo por pessoas não autorizadas, mau uso, quedas, variações de tensão elétrica ou sobrecarga.`;

const PRESTADOR_PADRAO = {
  nome: '',
  documento: '', // CPF ou CNPJ
  endereco: '',
  telefone: '',
  chavePix: '',
  mensagemFeedback:
    'Olá {cliente}! Segue o comprovante do serviço realizado. Ficamos muito felizes em atender você 🙌 ' +
    'Se puder, deixe um feedback rápido sobre o atendimento — isso ajuda muito o nosso trabalho!',
  termoGarantia: TERMO_GARANTIA_PADRAO,
};

function uid() {
  // crypto.randomUUID() só existe em contexto seguro (https ou localhost) —
  // acessando pelo IP da rede local (celular, por exemplo) ele não existe.
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function diasEntre(dataA, dataB) {
  return Math.round((new Date(dataB) - new Date(dataA)) / (1000 * 60 * 60 * 24));
}

function seed() {
  const hoje = new Date();
  const clientes = [
    { id: uid(), nome: 'João Pereira', telefone: '(61) 99911-2233', endereco: 'Águas Claras' },
    { id: uid(), nome: 'Marcos Lima', telefone: '(61) 98822-1144', endereco: 'Taguatinga' },
    { id: uid(), nome: 'Ana Souza', telefone: '(61) 99733-5566', endereco: 'Guará' },
  ];

  const addDias = (n) => new Date(hoje.getTime() + n * 86400000).toISOString();
  const subDias = (n) => new Date(hoje.getTime() - n * 86400000).toISOString();

  const ordens = [
    {
      id: uid(),
      clienteId: clientes[0].id,
      descricao: 'Troca de compressor',
      equipamento: 'Geladeira',
      marca: 'Electrolux',
      modelo: 'DC49X',
      defeito: 'Não gelava',
      valor: 480,
      status: 'CONCLUIDA',
      dataAbertura: subDias(20),
      dataConclusao: subDias(18),
    },
    {
      id: uid(),
      clienteId: clientes[1].id,
      descricao: 'Manutenção geladeira',
      equipamento: '',
      marca: '',
      modelo: '',
      defeito: '',
      valor: 220,
      status: 'CONCLUIDA',
      dataAbertura: subDias(85),
      dataConclusao: subDias(85),
    },
    {
      id: uid(),
      clienteId: clientes[2].id,
      descricao: 'Instalação split',
      equipamento: '',
      marca: '',
      modelo: '',
      defeito: '',
      valor: 650,
      status: 'CONCLUIDA',
      dataAbertura: subDias(83),
      dataConclusao: subDias(83),
    },
    {
      id: uid(),
      clienteId: clientes[1].id,
      descricao: 'Revisão preventiva',
      equipamento: '',
      marca: '',
      modelo: '',
      defeito: '',
      valor: 180,
      status: 'ABERTA',
      dataAbertura: subDias(1),
      dataConclusao: null,
    },
  ];

  const garantias = [
    { id: uid(), ordemServicoId: ordens[0].id, prazoDias: 20, dataInicio: ordens[0].dataConclusao, dataVencimento: addDias(2), status: 'VIGENTE' },
    { id: uid(), ordemServicoId: ordens[1].id, prazoDias: 90, dataInicio: ordens[1].dataConclusao, dataVencimento: addDias(5), status: 'VIGENTE' },
    { id: uid(), ordemServicoId: ordens[2].id, prazoDias: 90, dataInicio: ordens[2].dataConclusao, dataVencimento: addDias(7), status: 'VIGENTE' },
  ];

  const pecas = [
    { id: uid(), nome: 'Capacitor 35µF', codigo: '', custo: 22, precoVenda: 45 },
    { id: uid(), nome: 'Relé de partida', codigo: '', custo: 32, precoVenda: 65 },
    { id: uid(), nome: 'Carga de gás R-410A', codigo: '', custo: 90, precoVenda: 180 },
  ];

  return { clientes, ordens, garantias, pecas };
}

function vazio() {
  return { clientes: [], ordens: [], garantias: [], pecas: [] };
}

function totalItens(itens = []) {
  return itens.reduce((soma, item) => soma + Number(item.subtotal ?? Number(item.quantidade || 0) * Number(item.valorUnitario || 0)), 0);
}

function normalizar(data) {
  const ordens = (data.ordens || []).map((ordem) => {
    const itens = Array.isArray(ordem.itens) ? ordem.itens : [];
    const valorServico = Number(ordem.valorServico ?? ordem.valor ?? 0);
    const valor = Number(ordem.valor ?? (valorServico + totalItens(itens)));
    const statusPagamento = ordem.statusPagamento ?? (ordem.status === 'CONCLUIDA' ? 'PAGO' : 'PENDENTE');
    return { ...ordem, itens, valorServico, valor, statusPagamento, valorRecebido: Number(ordem.valorRecebido ?? (statusPagamento === 'PAGO' ? valor : 0)) };
  });
  return { clientes: data.clientes || [], ordens, garantias: data.garantias || [], pecas: data.pecas || [] };
}

function load(prestadorId) {
  const raw = localStorage.getItem(dbKey(prestadorId));
  if (raw) return normalizar(JSON.parse(raw));
  // Só a conta demo já vem com dados de exemplo — uma conta nova de verdade
  // começa vazia, como em qualquer SaaS real.
  const initial = prestadorId === DEMO_PRESTADOR_ID ? seed() : vazio();
  localStorage.setItem(dbKey(prestadorId), JSON.stringify(initial));
  return initial;
}

function save(prestadorId, data) {
  localStorage.setItem(dbKey(prestadorId), JSON.stringify(data));
}

function validarLimite(tipo, data) {
  const situacao = assinatura.situacao();
  if (situacao.expirado) {
    throw new Error('Seu teste grátis terminou. Escolha o plano Profissional para continuar cadastrando.');
  }
  const limite = tipo === 'cliente' ? situacao.planoInfo.limiteClientes : situacao.planoInfo.limiteOS;
  const total = tipo === 'cliente' ? data.clientes.length : data.ordens.length;
  if (total >= limite) {
    throw new Error(`O limite de ${limite} ${tipo === 'cliente' ? 'clientes' : 'ordens de serviço'} do teste grátis foi atingido.`);
  }
}

export const db = {
  // --- Prestador (dados do MEI, usados no cabeçalho do documento de garantia) ---
  getPrestador() {
    const prestadorId = prestadorIdAtual();
    const raw = localStorage.getItem(prestadorKey(prestadorId));
    return raw ? { ...PRESTADOR_PADRAO, ...JSON.parse(raw) } : { ...PRESTADOR_PADRAO };
  },

  salvarPrestador(dados) {
    const prestadorId = prestadorIdAtual();
    const atual = db.getPrestador();
    const novo = { ...atual, ...dados };
    localStorage.setItem(prestadorKey(prestadorId), JSON.stringify(novo));
    return novo;
  },

  // --- Clientes ---
  listClientes() {
    const prestadorId = prestadorIdAtual();
    const { clientes, ordens } = load(prestadorId);
    return clientes.map((c) => ({
      ...c,
      totalOS: ordens.filter((o) => o.clienteId === c.id).length,
    }));
  },


  criarCliente({ nome, telefone, endereco }) {
    const prestadorId = prestadorIdAtual();
    const data = load(prestadorId);
    validarLimite('cliente', data);
    const novo = { id: uid(), nome, telefone, endereco };
    data.clientes.push(novo);
    save(prestadorId, data);
    return novo;
  },

  historicoCliente(clienteId) {
    const prestadorId = prestadorIdAtual();
    const { clientes, ordens, garantias } = load(prestadorId);
    const cliente = clientes.find((c) => c.id === clienteId);
    const os = ordens
      .filter((o) => o.clienteId === clienteId)
      .map((o) => ({ ...o, garantia: garantias.find((g) => g.ordemServicoId === o.id) || null }))
      .sort((a, b) => new Date(b.dataAbertura) - new Date(a.dataAbertura));
    return { cliente, ordens: os };
  },

  // --- Catálogo de peças ---
  listPecas() {
    const prestadorId = prestadorIdAtual();
    return load(prestadorId).pecas.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  },

  criarPeca({ nome, codigo = '', custo = 0, precoVenda = 0 }) {
    const prestadorId = prestadorIdAtual();
    const data = load(prestadorId);
    if (!nome?.trim()) throw new Error('Informe o nome da peça.');
    const peca = { id: uid(), nome: nome.trim(), codigo: codigo.trim(), custo: Number(custo || 0), precoVenda: Number(precoVenda || 0) };
    data.pecas.push(peca);
    save(prestadorId, data);
    return peca;
  },

  atualizarPeca(pecaId, dados) {
    const prestadorId = prestadorIdAtual();
    const data = load(prestadorId);
    const peca = data.pecas.find((item) => item.id === pecaId);
    if (!peca) throw new Error('Peça não encontrada.');
    Object.assign(peca, { ...dados, custo: Number(dados.custo ?? peca.custo), precoVenda: Number(dados.precoVenda ?? peca.precoVenda) });
    save(prestadorId, data);
    return peca;
  },

  excluirPeca(pecaId) {
    const prestadorId = prestadorIdAtual();
    const data = load(prestadorId);
    const emUso = data.ordens.some((ordem) => ordem.itens?.some((item) => item.pecaId === pecaId));
    if (emUso) throw new Error('Esta peça já foi usada em uma OS e não pode ser excluída.');
    data.pecas = data.pecas.filter((item) => item.id !== pecaId);
    save(prestadorId, data);
  },

  // --- Ordens de serviço ---
  listOrdens({ status } = {}) {
    const prestadorId = prestadorIdAtual();
    const { ordens, clientes, garantias } = load(prestadorId);
    return ordens
      .filter((o) => !status || o.status === status)
      .map((o) => ({
        ...o,
        cliente: clientes.find((c) => c.id === o.clienteId),
        garantia: garantias.find((g) => g.ordemServicoId === o.id) || null,
      }))
      .sort((a, b) => new Date(b.dataAbertura) - new Date(a.dataAbertura));
  },

  criarOrdem({ clienteId, descricao, valorServico = 0, itens = [], equipamento = '', marca = '', modelo = '', defeito = '', dataAgendada = null, endereco = '', status = 'NOVO' }) {
    const prestadorId = prestadorIdAtual();
    const data = load(prestadorId);
    validarLimite('ordem', data);
    const nova = {
      id: uid(),
      clienteId,
      descricao,
      equipamento,
      marca,
      modelo,
      defeito,
      valorServico: Number(valorServico || 0),
      itens: itens.map((item) => ({ ...item, quantidade: Number(item.quantidade), custoUnitario: Number(item.custoUnitario), valorUnitario: Number(item.valorUnitario), subtotal: Number(item.quantidade) * Number(item.valorUnitario) })),
      valor: Number(valorServico || 0) + totalItens(itens),
      status,
      dataAbertura: new Date().toISOString(),
      dataConclusao: null,
      dataAgendada,
      endereco,
      observacao: '',
      statusPagamento: 'PENDENTE',
      formaPagamento: '',
      valorRecebido: 0,
    };
    data.ordens.push(nova);
    save(prestadorId, data);
    return nova;
  },

  atualizarStatusOrdem(ordemId, status) {
    const prestadorId = prestadorIdAtual();
    const data = load(prestadorId);
    const ordem = data.ordens.find((o) => o.id === ordemId);
    if (!ordem) throw new Error('Atendimento não encontrado.');
    ordem.status = status;
    save(prestadorId, data);
    return ordem;
  },

  excluirOrdem(ordemId) {
    const prestadorId = prestadorIdAtual();
    const data = load(prestadorId);
    const ordem = data.ordens.find((item) => item.id === ordemId);
    if (!ordem) throw new Error('Atendimento não encontrado.');
    const possuiRegistro = ordem.status === 'CONCLUIDA' || data.garantias.some((garantia) => garantia.ordemServicoId === ordemId) || Number(ordem.valorRecebido || 0) > 0;
    if (possuiRegistro) throw new Error('Esta OS possui histórico. Cancele-a em vez de excluir.');
    data.ordens = data.ordens.filter((item) => item.id !== ordemId);
    save(prestadorId, data);
  },

  cancelarOrdem(ordemId) {
    const prestadorId = prestadorIdAtual();
    const data = load(prestadorId);
    const ordem = data.ordens.find((item) => item.id === ordemId);
    if (!ordem) throw new Error('Atendimento não encontrado.');
    ordem.status = 'CANCELADA';
    data.garantias = data.garantias.map((garantia) => garantia.ordemServicoId === ordemId ? { ...garantia, status: 'CANCELADA' } : garantia);
    save(prestadorId, data);
  },

  concluirOrdem(ordemId, { prazoDiasGarantia, valorServico, statusPagamento = 'PENDENTE', formaPagamento = '', valorRecebido = 0 }) {
    const prestadorId = prestadorIdAtual();
    const data = load(prestadorId);
    const ordem = data.ordens.find((o) => o.id === ordemId);
    ordem.status = 'CONCLUIDA';
    ordem.dataConclusao = new Date().toISOString();
    ordem.valorServico = Number(valorServico ?? ordem.valorServico ?? ordem.valor ?? 0);
    ordem.valor = ordem.valorServico + totalItens(ordem.itens);
    ordem.statusPagamento = statusPagamento;
    ordem.formaPagamento = formaPagamento;
    ordem.valorRecebido = Number(valorRecebido || 0);

    let garantia = null;
    if (prazoDiasGarantia) {
      const dataVencimento = new Date(
        new Date(ordem.dataConclusao).getTime() + Number(prazoDiasGarantia) * 86400000,
      ).toISOString();
      garantia = {
        id: uid(),
        ordemServicoId: ordem.id,
        prazoDias: Number(prazoDiasGarantia),
        dataInicio: ordem.dataConclusao,
        dataVencimento,
        status: 'VIGENTE',
      };
      data.garantias.push(garantia);
    }

    save(prestadorId, data);
    const cliente = data.clientes.find((c) => c.id === ordem.clienteId);
    return { ordem, garantia, cliente };
  },

  // --- Garantias ---
  garantiasVencendo(dias = 7) {
    const prestadorId = prestadorIdAtual();
    const { garantias, ordens, clientes } = load(prestadorId);
    const limite = new Date(Date.now() + dias * 86400000);
    return garantias
      .filter((g) => g.status === 'VIGENTE' && new Date(g.dataVencimento) <= limite)
      .map((g) => {
        const ordem = ordens.find((o) => o.id === g.ordemServicoId);
        const cliente = clientes.find((c) => c.id === ordem.clienteId);
        return { ...g, diasRestantes: diasEntre(new Date(), g.dataVencimento), ordem, cliente };
      })
      .sort((a, b) => a.diasRestantes - b.diasRestantes);
  },

  acionarGarantia(garantiaId) {
    const prestadorId = prestadorIdAtual();
    const data = load(prestadorId);
    const g = data.garantias.find((g) => g.id === garantiaId);
    g.status = 'ACIONADA';
    save(prestadorId, data);
    return g;
  },

  // --- Métricas do dashboard ---
  metricasDoMes() {
    const prestadorId = prestadorIdAtual();
    const { ordens } = load(prestadorId);
    const inicioMes = new Date();
    inicioMes.setDate(1);
    inicioMes.setHours(0, 0, 0, 0);

    const concluidasDoMes = ordens.filter((o) => o.status === 'CONCLUIDA' && new Date(o.dataConclusao || o.dataAbertura) >= inicioMes);
    const aReceber = ordens
      .filter((o) => o.status === 'CONCLUIDA' && o.statusPagamento !== 'PAGO')
      .reduce((soma, o) => soma + Math.max(0, Number(o.valor || 0) - Number(o.valorRecebido || 0)), 0);

    return {
      osAbertas: ordens.filter((o) => !['CONCLUIDA', 'CANCELADA'].includes(o.status)).length,
      concluidasNoMes: concluidasDoMes.length,
      faturamentoDoMes: concluidasDoMes.reduce((soma, o) => soma + o.valor, 0),
      aReceber,
      lucroPecasDoMes: concluidasDoMes.reduce((soma, ordem) => soma + (ordem.itens || []).reduce((lucro, item) => lucro + (Number(item.valorUnitario || 0) - Number(item.custoUnitario || 0)) * Number(item.quantidade || 0), 0), 0),
    };
  },
};
