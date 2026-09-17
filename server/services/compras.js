import { emTransacao } from '../db.js';
import { paraCentavos, paraMilesimos, subtotalCentavos, somarCentavos, deCentavos, milesimosParaDecimal } from '../domain/financeiro.js';
import { conflito, naoEncontrado, validacao } from '../errors.js';

const tiposEstoque = new Set(['PECA', 'EQUIPAMENTO_REVENDA']);

function linhaItem(item) {
  return {
    id: item.id, produtoId: item.produto_id, categoriaDespesaId: item.categoria_despesa_id,
    descricaoProduto: item.descricao_produto, tipoProduto: item.tipo_produto, unidade: item.unidade,
    quantidade: String(item.quantidade), custoUnitario: deCentavos(item.custo_unitario_centavos),
    subtotal: deCentavos(item.subtotal_centavos), posicao: item.posicao,
  };
}

function linhaCompra(compra) {
  const total = BigInt(compra.total_centavos || 0);
  const pago = BigInt(compra.total_pago_centavos || 0);
  return {
    id: compra.id, fornecedorId: compra.fornecedor_id, fornecedorNome: compra.fornecedor_nome,
    dataCompra: String(compra.data_compra).slice(0, 10), numeroDocumento: compra.numero_documento,
    observacao: compra.observacao, situacao: compra.situacao, total: deCentavos(total),
    totalPago: deCentavos(pago), saldoPendente: deCentavos(total - pago),
    itens: (compra.itens || []).map(linhaItem), criadoEm: compra.criado_em,
  };
}

async function fornecedorAtivo(cliente, empresaId, fornecedorId) {
  const { rows } = await cliente.query('SELECT id,nome,situacao FROM fornecedores WHERE empresa_id=$1 AND id=$2', [empresaId, fornecedorId]);
  if (!rows[0]) throw validacao('Selecione um fornecedor da empresa ativa.');
  if (rows[0].situacao !== 'ATIVA') throw conflito('Fornecedor inativo não pode receber novas compras.');
  return rows[0];
}

async function prepararItens(cliente, empresaId, itens) {
  if (!Array.isArray(itens) || !itens.length) throw validacao('Inclua pelo menos um item na compra.');
  const preparados = [];
  for (const [posicao, item] of itens.entries()) {
    const produto = (await cliente.query(`SELECT id,nome,unidade,tipo_produto,situacao,custo_centavos,modelo_equipamento_id
      FROM pecas WHERE empresa_id=$1 AND id=$2`, [empresaId, item.produtoId])).rows[0];
    if (!produto) throw validacao('Um produto informado não pertence à empresa ativa.');
    if (produto.situacao !== 'ATIVA') throw conflito('Produto inativo não pode ser incluído em uma nova compra.');
    const categoria = (await cliente.query('SELECT id,situacao FROM categorias_despesa WHERE empresa_id=$1 AND id=$2', [empresaId, item.categoriaDespesaId])).rows[0];
    if (!categoria) throw validacao('Uma categoria informada não pertence à empresa ativa.');
    if (categoria.situacao !== 'ATIVA') throw conflito('Categoria inativa não pode ser incluída em uma nova compra.');
    const quantidadeMilesimos = paraMilesimos(item.quantidade, 'a quantidade');
    if (produto.tipo_produto === 'EQUIPAMENTO_REVENDA' && quantidadeMilesimos % 1000n !== 0n) {
      throw validacao('Equipamentos para revenda devem ter quantidade inteira.');
    }
    const custoCentavos = paraCentavos(item.custoUnitario, 'o custo unitário', { positivo: true });
    preparados.push({ produto, categoria, posicao, quantidadeMilesimos, custoCentavos,
      subtotalCentavos: subtotalCentavos(quantidadeMilesimos, custoCentavos) });
  }
  return preparados;
}

async function carregarCompra(cliente, empresaId, compraId, { bloquear = false } = {}) {
  const { rows } = await cliente.query(`SELECT c.*, f.nome fornecedor_nome,
    COALESCE((SELECT sum(a.valor_centavos) FROM alocacoes_pagamento_compra a WHERE a.empresa_id=c.empresa_id AND a.compra_id=c.id),0)::text total_pago_centavos
    FROM compras c JOIN fornecedores f ON f.empresa_id=c.empresa_id AND f.id=c.fornecedor_id
    WHERE c.empresa_id=$1 AND c.id=$2 ${bloquear ? 'FOR UPDATE' : ''}`, [empresaId, compraId]);
  const compra = rows[0];
  if (!compra) throw naoEncontrado('Compra não encontrada.');
  const itens = await cliente.query('SELECT * FROM itens_compra WHERE empresa_id=$1 AND compra_id=$2 ORDER BY posicao', [empresaId, compraId]);
  compra.itens = itens.rows;
  return compra;
}

