import express from 'express';
import { z } from 'zod';
import { emTransacao } from '../db.js';
import { deCentavos, milesimosParaDecimal, paraCentavos, paraMilesimos } from '../domain/financeiro.js';
import { conflito, naoEncontrado, validacao } from '../errors.js';
import { rota } from '../middleware/async.js';
import {
  calcularSubtotal, carregarOrdens, exigirClienteDaEmpresa, exigirOrdemAberta, inserirItens,
  linhaGarantia, linhaRecebimento, registrarRecebimentoTransacional, totalItens, verificarVersao,
} from '../services/operacional.js';

const uuid = z.string().uuid();
const texto = (maximo = 2000) => z.string().trim().max(maximo).optional().default('');
const dataIso = z.string().trim()
  .refine((valor) => /(?:Z|[+-]\d{2}:\d{2})$/i.test(valor) && !Number.isNaN(new Date(valor).getTime()), 'Informe a data e hora com fuso horário.')
  .transform((valor) => new Date(valor).toISOString());
const unidade = z.enum(['UNIDADE', 'METRO', 'QUILOGRAMA']);
const statusAberto = z.enum(['NOVO', 'AGENDADO', 'EM_ANDAMENTO', 'AGUARDANDO_PECA']);
const categorias = [
  'Peças e materiais', 'Combustível e deslocamento', 'Ferramentas e manutenção',
  'Serviços de terceiros', 'Aluguel e estrutura', 'Água, energia, telefone e internet',
  'Taxas e impostos', 'Pró-labore', 'Outras despesas',
];

const itemSchema = z.object({
  id: uuid.optional(), pecaId: uuid.nullish(), nome: z.string().trim().min(1).max(300), codigo: texto(100),
  unidade, quantidade: z.union([z.string(), z.number()]), custoUnitario: z.union([z.string(), z.number()]),
  valorUnitario: z.union([z.string(), z.number()]),
}).strict();

const camposOrdem = {
  clienteId: uuid,
  descricao: z.string().trim().min(1).max(1000),
  equipamento: texto(200), marca: texto(200), modelo: texto(200), numeroSerie: texto(200), capacidade: texto(200),
  defeitoRelatado: texto(3000), diagnostico: texto(3000), servicoExecutado: texto(3000), observacao: texto(3000),
  observacoesMateriais: texto(3000), endereco: texto(500), valorServico: z.union([z.string(), z.number()]),
  itens: z.array(itemSchema).max(200).optional().default([]), dataAgendada: dataIso.nullish(),
};
const criarOrdemSchema = z.object({ ...camposOrdem, status: z.enum(['NOVO', 'AGENDADO']).optional() }).strict();
const editarOrdemSchema = z.object({ ...camposOrdem, versao: z.number().int().positive().optional() }).strict();

function prepararItens(itens) {
  return itens.map((item) => {
    const quantidadeMilesimos = paraMilesimos(item.quantidade, 'a quantidade');
    const custoCentavos = paraCentavos(item.custoUnitario, 'o custo unitário');
    const valorCentavos = paraCentavos(item.valorUnitario, 'o preço unitário');
    return {
      ...item,
      pecaId: item.pecaId || null,
      quantidadeMilesimos,
      quantidadeDecimal: milesimosParaDecimal(quantidadeMilesimos),
      custoCentavos,
      valorCentavos,
      subtotalCentavos: calcularSubtotal(quantidadeMilesimos, valorCentavos),
    };
  });
}

function camposSqlOrdem(dados) {
  return [
    dados.clienteId, dados.descricao, dados.equipamento, dados.marca, dados.modelo, dados.numeroSerie,
    dados.capacidade, dados.defeitoRelatado, dados.diagnostico, dados.servicoExecutado, dados.observacao,
    dados.observacoesMateriais, dados.endereco, dados.dataAgendada || null,
  ];
}

function validarPeriodo(query) {
  const resultado = z.object({ inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().default(''), fim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().default('') }).parse(query);
  if (resultado.inicio && resultado.fim && resultado.inicio > resultado.fim) throw validacao('A data inicial deve ser anterior à data final.');
  return resultado;
}

