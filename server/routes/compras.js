import express from 'express';
import { z } from 'zod';
import { rota } from '../middleware/async.js';
import { cancelarCompra, confirmarCompra, criarCompra, listarCompras, listarEstoque, obterCompra, registrarPagamentoCompra, atualizarCompra } from '../services/compras.js';

const uuid = z.string().uuid();
const texto = (maximo = 3000) => z.string().trim().max(maximo).optional().default('');
const valor = z.union([z.string(), z.number()]);
const dataCompra = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Informe a data da compra.');
const dataHora = z.string().trim().refine((item) => /(?:Z|[+-]\d{2}:\d{2})$/i.test(item) && !Number.isNaN(new Date(item).getTime()), 'Informe a data e hora com fuso horário.').transform((item) => new Date(item).toISOString());
const itemCompra = z.object({ produtoId: uuid, categoriaDespesaId: uuid, quantidade: valor, custoUnitario: valor }).strict();
const compraSchema = z.object({ fornecedorId: uuid, dataCompra, numeroDocumento: texto(200), observacao: texto(), itens: z.array(itemCompra).min(1).max(200) }).strict();
const pagamentoSchema = z.object({ fornecedorId: uuid, valor, dataHora, formaPagamento: z.string().trim().min(1).max(100), observacao: texto(), chaveIdempotencia: z.string().trim().min(8).max(200).optional(), alocacoes: z.array(z.object({ compraId: uuid, valor }).strict()).min(1).max(100) }).strict();

export function criarRotasCompras({ pool, auth }) {
  const router = express.Router();
  router.use(auth.exigirUsuario, auth.exigirEmpresa, auth.exigirResponsavel);

  router.get('/compras', rota(async (req, res) => res.json(await listarCompras(pool, req.empresa.id))));
  router.post('/compras', rota(async (req, res) => res.status(201).json(await criarCompra(pool, req.empresa.id, compraSchema.parse(req.body)))));
  router.get('/compras/:id', rota(async (req, res) => res.json(await obterCompra(pool, req.empresa.id, uuid.parse(req.params.id)))));
  router.put('/compras/:id', rota(async (req, res) => res.json(await atualizarCompra(pool, req.empresa.id, uuid.parse(req.params.id), compraSchema.parse(req.body)))));
  router.post('/compras/:id/confirmar', rota(async (req, res) => res.json(await confirmarCompra(pool, req.empresa.id, uuid.parse(req.params.id)))));
  router.post('/compras/:id/cancelar', rota(async (req, res) => res.json(await cancelarCompra(pool, req.empresa.id, uuid.parse(req.params.id)))));
  router.post('/pagamentos-compras', rota(async (req, res) => res.status(201).json(await registrarPagamentoCompra(pool, req.empresa.id, pagamentoSchema.parse(req.body)))));
  router.get('/estoque', rota(async (req, res) => res.json(await listarEstoque(pool, req.empresa.id))));
  return router;
}
