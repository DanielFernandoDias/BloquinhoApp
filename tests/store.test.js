import test from 'node:test';
import assert from 'node:assert/strict';

class LocalStorageMock {
  constructor() { this.store = new Map(); }
  getItem(key) { return this.store.has(key) ? this.store.get(key) : null; }
  setItem(key, value) { this.store.set(String(key), String(value)); }
  removeItem(key) { this.store.delete(String(key)); }
  clear() { this.store.clear(); }
}

globalThis.localStorage = new LocalStorageMock();

const { auth } = await import('../src/lib/auth.js');
const { db, estaNoPeriodo } = await import('../src/lib/store.js');
const { criarLinkWhatsApp } = await import('../src/lib/whatsapp.js');

let conta = 0;
function prepararConta() {
  localStorage.clear();
  conta += 1;
  auth.cadastrar({ nome: 'Técnico Teste', email: `teste${conta}@example.com`, senha: 'somente-teste' });
}

function diaSaoPaulo(iso = new Date().toISOString()) {
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(iso));
  const get = (tipo) => partes.find((p) => p.type === tipo).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function criarBase({ preco = 50, custo = 20, quantidade = 2, maoDeObra = 300 } = {}) {
  const cliente = db.criarCliente({ nome: 'Cliente Teste', telefone: '(61) 99999-0000', endereco: 'Brasília' });
  const peca = db.criarPeca({ nome: 'Peça Teste', codigo: 'PT-01', unidade: 'UNIDADE', custo, precoVenda: preco });
  const ordem = db.criarOrdem({
    clienteId: cliente.id, descricao: 'Manutenção de refrigeração', valorServico: maoDeObra,
    itens: [{ pecaId: peca.id, nome: peca.nome, unidade: peca.unidade, quantidade, custoUnitario: custo, valorUnitario: preco }],
  });
  return { cliente, peca, ordem };
}

test('mensagem padrão de feedback usa o link solicitado e preserva personalizações', () => {
  prepararConta();
  const mensagem = db.getPrestador().mensagemFeedback;
  assert.match(mensagem, /share\.google\/OXjxf6f5XxAIKTkJT/);
  assert.match(mensagem, /🙏🏼/);
  const link = criarLinkWhatsApp({ mensagem, telefone: '(61) 99999-0000' });
  assert.equal(new URL(link).searchParams.get('text'), mensagem);
  assert.match(link, /%F0%9F%99%8F%F0%9F%8F%BC/);
  db.salvarPrestador({ mensagemFeedback: 'Mensagem personalizada' });
  assert.equal(db.getPrestador().mensagemFeedback, 'Mensagem personalizada');
});

test('catálogo permanece independente e a OS preserva o preço praticado', () => {
  prepararConta();
  const { peca, ordem } = criarBase();
  assert.equal(ordem.valor, 400);

  db.atualizarPeca(peca.id, { precoVenda: 90 });
  assert.equal(db.getOrdem(ordem.id).itens[0].valorUnitario, 50);
  assert.equal(db.getOrdem(ordem.id).valor, 400);

  db.excluirOrdem(ordem.id);
  assert.equal(db.listOrdens().length, 0);
  assert.equal(db.listPecas()[0].id, peca.id);
});

test('OS aceita edição operacional até concluir e bloqueia valores depois', () => {
  prepararConta();
  const { ordem } = criarBase();
  db.atualizarOrdem(ordem.id, {
    valorServico: 250,
    diagnostico: 'Capacitor fora da faixa',
    servicoExecutado: 'Substituição e teste',
    itens: [{ ...ordem.itens[0], quantidade: 1.5, valorUnitario: 60 }],
    dataAgendada: '2026-09-01T12:00:00.000Z',
  });
  const editada = db.getOrdem(ordem.id);
  assert.equal(editada.valor, 340);
  assert.equal(editada.status, 'AGENDADO');
  assert.equal(editada.diagnostico, 'Capacitor fora da faixa');

  db.concluirOrdem(ordem.id, { confirmarTotal: true });
  assert.throws(() => db.atualizarOrdem(ordem.id, { valorServico: 10 }), /não podem ser editados/);
  assert.throws(() => db.registrarRecebimento(ordem.id, { valor: 341, formaPagamento: 'PIX' }), /não pode ultrapassar/);
});