export async function listarCompras(pool, empresaId) {
  const { rows } = await pool.query(`SELECT c.*, f.nome fornecedor_nome,
    COALESCE((SELECT sum(a.valor_centavos) FROM alocacoes_pagamento_compra a WHERE a.empresa_id=c.empresa_id AND a.compra_id=c.id),0)::text total_pago_centavos
    FROM compras c JOIN fornecedores f ON f.empresa_id=c.empresa_id AND f.id=c.fornecedor_id
    WHERE c.empresa_id=$1 ORDER BY c.data_compra DESC,c.criado_em DESC`, [empresaId]);
  const compras = [];
  for (const compra of rows) {
    const itens = await pool.query('SELECT * FROM itens_compra WHERE empresa_id=$1 AND compra_id=$2 ORDER BY posicao', [empresaId, compra.id]);
    compra.itens = itens.rows;
    compras.push(linhaCompra(compra));
  }
  return compras;
}

export async function obterCompra(pool, empresaId, compraId) {
  const compra = await carregarCompra(pool, empresaId, compraId);
  return linhaCompra(compra);
}

async function gravarRascunho(cliente, empresaId, dados, compraId = null) {
  await fornecedorAtivo(cliente, empresaId, dados.fornecedorId);
  const itens = await prepararItens(cliente, empresaId, dados.itens);
  const total = somarCentavos(itens.map((item) => item.subtotalCentavos));
  let id = compraId;
  if (id) {
    const atual = await carregarCompra(cliente, empresaId, id, { bloquear: true });
    if (atual.situacao !== 'RASCUNHO') throw conflito('Somente compras em rascunho podem ser alteradas.');
    await cliente.query(`UPDATE compras SET fornecedor_id=$3,data_compra=$4,numero_documento=$5,observacao=$6,total_centavos=$7,atualizado_em=now()
      WHERE empresa_id=$1 AND id=$2`, [empresaId, id, dados.fornecedorId, dados.dataCompra, dados.numeroDocumento, dados.observacao, total.toString()]);
    await cliente.query('DELETE FROM itens_compra WHERE empresa_id=$1 AND compra_id=$2', [empresaId, id]);
  } else {
    const inserida = await cliente.query(`INSERT INTO compras(empresa_id,fornecedor_id,data_compra,numero_documento,observacao,total_centavos)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING id`, [empresaId, dados.fornecedorId, dados.dataCompra, dados.numeroDocumento, dados.observacao, total.toString()]);
    id = inserida.rows[0].id;
  }
  for (const item of itens) {
    await cliente.query(`INSERT INTO itens_compra(empresa_id,compra_id,produto_id,categoria_despesa_id,descricao_produto,tipo_produto,unidade,quantidade,custo_unitario_centavos,subtotal_centavos,posicao)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [empresaId, id, item.produto.id, item.categoria.id,
      item.produto.nome, item.produto.tipo_produto, item.produto.unidade, milesimosParaDecimal(item.quantidadeMilesimos),
      item.custoCentavos.toString(), item.subtotalCentavos.toString(), item.posicao]);
  }
  return carregarCompra(cliente, empresaId, id);
}

export async function criarCompra(pool, empresaId, dados) {
  return emTransacao(pool, async (cliente) => linhaCompra(await gravarRascunho(cliente, empresaId, dados)));
}
export async function atualizarCompra(pool, empresaId, compraId, dados) {
  return emTransacao(pool, async (cliente) => linhaCompra(await gravarRascunho(cliente, empresaId, dados, compraId)));
}

export async function confirmarCompra(pool, empresaId, compraId) {
  return emTransacao(pool, async (cliente) => {
    const compra = await carregarCompra(cliente, empresaId, compraId, { bloquear: true });
    if (compra.situacao === 'CONFIRMADA') return linhaCompra(compra);
    if (compra.situacao !== 'RASCUNHO') throw conflito('Compra cancelada não pode ser confirmada.');
    if (!compra.itens.length) throw validacao('Inclua itens antes de confirmar a compra.');
    for (const item of compra.itens) {
      if (item.tipo_produto === 'PECA') {
        await cliente.query(`INSERT INTO movimentacoes_estoque(empresa_id,produto_id,compra_id,item_compra_id,tipo,quantidade,custo_unitario_centavos,observacao)
          VALUES($1,$2,$3,$4,'ENTRADA_COMPRA',$5,$6,'Entrada pela confirmação da compra') ON CONFLICT (empresa_id,compra_id,item_compra_id,tipo) DO NOTHING`,
          [empresaId, item.produto_id, compra.id, item.id, item.quantidade, item.custo_unitario_centavos]);
      }
      if (item.tipo_produto === 'EQUIPAMENTO_REVENDA') {
        const total = Number(String(item.quantidade).split('.')[0]);
        const produto = (await cliente.query('SELECT modelo_equipamento_id FROM pecas WHERE empresa_id=$1 AND id=$2', [empresaId, item.produto_id])).rows[0];
        for (let indice = 1; indice <= total; indice += 1) {
          await cliente.query(`INSERT INTO unidades_equipamento(empresa_id,identificacao_interna,produto_id,modelo_equipamento_id,compra_id,item_compra_id,custo_aquisicao_centavos)
            VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (empresa_id,identificacao_interna) DO NOTHING`,
            [empresaId, `EQ-${String(item.id).replaceAll('-', '').slice(0, 8).toUpperCase()}-${indice}`, item.produto_id,
              produto?.modelo_equipamento_id || null, compra.id, item.id, item.custo_unitario_centavos]);
        }
      }
    }
    if (process.env.NODE_ENV === 'test' && process.env.TEST_COMPRA_FALHAR_APOS_ENTRADAS === '1') {
      throw new Error('Falha controlada de confirmação de compra.');
    }
    await cliente.query("UPDATE compras SET situacao='CONFIRMADA',atualizado_em=now() WHERE empresa_id=$1 AND id=$2", [empresaId, compraId]);
    return linhaCompra(await carregarCompra(cliente, empresaId, compraId));
  }, { isolamento: 'SERIALIZABLE', repeticoes: 2 });
}

export async function cancelarCompra(pool, empresaId, compraId) {
  return emTransacao(pool, async (cliente) => {
    const compra = await carregarCompra(cliente, empresaId, compraId, { bloquear: true });
    if (compra.situacao === 'CANCELADA') return linhaCompra(compra);
    const pagamentos = await cliente.query('SELECT 1 FROM alocacoes_pagamento_compra WHERE empresa_id=$1 AND compra_id=$2 LIMIT 1', [empresaId, compraId]);
    const conciliada = await cliente.query(`SELECT 1
      FROM pagamentos_compra p
      WHERE p.empresa_id=$1 AND EXISTS (
        SELECT 1 FROM conciliacoes_financeiras c
        WHERE c.empresa_id=p.empresa_id AND c.tipo_lancamento='DESPESA' AND c.lancamento_id=p.despesa_id AND c.desfeito_em IS NULL
        UNION ALL
        SELECT 1 FROM itens_grupo_conciliacao_financeira g
        WHERE g.empresa_id=p.empresa_id AND g.tipo_lancamento='DESPESA' AND g.lancamento_id=p.despesa_id AND g.desfeito_em IS NULL
      ) AND EXISTS (SELECT 1 FROM alocacoes_pagamento_compra a WHERE a.empresa_id=p.empresa_id AND a.pagamento_id=p.id AND a.compra_id=$2)
      LIMIT 1`, [empresaId, compraId]);
    if (conciliada.rowCount) throw conflito('A compra possui um pagamento conciliado. Desfaça a conciliação antes de cancelar.');
    if (pagamentos.rowCount) throw conflito('Não é possível cancelar uma compra que possui pagamentos associados.');
    if (compra.situacao === 'CONFIRMADA') {
      const bloqueadas = await cliente.query(`SELECT 1 FROM unidades_equipamento WHERE empresa_id=$1 AND compra_id=$2 AND situacao<>'DISPONIVEL' LIMIT 1`, [empresaId, compraId]);
      if (bloqueadas.rowCount) throw conflito('As unidades recebidas não podem mais ser revertidas.');
      for (const item of compra.itens.filter((item) => item.tipo_produto === 'PECA')) {
        const saldoEstoque = await cliente.query(`SELECT COALESCE(sum(m.quantidade),0)::numeric AS fisico,
          COALESCE((SELECT sum(r.quantidade) FROM reservas_estoque r WHERE r.empresa_id=$1 AND r.produto_id=$2 AND r.situacao='RESERVADA'),0)::numeric AS reservado
          FROM movimentacoes_estoque m WHERE m.empresa_id=$1 AND m.produto_id=$2`, [empresaId, item.produto_id]);
        if (Number(saldoEstoque.rows[0].fisico) - Number(item.quantidade) < Number(saldoEstoque.rows[0].reservado)) {
          throw conflito('Não é possível cancelar a compra: parte do estoque está reservada em atendimentos abertos.');
        }
        await cliente.query(`INSERT INTO movimentacoes_estoque(empresa_id,produto_id,compra_id,item_compra_id,tipo,quantidade,custo_unitario_centavos,observacao)
          VALUES($1,$2,$3,$4,'ESTORNO_COMPRA',($5::numeric * -1),$6,'Estorno pelo cancelamento da compra') ON CONFLICT (empresa_id,compra_id,item_compra_id,tipo) DO NOTHING`,
          [empresaId, item.produto_id, compra.id, item.id, item.quantidade, item.custo_unitario_centavos]);
      }
      await cliente.query("UPDATE unidades_equipamento SET situacao='CANCELADA',atualizado_em=now() WHERE empresa_id=$1 AND compra_id=$2", [empresaId, compraId]);
    }
    await cliente.query("UPDATE compras SET situacao='CANCELADA',atualizado_em=now() WHERE empresa_id=$1 AND id=$2", [empresaId, compraId]);
    return linhaCompra(await carregarCompra(cliente, empresaId, compraId));
  }, { isolamento: 'SERIALIZABLE', repeticoes: 2 });
}

export async function registrarPagamentoCompra(pool, empresaId, dados) {
  return emTransacao(pool, async (cliente) => {
    if (dados.chaveIdempotencia) {
      const anterior = await cliente.query('SELECT id FROM pagamentos_compra WHERE empresa_id=$1 AND chave_idempotencia=$2', [empresaId, dados.chaveIdempotencia]);
      if (anterior.rows[0]) return obterPagamento(cliente, empresaId, anterior.rows[0].id);
    }
    const valor = paraCentavos(dados.valor, 'o valor do pagamento', { positivo: true });
    const alocacoes = dados.alocacoes.map((item) => ({ compraId: item.compraId, valor: paraCentavos(item.valor, 'o valor alocado', { positivo: true }) }));
    if (!alocacoes.length) throw validacao('Associe o pagamento a pelo menos uma compra.');
    if (new Set(alocacoes.map((item) => item.compraId)).size !== alocacoes.length) throw validacao('Uma compra só pode aparecer uma vez no pagamento.');
    if (somarCentavos(alocacoes.map((item) => item.valor)) !== valor) throw validacao('A soma das alocações deve ser igual ao valor do pagamento.');
    await fornecedorAtivo(cliente, empresaId, dados.fornecedorId);
    const compras = [];
    for (const alocacao of [...alocacoes].sort((a, b) => a.compraId.localeCompare(b.compraId))) {
      const compra = await carregarCompra(cliente, empresaId, alocacao.compraId, { bloquear: true });
      if (compra.situacao !== 'CONFIRMADA') throw conflito('Pagamentos só podem ser associados a compras confirmadas.');
      if (compra.fornecedor_id !== dados.fornecedorId) throw validacao('Todas as compras precisam ser do mesmo fornecedor.');
      const pago = BigInt(compra.total_pago_centavos || 0);
      if (alocacao.valor > BigInt(compra.total_centavos) - pago) throw conflito('O pagamento ultrapassa o saldo pendente de uma compra.');
      compras.push({ compra, alocacao });
    }
    const despesa = await cliente.query(`INSERT INTO despesas(empresa_id,descricao,categoria,categoria_id,valor_centavos,data_hora,forma_pagamento,observacao)
      VALUES($1,$2,'Compras',NULL,$3,$4,$5,$6) RETURNING id`, [empresaId, compras.length > 1 ? 'Pagamento agrupado de compras' : `Pagamento de compra ${compras[0].compra.numero_documento || ''}`.trim(), valor.toString(), dados.dataHora, dados.formaPagamento, dados.observacao]);
    const pagamento = await cliente.query(`INSERT INTO pagamentos_compra(empresa_id,fornecedor_id,despesa_id,valor_centavos,data_hora,forma_pagamento,observacao,chave_idempotencia)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [empresaId, dados.fornecedorId, despesa.rows[0].id, valor.toString(), dados.dataHora, dados.formaPagamento, dados.observacao, dados.chaveIdempotencia || null]);
    for (const { compra, alocacao } of compras) await cliente.query('INSERT INTO alocacoes_pagamento_compra(empresa_id,pagamento_id,compra_id,valor_centavos) VALUES($1,$2,$3,$4)', [empresaId, pagamento.rows[0].id, compra.id, alocacao.valor.toString()]);
    return obterPagamento(cliente, empresaId, pagamento.rows[0].id);
  }, { isolamento: 'SERIALIZABLE', repeticoes: 3 });
}

