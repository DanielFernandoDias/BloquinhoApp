import express from 'express';
import { z } from 'zod';
import { rota } from '../middleware/async.js';
import { cancelarVenda, concluirVenda, criarVenda, listarVendas, obterVenda, prepararUnidadeRevenda } from '../services/vendas.js';
import { naoEncontrado } from '../errors.js';
import { deCentavos } from '../domain/financeiro.js';

const uuid = z.string().uuid();
const dinheiro = z.union([z.string(), z.number()]);
const texto = (maximo = 1000) => z.string().trim().max(maximo).optional().default('');
const itemVenda = z.discriminatedUnion('tipo', [
  z.object({ tipo:z.literal('PECA'), produtoId:uuid, quantidade:dinheiro, valorUnitario:dinheiro, descricao:texto(500) }).strict(),
  z.object({ tipo:z.literal('EQUIPAMENTO_REVENDA'), unidadeEquipamentoId:uuid, valorUnitario:dinheiro, descricao:texto(500) }).strict(),
]);
const vendaSchema = z.object({ clienteId:uuid, descricao:z.string().trim().min(1).max(1000), itens:z.array(itemVenda).min(1).max(200) }).strict();
const preparacaoSchema = z.object({ produtoId:uuid, quantidade:dinheiro, motivo:z.string().trim().min(1).max(1000), chaveIdempotencia:z.string().trim().min(8).max(200).optional() }).strict();

export function criarRotasVendas({ pool, auth }) {
  const router = express.Router();
  router.use(auth.exigirUsuario, auth.exigirEmpresa, auth.exigirResponsavel);
  router.get('/vendas', rota(async (req, res) => res.json(await listarVendas(pool, req.empresa.id))));
  router.post('/vendas', rota(async (req, res) => res.status(201).json(await criarVenda(pool, req.empresa.id, vendaSchema.parse(req.body)))));
  router.get('/vendas/:id', rota(async (req, res) => res.json(await obterVenda(pool, req.empresa.id, uuid.parse(req.params.id)))));
  router.post('/vendas/:id/concluir', rota(async (req, res) => res.json(await concluirVenda(pool, req.empresa.id, uuid.parse(req.params.id)))));
  router.post('/vendas/:id/cancelar', rota(async (req, res) => { const dados=z.object({ motivo:texto(1000) }).strict().parse(req.body); res.json(await cancelarVenda(pool, req.empresa.id, uuid.parse(req.params.id), dados.motivo)); }));
  router.get('/unidades-equipamento/:id/preparacoes', rota(async (req, res) => {
    const unidadeId=uuid.parse(req.params.id);
    const unidade=await pool.query('SELECT id FROM unidades_equipamento WHERE empresa_id=$1 AND id=$2', [req.empresa.id, unidadeId]);
    if (!unidade.rows[0]) throw naoEncontrado('Unidade de equipamento não encontrada.');
    const resultado=await pool.query(`SELECT pr.id,pr.quantidade,pr.custo_historico_centavos,pr.motivo,pr.criado_em,p.nome produto_nome
      FROM preparacoes_unidade_equipamento pr JOIN pecas p ON p.empresa_id=pr.empresa_id AND p.id=pr.produto_id
      WHERE pr.empresa_id=$1 AND pr.unidade_equipamento_id=$2 ORDER BY pr.criado_em DESC`, [req.empresa.id, unidadeId]);
    res.json(resultado.rows.map((item)=>({ id:item.id,produtoNome:item.produto_nome,quantidade:String(item.quantidade),custoHistorico:item.custo_historico_centavos===null?null:deCentavos(item.custo_historico_centavos),motivo:item.motivo,dataHora:item.criado_em })));
  }));
  router.post('/unidades-equipamento/:id/preparacoes', rota(async (req, res) => res.status(201).json(await prepararUnidadeRevenda(pool, req.empresa.id, { ...preparacaoSchema.parse(req.body), unidadeEquipamentoId:uuid.parse(req.params.id) }))));
  return router;
}