test('cenário financeiro separa produção, recebimentos e despesas', () => {
  prepararConta();
  const { ordem } = criarBase();
  const agora = new Date().toISOString();
  const dia = diaSaoPaulo(agora);

  const conclusao = db.concluirOrdem(ordem.id, {
    valorServico: 300, confirmarTotal: true, prazoDiasGarantia: 90,
    pagamentoInicial: { valor: 150, formaPagamento: 'PIX', dataHora: agora, chaveIdempotencia: 'pagamento-inicial' },
  });
  assert.equal(conclusao.ordem.valor, 400);
  assert.equal(conclusao.ordem.valorRecebido, 150);
  assert.equal(conclusao.ordem.saldoPendente, 250);
  assert.equal(conclusao.ordem.statusPagamento, 'PARCIAL');

  db.registrarRecebimento(ordem.id, { valor: 250, formaPagamento: 'PIX', dataHora: agora, chaveIdempotencia: 'quitacao' });
  db.registrarRecebimento(ordem.id, { valor: 250, formaPagamento: 'PIX', dataHora: agora, chaveIdempotencia: 'quitacao' });
  assert.equal(db.getOrdem(ordem.id).saldoPendente, 0);
  assert.equal(db.listRecebimentos().length, 2, 'clique repetido não duplica o recebimento');

  db.criarDespesa({ descricao: 'Materiais', categoria: 'Peças e materiais', valor: 40, dataHora: agora, formaPagamento: 'PIX', ordemServicoId: ordem.id });
  db.criarDespesa({ descricao: 'Retirada', categoria: 'Pró-labore', valor: 100, dataHora: agora, formaPagamento: 'PIX' });

  const resumo = db.resumoFinanceiro({ inicio: dia, fim: dia });
  assert.equal(resumo.valorServicosConcluidos, 400);
  assert.equal(resumo.recebidoNoPeriodo, 400);
  assert.equal(resumo.despesasNoPeriodo, 140);
  assert.equal(resumo.saldoMovimentacao, 260);
  assert.equal(resumo.totalAReceber, 0);
});

test('conclusão é idempotente e serviço zerado exige escolha explícita', () => {
  prepararConta();
  const cliente = db.criarCliente({ nome: 'Cliente Gratuito' });
  const ordem = db.criarOrdem({ clienteId: cliente.id, descricao: 'Avaliação', valorServico: 0 });
  assert.throws(() => db.concluirOrdem(ordem.id, { confirmarTotal: true }), /gratuito/);
  assert.throws(() => db.concluirOrdem(ordem.id, { servicoGratuito: true }), /Confirme/);

  const primeira = db.concluirOrdem(ordem.id, { confirmarTotal: true, servicoGratuito: true, prazoDiasGarantia: 30 });
  const segunda = db.concluirOrdem(ordem.id, { confirmarTotal: true, servicoGratuito: true, prazoDiasGarantia: 30 });
  assert.equal(segunda.jaConcluida, true);
  assert.equal(segunda.ordem.dataConclusao, primeira.ordem.dataConclusao);
  assert.equal(db.garantiasVencendo(40).length, 1);
});

test('cancelamento preserva recebimentos e impede exclusão destrutiva', () => {
  prepararConta();
  const { ordem } = criarBase();
  db.concluirOrdem(ordem.id, { valorServico: 300, confirmarTotal: true, pagamentoInicial: { valor: 150, formaPagamento: 'PIX', chaveIdempotencia: 'entrada' } });
  db.cancelarOrdem(ordem.id);
  const cancelada = db.getOrdem(ordem.id);
  assert.equal(cancelada.status, 'CANCELADA');
  assert.equal(cancelada.valorRecebido, 150);
  assert.equal(db.listRecebimentos().length, 1);
  assert.throws(() => db.excluirOrdem(ordem.id), /histórico/);
});

