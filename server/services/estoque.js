import { paraCentavos, paraMilesimos, milesimosParaDecimal } from '../domain/financeiro.js';
import { conflito, validacao } from '../errors.js';
import { auditar } from './audit.js';

const emMilesimos = (valor) => {
  const texto = String(valor).trim();
  if (/^[+-]?0(?:[.,]0+)?$/.test(texto)) return 0n;
  return paraMilesimos(texto, 'a quantidade');
};

export async function controleEstoqueAtivo(cliente, empresaId) {
  const r = await cliente.query('SELECT controle_estoque_ativo FROM configuracoes_empresa WHERE empresa_id=$1', [empresaId]);
  return Boolean(r.rows[0]?.controle_estoque_ativo);
}

async function saldo(cliente, empresaId, produtoId) {
  const r = await cliente.query(`SELECT COALESCE(sum(quantidade),0)::text AS fisico,
    COALESCE((SELECT sum(quantidade) FROM reservas_estoque WHERE empresa_id=$1 AND produto_id=$2 AND situacao='RESERVADA'),0)::text AS reservado
    FROM movimentacoes_estoque WHERE empresa_id=$1 AND produto_id=$2`, [empresaId, produtoId]);
  return { fisico: emMilesimos(r.rows[0].fisico), reservado: emMilesimos(r.rows[0].reservado) };
}

export async function disponibilidade(cliente, empresaId, produtoId) {
  const atual = await saldo(cliente, empresaId, produtoId);
  return { fisico: milesimosParaDecimal(atual.fisico), reservado: milesimosParaDecimal(atual.reservado), disponivel: milesimosParaDecimal(atual.fisico - atual.reservado) };
}

export async function sincronizarReservas(cliente, empresaId, ordemId, itens) {
  if (!await controleEstoqueAtivo(cliente, empresaId)) return;
  const desejadas = new Map();
  for (const item of itens.filter((item) => item.pecaId)) desejadas.set(item.pecaId, (desejadas.get(item.pecaId) || 0n) + item.quantidadeMilesimos);
  const existentes = await cliente.query("SELECT * FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2 FOR UPDATE", [empresaId, ordemId]);
  for (const [produtoId, quantidade] of [...desejadas].sort(([a], [b]) => a.localeCompare(b))) {
    const produto = (await cliente.query('SELECT nome,tipo_produto,situacao FROM pecas WHERE empresa_id=$1 AND id=$2 FOR UPDATE', [empresaId, produtoId])).rows[0];
    if (!produto || produto.tipo_produto !== 'PECA' || produto.situacao !== 'ATIVA') throw validacao('Somente peças ativas podem ser reservadas.');
    const consumida = existentes.rows.find((item) => item.produto_id === produtoId && item.situacao === 'CONSUMIDA');
    if (consumida) {
      if (quantidade !== emMilesimos(consumida.quantidade)) throw conflito('Uma peça já aplicada não pode ter sua quantidade alterada. Registre uma devolução antes de editar a OS.');
      continue;
    }
    const propria = existentes.rows.find((item) => item.produto_id === produtoId && item.situacao === 'RESERVADA');
    const liberada = existentes.rows.find((item) => item.produto_id === produtoId && item.situacao === 'LIBERADA');
    const atual = await saldo(cliente, empresaId, produtoId);
    const disponivel = atual.fisico - (atual.reservado - (propria ? emMilesimos(propria.quantidade) : 0n));
    if (quantidade > disponivel) throw conflito(`${produto.nome}: solicitada ${milesimosParaDecimal(quantidade)}, disponível ${milesimosParaDecimal(disponivel)}.`);
    if (propria) await cliente.query('UPDATE reservas_estoque SET quantidade=$3,atualizado_em=now() WHERE empresa_id=$1 AND id=$2', [empresaId, propria.id, milesimosParaDecimal(quantidade)]);
    else if (liberada) await cliente.query("UPDATE reservas_estoque SET quantidade=$3,situacao='RESERVADA',atualizado_em=now() WHERE empresa_id=$1 AND id=$2", [empresaId, liberada.id, milesimosParaDecimal(quantidade)]);
    else await cliente.query('INSERT INTO reservas_estoque(empresa_id,ordem_id,produto_id,quantidade) VALUES($1,$2,$3,$4)', [empresaId, ordemId, produtoId, milesimosParaDecimal(quantidade)]);
  }
  for (const reserva of existentes.rows) {
    if (reserva.situacao === 'CONSUMIDA' && !desejadas.has(reserva.produto_id)) throw conflito('Uma peça já aplicada não pode ser removida da OS. Registre uma devolução antes de editar.');
    if (reserva.situacao === 'RESERVADA' && !desejadas.has(reserva.produto_id)) await cliente.query("UPDATE reservas_estoque SET situacao='LIBERADA',atualizado_em=now() WHERE empresa_id=$1 AND id=$2", [empresaId, reserva.id]);
  }
}

