import express from 'express';
import { z } from 'zod';
import { emTransacao } from '../db.js';
import { deCentavos, milesimosParaDecimal, paraCentavos, paraMilesimos } from '../domain/financeiro.js';
import { conflito, naoEncontrado, validacao } from '../errors.js';
import { rota } from '../middleware/async.js';
import { normalizarDocumento, validarCnpj, validarDocumentoCliente } from '../domain/documentos.js';
import { sincronizarReservas, consumirReservas, liberarReservas, devolverConsumo, regularizarEstoque, complementarCustoRegularizacao, reservarItensExistentesDaOrdem } from '../services/estoque.js';
import {
  calcularSubtotal, carregarOrdens, exigirClienteDaEmpresa, exigirOrdemAberta, inserirItens,
  linhaGarantia, linhaRecebimento, registrarRecebimentoTransacional, totalItens, verificarVersao,
} from '../services/operacional.js';

const uuid = z.string().uuid();
const texto = (maximo = 2000) => z.string().trim().max(maximo).optional().default('');
const dataIso = z.string().trim()
  .refine((valor) => /(?:Z|[+-]\d{2}:\d{2})$/i.test(valor) && !Number.isNaN(new Date(valor).getTime()), 'Informe a data e hora com fuso horÃ¡rio.')
  .transform((valor) => new Date(valor).toISOString());
const unidade = z.enum(['UNIDADE', 'METRO', 'QUILOGRAMA']);
const tipoPessoa = z.enum(['FISICA', 'JURIDICA']).nullish().transform((valor) => valor || null);
const statusAberto = z.enum(['NOVO', 'AGENDADO', 'EM_ANDAMENTO', 'AGUARDANDO_PECA']);
const categorias = [
  'PeÃ§as e materiais', 'CombustÃ­vel e deslocamento', 'Ferramentas e manutenÃ§Ã£o',
  'ServiÃ§os de terceiros', 'Aluguel e estrutura', 'Ãgua, energia, telefone e internet',
  'Taxas e impostos', 'PrÃ³-labore', 'Outras despesas',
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
const clienteSchema = z.object({
  nome: z.string().trim().min(1).max(300), telefone: texto(100), tipoPessoa,
  documento: texto(30), cep: texto(9), logradouro: texto(300), numero: texto(50),
  complemento: texto(200), bairro: texto(200), cidade: z.string().trim().min(1).max(200),
  uf: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/), endereco: texto(500),
}).strict();

function linhaCliente(item) {
  return { id:item.id,nome:item.nome,telefone:item.telefone,endereco:item.endereco,tipoPessoa:item.tipo_pessoa,
    documento:item.documento,cep:item.cep,logradouro:item.logradouro,numero:item.numero,
    complemento:item.complemento,bairro:item.bairro,cidade:item.cidade,uf:item.uf,totalOS:item.totalOS };
}
function enderecoFormatado(cliente) {
  const partes=[cliente.logradouro,cliente.numero,cliente.complemento,cliente.bairro,cliente.cidade,cliente.uf,cliente.cep].filter(Boolean);
  return partes.length?partes.join(', '):cliente.endereco;
}
async function clienteDaEmpresa(cliente,empresaId,id) {
  const resultado=await cliente.query('SELECT * FROM clientes WHERE empresa_id=$1 AND id=$2',[empresaId,id]);
  if(!resultado.rows[0]) throw validacao('Selecione um cliente vÃ¡lido desta empresa.');
  return resultado.rows[0];
}
const situacao=z.enum(['ATIVA','INATIVA']).optional().default('ATIVA');
const valorReferencia=z.union([z.string(),z.number()]).nullish().transform((valor)=>valor===''||valor===undefined?null:valor);
const produtoSchema=z.object({nome:z.string().trim().min(1).max(300),codigo:texto(100),unidade,custo:valorReferencia,precoVenda:valorReferencia,tipoProduto:z.enum(['PECA','EQUIPAMENTO_REVENDA','OUTRO']).optional().default('PECA'),marcaId:uuid.nullish(),modeloEquipamentoId:uuid.nullish(),codigoFabricante:texto(200),descricao:texto(3000),observacao:texto(3000),situacao}).strict();
function valorReferenciaCentavos(valor,rotulo){return valor===null?null:paraCentavos(valor,rotulo).toString();}
function linhaPeca(item){return{id:item.id,nome:item.nome,codigo:item.codigo,unidade:item.unidade,custo:item.custo_centavos===null?null:deCentavos(item.custo_centavos),precoVenda:item.preco_venda_centavos===null?null:deCentavos(item.preco_venda_centavos),tipoProduto:item.tipo_produto,marcaId:item.marca_id,marcaNome:item.marca_nome||null,modeloEquipamentoId:item.modelo_equipamento_id,modeloNome:item.modelo_nome||null,codigoFabricante:item.codigo_fabricante,descricao:item.descricao,observacao:item.observacao,situacao:item.situacao};}
function linhaModelo(item){return{id:item.id,nome:item.nome,tipoEquipamentoId:item.tipo_equipamento_id,marcaId:item.marca_id,tipoNome:item.tipo_nome||null,marcaNome:item.marca_nome||null,submodelo:item.submodelo,codigoFabricante:item.codigo_fabricante,anoModelo:item.ano_modelo,tensao:item.tensao,capacidade:item.capacidade,observacao:item.observacao,situacao:item.situacao};}
async function validarReferenciasProduto(pool,empresaId,dados){for(const [tabela,id] of [['marcas',dados.marcaId],['modelos_equipamento',dados.modeloEquipamentoId]])if(id){const r=await pool.query(`SELECT 1 FROM ${tabela} WHERE empresa_id=$1 AND id=$2`,[empresaId,id]);if(!r.rowCount)throw validacao('A referÃªncia tÃ©cnica nÃ£o pertence Ã  empresa ativa.');}}

