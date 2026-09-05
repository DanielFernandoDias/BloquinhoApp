import { conflito, naoEncontrado, validacao } from '../errors.js';
import { deCentavos, subtotalCentavos } from '../domain/financeiro.js';

export function linhaItem(item) {
  return {
    id: item.id,
    pecaId: item.peca_id,
    nome: item.nome,
    codigo: item.codigo,
    unidade: item.unidade,
    quantidade: Number(item.quantidade),
    custoUnitario: deCentavos(item.custo_unitario_centavos),
    valorUnitario: deCentavos(item.valor_unitario_centavos),
    subtotal: deCentavos(item.subtotal_centavos),
  };
}

export function linhaRecebimento(item) {
  return {
    id: item.id,
    ordemServicoId: item.ordem_id,
    valor: deCentavos(item.valor_centavos),
    dataHora: new Date(item.data_hora).toISOString(),
    formaPagamento: item.forma_pagamento,
    observacao: item.observacao,
    chaveIdempotencia: item.chave_idempotencia,
  };
}

export function linhaGarantia(item) {
  if (!item) return null;
  return {
    id: item.id,
    ordemServicoId: item.ordem_id,
    prazoDias: item.prazo_dias,
    dataInicio: new Date(item.data_inicio).toISOString(),
    dataVencimento: new Date(item.data_vencimento).toISOString(),
    status: item.status,
  };
}

export function linhaOrdem(item, { itens = [], recebimentos = [], garantia = null } = {}) {
  const total = BigInt(item.valor_total_centavos);
  const recebido = recebimentos.reduce((soma, recebimento) => soma + BigInt(recebimento.valor_centavos), BigInt(item.valor_recebido_legado_centavos));
  const saldo = total > recebido ? total - recebido : 0n;
  const statusPagamento = recebido <= 0n ? 'PENDENTE' : saldo > 0n ? 'PARCIAL' : 'PAGO';
  return {
    id: item.id,
    numero: `OS-${String(item.numero_interno).padStart(4, '0')}`,
    numeroInterno: item.numero_interno,
    clienteId: item.cliente_id,
    cliente: { id: item.cliente_id, nome: item.cliente_nome, telefone: item.cliente_telefone, endereco: item.cliente_endereco },
    descricao: item.descricao,
    equipamento: item.equipamento,
    marca: item.marca,
    modelo: item.modelo,
    numeroSerie: item.numero_serie,
    capacidade: item.capacidade,
    defeitoRelatado: item.defeito_relatado,
    diagnostico: item.diagnostico,
    servicoExecutado: item.servico_executado,
    observacao: item.observacao,
    observacoesMateriais: item.observacoes_materiais,
    endereco: item.endereco,
    valorServico: deCentavos(item.valor_servico_centavos),
    valor: deCentavos(total),
    valorRecebidoLegado: deCentavos(item.valor_recebido_legado_centavos),
    pagamentoLegadoPendenteRevisao: item.pagamento_legado_pendente_revisao,
    divergenciaHistorica: item.divergencia_historica,
    detalhesDivergenciaHistorica: item.detalhes_divergencia_historica,
    servicoGratuito: item.servico_gratuito,
    status: item.status,
    statusAntesCancelamento: item.status_antes_cancelamento,
    dataAbertura: new Date(item.data_abertura).toISOString(),
    dataAgendada: item.data_agendada ? new Date(item.data_agendada).toISOString() : null,
    dataConclusao: item.data_conclusao ? new Date(item.data_conclusao).toISOString() : null,
    dataCancelamento: item.data_cancelamento ? new Date(item.data_cancelamento).toISOString() : null,
    motivoCancelamento: item.motivo_cancelamento,
    versao: item.versao,
    itens: itens.map(linhaItem),
    recebimentos: recebimentos.map(linhaRecebimento),
    garantia: linhaGarantia(garantia),
    valorRecebido: deCentavos(recebido),
    saldoPendente: deCentavos(saldo),
    statusPagamento,
  };
}

export async function carregarOrdens(cliente, empresaId, { id = null, status = null } = {}) {
  const parametros = [empresaId, id, status];
  const { rows: ordens } = await cliente.query(`
    SELECT o.*, c.nome AS cliente_nome, c.telefone AS cliente_telefone, c.endereco AS cliente_endereco
      FROM ordens_servico o
      JOIN clientes c ON c.empresa_id = o.empresa_id AND c.id = o.cliente_id
     WHERE o.empresa_id = $1
       AND ($2::uuid IS NULL OR o.id = $2)
       AND ($3::text IS NULL OR o.status = $3)
     ORDER BY o.data_abertura DESC
  `, parametros);
  if (ordens.length === 0) return [];
  const ids = ordens.map((ordem) => ordem.id);
  const [{ rows: itens }, { rows: recebimentos }, { rows: garantias }] = await Promise.all([
    cliente.query('SELECT * FROM itens_ordem WHERE empresa_id = $1 AND ordem_id = ANY($2::uuid[]) ORDER BY ordem_id, posicao', [empresaId, ids]),
    cliente.query('SELECT * FROM recebimentos WHERE empresa_id = $1 AND ordem_id = ANY($2::uuid[]) ORDER BY data_hora DESC', [empresaId, ids]),
    cliente.query('SELECT * FROM garantias WHERE empresa_id = $1 AND ordem_id = ANY($2::uuid[])', [empresaId, ids]),
  ]);
  return ordens.map((ordem) => linhaOrdem(ordem, {
    itens: itens.filter((item) => item.ordem_id === ordem.id),
    recebimentos: recebimentos.filter((item) => item.ordem_id === ordem.id),
    garantia: garantias.find((item) => item.ordem_id === ordem.id),
  }));
}

