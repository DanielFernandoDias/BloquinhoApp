import { emTransacao } from '../db.js';
import { paraCentavos, paraMilesimos, milesimosParaDecimal, subtotalCentavos, somarCentavos, deCentavos } from '../domain/financeiro.js';
import { conflito, naoEncontrado, validacao } from '../errors.js';
import { sincronizarReservas, consumirReservas, liberarReservas } from './estoque.js';

const decimal = (valor, campo) => milesimosParaDecimal(paraMilesimos(valor, campo));

async function clienteDaEmpresa(cliente, empresaId, clienteId) {
  const { rows } = await cliente.query('SELECT id FROM clientes WHERE empresa_id=$1 AND id=$2', [empresaId, clienteId]);
  if (!rows[0]) throw validacao('Selecione um cliente da empresa ativa.');
}

async function produtoPecaAtiva(cliente, empresaId, produtoId) {
  const { rows } = await cliente.query('SELECT id,nome,unidade,tipo_produto,situacao FROM pecas WHERE empresa_id=$1 AND id=$2 FOR UPDATE', [empresaId, produtoId]);
  if (!rows[0] || rows[0].tipo_produto !== 'PECA' || rows[0].situacao !== 'ATIVA') throw validacao('Selecione uma peça ativa da empresa.');
  return rows[0];
}

async function custoMedioConfiavel(cliente, empresaId, produtoId) {
  const { rows } = await cliente.query(`SELECT round(sum(quantidade*custo_unitario_centavos)/NULLIF(sum(quantidade),0))::bigint::text AS custo,
    bool_or(quantidade > 0 AND custo_unitario_centavos IS NULL) AS pendente
    FROM movimentacoes_estoque WHERE empresa_id=$1 AND produto_id=$2`, [empresaId, produtoId]);
  if (rows[0].custo === null || rows[0].pendente) throw conflito('A peça não possui custo confiável; informe o custo pendente antes de consumi-la.');
  return rows[0].custo;
}

async function carregarVenda(cliente, empresaId, vendaId, { bloquear = false } = {}) {
  const { rows } = await cliente.query(`SELECT o.*,c.nome cliente_nome,
    COALESCE((SELECT sum(r.valor_centavos) FROM recebimentos r WHERE r.empresa_id=o.empresa_id AND r.ordem_id=o.id),0)::text recebido_centavos
    FROM ordens_servico o JOIN clientes c ON c.empresa_id=o.empresa_id AND c.id=o.cliente_id
    WHERE o.empresa_id=$1 AND o.id=$2 AND o.tipo_atendimento='VENDA' ${bloquear ? 'FOR UPDATE' : ''}`, [empresaId, vendaId]);
  if (!rows[0]) throw naoEncontrado('Venda não encontrada.');
  const venda = rows[0];
  const itens = await cliente.query(`SELECT i.*,p.nome produto_nome,u.identificacao_interna,u.custo_aquisicao_centavos,
    COALESCE((SELECT round(sum(pr.quantidade*pr.custo_historico_centavos))::bigint FROM preparacoes_unidade_equipamento pr WHERE pr.empresa_id=i.empresa_id AND pr.unidade_equipamento_id=i.unidade_equipamento_id),0)::text custo_preparacao_centavos
    FROM itens_venda i LEFT JOIN pecas p ON p.empresa_id=i.empresa_id AND p.id=i.produto_id
    LEFT JOIN unidades_equipamento u ON u.empresa_id=i.empresa_id AND u.id=i.unidade_equipamento_id
    WHERE i.empresa_id=$1 AND i.venda_id=$2 ORDER BY i.posicao`, [empresaId, vendaId]);
  venda.itens = itens.rows;
  return venda;
}

