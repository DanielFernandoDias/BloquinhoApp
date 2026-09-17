import express from 'express';
import { z } from 'zod';
import { rota } from '../middleware/async.js';
import { naoEncontrado } from '../errors.js';
import { confirmarConciliacao, confirmarGrupoConciliacao, criarConta, desfazerConciliacao, desfazerGrupoConciliacao, importarArquivo, listarContas, listarExtratoConciliado, listarLancamentosAgrupados, listarPendentes, previsualizarArquivo } from '../services/conciliacao.js';

const uuid = z.string().uuid();
const arquivo = z.object({ contaId: uuid, origem: z.enum(['OFX','CSV']), conteudo: z.string().min(1).max(5 * 1024 * 1024), nomeArquivo: z.string().trim().min(1).max(300), mapeamento: z.object({ data:z.string().optional(), descricao:z.string().optional(), valor:z.string().optional(), credito:z.string().optional(), debito:z.string().optional(), identificador:z.string().optional(), linhaCabecalho:z.coerce.number().int().min(1).max(5000).optional(), delimitador:z.enum(['AUTO','VIRGULA','PONTO_VIRGULA','TAB']).optional(), formatoData:z.enum(['AUTO','DD/MM/AAAA','DD-MM-AAAA','AAAA-MM-DD']).optional() }).strict().optional().default({}) }).strict();
const conta = z.object({ nome:z.string().trim().min(1).max(200), situacao:z.enum(['ATIVA','INATIVA']).optional().default('ATIVA'), conciliacaoAtiva:z.boolean().optional().default(true) }).strict();
const dataFiltro = z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional().default('');
const consulta = z.object({ contaId:uuid, inicio:dataFiltro, fim:dataFiltro, pagina:z.coerce.number().int().min(1).max(100000).default(1), porPagina:z.coerce.number().int().refine((n)=>[10,15,20].includes(n), 'Escolha 10, 15 ou 20 registros por página.').default(10) }).refine((d)=>!d.inicio || !d.fim || d.inicio<=d.fim,'A data inicial não pode ser posterior à final.');

export function criarRotasConciliacao({ pool, auth }) {
  const router = express.Router(); router.use(auth.exigirUsuario, auth.exigirEmpresa, auth.exigirResponsavel);
  router.get('/conciliacao/contas', rota(async (req,res) => res.json(await listarContas(pool,req.empresa.id))));
  router.post('/conciliacao/contas', rota(async (req,res) => res.status(201).json(await criarConta(pool,req.empresa.id,conta.parse(req.body)))));
  router.put('/conciliacao/contas/:id', rota(async (req,res) => { const dados=conta.parse(req.body); const resultado=await pool.query('UPDATE contas_financeiras SET nome=$3,situacao=$4,conciliacao_ativa=$5 WHERE empresa_id=$1 AND id=$2 RETURNING id,nome,moeda,situacao,conciliacao_ativa AS "conciliacaoAtiva"',[req.empresa.id,uuid.parse(req.params.id),dados.nome,dados.situacao,dados.conciliacaoAtiva]); if(!resultado.rows[0]) throw naoEncontrado('Conta financeira não encontrada.'); res.json(resultado.rows[0]); }));
  router.post('/conciliacao/preview', rota(async (req,res) => res.json(await previsualizarArquivo(pool,req.empresa.id,arquivo.parse(req.body)))));
  router.post('/conciliacao/importacoes', rota(async (req,res) => res.status(201).json(await importarArquivo(pool,req.empresa.id,req.usuario.id,arquivo.parse(req.body)))));
  router.get('/conciliacao/transacoes', rota(async (req,res) => { const dados=consulta.parse(req.query); res.json(await listarPendentes(pool,req.empresa.id,dados.contaId,dados)); }));
  router.get('/conciliacao/extrato', rota(async (req,res) => res.json(await listarExtratoConciliado(pool,req.empresa.id,{inicio:dataFiltro.parse(req.query.inicio),fim:dataFiltro.parse(req.query.fim)}))));
  router.post('/conciliacao/confirmacoes', rota(async (req,res) => res.status(201).json(await confirmarConciliacao(pool,req.empresa.id,req.usuario.id,z.object({transacaoId:uuid,lancamentoId:uuid,tipoLancamento:z.enum(['DESPESA','RECEBIMENTO'])}).strict().parse(req.body)))));
  router.get('/conciliacao/transacoes/:id/lancamentos-agrupados', rota(async (req,res) => res.json(await listarLancamentosAgrupados(pool,req.empresa.id,uuid.parse(req.params.id)))));
  router.post('/conciliacao/grupos', rota(async (req,res) => { const dados=z.object({transacaoId:uuid,itens:z.array(z.object({lancamentoId:uuid,tipoLancamento:z.enum(['DESPESA','RECEBIMENTO'])}).strict()).min(2).max(100)}).strict().parse(req.body); res.status(201).json(await confirmarGrupoConciliacao(pool,req.empresa.id,req.usuario.id,dados)); }));
  router.post('/conciliacao/grupos/:id/desfazer', rota(async (req,res) => res.json(await desfazerGrupoConciliacao(pool,req.empresa.id,req.usuario.id,uuid.parse(req.params.id),z.object({motivo:z.string().trim().max(1000).optional().default('')}).strict().parse(req.body || {}).motivo))));
  router.post('/conciliacao/confirmacoes/:id/desfazer', rota(async (req,res) => res.json(await desfazerConciliacao(pool,req.empresa.id,req.usuario.id,uuid.parse(req.params.id),z.object({motivo:z.string().trim().max(1000).optional().default('')}).strict().parse(req.body || {}).motivo))));
  return router;
}