export async function exigirClienteDaEmpresa(cliente, empresaId, clienteId) {
  const resultado = await cliente.query('SELECT 1 FROM clientes WHERE empresa_id = $1 AND id = $2', [empresaId, clienteId]);
  if (!resultado.rowCount) throw validacao('Selecione um cliente válido desta empresa.');
}

export async function inserirItens(cliente, empresaId, ordemId, itens) {
  for (let posicao = 0; posicao < itens.length; posicao += 1) {
    const item = itens[posicao];
    if (item.pecaId) {
      const peca = await cliente.query('SELECT 1 FROM pecas WHERE empresa_id = $1 AND id = $2', [empresaId, item.pecaId]);
      if (!peca.rowCount) throw validacao('Uma das peças não pertence à empresa ativa.');
    }
    await cliente.query(`
      INSERT INTO itens_ordem
        (empresa_id, ordem_id, id, peca_id, nome, codigo, unidade, quantidade,
         custo_unitario_centavos, valor_unitario_centavos, subtotal_centavos, posicao)
      VALUES ($1, $2, COALESCE($3::uuid, gen_random_uuid()), $4, $5, $6, $7, $8,
              $9, $10, $11, $12)
    `, [empresaId, ordemId, item.id || null, item.pecaId || null, item.nome, item.codigo, item.unidade,
      item.quantidadeDecimal, item.custoCentavos.toString(), item.valorCentavos.toString(), item.subtotalCentavos.toString(), posicao]);
  }
}

export function totalItens(itens) {
  return itens.reduce((total, item) => total + item.subtotalCentavos, 0n);
}

export async function registrarRecebimentoTransacional(cliente, empresaId, ordemId, dados) {
  const ordem = await cliente.query(`
    SELECT valor_total_centavos, valor_recebido_legado_centavos, data_conclusao
      FROM ordens_servico WHERE empresa_id = $1 AND id = $2 FOR UPDATE
  `, [empresaId, ordemId]);
  if (!ordem.rows[0] || !ordem.rows[0].data_conclusao) throw validacao('Só é possível registrar recebimentos para uma OS concluída.');
  if (dados.chaveIdempotencia) {
    const existente = await cliente.query('SELECT * FROM recebimentos WHERE empresa_id = $1 AND chave_idempotencia = $2', [empresaId, dados.chaveIdempotencia]);
    if (existente.rows[0]) {
      if (existente.rows[0].ordem_id !== ordemId) throw conflito('A chave de idempotência já foi usada em outra operação.');
      const mesmoConteudo = BigInt(existente.rows[0].valor_centavos) === dados.valorCentavos
        && new Date(existente.rows[0].data_hora).toISOString() === new Date(dados.dataHora).toISOString()
        && existente.rows[0].forma_pagamento === dados.formaPagamento
        && existente.rows[0].observacao === dados.observacao;
      if (!mesmoConteudo) throw conflito('A chave de idempotência já foi usada com dados diferentes.');
      return existente.rows[0];
    }
  }
  const soma = await cliente.query('SELECT COALESCE(sum(valor_centavos), 0)::text AS total FROM recebimentos WHERE empresa_id = $1 AND ordem_id = $2', [empresaId, ordemId]);
  const recebido = BigInt(soma.rows[0].total) + BigInt(ordem.rows[0].valor_recebido_legado_centavos);
  const saldo = BigInt(ordem.rows[0].valor_total_centavos) - recebido;
  if (dados.valorCentavos > saldo) throw conflito(`O recebimento ultrapassa o saldo de R$ ${deCentavos(saldo).toFixed(2).replace('.', ',')}.`);
  const { rows } = await cliente.query(`
    INSERT INTO recebimentos (empresa_id, ordem_id, valor_centavos, data_hora, forma_pagamento, observacao, chave_idempotencia)
    VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *
  `, [empresaId, ordemId, dados.valorCentavos.toString(), dados.dataHora, dados.formaPagamento, dados.observacao, dados.chaveIdempotencia || null]);
  return rows[0];
}

export function verificarVersao(ordem, versao) {
  if (versao !== undefined && ordem.versao !== versao) throw conflito('Esta OS foi alterada em outra sessão. Recarregue antes de continuar.');
}

export function exigirOrdemAberta(ordem) {
  if (!ordem) throw naoEncontrado('Ordem de serviço não encontrada.');
  if (['CONCLUIDA', 'CANCELADA'].includes(ordem.status)) throw conflito('Itens e valores de uma OS encerrada não podem ser editados.');
}

export function calcularSubtotal(quantidadeMilesimos, valorCentavos) {
  return subtotalCentavos(quantidadeMilesimos, valorCentavos);
}