export async function obterPagamento(cliente, empresaId, pagamentoId) {
  const { rows } = await cliente.query(`SELECT p.*,f.nome fornecedor_nome,d.id despesa_id FROM pagamentos_compra p
    JOIN fornecedores f ON f.empresa_id=p.empresa_id AND f.id=p.fornecedor_id
    JOIN despesas d ON d.empresa_id=p.empresa_id AND d.id=p.despesa_id WHERE p.empresa_id=$1 AND p.id=$2`, [empresaId, pagamentoId]);
  if (!rows[0]) throw naoEncontrado('Pagamento não encontrado.');
  const alocacoes = await cliente.query(`SELECT a.compra_id,c.numero_documento,a.valor_centavos FROM alocacoes_pagamento_compra a
    JOIN compras c ON c.empresa_id=a.empresa_id AND c.id=a.compra_id WHERE a.empresa_id=$1 AND a.pagamento_id=$2`, [empresaId, pagamentoId]);
  return { id: rows[0].id, fornecedorId: rows[0].fornecedor_id, fornecedorNome: rows[0].fornecedor_nome,
    despesaId: rows[0].despesa_id, valor: deCentavos(rows[0].valor_centavos), dataHora: rows[0].data_hora,
    formaPagamento: rows[0].forma_pagamento, observacao: rows[0].observacao,
    alocacoes: alocacoes.rows.map((item) => ({ compraId: item.compra_id, numeroDocumento: item.numero_documento, valor: deCentavos(item.valor_centavos) })) };
}

