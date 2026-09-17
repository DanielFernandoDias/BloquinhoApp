import { conflito, naoEncontrado, validacao } from '../errors.js';
import { deCentavos, subtotalCentavos } from '../domain/financeiro.js';

export function linhaItem(item, estoque = null) {
  const quantidade = Number(item.quantidade);
  const custoEstimado = BigInt(item.custo_unitario_centavos) > 0n ? deCentavos(item.custo_unitario_centavos) : null;
  return {
    id: item.id,
    pecaId: item.peca_id,
    nome: item.nome,
    codigo: item.codigo,
    unidade: item.unidade,
    quantidade,
    custoUnitario: deCentavos(item.custo_unitario_centavos),
    valorUnitario: deCentavos(item.valor_unitario_centavos),
    subtotal: deCentavos(item.subtotal_centavos),
    estoque: item.peca_id ? {
      reservaId: estoque?.id || null,
      situacao: estoque?.situacao || 'SEM_RESERVA',
      quantidadeSolicitada: quantidade,
      quantidadeReservada: estoque?.situacao === 'RESERVADA' ? Number(estoque.quantidade) : 0,
      quantidadeAplicada: estoque?.situacao === 'CONSUMIDA' ? Number(estoque.quantidade) : 0,
      quantidadeDevolvida: Number(estoque?.quantidade_devolvida || 0),
      quantidadeDevolvivel: estoque?.situacao === 'CONSUMIDA' ? Number(estoque.quantidade) - Number(estoque.quantidade_devolvida || 0) : 0,
      quantidadePendenteAplicacao: estoque?.situacao === 'RESERVADA' ? Number(estoque.quantidade) : 0,
      custoEstimado,
      custoHistorico: item.custo_estoque_centavos === null ? null : deCentavos(item.custo_estoque_centavos),
    } : null,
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
    meioPagamentoId: item.meio_pagamento_id || null,
    meioPagamentoNome: item.meio_pagamento_nome || null,
    parcelas: item.parcelas || null,
    percentualBase: item.percentual_base === null || item.percentual_base === undefined ? null : String(item.percentual_base),
    percentualAdicional: item.percentual_adicional === null || item.percentual_adicional === undefined ? null : String(item.percentual_adicional),
    percentualTotal: item.percentual_total === null || item.percentual_total === undefined ? null : String(item.percentual_total),
    taxaCalculada: item.taxa_calculada_centavos === null || item.taxa_calculada_centavos === undefined ? null : deCentavos(item.taxa_calculada_centavos),
    taxaAplicada: item.taxa_aplicada_centavos === null || item.taxa_aplicada_centavos === undefined ? null : deCentavos(item.taxa_aplicada_centavos),
    valorLiquido: item.valor_liquido_centavos === null || item.valor_liquido_centavos === undefined ? null : deCentavos(item.valor_liquido_centavos),
    taxaAjusteMotivo: item.taxa_ajuste_motivo || null,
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

export function linhaOrdem(item, { itens = [], recebimentos = [], garantia = null, estoquePorProduto = new Map() } = {}) {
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
    itens: itens.map((item) => linhaItem(item, estoquePorProduto.get(item.peca_id))),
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
       AND o.tipo_atendimento = 'SERVICO'
       AND ($2::uuid IS NULL OR o.id = $2)
       AND ($3::text IS NULL OR o.status = $3)
     ORDER BY o.data_abertura DESC
  `, parametros);
  if (ordens.length === 0) return [];
  const ids = ordens.map((ordem) => ordem.id);
  const [{ rows: itens }, { rows: recebimentos }, { rows: garantias }, { rows: reservas }] = await Promise.all([
    cliente.query('SELECT * FROM itens_ordem WHERE empresa_id = $1 AND ordem_id = ANY($2::uuid[]) ORDER BY ordem_id, posicao', [empresaId, ids]),
    cliente.query('SELECT * FROM recebimentos WHERE empresa_id = $1 AND ordem_id = ANY($2::uuid[]) ORDER BY data_hora DESC', [empresaId, ids]),
    cliente.query('SELECT * FROM garantias WHERE empresa_id = $1 AND ordem_id = ANY($2::uuid[])', [empresaId, ids]),
    cliente.query(`SELECT r.*, COALESCE(sum(d.quantidade),0)::text AS quantidade_devolvida
      FROM reservas_estoque r LEFT JOIN devolucoes_estoque d ON d.empresa_id=r.empresa_id AND d.reserva_id=r.id
      WHERE r.empresa_id=$1 AND r.ordem_id = ANY($2::uuid[]) GROUP BY r.empresa_id,r.id`, [empresaId, ids]),
  ]);
  return ordens.map((ordem) => linhaOrdem(ordem, {
    itens: itens.filter((item) => item.ordem_id === ordem.id),
    recebimentos: recebimentos.filter((item) => item.ordem_id === ordem.id),
    garantia: garantias.find((item) => item.ordem_id === ordem.id),
    estoquePorProduto: new Map(reservas.filter((reserva) => reserva.ordem_id === ordem.id).map((reserva) => [reserva.produto_id, reserva])),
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
      const peca = await cliente.query('SELECT situacao,tipo_produto FROM pecas WHERE empresa_id = $1 AND id = $2', [empresaId, item.pecaId]);
      if (!peca.rowCount) throw validacao('Uma das peças não pertence à empresa ativa.');
      if (peca.rows[0].tipo_produto !== 'PECA' && !item.id) throw validacao('Somente peças e materiais podem ser incluídos em uma OS.');
      if (peca.rows[0].situacao === 'INATIVA' && !item.id) throw validacao('Este produto está inativo e não pode ser incluído em uma nova OS.');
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
  // Serializa requisições que reutilizam a mesma chave antes da consulta de
  // idempotência. O bloqueio é transacional e não interfere em chaves distintas.
  if (dados.chaveIdempotencia) {
    await cliente.query(
      'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
      [`${empresaId}:${dados.chaveIdempotencia}`]
    );
  }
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
  if (!dados.meioPagamentoId) {
    const { rows } = await cliente.query(`INSERT INTO recebimentos (empresa_id, ordem_id, valor_centavos, data_hora, forma_pagamento, observacao, chave_idempotencia) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`, [empresaId, ordemId, dados.valorCentavos.toString(), dados.dataHora, dados.formaPagamento, dados.observacao, dados.chaveIdempotencia || null]);
    return rows[0];
  }
  const taxa = await calcularTaxaRecebimento(cliente, empresaId, dados);
  const { rows } = await cliente.query(`
    INSERT INTO recebimentos (empresa_id, ordem_id, valor_centavos, data_hora, forma_pagamento, observacao, chave_idempotencia, meio_pagamento_id, meio_pagamento_nome, parcelas, percentual_base, percentual_adicional, percentual_total, taxa_calculada_centavos, taxa_aplicada_centavos, taxa_ajuste_motivo, valor_liquido_centavos)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $3::bigint-$15::bigint) RETURNING *
  `, [empresaId, ordemId, dados.valorCentavos.toString(), dados.dataHora, dados.formaPagamento, dados.observacao, dados.chaveIdempotencia || null, taxa?.id || null, taxa?.nome || null, taxa?.parcelas || null, taxa?.base || null, taxa?.adicional || null, taxa?.total || null, taxa?.calculada.toString() || '0', taxa?.aplicada.toString() || '0', taxa?.motivo || null]);
  if (taxa && taxa.aplicada > 0n) {
    let categoria = (await cliente.query(`SELECT id,nome,situacao FROM categorias_despesa WHERE empresa_id=$1 AND lower(regexp_replace(btrim(nome),'\\s+',' ','g'))=lower('Taxas')`, [empresaId])).rows[0];
    if (!categoria) categoria = (await cliente.query('INSERT INTO categorias_despesa(empresa_id,nome,situacao) VALUES($1,$2,\'ATIVA\') RETURNING id,nome,situacao', [empresaId, 'Taxas'])).rows[0];
    if (categoria.situacao !== 'ATIVA') throw conflito('A categoria Taxas está inativa. Reative-a explicitamente antes de registrar este recebimento.');
    const descricao = `Taxa ${taxa.nome}${taxa.parcelas > 1 ? ` (${taxa.parcelas}x)` : ''} · atendimento ${ordemId}`;
    await cliente.query(`INSERT INTO despesas (empresa_id,ordem_id,descricao,categoria,categoria_id,valor_centavos,data_hora,forma_pagamento,observacao,recebimento_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [empresaId, ordemId, descricao, categoria.nome, categoria.id, taxa.aplicada.toString(), dados.dataHora, dados.formaPagamento, taxa.motivo ? `Ajuste manual: ${taxa.motivo}` : 'Taxa calculada sobre o recebimento bruto.', rows[0].id]);
  }
  return rows[0];
}