export function criarRotasOperacionais({ pool, auth }) {
  const router = express.Router();
  router.use(auth.exigirUsuario, auth.exigirEmpresa);

  router.get('/empresa', rota(async (req, res) => {
    const { rows } = await pool.query(`
      SELECT e.id, e.nome AS empresa_nome, e.documento AS empresa_documento, c.*
        FROM empresas e JOIN configuracoes_empresa c ON c.empresa_id = e.id WHERE e.id = $1
    `, [req.empresa.id]);
    const item = rows[0];
    res.json({ id: item.id, nome: item.nome || item.empresa_nome, documento: item.documento || item.empresa_documento, endereco: item.endereco,
      telefone: item.telefone, chavePix: item.chave_pix, imagemPerfil: item.imagem_perfil, mensagemFeedback: item.mensagem_feedback, termoGarantia: item.termo_garantia });
  }));

  router.put('/empresa', auth.exigirResponsavel, rota(async (req, res) => {
    const dados = z.object({ nome: z.string().trim().min(1).max(160), documento: texto(50), endereco: texto(500), telefone: texto(100), chavePix: texto(300),
      imagemPerfil: z.string().max(2_000_000).optional().default(''), mensagemFeedback: texto(5000), termoGarantia: texto(10000) }).strict().parse(req.body);
    await emTransacao(pool,async(cliente)=>{await cliente.query('UPDATE empresas SET nome=$2,documento=$3,atualizado_em=now() WHERE id=$1',[req.empresa.id,dados.nome,dados.documento]);await cliente.query(`
      UPDATE configuracoes_empresa SET nome=$2, documento=$3, endereco=$4, telefone=$5, chave_pix=$6,
             imagem_perfil=$7, mensagem_feedback=$8, termo_garantia=$9, atualizado_em=now() WHERE empresa_id=$1
    `, [req.empresa.id, dados.nome, dados.documento, dados.endereco, dados.telefone, dados.chavePix, dados.imagemPerfil, dados.mensagemFeedback, dados.termoGarantia]);});
    res.json(dados);
  }));

  router.get('/clientes', rota(async (req, res) => {
    const { rows } = await pool.query(`
      SELECT c.id, c.nome, c.telefone, c.endereco, count(o.id)::integer AS "totalOS"
        FROM clientes c LEFT JOIN ordens_servico o ON o.empresa_id=c.empresa_id AND o.cliente_id=c.id
       WHERE c.empresa_id=$1 GROUP BY c.empresa_id,c.id ORDER BY c.nome
    `, [req.empresa.id]);
    res.json(rows);
  }));

  router.post('/clientes', rota(async (req, res) => {
    const dados = z.object({ nome: z.string().trim().min(1).max(300), telefone: texto(100), endereco: texto(500) }).strict().parse(req.body);
    const { rows } = await pool.query('INSERT INTO clientes (empresa_id,nome,telefone,endereco) VALUES ($1,$2,$3,$4) RETURNING id,nome,telefone,endereco', [req.empresa.id, dados.nome, dados.telefone, dados.endereco]);
    res.status(201).json(rows[0]);
  }));

  router.put('/clientes/:id', rota(async (req, res) => {
    const id = uuid.parse(req.params.id);
    const dados = z.object({ nome: z.string().trim().min(1).max(300), telefone: texto(100), endereco: texto(500) }).strict().parse(req.body);
    const { rows } = await pool.query('UPDATE clientes SET nome=$3,telefone=$4,endereco=$5,atualizado_em=now() WHERE empresa_id=$1 AND id=$2 RETURNING id,nome,telefone,endereco', [req.empresa.id, id, dados.nome, dados.telefone, dados.endereco]);
    if (!rows[0]) throw naoEncontrado('Cliente não encontrado.');
    res.json(rows[0]);
  }));

  router.get('/clientes/:id/historico', rota(async (req, res) => {
    const id = uuid.parse(req.params.id);
    const cliente = await pool.query('SELECT id,nome,telefone,endereco FROM clientes WHERE empresa_id=$1 AND id=$2', [req.empresa.id, id]);
    if (!cliente.rows[0]) throw naoEncontrado('Cliente não encontrado.');
    const ordens = await carregarOrdens(pool, req.empresa.id);
    res.json({ cliente: cliente.rows[0], ordens: ordens.filter((ordem) => ordem.clienteId === id) });
  }));

  router.get('/pecas', rota(async (req, res) => {
    const { rows } = await pool.query('SELECT id,nome,codigo,unidade,custo_centavos,preco_venda_centavos FROM pecas WHERE empresa_id=$1 ORDER BY nome', [req.empresa.id]);
    res.json(rows.map((item) => ({ id:item.id,nome:item.nome,codigo:item.codigo,unidade:item.unidade,custo:deCentavos(item.custo_centavos),precoVenda:deCentavos(item.preco_venda_centavos) })));
  }));

  router.post('/pecas', rota(async (req, res) => {
    const dados = z.object({ nome:z.string().trim().min(1).max(300),codigo:texto(100),unidade,custo:z.union([z.string(),z.number()]),precoVenda:z.union([z.string(),z.number()]) }).strict().parse(req.body);
    const custo = paraCentavos(dados.custo,'o custo'); const preco = paraCentavos(dados.precoVenda,'o preço de venda');
    const { rows } = await pool.query('INSERT INTO pecas (empresa_id,nome,codigo,unidade,custo_centavos,preco_venda_centavos) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,nome,codigo,unidade,custo_centavos,preco_venda_centavos', [req.empresa.id,dados.nome,dados.codigo,dados.unidade,custo.toString(),preco.toString()]);
    const item=rows[0]; res.status(201).json({id:item.id,nome:item.nome,codigo:item.codigo,unidade:item.unidade,custo:deCentavos(item.custo_centavos),precoVenda:deCentavos(item.preco_venda_centavos)});
  }));

  router.put('/pecas/:id', rota(async (req, res) => {
    const id=uuid.parse(req.params.id); const dados=z.object({nome:z.string().trim().min(1).max(300),codigo:texto(100),unidade,custo:z.union([z.string(),z.number()]),precoVenda:z.union([z.string(),z.number()])}).strict().parse(req.body);
    const {rows}=await pool.query('UPDATE pecas SET nome=$3,codigo=$4,unidade=$5,custo_centavos=$6,preco_venda_centavos=$7,atualizado_em=now() WHERE empresa_id=$1 AND id=$2 RETURNING id,nome,codigo,unidade,custo_centavos,preco_venda_centavos',[req.empresa.id,id,dados.nome,dados.codigo,dados.unidade,paraCentavos(dados.custo,'o custo').toString(),paraCentavos(dados.precoVenda,'o preço de venda').toString()]);
    if(!rows[0]) throw naoEncontrado('Peça não encontrada.'); const item=rows[0]; res.json({id:item.id,nome:item.nome,codigo:item.codigo,unidade:item.unidade,custo:deCentavos(item.custo_centavos),precoVenda:deCentavos(item.preco_venda_centavos)});
  }));

  router.delete('/pecas/:id', rota(async(req,res)=>{const id=uuid.parse(req.params.id);const resultado=await pool.query('DELETE FROM pecas WHERE empresa_id=$1 AND id=$2',[req.empresa.id,id]);if(!resultado.rowCount)throw naoEncontrado('Peça não encontrada.');res.status(204).end();}));

  router.get('/ordens', rota(async (req,res)=>{const status=req.query.status?z.enum(['NOVO','AGENDADO','EM_ANDAMENTO','AGUARDANDO_PECA','CONCLUIDA','CANCELADA']).parse(req.query.status):null;res.json(await carregarOrdens(pool,req.empresa.id,{status}));}));
  router.get('/ordens/:id', rota(async(req,res)=>{const ordens=await carregarOrdens(pool,req.empresa.id,{id:uuid.parse(req.params.id)});if(!ordens[0])throw naoEncontrado('Ordem de serviço não encontrada.');res.json(ordens[0]);}));

  router.post('/ordens', rota(async(req,res)=>{
    const dados=criarOrdemSchema.parse(req.body);const itens=prepararItens(dados.itens);const mao=paraCentavos(dados.valorServico,'o valor da mão de obra');const total=mao+totalItens(itens);
    const id=await emTransacao(pool,async(cliente)=>{await exigirClienteDaEmpresa(cliente,req.empresa.id,dados.clienteId);const sequencia=await cliente.query('UPDATE empresas SET proximo_numero_os=proximo_numero_os+1,atualizado_em=now() WHERE id=$1 RETURNING proximo_numero_os-1 AS numero',[req.empresa.id]);const valores=camposSqlOrdem(dados);const {rows}=await cliente.query(`INSERT INTO ordens_servico (empresa_id,numero_interno,cliente_id,descricao,equipamento,marca,modelo,numero_serie,capacidade,defeito_relatado,diagnostico,servico_executado,observacao,observacoes_materiais,endereco,data_agendada,valor_servico_centavos,valor_total_centavos,status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING id`,[req.empresa.id,sequencia.rows[0].numero,...valores,mao.toString(),total.toString(),dados.dataAgendada?'AGENDADO':(dados.status||'NOVO')]);await inserirItens(cliente,req.empresa.id,rows[0].id,itens);return rows[0].id;});
    res.status(201).json((await carregarOrdens(pool,req.empresa.id,{id}))[0]);
  }));

  router.put('/ordens/:id', rota(async(req,res)=>{
    const id=uuid.parse(req.params.id);const dados=editarOrdemSchema.parse(req.body);const itens=prepararItens(dados.itens);const mao=paraCentavos(dados.valorServico,'o valor da mão de obra');const total=mao+totalItens(itens);
    await emTransacao(pool,async(cliente)=>{const atual=await cliente.query('SELECT * FROM ordens_servico WHERE empresa_id=$1 AND id=$2 FOR UPDATE',[req.empresa.id,id]);exigirOrdemAberta(atual.rows[0]);verificarVersao(atual.rows[0],dados.versao);await exigirClienteDaEmpresa(cliente,req.empresa.id,dados.clienteId);const v=camposSqlOrdem(dados);await cliente.query(`UPDATE ordens_servico SET cliente_id=$3,descricao=$4,equipamento=$5,marca=$6,modelo=$7,numero_serie=$8,capacidade=$9,defeito_relatado=$10,diagnostico=$11,servico_executado=$12,observacao=$13,observacoes_materiais=$14,endereco=$15,data_agendada=$16,valor_servico_centavos=$17,valor_total_centavos=$18,status=CASE WHEN status='NOVO' AND $16::timestamptz IS NOT NULL THEN 'AGENDADO' WHEN status='AGENDADO' AND $16::timestamptz IS NULL THEN 'NOVO' ELSE status END,versao=versao+1,atualizado_em=now() WHERE empresa_id=$1 AND id=$2`,[req.empresa.id,id,...v,mao.toString(),total.toString()]);await cliente.query('DELETE FROM itens_ordem WHERE empresa_id=$1 AND ordem_id=$2',[req.empresa.id,id]);await inserirItens(cliente,req.empresa.id,id,itens);});
    res.json((await carregarOrdens(pool,req.empresa.id,{id}))[0]);
  }));

  router.patch('/ordens/:id/status', rota(async(req,res)=>{const id=uuid.parse(req.params.id);const {status,versao}=z.object({status:statusAberto,versao:z.number().int().positive().optional()}).strict().parse(req.body);await emTransacao(pool,async(cliente)=>{const atual=await cliente.query('SELECT * FROM ordens_servico WHERE empresa_id=$1 AND id=$2 FOR UPDATE',[req.empresa.id,id]);exigirOrdemAberta(atual.rows[0]);verificarVersao(atual.rows[0],versao);await cliente.query('UPDATE ordens_servico SET status=$3,versao=versao+1,atualizado_em=now() WHERE empresa_id=$1 AND id=$2',[req.empresa.id,id,status]);});res.json((await carregarOrdens(pool,req.empresa.id,{id}))[0]);}));

  router.delete('/ordens/:id', rota(async(req,res)=>{const id=uuid.parse(req.params.id);await emTransacao(pool,async(cliente)=>{const ordem=await cliente.query('SELECT status,data_conclusao,valor_recebido_legado_centavos FROM ordens_servico WHERE empresa_id=$1 AND id=$2 FOR UPDATE',[req.empresa.id,id]);if(!ordem.rows[0])throw naoEncontrado('Ordem de serviço não encontrada.');const vinculos=await cliente.query(`SELECT EXISTS(SELECT 1 FROM recebimentos WHERE empresa_id=$1 AND ordem_id=$2) OR EXISTS(SELECT 1 FROM despesas WHERE empresa_id=$1 AND ordem_id=$2) OR EXISTS(SELECT 1 FROM garantias WHERE empresa_id=$1 AND ordem_id=$2) AS possui`,[req.empresa.id,id]);if(ordem.rows[0].data_conclusao||BigInt(ordem.rows[0].valor_recebido_legado_centavos)>0n||vinculos.rows[0].possui)throw conflito('Esta OS possui histórico operacional ou financeiro. Cancele-a para preservar os registros.');await cliente.query('DELETE FROM ordens_servico WHERE empresa_id=$1 AND id=$2',[req.empresa.id,id]);});res.status(204).end();}));

  router.post('/ordens/:id/cancelamento', rota(async(req,res)=>{const id=uuid.parse(req.params.id);const {motivo}=z.object({motivo:texto(1000)}).strict().parse(req.body);await emTransacao(pool,async(cliente)=>{const ordem=await cliente.query('SELECT status FROM ordens_servico WHERE empresa_id=$1 AND id=$2 FOR UPDATE',[req.empresa.id,id]);if(!ordem.rows[0])throw naoEncontrado('Ordem de serviço não encontrada.');if(ordem.rows[0].status!=='CANCELADA'){await cliente.query("UPDATE ordens_servico SET status_antes_cancelamento=status,status='CANCELADA',data_cancelamento=now(),motivo_cancelamento=$3,versao=versao+1,atualizado_em=now() WHERE empresa_id=$1 AND id=$2",[req.empresa.id,id,motivo]);await cliente.query("UPDATE garantias SET status='CANCELADA',atualizado_em=now() WHERE empresa_id=$1 AND ordem_id=$2",[req.empresa.id,id]);}});res.json((await carregarOrdens(pool,req.empresa.id,{id}))[0]);}));

  router.post('/ordens/:id/conclusao', rota(async(req,res)=>{
    const id=uuid.parse(req.params.id);const dados=z.object({prazoDiasGarantia:z.union([z.number().int().positive(),z.null()]).optional().default(null),valorServico:z.union([z.string(),z.number()]),itens:z.array(itemSchema).max(200),servicoGratuito:z.boolean().optional().default(false),confirmarTotal:z.literal(true),versao:z.number().int().positive().optional(),pagamentoInicial:z.object({receberTotal:z.boolean().optional().default(false),valor:z.union([z.string(),z.number()]).optional(),dataHora:dataIso,formaPagamento:z.string().trim().min(1).max(100),observacao:texto(1000),chaveIdempotencia:z.string().trim().min(8).max(200).optional()}).strict().nullish()}).strict().parse(req.body);
    const itens=prepararItens(dados.itens);const mao=paraCentavos(dados.valorServico,'o valor da mão de obra');const total=mao+totalItens(itens);if(total===0n&&!dados.servicoGratuito)throw validacao('Informe um valor ou marque explicitamente que o serviço é gratuito.');if(total>0n&&dados.servicoGratuito)throw validacao('Um serviço gratuito deve ter total igual a zero.');
    const resultado=await emTransacao(pool,async(cliente)=>{const atual=await cliente.query('SELECT * FROM ordens_servico WHERE empresa_id=$1 AND id=$2 FOR UPDATE',[req.empresa.id,id]);if(!atual.rows[0])throw naoEncontrado('Ordem de serviço não encontrada.');if(atual.rows[0].data_conclusao)return{jaConcluida:true};if(atual.rows[0].status==='CANCELADA')throw conflito('Uma OS cancelada não pode ser concluída.');verificarVersao(atual.rows[0],dados.versao);await cliente.query('DELETE FROM itens_ordem WHERE empresa_id=$1 AND ordem_id=$2',[req.empresa.id,id]);await inserirItens(cliente,req.empresa.id,id,itens);await cliente.query("UPDATE ordens_servico SET status='CONCLUIDA',data_conclusao=now(),valor_servico_centavos=$3,valor_total_centavos=$4,servico_gratuito=$5,versao=versao+1,atualizado_em=now() WHERE empresa_id=$1 AND id=$2",[req.empresa.id,id,mao.toString(),total.toString(),dados.servicoGratuito]);if(dados.pagamentoInicial){const valor=dados.pagamentoInicial.receberTotal?total:paraCentavos(dados.pagamentoInicial.valor,'o valor recebido',{positivo:true});await registrarRecebimentoTransacional(cliente,req.empresa.id,id,{valorCentavos:valor,dataHora:dados.pagamentoInicial.dataHora,formaPagamento:dados.pagamentoInicial.formaPagamento,observacao:dados.pagamentoInicial.observacao,chaveIdempotencia:dados.pagamentoInicial.chaveIdempotencia||`conclusao:${id}`});}if(dados.prazoDiasGarantia){await cliente.query(`INSERT INTO garantias (empresa_id,ordem_id,prazo_dias,data_inicio,data_vencimento) VALUES ($1,$2,$3,now(),now()+make_interval(days=>$3)) ON CONFLICT (empresa_id,ordem_id) DO NOTHING`,[req.empresa.id,id,dados.prazoDiasGarantia]);}return{jaConcluida:false};},{isolamento:'SERIALIZABLE'});
    const ordem=(await carregarOrdens(pool,req.empresa.id,{id}))[0];res.json({ordem,garantia:ordem.garantia,cliente:ordem.cliente,jaConcluida:resultado.jaConcluida});
  }));

  router.post('/ordens/:id/recebimentos', rota(async(req,res)=>{const ordemId=uuid.parse(req.params.id);const dados=z.object({valor:z.union([z.string(),z.number()]),dataHora:dataIso,formaPagamento:z.string().trim().min(1).max(100),observacao:texto(1000),chaveIdempotencia:z.string().trim().min(8).max(200)}).strict().parse(req.body);const registro=await emTransacao(pool,(cliente)=>registrarRecebimentoTransacional(cliente,req.empresa.id,ordemId,{valorCentavos:paraCentavos(dados.valor,'o valor recebido',{positivo:true}),...dados}),{isolamento:'SERIALIZABLE',repeticoes:5});res.status(201).json(linhaRecebimento(registro));}));

  router.post('/ordens/:id/recebimentos/regularizar-legado', rota(async(req,res)=>{const ordemId=uuid.parse(req.params.id);const dados=z.object({dataHora:dataIso,formaPagamento:z.string().trim().min(1).max(100),observacao:texto(1000)}).strict().parse(req.body);const registro=await emTransacao(pool,async(cliente)=>{const ordem=await cliente.query('SELECT valor_recebido_legado_centavos FROM ordens_servico WHERE empresa_id=$1 AND id=$2 FOR UPDATE',[req.empresa.id,ordemId]);if(!ordem.rows[0])throw naoEncontrado('Ordem de serviço não encontrada.');const valor=BigInt(ordem.rows[0].valor_recebido_legado_centavos);if(valor<=0n)throw validacao('Esta OS não possui recebimento legado pendente.');await cliente.query('UPDATE ordens_servico SET valor_recebido_legado_centavos=0,pagamento_legado_pendente_revisao=false,atualizado_em=now() WHERE empresa_id=$1 AND id=$2',[req.empresa.id,ordemId]);return registrarRecebimentoTransacional(cliente,req.empresa.id,ordemId,{valorCentavos:valor,...dados,chaveIdempotencia:`legado:${ordemId}`});},{isolamento:'SERIALIZABLE'});res.status(201).json(linhaRecebimento(registro));}));

  router.get('/recebimentos', rota(async(req,res)=>{const periodo=validarPeriodo(req.query);const {rows}=await pool.query(`SELECT r.* FROM recebimentos r WHERE r.empresa_id=$1 AND (NULLIF($2,'') IS NULL OR (r.data_hora AT TIME ZONE 'America/Sao_Paulo')::date >= NULLIF($2,'')::date) AND (NULLIF($3,'') IS NULL OR (r.data_hora AT TIME ZONE 'America/Sao_Paulo')::date <= NULLIF($3,'')::date) ORDER BY r.data_hora DESC`,[req.empresa.id,periodo.inicio,periodo.fim]);res.json(rows.map(linhaRecebimento));}));

  const despesaSchema=z.object({descricao:z.string().trim().min(1).max(1000),categoria:z.enum(categorias),valor:z.union([z.string(),z.number()]),dataHora:dataIso,formaPagamento:z.string().trim().min(1).max(100),ordemServicoId:uuid.nullish(),observacao:texto(2000)}).strict();
  router.post('/despesas', rota(async(req,res)=>{const d=despesaSchema.parse(req.body);const {rows}=await pool.query(`INSERT INTO despesas (empresa_id,ordem_id,descricao,categoria,valor_centavos,data_hora,forma_pagamento,observacao) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[req.empresa.id,d.ordemServicoId||null,d.descricao,d.categoria,paraCentavos(d.valor,'o valor da despesa',{positivo:true}).toString(),d.dataHora,d.formaPagamento,d.observacao]);res.status(201).json(formatarDespesa(rows[0]));}));
  router.put('/despesas/:id', rota(async(req,res)=>{const id=uuid.parse(req.params.id);const d=despesaSchema.parse(req.body);const {rows}=await pool.query(`UPDATE despesas SET ordem_id=$3,descricao=$4,categoria=$5,valor_centavos=$6,data_hora=$7,forma_pagamento=$8,observacao=$9,atualizado_em=now() WHERE empresa_id=$1 AND id=$2 RETURNING *`,[req.empresa.id,id,d.ordemServicoId||null,d.descricao,d.categoria,paraCentavos(d.valor,'o valor da despesa',{positivo:true}).toString(),d.dataHora,d.formaPagamento,d.observacao]);if(!rows[0])throw naoEncontrado('Despesa não encontrada.');res.json(formatarDespesa(rows[0]));}));
  router.delete('/despesas/:id', rota(async(req,res)=>{const resultado=await pool.query('DELETE FROM despesas WHERE empresa_id=$1 AND id=$2',[req.empresa.id,uuid.parse(req.params.id)]);if(!resultado.rowCount)throw naoEncontrado('Despesa não encontrada.');res.status(204).end();}));
  router.get('/despesas', rota(async(req,res)=>{const p=validarPeriodo(req.query);const {rows}=await pool.query(`SELECT * FROM despesas WHERE empresa_id=$1 AND (NULLIF($2,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date >= NULLIF($2,'')::date) AND (NULLIF($3,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date <= NULLIF($3,'')::date) ORDER BY data_hora DESC`,[req.empresa.id,p.inicio,p.fim]);res.json(rows.map(formatarDespesa));}));

  router.get('/financeiro/resumo', rota(async(req,res)=>{
    const p=validarPeriodo(req.query);const parametros=[req.empresa.id,p.inicio,p.fim];
    const [ordens,recebimentosResultado,despesasResultado,totaisResultado]=await Promise.all([
      carregarOrdens(pool,req.empresa.id),
      pool.query(`SELECT * FROM recebimentos WHERE empresa_id=$1 AND (NULLIF($2,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date >= NULLIF($2,'')::date) AND (NULLIF($3,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date <= NULLIF($3,'')::date) ORDER BY data_hora DESC`,parametros),
      pool.query(`SELECT * FROM despesas WHERE empresa_id=$1 AND (NULLIF($2,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date >= NULLIF($2,'')::date) AND (NULLIF($3,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date <= NULLIF($3,'')::date) ORDER BY data_hora DESC`,parametros),
      pool.query(`
        SELECT
          COALESCE((SELECT sum(valor_total_centavos) FROM ordens_servico WHERE empresa_id=$1 AND data_conclusao IS NOT NULL AND (NULLIF($2,'') IS NULL OR (data_conclusao AT TIME ZONE 'America/Sao_Paulo')::date >= NULLIF($2,'')::date) AND (NULLIF($3,'') IS NULL OR (data_conclusao AT TIME ZONE 'America/Sao_Paulo')::date <= NULLIF($3,'')::date)),0)::text AS servicos,
          COALESCE((SELECT sum(valor_centavos) FROM recebimentos WHERE empresa_id=$1 AND (NULLIF($2,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date >= NULLIF($2,'')::date) AND (NULLIF($3,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date <= NULLIF($3,'')::date)),0)::text AS recebido,
          COALESCE((SELECT sum(valor_centavos) FROM despesas WHERE empresa_id=$1 AND (NULLIF($2,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date >= NULLIF($2,'')::date) AND (NULLIF($3,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date <= NULLIF($3,'')::date)),0)::text AS despesas,
          COALESCE((SELECT sum(GREATEST(o.valor_total_centavos-o.valor_recebido_legado_centavos-COALESCE(r.total,0),0)) FROM ordens_servico o LEFT JOIN (SELECT empresa_id,ordem_id,sum(valor_centavos) AS total FROM recebimentos GROUP BY empresa_id,ordem_id) r ON r.empresa_id=o.empresa_id AND r.ordem_id=o.id WHERE o.empresa_id=$1 AND o.data_conclusao IS NOT NULL),0)::text AS receber,
          COALESCE((SELECT sum(round((i.valor_unitario_centavos-i.custo_unitario_centavos)*i.quantidade)) FROM itens_ordem i JOIN ordens_servico o ON o.empresa_id=i.empresa_id AND o.id=i.ordem_id WHERE o.empresa_id=$1 AND o.data_conclusao IS NOT NULL AND (NULLIF($2,'') IS NULL OR (o.data_conclusao AT TIME ZONE 'America/Sao_Paulo')::date >= NULLIF($2,'')::date) AND (NULLIF($3,'') IS NULL OR (o.data_conclusao AT TIME ZONE 'America/Sao_Paulo')::date <= NULLIF($3,'')::date)),0)::bigint::text AS margem
      `,parametros),
    ]);
    const noPeriodo=(iso)=>{if(!iso)return false;const dia=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date(iso));return(!p.inicio||dia>=p.inicio)&&(!p.fim||dia<=p.fim);};const concluidas=ordens.filter(o=>o.dataConclusao&&noPeriodo(o.dataConclusao));const t=totaisResultado.rows[0];const recebido=BigInt(t.recebido);const despesas=BigInt(t.despesas);
    res.json({osAbertas:ordens.filter(o=>!o.dataConclusao&&o.status!=='CANCELADA').length,concluidasNoPeriodo:concluidas.length,valorServicosConcluidos:deCentavos(t.servicos),recebidoNoPeriodo:deCentavos(recebido),despesasNoPeriodo:deCentavos(despesas),saldoMovimentacao:deCentavos(recebido-despesas),totalAReceber:deCentavos(t.receber),margemBrutaPecas:deCentavos(t.margem),pendenciasLegadas:ordens.filter(o=>o.pagamentoLegadoPendenteRevisao).length,recebimentosLegadosPendentes:ordens.filter(o=>o.pagamentoLegadoPendenteRevisao),ordensConcluidas:concluidas,recebimentos:recebimentosResultado.rows.map(linhaRecebimento),despesas:despesasResultado.rows.map(formatarDespesa)});
  }));

  router.get('/garantias', rota(async(req,res)=>{const dias=z.coerce.number().int().min(1).max(365).default(30).parse(req.query.dias);const {rows}=await pool.query("SELECT * FROM garantias WHERE empresa_id=$1 AND status='VIGENTE' AND data_vencimento<=now()+make_interval(days=>$2) ORDER BY data_vencimento",[req.empresa.id,dias]);res.json(rows.map(linhaGarantia));}));
  router.post('/garantias/:id/acionamento', rota(async(req,res)=>{const {rows}=await pool.query("UPDATE garantias SET status='ACIONADA',atualizado_em=now() WHERE empresa_id=$1 AND id=$2 RETURNING *",[req.empresa.id,uuid.parse(req.params.id)]);if(!rows[0])throw naoEncontrado('Garantia não encontrada.');res.json(linhaGarantia(rows[0]));}));
  return router;
}

function formatarDespesa(item){return{id:item.id,ordemServicoId:item.ordem_id,descricao:item.descricao,categoria:item.categoria,valor:deCentavos(item.valor_centavos),dataHora:new Date(item.data_hora).toISOString(),formaPagamento:item.forma_pagamento,observacao:item.observacao};}