test('despesa vinculada impede exclusão definitiva da OS e mantém backup restaurável', () => {
  prepararConta();
  const { cliente, peca, ordem } = criarBase();
  db.criarDespesa({ descricao: 'Material já pago', categoria: 'Peças e materiais', valor: 30, formaPagamento: 'PIX', ordemServicoId: ordem.id });
  assert.throws(() => db.excluirOrdem(ordem.id), /despesa|histórico/i);
  assert.ok(db.getOrdem(ordem.id));
  assert.equal(db.listDespesas()[0].ordemServicoId, ordem.id);
  assert.equal(db.listClientes()[0].id, cliente.id);
  assert.equal(db.listPecas()[0].id, peca.id);
  assert.equal(db.listRecebimentos().length, 0, 'o bloqueio não cria estorno ou recebimento');
  const backup = db.exportarBackup();
  assert.doesNotThrow(() => db.restaurarBackup(backup));
});

test('backup atual incompleto ou com data financeira ausente é rejeitado sem substituir dados', () => {
  prepararConta();
  const { ordem } = criarBase();
  db.concluirOrdem(ordem.id, { confirmarTotal: true, pagamentoInicial: { valor: 50, formaPagamento: 'PIX' } });
  const original = JSON.parse(db.exportarBackup());
  const quantidadeAntes = db.listOrdens().length;

  const semDespesas = structuredClone(original);
  semDespesas.dados.ordens[0].descricao = 'Não deve substituir a OS atual';
  delete semDespesas.dados.despesas;
  assert.throws(() => db.restaurarBackup(semDespesas), /incompleto|despesas/i);
  assert.equal(db.listOrdens().length, quantidadeAntes);
  assert.notEqual(db.getOrdem(ordem.id).descricao, 'Não deve substituir a OS atual');

  const recebimentoSemData = structuredClone(original);
  delete recebimentoSemData.dados.recebimentos[0].dataHora;
  assert.throws(() => db.restaurarBackup(recebimentoSemData), /data/i);
  assert.equal(db.listOrdens().length, quantidadeAntes);

  const recebimentoNegativo = structuredClone(original);
  recebimentoNegativo.dados.recebimentos[0].valor = -1;
  assert.throws(() => db.restaurarBackup(recebimentoNegativo), /valor de recebimento/i);

  const identificadorAusente = structuredClone(original);
  identificadorAusente.dados.clientes[0].id = '';
  assert.throws(() => db.restaurarBackup(identificadorAusente), /identificador/i);

  const legadoValido = structuredClone(original);
  legadoValido.versao = 3;
  legadoValido.dados.versao = 3;
  delete legadoValido.dados.recebimentos;
  delete legadoValido.dados.despesas;
  assert.doesNotThrow(() => db.inspecionarBackup(legadoValido));
});

test('receber o total usa o total monetário validado e quita arredondamento por item', () => {
  prepararConta();
  const cliente = db.criarCliente({ nome: 'Cliente Arredondamento' });
  const pecaA = db.criarPeca({ nome: 'Tubo A', unidade: 'METRO', precoVenda: 15.55 });
  const pecaB = db.criarPeca({ nome: 'Tubo B', unidade: 'METRO', precoVenda: 15.55 });
  const ordem = db.criarOrdem({
    clienteId: cliente.id, descricao: 'Instalação', valorServico: 300,
    itens: [pecaA, pecaB].map((peca) => ({ pecaId: peca.id, nome: peca.nome, unidade: peca.unidade, quantidade: 1.5, custoUnitario: 0, valorUnitario: 15.55 })),
  });
  assert.equal(ordem.valor, 346.66);
  const conclusao = db.concluirOrdem(ordem.id, {
    confirmarTotal: true,
    pagamentoInicial: { receberTotal: true, formaPagamento: 'PIX', chaveIdempotencia: 'total-arredondado' },
  });
  assert.equal(conclusao.ordem.valor, 346.66);
  assert.equal(conclusao.ordem.valorRecebido, 346.66);
  assert.equal(conclusao.ordem.saldoPendente, 0);
});