function percentualEscala(valor) { const s = String(valor ?? '0').trim().replace(',', '.'); const [inteiro, fracao = ''] = s.split('.'); return BigInt(inteiro || '0') * 10000n + BigInt((fracao + '0000').slice(0, 4)); }
function taxaCentavos(bruto, percentual) { const escala = percentualEscala(percentual); return (bruto * escala + 500000n) / 1000000n; }
async function calcularTaxaRecebimento(cliente, empresaId, dados) {
  if (!dados.meioPagamentoId) return null;
  const meio = (await cliente.query('SELECT id,nome,parcelas,percentual_base,percentual_adicional,situacao FROM meios_pagamento WHERE empresa_id=$1 AND id=$2 FOR SHARE', [empresaId, dados.meioPagamentoId])).rows[0];
  if (!meio) throw validacao('Meio de pagamento não encontrado nesta empresa.');
  if (meio.situacao !== 'ATIVA') throw conflito('O meio de pagamento está inativo.');
  const parcelas = Number(dados.parcelas || meio.parcelas || 1); if (parcelas !== Number(meio.parcelas)) throw validacao('A quantidade de parcelas não corresponde ao meio selecionado.');
  const base = String(meio.percentual_base); const adicional = String(meio.percentual_adicional); const total = (percentualEscala(base) + percentualEscala(adicional)).toString();
  const calculada = taxaCentavos(dados.valorCentavos, total.slice(0, -4) + '.' + total.slice(-4));
  const aplicada = dados.taxaAplicadaCentavos === undefined ? calculada : BigInt(dados.taxaAplicadaCentavos);
  if (aplicada < 0n || aplicada > dados.valorCentavos) throw validacao('A taxa deve estar entre zero e o valor bruto recebido.');
  if (aplicada !== calculada && !String(dados.taxaAjusteMotivo || '').trim()) throw validacao('Informe o motivo do ajuste manual da taxa.');
  return { ...meio, base, adicional, total: total.slice(0, -4) + '.' + total.slice(-4), calculada, aplicada, motivo: String(dados.taxaAjusteMotivo || '').trim() || null };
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
