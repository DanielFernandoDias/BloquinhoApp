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

test('filtro inclui todo o último dia em America/Sao_Paulo', () => {
  assert.equal(estaNoPeriodo('2026-09-02T02:59:59.000Z', '2026-09-01', '2026-09-01'), true);
  assert.equal(estaNoPeriodo('2026-09-02T03:00:00.000Z', '2026-09-01', '2026-09-01'), false);
});

test('backup exclui autenticação, valida antes e permite desfazer restauração', () => {
  prepararConta();
  criarBase();
  const backup = db.exportarBackup();
  assert.equal(backup.includes('somente-teste'), false);
  assert.equal(db.inspecionarBackup(backup).ordens, 1);

  db.criarCliente({ nome: 'Criado depois do backup' });
  assert.equal(db.listClientes().length, 2);
  db.restaurarBackup(backup);
  assert.equal(db.listClientes().length, 1);
  db.restaurarBackupAnterior();
  assert.equal(db.listClientes().length, 2);
  assert.throws(() => db.restaurarBackup('{"invalido":true}'), /backup válido/);
  const inconsistente = JSON.parse(backup);
  inconsistente.dados.ordens[0].clienteId = 'cliente-inexistente';
  assert.throws(() => db.restaurarBackup(inconsistente), /sem cliente válido/);
});