export async function reservarItensExistentesDaOrdem(cliente, empresaId, ordemId) {
  if (!await controleEstoqueAtivo(cliente, empresaId)) throw conflito('Ative o controle de estoque antes de revisar reservas de OS antigas.');
  const itens = await cliente.query('SELECT peca_id,quantidade FROM itens_ordem WHERE empresa_id=$1 AND ordem_id=$2 AND peca_id IS NOT NULL', [empresaId, ordemId]);
  await sincronizarReservas(cliente, empresaId, ordemId, itens.rows.map((item) => ({ pecaId: item.peca_id, quantidadeMilesimos: emMilesimos(item.quantidade) })));
}

export async function consumirReservas(cliente, empresaId, ordemId) {
  const reservas = await cliente.query(`SELECT r.*,p.nome FROM reservas_estoque r JOIN pecas p ON p.empresa_id=r.empresa_id AND p.id=r.produto_id
    WHERE r.empresa_id=$1 AND r.ordem_id=$2 AND r.situacao='RESERVADA' FOR UPDATE`, [empresaId, ordemId]);
  for (const reserva of reservas.rows) {
    const custo = await cliente.query(`SELECT
      round(sum(quantidade*custo_unitario_centavos)/NULLIF(sum(quantidade),0))::bigint::text AS custo,
      bool_or(quantidade > 0 AND custo_unitario_centavos IS NULL) AS possui_custo_desconhecido
      FROM movimentacoes_estoque WHERE empresa_id=$1 AND produto_id=$2`, [empresaId, reserva.produto_id]);
    if (custo.rows[0].custo === null || custo.rows[0].possui_custo_desconhecido) throw conflito(`${reserva.nome} não possui custo confiável; informe o custo do saldo inicial antes de consumir.`);
    await cliente.query(`INSERT INTO movimentacoes_estoque(empresa_id,produto_id,ordem_id,tipo,quantidade,custo_unitario_centavos,observacao)
      VALUES($1,$2,$3,'CONSUMO_OS',($4::numeric * -1),$5,'Consumo em OS')`, [empresaId, reserva.produto_id, ordemId, reserva.quantidade, custo.rows[0].custo]);
    if (process.env.NODE_ENV === 'test' && process.env.TEST_ESTOQUE_FAIL_AFTER_MOVIMENTO === '1') throw new Error('Falha controlada de estoque após movimentação.');
    await cliente.query("UPDATE reservas_estoque SET situacao='CONSUMIDA',atualizado_em=now() WHERE empresa_id=$1 AND id=$2", [empresaId, reserva.id]);
    await cliente.query('UPDATE itens_ordem SET custo_estoque_centavos=$3 WHERE empresa_id=$1 AND ordem_id=$2 AND peca_id=$4', [empresaId, ordemId, custo.rows[0].custo, reserva.produto_id]);
  }
}