function prepararItens(itens) {
  return itens.map((item) => {
    const quantidadeMilesimos = paraMilesimos(item.quantidade, 'a quantidade');
    const custoCentavos = paraCentavos(item.custoUnitario, 'o custo unitÃ¡rio');
    const valorCentavos = paraCentavos(item.valorUnitario, 'o preÃ§o unitÃ¡rio');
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

async function custosHistoricosDaOrdem(cliente, empresaId, ordemId) {
  const { rows } = await cliente.query('SELECT peca_id,custo_estoque_centavos FROM itens_ordem WHERE empresa_id=$1 AND ordem_id=$2 AND peca_id IS NOT NULL AND custo_estoque_centavos IS NOT NULL', [empresaId, ordemId]);
  return new Map(rows.map((item) => [item.peca_id, item.custo_estoque_centavos]));
}

async function restaurarCustosHistoricos(cliente, empresaId, ordemId, custos) {
  for (const [pecaId, custo] of custos) await cliente.query('UPDATE itens_ordem SET custo_estoque_centavos=$4 WHERE empresa_id=$1 AND ordem_id=$2 AND peca_id=$3', [empresaId, ordemId, pecaId, custo]);
}

function camposSqlOrdem(dados) {
  return [
    dados.clienteId, dados.descricao, dados.equipamento, dados.marca, dados.modelo, dados.numeroSerie,
    dados.capacidade, dados.defeitoRelatado, dados.diagnostico, dados.servicoExecutado, dados.observacao,
    dados.observacoesMateriais, dados.endereco, dados.dataAgendada || null,
  ];
}

function validarPeriodo(query) {
  const dataOpcional = z.preprocess((valor) => valor === '' || valor === null ? undefined : valor, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().default(''));
  const resultado = z.object({ inicio: dataOpcional, fim: dataOpcional }).parse(query);
  if (resultado.inicio && resultado.fim && resultado.inicio > resultado.fim) throw validacao('A data inicial deve ser anterior Ã  data final.');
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
      SELECT c.*, count(o.id)::integer AS "totalOS"
        FROM clientes c LEFT JOIN ordens_servico o ON o.empresa_id=c.empresa_id AND o.cliente_id=c.id
       WHERE c.empresa_id=$1 GROUP BY c.empresa_id,c.id ORDER BY c.nome
    `, [req.empresa.id]);
    res.json(rows.map(linhaCliente));
  }));

  router.post('/clientes', rota(async (req, res) => {
    const dados = clienteSchema.parse(req.body); const documento=validarDocumentoCliente(dados.tipoPessoa,dados.documento);
    const { rows } = await pool.query(`INSERT INTO clientes (empresa_id,nome,telefone,endereco,tipo_pessoa,documento,cep,logradouro,numero,complemento,bairro,cidade,uf)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`, [req.empresa.id,dados.nome,dados.telefone,dados.endereco,dados.tipoPessoa,documento,dados.cep.replace(/\D/g,''),dados.logradouro,dados.numero,dados.complemento,dados.bairro,dados.cidade,dados.uf]);
    res.status(201).json(linhaCliente(rows[0]));
  }));

  router.put('/clientes/:id', rota(async (req, res) => {
    const id = uuid.parse(req.params.id);
    const existente=await pool.query('SELECT 1 FROM clientes WHERE empresa_id=$1 AND id=$2',[req.empresa.id,id]);
    if(!existente.rows[0]) throw naoEncontrado('Cliente nÃ£o encontrado.');
    const dados = clienteSchema.parse(req.body); const documento=validarDocumentoCliente(dados.tipoPessoa,dados.documento);
    const { rows } = await pool.query(`UPDATE clientes SET nome=$3,telefone=$4,endereco=$5,tipo_pessoa=$6,documento=$7,cep=$8,logradouro=$9,numero=$10,complemento=$11,bairro=$12,cidade=$13,uf=$14,atualizado_em=now()
      WHERE empresa_id=$1 AND id=$2 RETURNING *`, [req.empresa.id,id,dados.nome,dados.telefone,dados.endereco,dados.tipoPessoa,documento,dados.cep.replace(/\D/g,''),dados.logradouro,dados.numero,dados.complemento,dados.bairro,dados.cidade,dados.uf]);
    res.json(linhaCliente(rows[0]));
  }));

  router.get('/clientes/:id/historico', rota(async (req, res) => {
    const id = uuid.parse(req.params.id);
    const cliente = await pool.query('SELECT * FROM clientes WHERE empresa_id=$1 AND id=$2', [req.empresa.id, id]);
    if (!cliente.rows[0]) throw naoEncontrado('Cliente nÃ£o encontrado.');
    const ordens = await carregarOrdens(pool, req.empresa.id);
    res.json({ cliente: linhaCliente(cliente.rows[0]), ordens: ordens.filter((ordem) => ordem.clienteId === id) });
  }));

  router.get('/pecas', rota(async (req, res) => {
    const { rows } = await pool.query(`SELECT p.*,m.nome AS marca_nome,me.nome AS modelo_nome FROM pecas p LEFT JOIN marcas m ON m.empresa_id=p.empresa_id AND m.id=p.marca_id LEFT JOIN modelos_equipamento me ON me.empresa_id=p.empresa_id AND me.id=p.modelo_equipamento_id WHERE p.empresa_id=$1 ORDER BY p.nome`, [req.empresa.id]);
    res.json(rows.map(linhaPeca));
  }));

  const cadastroSimples=z.object({nome:z.string().trim().min(1).max(300),descricao:texto(2000),situacao}).strict();
  for(const [rotaNome,tabela,temDescricao] of [['tipos-equipamento','tipos_equipamento',true],['marcas','marcas',false]]){
    router.get(`/${rotaNome}`,rota(async(req,res)=>{const busca=String(req.query.busca||'').trim();const {rows}=await pool.query(`SELECT * FROM ${tabela} WHERE empresa_id=$1 AND ($2='' OR nome ILIKE '%'||$2||'%') ORDER BY nome`,[req.empresa.id,busca]);res.json(rows.map(x=>({id:x.id,nome:x.nome,descricao:x.descricao||'',situacao:x.situacao})));}));
    router.post(`/${rotaNome}`,rota(async(req,res)=>{const d=cadastroSimples.parse(req.body);const {rows}=await pool.query(`INSERT INTO ${tabela}(empresa_id,nome${temDescricao?',descricao':''},situacao) VALUES($1,$2${temDescricao?',$3':''},$${temDescricao?'4':'3'}) RETURNING *`,temDescricao?[req.empresa.id,d.nome,d.descricao,d.situacao]:[req.empresa.id,d.nome,d.situacao]);res.status(201).json({id:rows[0].id,nome:rows[0].nome,descricao:rows[0].descricao||'',situacao:rows[0].situacao});}));
    router.put(`/${rotaNome}/:id`,rota(async(req,res)=>{const d=cadastroSimples.parse(req.body);const id=uuid.parse(req.params.id);const {rows}=await pool.query(`UPDATE ${tabela} SET nome=$3${temDescricao?',descricao=$4':''},situacao=$${temDescricao?'5':'4'},atualizado_em=now() WHERE empresa_id=$1 AND id=$2 RETURNING *`,temDescricao?[req.empresa.id,id,d.nome,d.descricao,d.situacao]:[req.empresa.id,id,d.nome,d.situacao]);if(!rows[0])throw naoEncontrado('Cadastro nÃ£o encontrado.');res.json({id:rows[0].id,nome:rows[0].nome,descricao:rows[0].descricao||'',situacao:rows[0].situacao});}));
  }
  const modeloSchema=z.object({nome:z.string().trim().min(1).max(300),tipoEquipamentoId:uuid,marcaId:uuid.nullish(),submodelo:texto(300),codigoFabricante:texto(300),anoModelo:texto(50),tensao:texto(100),capacidade:texto(100),observacao:texto(3000),situacao}).strict();
  router.get('/modelos-equipamento',rota(async(req,res)=>{const busca=String(req.query.busca||'').trim();const {rows}=await pool.query(`SELECT me.*,t.nome tipo_nome,m.nome marca_nome FROM modelos_equipamento me JOIN tipos_equipamento t ON t.empresa_id=me.empresa_id AND t.id=me.tipo_equipamento_id LEFT JOIN marcas m ON m.empresa_id=me.empresa_id AND m.id=me.marca_id WHERE me.empresa_id=$1 AND ($2='' OR me.nome ILIKE '%'||$2||'%') ORDER BY me.nome`,[req.empresa.id,busca]);res.json(rows.map(linhaModelo));}));
  async function salvarModelo(req,res,editar=false){const d=modeloSchema.parse(req.body);for(const [t,id] of [['tipos_equipamento',d.tipoEquipamentoId],['marcas',d.marcaId]])if(id&&!((await pool.query(`SELECT 1 FROM ${t} WHERE empresa_id=$1 AND id=$2`,[req.empresa.id,id])).rowCount))throw validacao('A referÃªncia tÃ©cnica nÃ£o pertence Ã  empresa ativa.');const valores=[req.empresa.id,d.tipoEquipamentoId,d.marcaId||null,d.nome,d.submodelo,d.codigoFabricante,d.anoModelo,d.tensao,d.capacidade,d.observacao,d.situacao];const sql=editar?`UPDATE modelos_equipamento SET tipo_equipamento_id=$3,marca_id=$4,nome=$5,submodelo=$6,codigo_fabricante=$7,ano_modelo=$8,tensao=$9,capacidade=$10,observacao=$11,situacao=$12,atualizado_em=now() WHERE empresa_id=$1 AND id=$2 RETURNING *`:`INSERT INTO modelos_equipamento(empresa_id,tipo_equipamento_id,marca_id,nome,submodelo,codigo_fabricante,ano_modelo,tensao,capacidade,observacao,situacao) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`;const r=await pool.query(sql,editar?[req.empresa.id,uuid.parse(req.params.id),...valores.slice(1)]:valores);if(!r.rows[0])throw naoEncontrado('Modelo nÃ£o encontrado.');res.status(editar?200:201).json(linhaModelo(r.rows[0]));}
  router.post('/modelos-equipamento',rota((req,res)=>salvarModelo(req,res)));router.put('/modelos-equipamento/:id',rota((req,res)=>salvarModelo(req,res,true)));
  router.get('/pecas/:id/compatibilidades',rota(async(req,res)=>{const id=uuid.parse(req.params.id);const {rows}=await pool.query('SELECT c.modelo_equipamento_id,c.observacao,me.nome FROM compatibilidades_peca_modelo c JOIN modelos_equipamento me ON me.empresa_id=c.empresa_id AND me.id=c.modelo_equipamento_id WHERE c.empresa_id=$1 AND c.peca_id=$2',[req.empresa.id,id]);res.json(rows.map(x=>({modeloEquipamentoId:x.modelo_equipamento_id,nome:x.nome,observacao:x.observacao})));}));
  router.put('/pecas/:id/compatibilidades',rota(async(req,res)=>{const id=uuid.parse(req.params.id);const d=z.object({modeloEquipamentoId:uuid,observacao:texto(3000)}).strict().parse(req.body);await validarReferenciasProduto(pool,req.empresa.id,{marcaId:null,modeloEquipamentoId:d.modeloEquipamentoId});const p=await pool.query('SELECT 1 FROM pecas WHERE empresa_id=$1 AND id=$2',[req.empresa.id,id]);if(!p.rowCount)throw naoEncontrado('Produto nÃ£o encontrado.');await pool.query('INSERT INTO compatibilidades_peca_modelo(empresa_id,peca_id,modelo_equipamento_id,observacao) VALUES($1,$2,$3,$4) ON CONFLICT(empresa_id,peca_id,modelo_equipamento_id) DO UPDATE SET observacao=EXCLUDED.observacao',[req.empresa.id,id,d.modeloEquipamentoId,d.observacao]);res.status(204).end();}));
  router.delete('/pecas/:id/compatibilidades/:modeloId',rota(async(req,res)=>{const resultado=await pool.query('DELETE FROM compatibilidades_peca_modelo WHERE empresa_id=$1 AND peca_id=$2 AND modelo_equipamento_id=$3',[req.empresa.id,uuid.parse(req.params.id),uuid.parse(req.params.modeloId)]);if(!resultado.rowCount)throw naoEncontrado('Compatibilidade nÃ£o encontrada.');res.status(204).end();}));

  router.post('/pecas', rota(async (req, res) => {
    const dados = produtoSchema.parse(req.body);
    const custo = valorReferenciaCentavos(dados.custo,'o custo'); const preco = valorReferenciaCentavos(dados.precoVenda,'o preÃ§o de venda');
    await validarReferenciasProduto(pool,req.empresa.id,dados);const { rows } = await pool.query('INSERT INTO pecas (empresa_id,nome,codigo,unidade,custo_centavos,preco_venda_centavos,tipo_produto,marca_id,modelo_equipamento_id,codigo_fabricante,descricao,observacao,situacao) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *', [req.empresa.id,dados.nome,dados.codigo,dados.unidade,custo,preco,dados.tipoProduto,dados.marcaId,dados.modeloEquipamentoId,dados.codigoFabricante,dados.descricao,dados.observacao,dados.situacao]);
    res.status(201).json(linhaPeca(rows[0]));
  }));

  router.put('/pecas/:id', rota(async (req, res) => {
    const id=uuid.parse(req.params.id); const dados=produtoSchema.parse(req.body);await validarReferenciasProduto(pool,req.empresa.id,dados);
    const {rows}=await pool.query('UPDATE pecas SET nome=$3,codigo=$4,unidade=$5,custo_centavos=$6,preco_venda_centavos=$7,tipo_produto=$8,marca_id=$9,modelo_equipamento_id=$10,codigo_fabricante=$11,descricao=$12,observacao=$13,situacao=$14,atualizado_em=now() WHERE empresa_id=$1 AND id=$2 RETURNING *',[req.empresa.id,id,dados.nome,dados.codigo,dados.unidade,valorReferenciaCentavos(dados.custo,'o custo'),valorReferenciaCentavos(dados.precoVenda,'o preÃ§o de venda'),dados.tipoProduto,dados.marcaId,dados.modeloEquipamentoId,dados.codigoFabricante,dados.descricao,dados.observacao,dados.situacao]);
    if(!rows[0]) throw naoEncontrado('PeÃ§a nÃ£o encontrada.');res.json(linhaPeca(rows[0]));
  }));

  router.delete('/pecas/:id', rota(async(req,res)=>{const id=uuid.parse(req.params.id);const resultado=await pool.query('DELETE FROM pecas WHERE empresa_id=$1 AND id=$2',[req.empresa.id,id]);if(!resultado.rowCount)throw naoEncontrado('PeÃ§a nÃ£o encontrada.');res.status(204).end();}));

  router.get('/ordens', rota(async (req,res)=>{const status=req.query.status?z.enum(['NOVO','AGENDADO','EM_ANDAMENTO','AGUARDANDO_PECA','CONCLUIDA','CANCELADA']).parse(req.query.status):null;res.json(await carregarOrdens(pool,req.empresa.id,{status}));}));
  router.get('/ordens/:id', rota(async(req,res)=>{const ordens=await carregarOrdens(pool,req.empresa.id,{id:uuid.parse(req.params.id)});if(!ordens[0])throw naoEncontrado('Ordem de serviÃ§o nÃ£o encontrada.');res.json(ordens[0]);}));

  router.get('/estoque/controle', rota(async (req, res) => {
    const configuracao = await pool.query('SELECT controle_estoque_ativo FROM configuracoes_empresa WHERE empresa_id=$1', [req.empresa.id]);
    const reservas = await pool.query(`SELECT r.id,r.ordem_id,r.produto_id,r.quantidade,r.situacao,p.nome produto_nome
      FROM reservas_estoque r JOIN pecas p ON p.empresa_id=r.empresa_id AND p.id=r.produto_id WHERE r.empresa_id=$1 ORDER BY r.criado_em DESC`, [req.empresa.id]);
    const pendentes = await pool.query(`SELECT r.id,r.produto_id,r.quantidade,r.data_hora,r.movimentacao_id,p.nome produto_nome
      FROM regularizacoes_estoque r JOIN pecas p ON p.empresa_id=r.empresa_id AND p.id=r.produto_id
      WHERE r.empresa_id=$1 AND r.custo_unitario_centavos IS NULL ORDER BY r.data_hora`, [req.empresa.id]);
    res.json({ ativo: Boolean(configuracao.rows[0]?.controle_estoque_ativo), reservas: reservas.rows.map((item) => ({ id:item.id,ordemId:item.ordem_id,produtoId:item.produto_id,produtoNome:item.produto_nome,quantidade:String(item.quantidade),situacao:item.situacao })), regularizacoesPendentes: pendentes.rows.map((item)=>({id:item.id,produtoId:item.produto_id,produtoNome:item.produto_nome,quantidade:String(item.quantidade),dataHora:new Date(item.data_hora).toISOString(),elegivelComplementacao:Boolean(item.movimentacao_id)})) });
  }));
  router.post('/estoque/ativar-controle', auth.exigirResponsavel, rota(async (req, res) => {
    await pool.query('UPDATE configuracoes_empresa SET controle_estoque_ativo=true,atualizado_em=now() WHERE empresa_id=$1', [req.empresa.id]);
    res.json({ ativo: true });
  }));
  router.post('/estoque/regularizacoes', auth.exigirResponsavel, rota(async (req, res) => {
    const dados = z.object({ produtoId:uuid, quantidade:z.union([z.string(),z.number()]), custoUnitario:z.union([z.string(),z.number()]).nullish(), motivo:z.string().trim().min(1).max(1000), dataHora:dataIso, chaveIdempotencia:z.string().trim().min(8).max(200).optional() }).strict().parse(req.body);
    const id = await emTransacao(pool, (cliente) => regularizarEstoque(cliente, req.empresa.id, req.usuario.id, dados), { isolamento:'SERIALIZABLE', repeticoes:2 });
    res.status(201).json({ id });
  }));
  router.post('/estoque/regularizacoes/:id/custo', auth.exigirResponsavel, rota(async (req,res) => { const dados=z.object({custoUnitario:z.union([z.string(),z.number()]),motivo:z.string().trim().min(1).max(1000)}).strict().parse(req.body);await emTransacao(pool,(cliente)=>complementarCustoRegularizacao(cliente,req.empresa.id,req.usuario.id,uuid.parse(req.params.id),dados.custoUnitario,dados.motivo),{isolamento:'SERIALIZABLE'});res.json({ok:true}); }));
  router.get('/estoque/pendencias-reserva', rota(async (req, res) => {
    const { rows } = await pool.query(`SELECT o.id AS ordem_id,o.numero_interno,o.descricao,i.id AS item_id,i.peca_id,i.nome,i.unidade,i.quantidade,
      r.id AS reserva_id,r.quantidade AS quantidade_reservada,r.situacao
      FROM ordens_servico o JOIN itens_ordem i ON i.empresa_id=o.empresa_id AND i.ordem_id=o.id
      LEFT JOIN reservas_estoque r ON r.empresa_id=i.empresa_id AND r.ordem_id=i.ordem_id AND r.produto_id=i.peca_id
      WHERE o.empresa_id=$1 AND o.data_conclusao IS NULL AND o.status <> 'CANCELADA' AND i.peca_id IS NOT NULL
      AND (r.id IS NULL OR (r.situacao='RESERVADA' AND r.quantidade <> i.quantidade)) ORDER BY o.data_abertura DESC,i.posicao`, [req.empresa.id]);
    const ordens = new Map();
    for (const item of rows) { if (!ordens.has(item.ordem_id)) ordens.set(item.ordem_id, { id:item.ordem_id, numero:`OS-${String(item.numero_interno).padStart(4,'0')}`, descricao:item.descricao, itens:[] }); ordens.get(item.ordem_id).itens.push({ id:item.item_id, produtoId:item.peca_id, nome:item.nome, unidade:item.unidade, quantidadeSolicitada:Number(item.quantidade), quantidadeReservada:Number(item.quantidade_reservada || 0) }); }
    res.json([...ordens.values()]);
  }));
  router.post('/ordens/:id/estoque/reservar', auth.exigirResponsavel, rota(async (req, res) => {
    const id = uuid.parse(req.params.id);
    await emTransacao(pool, async (cliente) => { const ordem=(await cliente.query('SELECT status,data_conclusao,tipo_atendimento FROM ordens_servico WHERE empresa_id=$1 AND id=$2 FOR UPDATE',[req.empresa.id,id])).rows[0]; if (!ordem) throw naoEncontrado('Ordem de serviÃ§o nÃ£o encontrada.'); if (ordem.tipo_atendimento !== 'SERVICO') throw conflito('Use o fluxo prÃ³prio da venda para movimentar seu estoque.'); if (ordem.data_conclusao || ordem.status === 'CANCELADA') throw conflito('Somente OS abertas podem ter reservas revisadas.'); await reservarItensExistentesDaOrdem(cliente,req.empresa.id,id); }, { isolamento:'SERIALIZABLE', repeticoes:2 });
    res.json((await carregarOrdens(pool,req.empresa.id,{id}))[0]);
  }));
  router.post('/ordens/:id/estoque/aplicar', auth.exigirResponsavel, rota(async (req, res) => {
    const id = uuid.parse(req.params.id);
    await emTransacao(pool, async (cliente) => { const ordem=await cliente.query('SELECT status,tipo_atendimento FROM ordens_servico WHERE empresa_id=$1 AND id=$2 FOR UPDATE',[req.empresa.id,id]); if (ordem.rows[0]?.tipo_atendimento !== 'SERVICO') throw conflito('Use o fluxo prÃ³prio da venda para concluÃ­-la.'); exigirOrdemAberta(ordem.rows[0]); await consumirReservas(cliente,req.empresa.id,id); }, { isolamento:'SERIALIZABLE', repeticoes:2 });
    res.json((await carregarOrdens(pool, req.empresa.id, { id }))[0]);
  }));
  router.post('/estoque/devolucoes', auth.exigirResponsavel, rota(async (req, res) => {
    const dados=z.object({reservaId:uuid,quantidade:z.union([z.string(),z.number()]),motivo:z.string().trim().min(1).max(1000),aptaParaReutilizacao:z.literal(true),chaveIdempotencia:z.string().trim().min(8).max(200).optional()}).strict().parse(req.body);
    const resultado = await emTransacao(pool, (cliente)=>devolverConsumo(cliente,req.empresa.id,req.usuario.id,dados), { isolamento:'SERIALIZABLE', repeticoes:2 });
    res.status(resultado.jaRegistrada ? 200 : 201).json({ ok:true, ...resultado });
  }));

  router.post('/ordens', rota(async(req,res)=>{
    const dados=criarOrdemSchema.parse(req.body);const itens=prepararItens(dados.itens);const mao=paraCentavos(dados.valorServico,'o valor da mÃ£o de obra');const total=mao+totalItens(itens);
    const id=await emTransacao(pool,async(cliente)=>{const clienteSelecionado=await clienteDaEmpresa(cliente,req.empresa.id,dados.clienteId);const sequencia=await cliente.query('UPDATE empresas SET proximo_numero_os=proximo_numero_os+1,atualizado_em=now() WHERE id=$1 RETURNING proximo_numero_os-1 AS numero',[req.empresa.id]);const valores=camposSqlOrdem({...dados,endereco:enderecoFormatado(clienteSelecionado)});const {rows}=await cliente.query(`INSERT INTO ordens_servico (empresa_id,numero_interno,cliente_id,descricao,equipamento,marca,modelo,numero_serie,capacidade,defeito_relatado,diagnostico,servico_executado,observacao,observacoes_materiais,endereco,data_agendada,valor_servico_centavos,valor_total_centavos,status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING id`,[req.empresa.id,sequencia.rows[0].numero,...valores,mao.toString(),total.toString(),dados.dataAgendada?'AGENDADO':(dados.status||'NOVO')]);await inserirItens(cliente,req.empresa.id,rows[0].id,itens);await sincronizarReservas(cliente,req.empresa.id,rows[0].id,itens);return rows[0].id;},{isolamento:'SERIALIZABLE',repeticoes:2});
    res.status(201).json((await carregarOrdens(pool,req.empresa.id,{id}))[0]);
  }));

  router.put('/ordens/:id', rota(async(req,res)=>{
    const id=uuid.parse(req.params.id);const dados=editarOrdemSchema.parse(req.body);const itens=prepararItens(dados.itens);const mao=paraCentavos(dados.valorServico,'o valor da mÃ£o de obra');const total=mao+totalItens(itens);
    await emTransacao(pool,async(cliente)=>{const atual=await cliente.query('SELECT * FROM ordens_servico WHERE empresa_id=$1 AND id=$2 FOR UPDATE',[req.empresa.id,id]);exigirOrdemAberta(atual.rows[0]);verificarVersao(atual.rows[0],dados.versao);const clienteSelecionado=await clienteDaEmpresa(cliente,req.empresa.id,dados.clienteId);const v=camposSqlOrdem({...dados,endereco:enderecoFormatado(clienteSelecionado)});const custosHistoricos=await custosHistoricosDaOrdem(cliente,req.empresa.id,id);await sincronizarReservas(cliente,req.empresa.id,id,itens);await cliente.query(`UPDATE ordens_servico SET cliente_id=$3,descricao=$4,equipamento=$5,marca=$6,modelo=$7,numero_serie=$8,capacidade=$9,defeito_relatado=$10,diagnostico=$11,servico_executado=$12,observacao=$13,observacoes_materiais=$14,endereco=$15,data_agendada=$16,valor_servico_centavos=$17,valor_total_centavos=$18,status=CASE WHEN status='NOVO' AND $16::timestamptz IS NOT NULL THEN 'AGENDADO' WHEN status='AGENDADO' AND $16::timestamptz IS NULL THEN 'NOVO' ELSE status END,versao=versao+1,atualizado_em=now() WHERE empresa_id=$1 AND id=$2`,[req.empresa.id,id,...v,mao.toString(),total.toString()]);await cliente.query('DELETE FROM itens_ordem WHERE empresa_id=$1 AND ordem_id=$2',[req.empresa.id,id]);await inserirItens(cliente,req.empresa.id,id,itens);await restaurarCustosHistoricos(cliente,req.empresa.id,id,custosHistoricos);},{isolamento:'SERIALIZABLE',repeticoes:2});
    res.json((await carregarOrdens(pool,req.empresa.id,{id}))[0]);
  }));

  router.patch('/ordens/:id/status', rota(async(req,res)=>{const id=uuid.parse(req.params.id);const {status,versao}=z.object({status:statusAberto,versao:z.number().int().positive().optional()}).strict().parse(req.body);await emTransacao(pool,async(cliente)=>{const atual=await cliente.query('SELECT * FROM ordens_servico WHERE empresa_id=$1 AND id=$2 FOR UPDATE',[req.empresa.id,id]);exigirOrdemAberta(atual.rows[0]);verificarVersao(atual.rows[0],versao);await cliente.query('UPDATE ordens_servico SET status=$3,versao=versao+1,atualizado_em=now() WHERE empresa_id=$1 AND id=$2',[req.empresa.id,id,status]);});res.json((await carregarOrdens(pool,req.empresa.id,{id}))[0]);}));

  router.delete('/ordens/:id', rota(async(req,res)=>{const id=uuid.parse(req.params.id);await emTransacao(pool,async(cliente)=>{const ordem=await cliente.query('SELECT status,data_conclusao,valor_recebido_legado_centavos FROM ordens_servico WHERE empresa_id=$1 AND id=$2 FOR UPDATE',[req.empresa.id,id]);if(!ordem.rows[0])throw naoEncontrado('Ordem de serviÃ§o nÃ£o encontrada.');const vinculos=await cliente.query(`SELECT EXISTS(SELECT 1 FROM recebimentos WHERE empresa_id=$1 AND ordem_id=$2) OR EXISTS(SELECT 1 FROM despesas WHERE empresa_id=$1 AND ordem_id=$2) OR EXISTS(SELECT 1 FROM garantias WHERE empresa_id=$1 AND ordem_id=$2) OR EXISTS(SELECT 1 FROM movimentacoes_estoque WHERE empresa_id=$1 AND ordem_id=$2) OR EXISTS(SELECT 1 FROM devolucoes_estoque d JOIN reservas_estoque r ON r.empresa_id=d.empresa_id AND r.id=d.reserva_id WHERE d.empresa_id=$1 AND r.ordem_id=$2) AS possui`,[req.empresa.id,id]);if(ordem.rows[0].data_conclusao||BigInt(ordem.rows[0].valor_recebido_legado_centavos)>0n||vinculos.rows[0].possui)throw conflito('Esta OS possui histÃ³rico operacional ou financeiro. Cancele-a para preservar os registros.');await cliente.query('DELETE FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2',[req.empresa.id,id]);await cliente.query('DELETE FROM ordens_servico WHERE empresa_id=$1 AND id=$2',[req.empresa.id,id]);});res.status(204).end();}));

  router.post('/ordens/:id/cancelamento', rota(async(req,res)=>{const id=uuid.parse(req.params.id);const {motivo}=z.object({motivo:texto(1000)}).strict().parse(req.body);await emTransacao(pool,async(cliente)=>{const ordem=await cliente.query('SELECT status,tipo_atendimento FROM ordens_servico WHERE empresa_id=$1 AND id=$2 FOR UPDATE',[req.empresa.id,id]);if(!ordem.rows[0])throw naoEncontrado('Ordem de serviÃ§o nÃ£o encontrada.');if(ordem.rows[0].tipo_atendimento!=='SERVICO')throw conflito('Use o fluxo prÃ³prio da venda para cancelÃ¡-la.');if(ordem.rows[0].status!=='CANCELADA'){await liberarReservas(cliente,req.empresa.id,id);await cliente.query("UPDATE ordens_servico SET status_antes_cancelamento=status,status='CANCELADA',data_cancelamento=now(),motivo_cancelamento=$3,versao=versao+1,atualizado_em=now() WHERE empresa_id=$1 AND id=$2",[req.empresa.id,id,motivo]);await cliente.query("UPDATE garantias SET status='CANCELADA',atualizado_em=now() WHERE empresa_id=$1 AND ordem_id=$2",[req.empresa.id,id]);}});res.json((await carregarOrdens(pool,req.empresa.id,{id}))[0]);}));

  router.post('/ordens/:id/conclusao', rota(async(req,res)=>{
    const id=uuid.parse(req.params.id);const dados=z.object({prazoDiasGarantia:z.union([z.number().int().positive(),z.null()]).optional().default(null),valorServico:z.union([z.string(),z.number()]),itens:z.array(itemSchema).max(200),servicoGratuito:z.boolean().optional().default(false),confirmarTotal:z.literal(true),versao:z.number().int().positive().optional(),pagamentoInicial:z.object({receberTotal:z.boolean().optional().default(false),valor:z.union([z.string(),z.number()]).optional(),dataHora:dataIso,formaPagamento:z.string().trim().min(1).max(100),observacao:texto(1000),chaveIdempotencia:z.string().trim().min(8).max(200).optional(),meioPagamentoId:uuid.optional(),parcelas:z.coerce.number().int().min(1).max(12).optional(),taxaAplicadaCentavos:z.union([z.string(),z.number()]).optional(),taxaAjusteMotivo:texto(500).optional()}).strict().nullish()}).strict().parse(req.body);
    const itens=prepararItens(dados.itens);const mao=paraCentavos(dados.valorServico,'o valor da mÃ£o de obra');const total=mao+totalItens(itens);if(total===0n&&!dados.servicoGratuito)throw validacao('Informe um valor ou marque explicitamente que o serviÃ§o Ã© gratuito.');if(total>0n&&dados.servicoGratuito)throw validacao('Um serviÃ§o gratuito deve ter total igual a zero.');
    const resultado=await emTransacao(pool,async(cliente)=>{const atual=await cliente.query('SELECT * FROM ordens_servico WHERE empresa_id=$1 AND id=$2 FOR UPDATE',[req.empresa.id,id]);if(!atual.rows[0])throw naoEncontrado('Ordem de serviÃ§o nÃ£o encontrada.');if(atual.rows[0].tipo_atendimento!=='SERVICO')throw conflito('Use o fluxo próprio da venda para concluí-la.');if(atual.rows[0].data_conclusao)return{jaConcluida:true};if(atual.rows[0].status==='CANCELADA')throw conflito('Uma OS cancelada nÃ£o pode ser concluÃ­da.');verificarVersao(atual.rows[0],dados.versao);const custosHistoricos=await custosHistoricosDaOrdem(cliente,req.empresa.id,id);await sincronizarReservas(cliente,req.empresa.id,id,itens);await cliente.query('DELETE FROM itens_ordem WHERE empresa_id=$1 AND ordem_id=$2',[req.empresa.id,id]);await inserirItens(cliente,req.empresa.id,id,itens);await restaurarCustosHistoricos(cliente,req.empresa.id,id,custosHistoricos);await consumirReservas(cliente,req.empresa.id,id);await cliente.query("UPDATE ordens_servico SET status='CONCLUIDA',data_conclusao=now(),valor_servico_centavos=$3,valor_total_centavos=$4,servico_gratuito=$5,versao=versao+1,atualizado_em=now() WHERE empresa_id=$1 AND id=$2",[req.empresa.id,id,mao.toString(),total.toString(),dados.servicoGratuito]);if(dados.pagamentoInicial){const valor=dados.pagamentoInicial.receberTotal?total:paraCentavos(dados.pagamentoInicial.valor,'o valor recebido',{positivo:true});await registrarRecebimentoTransacional(cliente,req.empresa.id,id,{valorCentavos:valor,dataHora:dados.pagamentoInicial.dataHora,formaPagamento:dados.pagamentoInicial.formaPagamento,observacao:dados.pagamentoInicial.observacao,chaveIdempotencia:dados.pagamentoInicial.chaveIdempotencia||`conclusao:${id}`,meioPagamentoId:dados.pagamentoInicial.meioPagamentoId,parcelas:dados.pagamentoInicial.parcelas,taxaAplicadaCentavos:dados.pagamentoInicial.taxaAplicadaCentavos,taxaAjusteMotivo:dados.pagamentoInicial.taxaAjusteMotivo});}if(dados.prazoDiasGarantia){await cliente.query(`INSERT INTO garantias (empresa_id,ordem_id,prazo_dias,data_inicio,data_vencimento) VALUES ($1,$2,$3,now(),now()+make_interval(days=>$3)) ON CONFLICT (empresa_id,ordem_id) DO NOTHING`,[req.empresa.id,id,dados.prazoDiasGarantia]);}return{jaConcluida:false};},{isolamento:'SERIALIZABLE',repeticoes:2});
    const ordem=(await carregarOrdens(pool,req.empresa.id,{id}))[0];res.json({ordem,garantia:ordem.garantia,cliente:ordem.cliente,jaConcluida:resultado.jaConcluida});
  }));

  router.post('/ordens/:id/recebimentos', rota(async(req,res)=>{const ordemId=uuid.parse(req.params.id);const dados=z.object({valor:z.union([z.string(),z.number()]),dataHora:dataIso,formaPagamento:z.string().trim().min(1).max(100),observacao:texto(1000),chaveIdempotencia:z.string().trim().min(8).max(200),meioPagamentoId:uuid.optional(),parcelas:z.coerce.number().int().min(1).max(12).optional(),taxaAplicadaCentavos:z.union([z.string(),z.number()]).optional(),taxaAjusteMotivo:texto(500).optional()}).strict().parse(req.body);const registro=await emTransacao(pool,(cliente)=>registrarRecebimentoTransacional(cliente,req.empresa.id,ordemId,{valorCentavos:paraCentavos(dados.valor,'o valor recebido',{positivo:true}),...dados}),{isolamento:'READ COMMITTED',repeticoes:5});res.status(201).json(linhaRecebimento(registro));}));

  router.post('/ordens/:id/recebimentos/regularizar-legado', rota(async(req,res)=>{const ordemId=uuid.parse(req.params.id);const dados=z.object({dataHora:dataIso,formaPagamento:z.string().trim().min(1).max(100),observacao:texto(1000)}).strict().parse(req.body);const registro=await emTransacao(pool,async(cliente)=>{const ordem=await cliente.query('SELECT valor_recebido_legado_centavos FROM ordens_servico WHERE empresa_id=$1 AND id=$2 FOR UPDATE',[req.empresa.id,ordemId]);if(!ordem.rows[0])throw naoEncontrado('Ordem de serviÃ§o nÃ£o encontrada.');const valor=BigInt(ordem.rows[0].valor_recebido_legado_centavos);if(valor<=0n)throw validacao('Esta OS nÃ£o possui recebimento legado pendente.');await cliente.query('UPDATE ordens_servico SET valor_recebido_legado_centavos=0,pagamento_legado_pendente_revisao=false,atualizado_em=now() WHERE empresa_id=$1 AND id=$2',[req.empresa.id,ordemId]);return registrarRecebimentoTransacional(cliente,req.empresa.id,ordemId,{valorCentavos:valor,...dados,chaveIdempotencia:`legado:${ordemId}`});},{isolamento:'SERIALIZABLE'});res.status(201).json(linhaRecebimento(registro));}));

  router.get('/recebimentos', rota(async(req,res)=>{const periodo=validarPeriodo(req.query);const {rows}=await pool.query(`SELECT r.* FROM recebimentos r WHERE r.empresa_id=$1 AND (NULLIF($2,'') IS NULL OR (r.data_hora AT TIME ZONE 'America/Sao_Paulo')::date >= NULLIF($2,'')::date) AND (NULLIF($3,'') IS NULL OR (r.data_hora AT TIME ZONE 'America/Sao_Paulo')::date <= NULLIF($3,'')::date) ORDER BY r.data_hora DESC`,[req.empresa.id,periodo.inicio,periodo.fim]);res.json(rows.map(linhaRecebimento));}));

  const cadastroSchema=z.object({nome:z.string().trim().min(1).max(150),situacao:z.enum(['ATIVA','INATIVA']).optional().default('ATIVA')}).strict();
  const fornecedorSchema=z.object({nome:z.string().trim().min(1).max(300),nomeFantasia:texto(300),contato:texto(200),telefone:texto(100),email:texto(300),cnpj:texto(30),observacao:texto(2000),situacao:z.enum(['ATIVA','INATIVA']).optional().default('ATIVA')}).strict();
  const cnpjFornecedor=(valor)=>{const cnpj=normalizarDocumento(valor);if(cnpj&&!validarCnpj(cnpj))throw validacao('Informe um CNPJ vÃ¡lido.');return cnpj;};
  router.get('/categorias-despesa',rota(async(req,res)=>{const q=String(req.query.busca||'').trim();const {rows}=await pool.query(`SELECT id,nome,situacao FROM categorias_despesa WHERE empresa_id=$1 AND ($2='' OR nome ILIKE '%'||$2||'%') ORDER BY nome`,[req.empresa.id,q]);res.json(rows);}));
  const meioPagamentoSchema=z.object({nome:z.string().trim().min(1).max(120),modalidade:z.enum(['PIX','DEBITO','CREDITO']),parcelas:z.coerce.number().int().min(1).max(12),prazoRecebimento:z.string().trim().max(200),percentualBase:z.union([z.string(),z.number()]),percentualAdicional:z.union([z.string(),z.number()]),situacao:z.enum(['ATIVA','INATIVA']).optional().default('ATIVA')}).strict();
  const formatarMeio=(x)=>({id:x.id,nome:x.nome,modalidade:x.modalidade,parcelas:x.parcelas,prazoRecebimento:x.prazo_recebimento,percentualBase:String(x.percentual_base),percentualAdicional:String(x.percentual_adicional),percentualTotal:(Number(x.percentual_base)+Number(x.percentual_adicional)).toFixed(4),situacao:x.situacao});
  router.get('/meios-pagamento',rota(async(req,res)=>{const {rows}=await pool.query('SELECT * FROM meios_pagamento WHERE empresa_id=$1 ORDER BY nome,parcelas',[req.empresa.id]);res.json(rows.map(formatarMeio));}));
  router.post('/meios-pagamento',rota(async(req,res)=>{const d=meioPagamentoSchema.parse(req.body);const {rows}=await pool.query('INSERT INTO meios_pagamento(empresa_id,nome,modalidade,parcelas,prazo_recebimento,percentual_base,percentual_adicional,situacao) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[req.empresa.id,d.nome,d.modalidade,d.parcelas,d.prazoRecebimento,d.percentualBase,d.percentualAdicional,d.situacao]);res.status(201).json(formatarMeio(rows[0]));}));
  router.put('/meios-pagamento/:id',rota(async(req,res)=>{const d=meioPagamentoSchema.parse(req.body);const {rows}=await pool.query('UPDATE meios_pagamento SET nome=$3,modalidade=$4,parcelas=$5,prazo_recebimento=$6,percentual_base=$7,percentual_adicional=$8,situacao=$9,atualizado_em=now() WHERE empresa_id=$1 AND id=$2 RETURNING *',[req.empresa.id,uuid.parse(req.params.id),d.nome,d.modalidade,d.parcelas,d.prazoRecebimento,d.percentualBase,d.percentualAdicional,d.situacao]);if(!rows[0])throw naoEncontrado('Meio de pagamento não encontrado.');res.json(formatarMeio(rows[0]));}));
  router.post('/meios-pagamento/configuracao-inicial',rota(async(req,res)=>{const existente=await pool.query('SELECT 1 FROM meios_pagamento WHERE empresa_id=$1 LIMIT 1',[req.empresa.id]);if(existente.rowCount)throw conflito('A configuração inicial já foi carregada ou a empresa já possui meios cadastrados.');const tabela=[['Pix','PIX',1,0,0],['Débito','DEBITO',1,1.99,0],['Crédito à vista','CREDITO',1,4.98,0],['Crédito parcelado','CREDITO',2,2.99,6.91],['Crédito parcelado','CREDITO',3,2.99,8.29],['Crédito parcelado','CREDITO',4,2.99,9.65],['Crédito parcelado','CREDITO',5,2.99,10.98],['Crédito parcelado','CREDITO',6,2.99,12.28],['Crédito parcelado','CREDITO',7,2.99,13.46],['Crédito parcelado','CREDITO',8,2.99,14.72],['Crédito parcelado','CREDITO',9,2.99,15.95],['Crédito parcelado','CREDITO',10,2.99,17.15],['Crédito parcelado','CREDITO',11,2.99,18.34],['Crédito parcelado','CREDITO',12,2.99,19.50]];const inseridos=[];for(const item of tabela){const r=await pool.query('INSERT INTO meios_pagamento(empresa_id,nome,modalidade,parcelas,prazo_recebimento,percentual_base,percentual_adicional) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',[req.empresa.id,item[0],item[1],item[2],'Recebimento na hora',item[3],item[4]]);inseridos.push(formatarMeio(r.rows[0]));}res.status(201).json(inseridos);}));
  router.post('/categorias-despesa',rota(async(req,res)=>{const d=cadastroSchema.parse(req.body);try{const {rows}=await pool.query('INSERT INTO categorias_despesa(empresa_id,nome,situacao) VALUES($1,$2,$3) RETURNING id,nome,situacao',[req.empresa.id,d.nome,d.situacao]);res.status(201).json(rows[0]);}catch(e){if(e.code==='23505')throw conflito('JÃ¡ existe uma categoria com esse nome.');throw e;}}));
  router.put('/categorias-despesa/:id',rota(async(req,res)=>{const d=cadastroSchema.parse(req.body);try{const {rows}=await pool.query('UPDATE categorias_despesa SET nome=$3,situacao=$4,atualizado_em=now() WHERE empresa_id=$1 AND id=$2 RETURNING id,nome,situacao',[req.empresa.id,uuid.parse(req.params.id),d.nome,d.situacao]);if(!rows[0])throw naoEncontrado('Categoria nÃ£o encontrada.');res.json(rows[0]);}catch(e){if(e.code==='23505')throw conflito('JÃ¡ existe uma categoria com esse nome.');throw e;}}));
  router.get('/fornecedores',rota(async(req,res)=>{const q=String(req.query.busca||'').trim();const {rows}=await pool.query(`SELECT id,nome,nome_fantasia,contato,telefone,email,cnpj,observacao,situacao FROM fornecedores WHERE empresa_id=$1 AND ($2='' OR nome ILIKE '%'||$2||'%' OR cnpj ILIKE '%'||$2||'%') ORDER BY nome`,[req.empresa.id,q]);res.json(rows.map(formatarFornecedor));}));
  router.post('/fornecedores',rota(async(req,res)=>{const d=fornecedorSchema.parse(req.body);try{const {rows}=await pool.query('INSERT INTO fornecedores(empresa_id,nome,nome_fantasia,contato,telefone,email,cnpj,observacao,situacao) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',[req.empresa.id,d.nome,d.nomeFantasia,d.contato,d.telefone,d.email,cnpjFornecedor(d.cnpj),d.observacao,d.situacao]);res.status(201).json(formatarFornecedor(rows[0]));}catch(e){if(e.code==='23505')throw conflito('JÃ¡ existe fornecedor com este CNPJ.');throw e;}}));
  router.put('/fornecedores/:id',rota(async(req,res)=>{const d=fornecedorSchema.parse(req.body);try{const {rows}=await pool.query('UPDATE fornecedores SET nome=$3,nome_fantasia=$4,contato=$5,telefone=$6,email=$7,cnpj=$8,observacao=$9,situacao=$10,atualizado_em=now() WHERE empresa_id=$1 AND id=$2 RETURNING *',[req.empresa.id,uuid.parse(req.params.id),d.nome,d.nomeFantasia,d.contato,d.telefone,d.email,cnpjFornecedor(d.cnpj),d.observacao,d.situacao]);if(!rows[0])throw naoEncontrado('Fornecedor nÃ£o encontrado.');res.json(formatarFornecedor(rows[0]));}catch(e){if(e.code==='23505')throw conflito('JÃ¡ existe fornecedor com este CNPJ.');throw e;}}));
  const despesaSchema=z.object({descricao:z.string().trim().min(1).max(1000),categoriaId:uuid.optional(),categoria:z.string().trim().min(1).max(150).optional(),valor:z.union([z.string(),z.number()]),dataHora:dataIso,formaPagamento:z.string().trim().min(1).max(100),ordemServicoId:uuid.nullish(),observacao:texto(2000)}).strict().refine(d=>d.categoriaId||d.categoria,'Informe a categoria.');
  router.post('/despesas', rota(async(req,res)=>{const d=despesaSchema.parse(req.body);let categoria;if(d.categoriaId){categoria=(await pool.query('SELECT id,nome,situacao FROM categorias_despesa WHERE empresa_id=$1 AND id=$2',[req.empresa.id,d.categoriaId])).rows[0];}else{const nome=d.categoria.replace(/\s+/g,' ').trim();categoria=(await pool.query(`SELECT id,nome,situacao FROM categorias_despesa WHERE empresa_id=$1 AND lower(regexp_replace(btrim(nome),'\\s+',' ','g'))=lower($2)`,[req.empresa.id,nome])).rows[0];if(!categoria)categoria=(await pool.query('INSERT INTO categorias_despesa(empresa_id,nome) VALUES($1,$2) RETURNING id,nome,situacao',[req.empresa.id,nome])).rows[0];}if(!categoria)throw naoEncontrado('Categoria nÃ£o encontrada.');if(categoria.situacao!=='ATIVA')throw conflito('Categoria inativa nÃ£o pode ser usada em novo lanÃ§amento.');const {rows}=await pool.query(`INSERT INTO despesas (empresa_id,ordem_id,descricao,categoria,categoria_id,valor_centavos,data_hora,forma_pagamento,observacao) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,[req.empresa.id,d.ordemServicoId||null,d.descricao,categoria.nome,categoria.id,paraCentavos(d.valor,'o valor da despesa',{positivo:true}).toString(),d.dataHora,d.formaPagamento,d.observacao]);res.status(201).json(formatarDespesa(rows[0]));}));
  router.put('/despesas/:id', rota(async(req,res)=>{const id=uuid.parse(req.params.id);const d=despesaSchema.parse(req.body);const atual=(await pool.query('SELECT categoria_id FROM despesas WHERE empresa_id=$1 AND id=$2',[req.empresa.id,id])).rows[0];if(!atual)throw naoEncontrado('Despesa nÃ£o encontrada.');if((await pool.query('SELECT 1 FROM pagamentos_compra WHERE empresa_id=$1 AND despesa_id=$2',[req.empresa.id,id])).rowCount)throw conflito('Este lanÃ§amento Ã© um pagamento de compra e deve ser gerenciado pela compra.');const {rows:categoriasEncontradas}=await pool.query('SELECT id,nome,situacao FROM categorias_despesa WHERE empresa_id=$1 AND id=$2',[req.empresa.id,d.categoriaId]);const categoria=categoriasEncontradas[0];if(!categoria)throw naoEncontrado('Categoria nÃ£o encontrada.');if(categoria.situacao!=='ATIVA'&&categoria.id!==atual.categoria_id)throw conflito('Categoria inativa nÃ£o pode ser atribuÃ­da Ã  despesa.');const {rows}=await pool.query(`UPDATE despesas SET ordem_id=$3,descricao=$4,categoria=$5,categoria_id=$6,valor_centavos=$7,data_hora=$8,forma_pagamento=$9,observacao=$10,atualizado_em=now() WHERE empresa_id=$1 AND id=$2 RETURNING *`,[req.empresa.id,id,d.ordemServicoId||null,d.descricao,categoria.nome,categoria.id,paraCentavos(d.valor,'o valor da despesa',{positivo:true}).toString(),d.dataHora,d.formaPagamento,d.observacao]);res.json(formatarDespesa(rows[0]));}));
  router.delete('/despesas/:id', rota(async(req,res)=>{const id=uuid.parse(req.params.id);if((await pool.query('SELECT 1 FROM pagamentos_compra WHERE empresa_id=$1 AND despesa_id=$2',[req.empresa.id,id])).rowCount)throw conflito('Este lanÃ§amento Ã© um pagamento de compra e deve ser gerenciado pela compra.');const conciliada=await pool.query(`SELECT 1 FROM conciliacoes_financeiras c WHERE c.empresa_id=$1 AND c.tipo_lancamento='DESPESA' AND c.lancamento_id=$2 AND c.desfeito_em IS NULL UNION ALL SELECT 1 FROM itens_grupo_conciliacao_financeira g WHERE g.empresa_id=$1 AND g.tipo_lancamento='DESPESA' AND g.lancamento_id=$2 AND g.desfeito_em IS NULL LIMIT 1`,[req.empresa.id,id]);if(conciliada.rowCount)throw conflito('Esta despesa está conciliada. Desfaça a conciliação antes de excluir.');const resultado=await pool.query('DELETE FROM despesas WHERE empresa_id=$1 AND id=$2',[req.empresa.id,id]);if(!resultado.rowCount)throw naoEncontrado('Despesa nÃ£o encontrada.');res.status(204).end();}));
  router.get('/despesas', rota(async(req,res)=>{const p=validarPeriodo(req.query);const {rows}=await pool.query(`SELECT * FROM despesas WHERE empresa_id=$1 AND (NULLIF($2,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date >= NULLIF($2,'')::date) AND (NULLIF($3,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date <= NULLIF($3,'')::date) ORDER BY data_hora DESC`,[req.empresa.id,p.inicio,p.fim]);res.json(rows.map(formatarDespesa));}));

  router.get('/financeiro/resumo', rota(async(req,res)=>{
    const p=validarPeriodo(req.query);const parametros=[req.empresa.id,p.inicio,p.fim];
    const [ordens,recebimentosResultado,despesasResultado,totaisResultado]=await Promise.all([
      carregarOrdens(pool,req.empresa.id),
      pool.query(`SELECT * FROM recebimentos WHERE empresa_id=$1 AND (NULLIF($2,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date >= NULLIF($2,'')::date) AND (NULLIF($3,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date <= NULLIF($3,'')::date) ORDER BY data_hora DESC`,parametros),
      pool.query(`SELECT * FROM despesas WHERE empresa_id=$1 AND (NULLIF($2,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date >= NULLIF($2,'')::date) AND (NULLIF($3,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date <= NULLIF($3,'')::date) ORDER BY data_hora DESC`,parametros),
      pool.query(`
        SELECT
          COALESCE((SELECT sum(valor_total_centavos) FROM ordens_servico WHERE empresa_id=$1 AND tipo_atendimento='SERVICO' AND data_conclusao IS NOT NULL AND (NULLIF($2,'') IS NULL OR (data_conclusao AT TIME ZONE 'America/Sao_Paulo')::date >= NULLIF($2,'')::date) AND (NULLIF($3,'') IS NULL OR (data_conclusao AT TIME ZONE 'America/Sao_Paulo')::date <= NULLIF($3,'')::date)),0)::text AS servicos,
          COALESCE((SELECT sum(valor_centavos) FROM recebimentos WHERE empresa_id=$1 AND (NULLIF($2,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date >= NULLIF($2,'')::date) AND (NULLIF($3,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date <= NULLIF($3,'')::date)),0)::text AS recebido,
          COALESCE((SELECT sum(valor_centavos) FROM despesas WHERE empresa_id=$1 AND (NULLIF($2,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date >= NULLIF($2,'')::date) AND (NULLIF($3,'') IS NULL OR (data_hora AT TIME ZONE 'America/Sao_Paulo')::date <= NULLIF($3,'')::date)),0)::text AS despesas,
          COALESCE((SELECT sum(GREATEST(o.valor_total_centavos-o.valor_recebido_legado_centavos-COALESCE(r.total,0),0)) FROM ordens_servico o LEFT JOIN (SELECT empresa_id,ordem_id,sum(valor_centavos) AS total FROM recebimentos GROUP BY empresa_id,ordem_id) r ON r.empresa_id=o.empresa_id AND r.ordem_id=o.id WHERE o.empresa_id=$1 AND o.data_conclusao IS NOT NULL),0)::text AS receber,
          COALESCE((SELECT sum(round((i.valor_unitario_centavos-i.custo_unitario_centavos)*i.quantidade)) FROM itens_ordem i JOIN ordens_servico o ON o.empresa_id=i.empresa_id AND o.id=i.ordem_id WHERE o.empresa_id=$1 AND o.data_conclusao IS NOT NULL AND (NULLIF($2,'') IS NULL OR (o.data_conclusao AT TIME ZONE 'America/Sao_Paulo')::date >= NULLIF($2,'')::date) AND (NULLIF($3,'') IS NULL OR (o.data_conclusao AT TIME ZONE 'America/Sao_Paulo')::date <= NULLIF($3,'')::date)),0)::bigint::text AS margem
      `,parametros),
    ]);
    const categoriasResultado=await pool.query(`
      SELECT d.categoria, SUM(d.valor_centavos)::text AS valor_centavos
      FROM despesas d
      WHERE d.empresa_id=$1
        AND (NULLIF($2,'') IS NULL OR (d.data_hora AT TIME ZONE 'America/Sao_Paulo')::date >= NULLIF($2,'')::date)
        AND (NULLIF($3,'') IS NULL OR (d.data_hora AT TIME ZONE 'America/Sao_Paulo')::date <= NULLIF($3,'')::date)
        AND NOT EXISTS (SELECT 1 FROM pagamentos_compra pc WHERE pc.empresa_id=d.empresa_id AND pc.despesa_id=d.id)
      GROUP BY d.categoria
      UNION ALL
      SELECT cat.nome AS categoria,
             SUM(ROUND((a.valor_centavos::numeric * i.subtotal_centavos::numeric) / NULLIF(c.total_centavos::numeric,0)))::text AS valor_centavos
      FROM pagamentos_compra pc
      JOIN alocacoes_pagamento_compra a ON a.empresa_id=pc.empresa_id AND a.pagamento_id=pc.id
      JOIN compras c ON c.empresa_id=pc.empresa_id AND c.id=a.compra_id
      JOIN itens_compra i ON i.empresa_id=c.empresa_id AND i.compra_id=c.id
      JOIN categorias_despesa cat ON cat.empresa_id=i.empresa_id AND cat.id=i.categoria_despesa_id
      WHERE pc.empresa_id=$1
        AND (NULLIF($2,'') IS NULL OR (pc.data_hora AT TIME ZONE 'America/Sao_Paulo')::date >= NULLIF($2,'')::date)
        AND (NULLIF($3,'') IS NULL OR (pc.data_hora AT TIME ZONE 'America/Sao_Paulo')::date <= NULLIF($3,'')::date)
      GROUP BY cat.nome
    `,parametros);
    const noPeriodo=(iso)=>{if(!iso)return false;const dia=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date(iso));return(!p.inicio||dia>=p.inicio)&&(!p.fim||dia<=p.fim);};const concluidas=ordens.filter(o=>o.dataConclusao&&noPeriodo(o.dataConclusao));const t=totaisResultado.rows[0];const recebido=BigInt(t.recebido);const despesas=BigInt(t.despesas);
    res.json({osAbertas:ordens.filter(o=>!o.dataConclusao&&o.status!=='CANCELADA').length,concluidasNoPeriodo:concluidas.length,valorServicosConcluidos:deCentavos(t.servicos),recebidoNoPeriodo:deCentavos(recebido),despesasNoPeriodo:deCentavos(despesas),saldoMovimentacao:deCentavos(recebido-despesas),totalAReceber:deCentavos(t.receber),margemBrutaPecas:deCentavos(t.margem),pendenciasLegadas:ordens.filter(o=>o.pagamentoLegadoPendenteRevisao).length,recebimentosLegadosPendentes:ordens.filter(o=>o.pagamentoLegadoPendenteRevisao),ordensConcluidas:concluidas,recebimentos:recebimentosResultado.rows.map(linhaRecebimento),despesas:despesasResultado.rows.map(formatarDespesa),despesasPorCategoria:categoriasResultado.rows.map((item)=>({nome:item.categoria||'Outras despesas',valor:deCentavos(BigInt(item.valor_centavos||0))}))});
  }));

  router.get('/garantias', rota(async(req,res)=>{const dias=z.coerce.number().int().min(1).max(365).default(30).parse(req.query.dias);const {rows}=await pool.query("SELECT * FROM garantias WHERE empresa_id=$1 AND status='VIGENTE' AND data_vencimento<=now()+make_interval(days=>$2) ORDER BY data_vencimento",[req.empresa.id,dias]);res.json(rows.map(linhaGarantia));}));
  router.post('/garantias/:id/acionamento', rota(async(req,res)=>{const {rows}=await pool.query("UPDATE garantias SET status='ACIONADA',atualizado_em=now() WHERE empresa_id=$1 AND id=$2 RETURNING *",[req.empresa.id,uuid.parse(req.params.id)]);if(!rows[0])throw naoEncontrado('Garantia nÃ£o encontrada.');res.json(linhaGarantia(rows[0]));}));
  return router;
}

function formatarDespesa(item){return{id:item.id,ordemServicoId:item.ordem_id,categoriaId:item.categoria_id,descricao:item.descricao,categoria:item.categoria,valor:deCentavos(item.valor_centavos),dataHora:new Date(item.data_hora).toISOString(),formaPagamento:item.forma_pagamento,observacao:item.observacao};}
function formatarFornecedor(item){return{id:item.id,nome:item.nome,nomeFantasia:item.nome_fantasia,contato:item.contato,telefone:item.telefone,email:item.email,cnpj:item.cnpj,observacao:item.observacao,situacao:item.situacao};}
