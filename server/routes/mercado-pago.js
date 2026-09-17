import express from 'express';
import { z } from 'zod';
import { rota } from '../middleware/async.js';
import { concluirOAuth, configurarConexao, desconectar, iniciarOAuth, obterConexao, sincronizar } from '../services/mercado-pago.js';

export function criarRotasMercadoPago({ pool, config, auth, fetchImpl }) {
  const router=express.Router();
  router.get('/mercado-pago/callback', rota(async(req,res)=>{ await concluirOAuth(pool,config,{state:z.string().min(32).parse(req.query.state),code:z.string().min(1).parse(req.query.code),fetchImpl}); res.redirect(`${config.origem}/conciliacao?mercadoPago=conectado`); }));
  router.use(auth.exigirUsuario,auth.exigirEmpresa,auth.exigirResponsavel);
  router.get('/mercado-pago/conexao',rota(async(req,res)=>res.json(await obterConexao(pool,req.empresa.id))));
  router.post('/mercado-pago/conectar',rota(async(req,res)=>res.json(await iniciarOAuth(pool,config,req.empresa.id,req.usuario.id,z.object({contaFinanceiraId:z.string().uuid()}).strict().parse(req.body).contaFinanceiraId))));
  router.put('/mercado-pago/configuracao',rota(async(req,res)=>res.json(await configurarConexao(pool,req.empresa.id,z.object({conciliacaoAutomaticaAtiva:z.boolean()}).strict().parse(req.body)))));
  router.post('/mercado-pago/desconectar',rota(async(req,res)=>res.json(await desconectar(pool,req.empresa.id))));
  router.post('/mercado-pago/sincronizar',rota(async(req,res)=>res.json(await sincronizar(pool,config,req.empresa.id,req.usuario.id,{fetchImpl}))));
  return router;
}