export async function liberarReservas(cliente, empresaId, ordemId) {
  await cliente.query("UPDATE reservas_estoque SET situacao='LIBERADA',atualizado_em=now() WHERE empresa_id=$1 AND ordem_id=$2 AND situacao='RESERVADA'", [empresaId, ordemId]);
}

export async function devolverConsumo(cliente, empresaId, responsavelId, dados) {
  const { reservaId, quantidade, motivo, aptaParaReutilizacao, chaveIdempotencia } = dados;
  if (aptaParaReutilizacao !== true) throw validacao('Confirme que a peça está apta para reutilização antes de devolvê-la ao estoque. Peças danificadas não retornam por esta ação.');
  const reserva = (await cliente.query("SELECT * FROM reservas_estoque WHERE empresa_id=$1 AND id=$2 AND situacao='CONSUMIDA' FOR UPDATE", [empresaId, reservaId])).rows[0];
  if (!reserva) throw validacao('Selecione um consumo válido.');
  if (chaveIdempotencia) {
    const anterior = await cliente.query('SELECT id FROM devolucoes_estoque WHERE empresa_id=$1 AND chave_idempotencia=$2', [empresaId, chaveIdempotencia]);
    if (anterior.rows[0]) return { id: anterior.rows[0].id, jaRegistrada: true };
  }
  const devolvida = paraMilesimos(quantidade, 'a quantidade devolvida');
  const ja = await cliente.query('SELECT COALESCE(sum(quantidade),0)::text AS total FROM devolucoes_estoque WHERE empresa_id=$1 AND reserva_id=$2', [empresaId, reservaId]);
  if (devolvida + emMilesimos(ja.rows[0].total) > emMilesimos(reserva.quantidade)) throw conflito('A devolução ultrapassa a quantidade consumida.');
  const custo = (await cliente.query('SELECT custo_estoque_centavos FROM itens_ordem WHERE empresa_id=$1 AND ordem_id=$2 AND peca_id=$3 AND custo_estoque_centavos IS NOT NULL LIMIT 1', [empresaId, reserva.ordem_id, reserva.produto_id])).rows[0]?.custo_estoque_centavos;
  if (!custo) throw conflito('O custo histórico deste consumo não está disponível.');
  const registro = await cliente.query('INSERT INTO devolucoes_estoque(empresa_id,reserva_id,quantidade,motivo,chave_idempotencia) VALUES($1,$2,$3,$4,$5) RETURNING id', [empresaId, reservaId, milesimosParaDecimal(devolvida), motivo, chaveIdempotencia || null]);
  await cliente.query(`INSERT INTO movimentacoes_estoque(empresa_id,produto_id,ordem_id,tipo,quantidade,custo_unitario_centavos,observacao)
    VALUES($1,$2,$3,'DEVOLUCAO_OS',$4,$5,$6)`, [empresaId, reserva.produto_id, reserva.ordem_id, milesimosParaDecimal(devolvida), custo, motivo]);
  await auditar(cliente, { ator: responsavelId, acao: 'ESTOQUE_PECA_DEVOLVIDA', alvoTipo: 'RESERVA_ESTOQUE', alvoId: reservaId, detalhes: { aptaParaReutilizacao: true } });
  return { id: registro.rows[0].id, jaRegistrada: false };
}