function linhaVenda(venda) {
  const total = BigInt(venda.valor_total_centavos);
  const recebido = BigInt(venda.recebido_centavos || 0);
  const custos = venda.itens.reduce((s, item) => {
    if (item.tipo_item === 'PECA') return s + BigInt(item.custo_historico_centavos || 0) * paraMilesimos(item.quantidade, 'a quantidade') / 1000n;
    return s + BigInt(item.custo_aquisicao_centavos || 0) + BigInt(item.custo_preparacao_centavos || 0);
  }, 0n);
  const custoPendente = venda.itens.some((item) => item.tipo_item === 'PECA' && item.custo_historico_centavos === null);
  return {
    id: venda.id, numero: `VD-${String(venda.numero_interno).padStart(4, '0')}`, clienteId: venda.cliente_id, clienteNome: venda.cliente_nome,
    descricao: venda.descricao, situacao: venda.status, dataAbertura: venda.data_abertura, dataConclusao: venda.data_conclusao,
    total: deCentavos(total), recebido: deCentavos(recebido), saldoPendente: deCentavos(total - recebido),
    margemBruta: custoPendente ? null : deCentavos(total - custos), custoPendente,
    itens: venda.itens.map((item) => ({ id:item.id, tipo:item.tipo_item, produtoId:item.produto_id, produtoNome:item.produto_nome, unidadeEquipamentoId:item.unidade_equipamento_id, identificacaoInterna:item.identificacao_interna, descricao:item.descricao, unidade:item.unidade, quantidade:String(item.quantidade), valorUnitario:deCentavos(item.valor_unitario_centavos), subtotal:deCentavos(item.subtotal_centavos), custoHistorico:item.custo_historico_centavos===null?null:deCentavos(item.custo_historico_centavos), custoAquisicao:item.custo_aquisicao_centavos===null?null:deCentavos(item.custo_aquisicao_centavos), custoPreparacao:deCentavos(item.custo_preparacao_centavos), situacao:item.situacao })),
  };
}

async function prepararItens(cliente, empresaId, itens) {
  if (!Array.isArray(itens) || !itens.length) throw validacao('Inclua pelo menos um item na venda.');
  const preparados = []; const unidades = new Set();
  for (const [posicao, item] of itens.entries()) {
    const preco = paraCentavos(item.valorUnitario, 'o preço de venda');
    if (preco < 0n) throw validacao('O preço de venda é inválido.');
    if (item.tipo === 'PECA') {
      const produto = await produtoPecaAtiva(cliente, empresaId, item.produtoId);
      const quantidadeMilesimos = paraMilesimos(item.quantidade, 'a quantidade');
      preparados.push({ posicao, tipo:'PECA', produto, quantidadeMilesimos, preco, unidadeEquipamentoId:null, descricao:item.descricao?.trim() || produto.nome });
    } else if (item.tipo === 'EQUIPAMENTO_REVENDA') {
      if (unidades.has(item.unidadeEquipamentoId)) throw validacao('A mesma unidade física não pode aparecer duas vezes na venda.');
      unidades.add(item.unidadeEquipamentoId);
      const { rows } = await cliente.query(`SELECT u.*,p.nome produto_nome,p.tipo_produto FROM unidades_equipamento u JOIN pecas p ON p.empresa_id=u.empresa_id AND p.id=u.produto_id
        WHERE u.empresa_id=$1 AND u.id=$2 FOR UPDATE`, [empresaId, item.unidadeEquipamentoId]);
      const unidade = rows[0];
      if (!unidade || unidade.situacao !== 'DISPONIVEL' || unidade.tipo_produto !== 'EQUIPAMENTO_REVENDA') throw conflito('A unidade de equipamento não está disponível para venda.');
      preparados.push({ posicao, tipo:'EQUIPAMENTO_REVENDA', produto:{ id:unidade.produto_id,nome:unidade.produto_nome,unidade:'UNIDADE' }, quantidadeMilesimos:1000n, preco, unidadeEquipamentoId:unidade.id, descricao:item.descricao?.trim() || unidade.produto_nome });
    } else throw validacao('Tipo de item de venda inválido.');
  }
  return preparados;
}