test('OS concluída preserva total e subtotal históricos divergentes sem recriar saldo', () => {
  prepararConta();
  const cliente = db.criarCliente({ nome: 'Cliente Histórico' });
  const pecaA = db.criarPeca({ nome: 'Tubo Histórico A', unidade: 'METRO', precoVenda: 15.55 });
  const pecaB = db.criarPeca({ nome: 'Tubo Histórico B', unidade: 'METRO', precoVenda: 15.55 });
  const ordem = db.criarOrdem({
    clienteId: cliente.id, descricao: 'Instalação antiga', valorServico: 300,
    itens: [pecaA, pecaB].map((peca) => ({ pecaId: peca.id, nome: peca.nome, unidade: peca.unidade, quantidade: 1.5, custoUnitario: 0, valorUnitario: 15.55 })),
  });
  db.concluirOrdem(ordem.id, { confirmarTotal: true, pagamentoInicial: { receberTotal: true, formaPagamento: 'PIX' } });

  const historico = JSON.parse(db.exportarBackup());
  const ordemHistorica = historico.dados.ordens.find((item) => item.id === ordem.id);
  const recebimentoHistorico = historico.dados.recebimentos.find((item) => item.ordemServicoId === ordem.id);
  ordemHistorica.itens[0].subtotal = 23.32;
  ordemHistorica.valor = 346.65;
  recebimentoHistorico.valor = 346.65;

  db.restaurarBackup(historico);
  function conferirPreservacao() {
    const preservada = db.getOrdem(ordem.id);
    assert.equal(preservada.valor, 346.65);
    assert.equal(preservada.itens[0].subtotal, 23.32);
    assert.equal(preservada.recebimentos[0].valor, 346.65);
    assert.equal(preservada.valorRecebido, 346.65);
    assert.equal(preservada.saldoPendente, 0);
    assert.deepEqual(preservada.divergenciaFinanceiraHistorica, {
      totalRegistrado: 346.65,
      totalCalculadoAtual: 346.66,
      itensDivergentes: [preservada.itens[0].id],
    });
  }

  conferirPreservacao();
  db.criarCliente({ nome: 'Outro cadastro' });
  conferirPreservacao();

  const exportado = JSON.parse(db.exportarBackup());
  const ordemExportada = exportado.dados.ordens.find((item) => item.id === ordem.id);
  assert.equal(ordemExportada.valor, 346.65);
  assert.equal(ordemExportada.itens[0].subtotal, 23.32);
  assert.equal(exportado.dados.recebimentos.find((item) => item.ordemServicoId === ordem.id).valor, 346.65);
  db.restaurarBackup(exportado);
  conferirPreservacao();
});

test('backup atual exige cada campo financeiro da OS e dos itens sem confundir zero com ausência', () => {
  prepararConta();
  const { ordem } = criarBase();
  const completo = JSON.parse(db.exportarBackup());
  const descricaoOriginal = db.getOrdem(ordem.id).descricao;
  const ausencias = [
    ['valorServico', (backup) => delete backup.dados.ordens[0].valorServico],
    ['valor total', (backup) => delete backup.dados.ordens[0].valor],
    ['quantidade', (backup) => delete backup.dados.ordens[0].itens[0].quantidade],
    ['custo unitário', (backup) => delete backup.dados.ordens[0].itens[0].custoUnitario],
    ['preço unitário', (backup) => delete backup.dados.ordens[0].itens[0].valorUnitario],
    ['subtotal', (backup) => delete backup.dados.ordens[0].itens[0].subtotal],
  ];

  for (const [campo, remover] of ausencias) {
    const incompleto = structuredClone(completo);
    incompleto.dados.ordens[0].descricao = `Não restaurar sem ${campo}`;
    remover(incompleto);
    assert.throws(() => db.restaurarBackup(incompleto), new RegExp(campo, 'i'));
    assert.equal(db.getOrdem(ordem.id).descricao, descricaoOriginal);
  }

  prepararConta();
  const baseZero = criarBase({ custo: 0, preco: 0, quantidade: 1, maoDeObra: 0 });
  const backupZero = JSON.parse(db.exportarBackup());
  const ordemZero = backupZero.dados.ordens.find((item) => item.id === baseZero.ordem.id);
  assert.equal(ordemZero.valorServico, 0);
  assert.equal(ordemZero.valor, 0);
  assert.equal(ordemZero.itens[0].custoUnitario, 0);
  assert.equal(ordemZero.itens[0].valorUnitario, 0);
  assert.equal(ordemZero.itens[0].subtotal, 0);
  assert.doesNotThrow(() => db.restaurarBackup(backupZero));
  assert.equal(db.getOrdem(baseZero.ordem.id).valor, 0);
});