export async function listarEstoque(pool, empresaId) {
  const entradas = await pool.query(`SELECT p.id produto_id,p.nome,p.unidade,p.tipo_produto,COALESCE(sum(m.quantidade),0)::text quantidade,
    COALESCE((SELECT sum(r.quantidade) FROM reservas_estoque r WHERE r.empresa_id=p.empresa_id AND r.produto_id=p.id AND r.situacao='RESERVADA'),0)::text reservado
    FROM pecas p LEFT JOIN movimentacoes_estoque m ON m.empresa_id=p.empresa_id AND m.produto_id=p.id
    WHERE p.empresa_id=$1 GROUP BY p.empresa_id,p.id,p.nome,p.unidade,p.tipo_produto HAVING COALESCE(sum(m.quantidade),0)<>0 ORDER BY p.nome`, [empresaId]);
  const equipamentos = await pool.query(`SELECT u.*,p.nome produto_nome FROM unidades_equipamento u JOIN pecas p ON p.empresa_id=u.empresa_id AND p.id=u.produto_id
    WHERE u.empresa_id=$1 ORDER BY u.criado_em DESC`, [empresaId]);
  const controle = await pool.query('SELECT controle_estoque_ativo FROM configuracoes_empresa WHERE empresa_id=$1', [empresaId]);
  return { controleAtivo: Boolean(controle.rows[0]?.controle_estoque_ativo), produtos: entradas.rows.map((item) => ({ produtoId:item.produto_id,nome:item.nome,unidade:item.unidade,tipoProduto:item.tipo_produto,quantidade:String(item.quantidade),reservado:String(item.reservado),disponivel:(Number(item.quantidade)-Number(item.reservado)).toFixed(3) })),
    equipamentos: equipamentos.rows.map((item) => ({ id:item.id,identificacaoInterna:item.identificacao_interna,produtoId:item.produto_id,produtoNome:item.produto_nome,numeroSerie:item.numero_serie,condicao:item.condicao,situacao:item.situacao,custoAquisicao:deCentavos(item.custo_aquisicao_centavos) })) };
}

export async function pagamentoDeCompra(pool, empresaId, despesaId) {
  return (await pool.query('SELECT 1 FROM pagamentos_compra WHERE empresa_id=$1 AND despesa_id=$2', [empresaId, despesaId])).rowCount > 0;
}