export async function criarVenda(pool, empresaId, dados) {
  return emTransacao(pool, async (cliente) => {
    await clienteDaEmpresa(cliente, empresaId, dados.clienteId);
    const itens = await prepararItens(cliente, empresaId, dados.itens);
    const total = somarCentavos(itens.map((item) => subtotalCentavos(item.quantidadeMilesimos, item.preco)));
    if (total <= 0n) throw validacao('Informe um valor total maior que zero para a venda.');
    const sequencia = await cliente.query('UPDATE empresas SET proximo_numero_os=proximo_numero_os+1,atualizado_em=now() WHERE id=$1 RETURNING proximo_numero_os-1 numero', [empresaId]);
    const inserida = await cliente.query(`INSERT INTO ordens_servico(empresa_id,numero_interno,cliente_id,descricao,valor_servico_centavos,valor_total_centavos,servico_gratuito,status,tipo_atendimento)
      VALUES($1,$2,$3,$4,0,$5,false,'NOVO','VENDA') RETURNING id`, [empresaId, sequencia.rows[0].numero, dados.clienteId, dados.descricao, total.toString()]);
    for (const item of itens) {
      await cliente.query(`INSERT INTO itens_venda(empresa_id,venda_id,produto_id,unidade_equipamento_id,tipo_item,descricao,unidade,quantidade,valor_unitario_centavos,subtotal_centavos,posicao)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [empresaId, inserida.rows[0].id, item.produto.id, item.unidadeEquipamentoId, item.tipo, item.descricao, item.produto.unidade, milesimosParaDecimal(item.quantidadeMilesimos), item.preco.toString(), subtotalCentavos(item.quantidadeMilesimos, item.preco).toString(), item.posicao]);
      if (item.tipo === 'EQUIPAMENTO_REVENDA') await cliente.query("UPDATE unidades_equipamento SET situacao='RESERVADA_VENDA',atualizado_em=now() WHERE empresa_id=$1 AND id=$2", [empresaId, item.unidadeEquipamentoId]);
    }
    await sincronizarReservas(cliente, empresaId, inserida.rows[0].id, itens.filter((item) => item.tipo === 'PECA').map((item) => ({ pecaId:item.produto.id, quantidadeMilesimos:item.quantidadeMilesimos })));
    return linhaVenda(await carregarVenda(cliente, empresaId, inserida.rows[0].id));
  }, { isolamento:'SERIALIZABLE', repeticoes:2 });
}

export async function listarVendas(pool, empresaId) {
  const { rows } = await pool.query("SELECT id FROM ordens_servico WHERE empresa_id=$1 AND tipo_atendimento='VENDA' ORDER BY data_abertura DESC", [empresaId]);
  return Promise.all(rows.map(async ({ id }) => linhaVenda(await carregarVenda(pool, empresaId, id))));
}
export async function obterVenda(pool, empresaId, id) { return linhaVenda(await carregarVenda(pool, empresaId, id)); }

export async function concluirVenda(pool, empresaId, vendaId) {
  return emTransacao(pool, async (cliente) => {
    const venda = await carregarVenda(cliente, empresaId, vendaId, { bloquear:true });
    if (venda.data_conclusao) return linhaVenda(venda);
    if (venda.status === 'CANCELADA') throw conflito('Uma venda cancelada não pode ser concluída.');
    await consumirReservas(cliente, empresaId, vendaId);
    for (const item of venda.itens.filter((item) => item.tipo_item === 'PECA')) {
      const custo = await cliente.query("SELECT custo_unitario_centavos FROM movimentacoes_estoque WHERE empresa_id=$1 AND ordem_id=$2 AND produto_id=$3 AND tipo='CONSUMO_OS' ORDER BY data_hora DESC LIMIT 1", [empresaId, vendaId, item.produto_id]);
      if (!custo.rows[0]) throw conflito('A baixa histórica da peça não foi encontrada.');
      await cliente.query("UPDATE itens_venda SET custo_historico_centavos=$3,situacao='VENDIDO',atualizado_em=now() WHERE empresa_id=$1 AND id=$2", [empresaId, item.id, custo.rows[0].custo_unitario_centavos]);
    }
    for (const item of venda.itens.filter((item) => item.tipo_item === 'EQUIPAMENTO_REVENDA')) {
      const resultado = await cliente.query("UPDATE unidades_equipamento SET situacao='VENDIDA',atualizado_em=now() WHERE empresa_id=$1 AND id=$2 AND situacao='RESERVADA_VENDA'", [empresaId, item.unidade_equipamento_id]);
      if (!resultado.rowCount) throw conflito('A unidade de equipamento não está mais reservada para esta venda.');
      await cliente.query("UPDATE itens_venda SET situacao='VENDIDO',atualizado_em=now() WHERE empresa_id=$1 AND id=$2", [empresaId, item.id]);
    }
    if (process.env.NODE_ENV === 'test' && process.env.TEST_VENDA_FAIL_AFTER_CONSUMO === '1') throw new Error('Falha controlada de venda após consumo.');
    await cliente.query("UPDATE ordens_servico SET status='CONCLUIDA',data_conclusao=now(),versao=versao+1,atualizado_em=now() WHERE empresa_id=$1 AND id=$2", [empresaId, vendaId]);
    return linhaVenda(await carregarVenda(cliente, empresaId, vendaId));
  }, { isolamento:'SERIALIZABLE', repeticoes:2 });
}

export async function cancelarVenda(pool, empresaId, vendaId, motivo) {
  return emTransacao(pool, async (cliente) => {
    const venda = await carregarVenda(cliente, empresaId, vendaId, { bloquear:true });
    if (venda.data_conclusao) throw conflito('Venda concluída não pode ser cancelada sem o fluxo próprio de devolução pós-venda.');
    if (venda.status === 'CANCELADA') return linhaVenda(venda);
    await liberarReservas(cliente, empresaId, vendaId);
    await cliente.query("UPDATE unidades_equipamento SET situacao='DISPONIVEL',atualizado_em=now() WHERE empresa_id=$1 AND id IN (SELECT unidade_equipamento_id FROM itens_venda WHERE empresa_id=$1 AND venda_id=$2 AND tipo_item='EQUIPAMENTO_REVENDA' AND situacao='RESERVADO')", [empresaId, vendaId]);
    await cliente.query("UPDATE itens_venda SET situacao='CANCELADO',atualizado_em=now() WHERE empresa_id=$1 AND venda_id=$2", [empresaId, vendaId]);
    await cliente.query("UPDATE ordens_servico SET status='CANCELADA',data_cancelamento=now(),motivo_cancelamento=$3,versao=versao+1,atualizado_em=now() WHERE empresa_id=$1 AND id=$2", [empresaId, vendaId, motivo]);
    return linhaVenda(await carregarVenda(cliente, empresaId, vendaId));
  }, { isolamento:'SERIALIZABLE', repeticoes:2 });
}

export async function prepararUnidadeRevenda(pool, empresaId, dados) {
  return emTransacao(pool, async (cliente) => {
    const unidade = (await cliente.query("SELECT * FROM unidades_equipamento WHERE empresa_id=$1 AND id=$2 FOR UPDATE", [empresaId, dados.unidadeEquipamentoId])).rows[0];
    if (!unidade || unidade.situacao !== 'DISPONIVEL') throw conflito('A unidade não está disponível para preparação.');
    if (dados.chaveIdempotencia) { const anterior = await cliente.query('SELECT id FROM preparacoes_unidade_equipamento WHERE empresa_id=$1 AND chave_idempotencia=$2', [empresaId, dados.chaveIdempotencia]); if (anterior.rows[0]) return { id:anterior.rows[0].id, jaRegistrada:true }; }
    const produto = await produtoPecaAtiva(cliente, empresaId, dados.produtoId);
    const quantidade = paraMilesimos(dados.quantidade, 'a quantidade');
    const saldo = await cliente.query(`SELECT COALESCE(sum(m.quantidade),0)::numeric fisico,COALESCE((SELECT sum(r.quantidade) FROM reservas_estoque r WHERE r.empresa_id=$1 AND r.produto_id=$2 AND r.situacao='RESERVADA'),0)::numeric reservado FROM movimentacoes_estoque m WHERE m.empresa_id=$1 AND m.produto_id=$2`, [empresaId, produto.id]);
    if (Number(saldo.rows[0].fisico) - Number(saldo.rows[0].reservado) < Number(milesimosParaDecimal(quantidade))) throw conflito('Não há estoque disponível para preparar a unidade.');
    const custo = await custoMedioConfiavel(cliente, empresaId, produto.id);
    const preparado = await cliente.query('INSERT INTO preparacoes_unidade_equipamento(empresa_id,unidade_equipamento_id,produto_id,quantidade,custo_historico_centavos,motivo,chave_idempotencia) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id', [empresaId, unidade.id, produto.id, milesimosParaDecimal(quantidade), custo, dados.motivo, dados.chaveIdempotencia || null]);
    await cliente.query("INSERT INTO movimentacoes_estoque(empresa_id,produto_id,tipo,quantidade,custo_unitario_centavos,observacao) VALUES($1,$2,'PREPARACAO_VENDA',($3::numeric * -1),$4,$5)", [empresaId, produto.id, milesimosParaDecimal(quantidade), custo, `Preparação da unidade ${unidade.identificacao_interna}: ${dados.motivo}`]);
    return { id:preparado.rows[0].id, jaRegistrada:false, custoUnitario:deCentavos(custo), custoTotal:deCentavos(BigInt(custo) * quantidade / 1000n) };
  }, { isolamento:'SERIALIZABLE', repeticoes:2 });
}