test('pagamento inicial inválido não conclui nem grava garantia ou recebimento', () => {
  for (const valor of [-1, '', 'não-numérico', undefined]) {
    prepararConta();
    const { ordem } = criarBase();
    assert.throws(() => db.concluirOrdem(ordem.id, {
      confirmarTotal: true,
      prazoDiasGarantia: 90,
      pagamentoInicial: { valor, formaPagamento: 'PIX' },
    }), /valor recebido|maior que zero|número/i);
    const preservada = db.getOrdem(ordem.id);
    assert.equal(preservada.dataConclusao, null);
    assert.equal(preservada.garantia, null);
    assert.equal(preservada.recebimentos.length, 0);
  }
});

test('recebimento novo não oculta legado sem data e regularização explícita não duplica valor', () => {
  prepararConta();
  const { ordem } = criarBase();
  db.concluirOrdem(ordem.id, { confirmarTotal: true });
  const backup = JSON.parse(db.exportarBackup());
  const ordemBackup = backup.dados.ordens.find((item) => item.id === ordem.id);
  ordemBackup.valorRecebidoLegado = 150;
  ordemBackup.pagamentoLegadoPendenteRevisao = true;
  db.restaurarBackup(backup);

  const dataHora = new Date().toISOString();
  db.registrarRecebimento(ordem.id, { valor: 250, dataHora, formaPagamento: 'PIX', chaveIdempotencia: 'restante' });
  let resumo = db.resumoFinanceiro();
  assert.equal(db.getOrdem(ordem.id).saldoPendente, 0);
  assert.equal(resumo.pendenciasLegadas, 1);
  assert.equal(resumo.recebimentosLegadosPendentes[0].valorRecebidoLegado, 150);

  db.regularizarRecebimentoLegado(ordem.id, { dataHora, formaPagamento: 'PIX', observacao: 'Conferido manualmente' });
  const regularizada = db.getOrdem(ordem.id);
  resumo = db.resumoFinanceiro();
  assert.equal(regularizada.valorRecebidoLegado, 0);
  assert.equal(regularizada.valorRecebido, 400);
  assert.equal(regularizada.saldoPendente, 0);
  assert.equal(resumo.pendenciasLegadas, 0);
  assert.equal(db.listRecebimentos().reduce((soma, item) => soma + item.valor, 0), 400);
});

test('filtro inclui todo o último dia em America/Sao_Paulo', () => {
  assert.equal(estaNoPeriodo('2026-09-02T02:59:59.000Z', '2026-09-01', '2026-09-01'), true);
  assert.equal(estaNoPeriodo('2026-09-02T03:00:00.000Z', '2026-09-01', '2026-09-01'), false);
});

test('backup exclui autenticação, valida antes e permite desfazer restauração', () => {
  prepararConta();
  criarBase();
  db.salvarPrestador({ imagemPerfil: 'data:image/webp;base64,QUJDRA==' });
  const backup = db.exportarBackup();
  assert.equal(backup.includes('somente-teste'), false);
  assert.equal(db.inspecionarBackup(backup).ordens, 1);
  assert.equal(JSON.parse(backup).prestador.imagemPerfil, 'data:image/webp;base64,QUJDRA==');

  db.salvarPrestador({ imagemPerfil: '' });
  db.criarCliente({ nome: 'Criado depois do backup' });
  assert.equal(db.listClientes().length, 2);
  db.restaurarBackup(backup);
  assert.equal(db.listClientes().length, 1);
  assert.equal(db.getPrestador().imagemPerfil, 'data:image/webp;base64,QUJDRA==');
  db.restaurarBackupAnterior();
  assert.equal(db.listClientes().length, 2);
  assert.equal(db.getPrestador().imagemPerfil, '');
  assert.throws(() => db.restaurarBackup('{"invalido":true}'), /backup válido/);
  const inconsistente = JSON.parse(backup);
  inconsistente.dados.ordens[0].clienteId = 'cliente-inexistente';
  assert.throws(() => db.restaurarBackup(inconsistente), /sem cliente válido/);
});