export async function regularizarEstoque(cliente, empresaId, responsavelId, dados) {
  const quantidade = paraMilesimos(dados.quantidade, 'a quantidade inicial');
  const custo = dados.custoUnitario === undefined || dados.custoUnitario === null || dados.custoUnitario === '' ? null : paraCentavos(dados.custoUnitario, 'o custo unitário', { positivo: true });
  const produto = (await cliente.query("SELECT tipo_produto,situacao FROM pecas WHERE empresa_id=$1 AND id=$2 FOR UPDATE", [empresaId, dados.produtoId])).rows[0];
  if (!produto || produto.tipo_produto !== 'PECA' || produto.situacao !== 'ATIVA') throw validacao('Selecione uma peça ativa da empresa.');
  if (dados.chaveIdempotencia) {
    const anterior = await cliente.query('SELECT id FROM regularizacoes_estoque WHERE empresa_id=$1 AND chave_idempotencia=$2', [empresaId, dados.chaveIdempotencia]);
    if (anterior.rows[0]) return anterior.rows[0].id;
  }
  const registro = await cliente.query(`INSERT INTO regularizacoes_estoque(empresa_id,produto_id,quantidade,custo_unitario_centavos,motivo,responsavel_id,data_hora,chave_idempotencia)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [empresaId, dados.produtoId, milesimosParaDecimal(quantidade), custo?.toString() || null, dados.motivo, responsavelId, dados.dataHora, dados.chaveIdempotencia || null]);
  const movimento = await cliente.query(`INSERT INTO movimentacoes_estoque(empresa_id,produto_id,tipo,quantidade,custo_unitario_centavos,data_hora,observacao)
    VALUES($1,$2,'REGULARIZACAO_INICIAL',$3,$4,$5,$6) RETURNING id`, [empresaId, dados.produtoId, milesimosParaDecimal(quantidade), custo?.toString() || null, dados.dataHora, dados.motivo]);
  await cliente.query('UPDATE regularizacoes_estoque SET movimentacao_id=$3 WHERE empresa_id=$1 AND id=$2', [empresaId, registro.rows[0].id, movimento.rows[0].id]);
  return registro.rows[0].id;
}

export async function complementarCustoRegularizacao(cliente, empresaId, responsavelId, regularizacaoId, custoUnitario, motivo) {
  const custo = paraCentavos(custoUnitario, 'o custo unitário', { positivo: true });
  const regularizacao = (await cliente.query(
    'SELECT * FROM regularizacoes_estoque WHERE empresa_id=$1 AND id=$2 FOR UPDATE',
    [empresaId, regularizacaoId]
  )).rows[0];
  if (!regularizacao) throw validacao('Regularização não encontrada.');
  if (regularizacao.custo_unitario_centavos !== null) throw conflito('Esta regularização já possui custo informado.');
  if (!regularizacao.movimentacao_id) throw conflito('Esta regularização antiga não possui vínculo rastreável para complementação. Regularize o custo por ajuste auditável.');
  const movimento = (await cliente.query(
    `SELECT id FROM movimentacoes_estoque
     WHERE empresa_id=$1 AND id=$2 AND produto_id=$3 AND tipo='REGULARIZACAO_INICIAL' AND custo_unitario_centavos IS NULL
     FOR UPDATE`,
    [empresaId, regularizacao.movimentacao_id, regularizacao.produto_id]
  )).rows[0];
  if (!movimento) throw conflito('O vínculo da regularização não está elegível para complementação de custo.');
  await cliente.query('UPDATE regularizacoes_estoque SET custo_unitario_centavos=$3 WHERE empresa_id=$1 AND id=$2', [empresaId, regularizacaoId, custo.toString()]);
  await cliente.query('UPDATE movimentacoes_estoque SET custo_unitario_centavos=$3 WHERE empresa_id=$1 AND id=$2', [empresaId, movimento.id, custo.toString()]);
  await cliente.query(
    `INSERT INTO complementacoes_custo_estoque(empresa_id,regularizacao_id,custo_unitario_centavos,motivo,responsavel_id)
     VALUES($1,$2,$3,$4,$5)`,
    [empresaId, regularizacaoId, custo.toString(), motivo, responsavelId]
  );
  await auditar(cliente, { ator: responsavelId, acao: 'ESTOQUE_CUSTO_COMPLEMENTADO', alvoTipo: 'REGULARIZACAO_ESTOQUE', alvoId: regularizacaoId, detalhes: { custoInformado: true } });
}
