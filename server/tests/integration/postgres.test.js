import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import request from 'supertest';
import { runner } from 'node-pg-migrate';
import { generate } from 'otplib';
import { criarAplicacao } from '../../app.js';
import { criarHashSenha } from '../../security/passwords.js';
import { criarSegredoMfa, selarSegredo } from '../../security/mfa.js';
import { criarTokenAutenticacao } from '../../services/auth-tokens.js';

const habilitado=Boolean(process.env.TEST_DATABASE_URL&&process.env.TEST_MIGRATIONS_DATABASE_URL&&process.env.TEST_DATABASE_APP_ROLE);
const senhaTeste='Senha de integração longa 2026!';
const config={ambiente:'test',porta:0,origem:'http://localhost:5173',databaseUrl:process.env.TEST_DATABASE_URL,databaseSsl:false,sessionSecret:'s'.repeat(64),tokenPepper:'p'.repeat(64),mfaEncryptionKey:'m'.repeat(64),sessionIdleMs:30*60_000,sessionAbsoluteMs:12*3_600_000,trustProxy:0,smtp:{host:'',port:1025,secure:false,user:'',password:'',from:'Bloquinho Teste <teste@localhost>'}};
const migrations=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..','migrations');

async function csrf(agente){return(await agente.get('/api/auth/csrf').expect(200)).body.token;}
async function login(agente,email,senha=senhaTeste){const token=await csrf(agente);const resposta=await agente.post('/api/auth/login').set('x-csrf-token',token).send({email,senha}).expect(200);return resposta.body.csrfToken;}
async function post(agente,caminho,token,body,status=200){return agente.post(caminho).set('x-csrf-token',token).send(body).expect(status);}
async function criarEmpresaUsuario(cliente,{prefixo,admin=false,senha=senhaTeste}){const hash=await criarHashSenha(senha);const email=`${prefixo}-${crypto.randomUUID()}@example.test`;let segredo=null;let selado=null;if(admin){segredo=criarSegredoMfa();selado=await selarSegredo(segredo,config.mfaEncryptionKey);}const usuario=await cliente.query(`INSERT INTO usuarios (nome,email_normalizado,senha_hash,email_verificado_em,situacao,administrador_sistema,mfa_situacao,mfa_segredo_selado,senha_alterada_em) VALUES ($1,$2,$3,now(),'ATIVO',$4,$5,$6,now()) RETURNING id`,[prefixo,email,hash,admin,admin?'ATIVO':'NAO_CONFIGURADO',selado]);let empresaId=null;if(!admin){const empresa=await cliente.query('INSERT INTO empresas (nome) VALUES ($1) RETURNING id',[`Empresa ${prefixo}`]);empresaId=empresa.rows[0].id;await cliente.query('INSERT INTO configuracoes_empresa (empresa_id,nome) VALUES ($1,$2)',[empresaId,`Empresa ${prefixo}`]);await cliente.query("INSERT INTO usuarios_empresas (usuario_id,empresa_id,papel) VALUES ($1,$2,'RESPONSAVEL')",[usuario.rows[0].id,empresaId]);}return{usuarioId:usuario.rows[0].id,empresaId,email,segredo};}
function item(nome='Peça',preco=50,quantidade=2){return{nome,codigo:'',unidade:'UNIDADE',quantidade,custoUnitario:20,valorUnitario:preco,pecaId:null};}
function backupValido(){return{formato:'bloquinho-backup',versao:4,exportadoEm:new Date().toISOString(),dados:{versao:4,proximoNumeroOS:2,clientes:[{id:'leg-c',nome:'Cliente legado',telefone:'',endereco:''}],pecas:[{id:'leg-p',nome:'Tubo legado',codigo:'',unidade:'METRO',custo:0,precoVenda:15.55}],ordens:[{id:'leg-o',numero:'OS-0099',clienteId:'leg-c',descricao:'Histórico',valorServico:300,valor:346.65,valorRecebidoLegado:0,status:'CONCLUIDA',dataAbertura:'2026-08-01T12:00:00.000Z',dataConclusao:'2026-08-02T12:00:00.000Z',itens:[{id:'leg-i1',pecaId:'leg-p',nome:'Tubo 1',codigo:'',unidade:'METRO',quantidade:1.5,custoUnitario:0,valorUnitario:15.55,subtotal:23.32},{id:'leg-i2',pecaId:'leg-p',nome:'Tubo 2',codigo:'',unidade:'METRO',quantidade:1.5,custoUnitario:0,valorUnitario:15.55,subtotal:23.33}]}],recebimentos:[{id:'leg-r',ordemServicoId:'leg-o',valor:346.65,dataHora:'2026-08-02T12:00:00.000Z',formaPagamento:'PIX'}],despesas:[],garantias:[]},prestador:{nome:'Empresa importada',documento:'',endereco:'',telefone:'',chavePix:'',imagemPerfil:'',mensagemFeedback:'',termoGarantia:''}};}

test('fluxo integrado com PostgreSQL real, isolamento, concorrência e importação',{skip:!habilitado,timeout:120_000},async(t)=>{
  process.env.NODE_ENV='test';
  await runner({databaseUrl:process.env.TEST_MIGRATIONS_DATABASE_URL,dir:migrations,direction:'up',migrationsTable:'pgmigrations',checkOrder:true,singleTransaction:true});
  const adminDb=new pg.Pool({connectionString:process.env.TEST_MIGRATIONS_DATABASE_URL,max:3});const pool=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL,max:10});const app=criarAplicacao({config,pool});
  t.after(async()=>{await pool.end();await adminDb.end();});

  await t.test('duas empresas não leem nem vinculam recursos entre si',async()=>{const a=await criarEmpresaUsuario(adminDb,{prefixo:'isolamento-a'});const b=await criarEmpresaUsuario(adminDb,{prefixo:'isolamento-b'});const agenteA=request.agent(app);const agenteB=request.agent(app);const tokenA=await login(agenteA,a.email);const tokenB=await login(agenteB,b.email);const clienteA=(await post(agenteA,'/api/clientes',tokenA,{nome:'Cliente A',telefone:'',endereco:''},201)).body;const pecaA=(await post(agenteA,'/api/pecas',tokenA,{nome:'Peça A',codigo:'',unidade:'UNIDADE',custo:10,precoVenda:20},201)).body;await agenteB.get(`/api/clientes/${clienteA.id}/historico`).expect(404);const clienteB=(await post(agenteB,'/api/clientes',tokenB,{nome:'Cliente B',telefone:'',endereco:''},201)).body;await post(agenteB,'/api/ordens',tokenB,{clienteId:clienteA.id,descricao:'Invasão',valorServico:0,itens:[],dataAgendada:null},400);await post(agenteB,'/api/ordens',tokenB,{clienteId:clienteB.id,descricao:'Peça cruzada',valorServico:0,itens:[{...item(),pecaId:pecaA.id}],dataAgendada:null},400);await post(agenteB,'/api/clientes',tokenB,{nome:'Tentativa',telefone:'',endereco:'',empresaId:a.empresaId},400);assert.equal((await agenteB.get('/api/ordens').expect(200)).body.length,0);});

  await t.test('administrador exige MFA e não recebe acesso operacional implícito',async()=>{const adm=await criarEmpresaUsuario(adminDb,{prefixo:'admin',admin:true});const agente=request.agent(app);const token=await login(agente,adm.email);await agente.get('/api/admin/usuarios').expect(403);const codigo=await generate({secret:adm.segredo});await post(agente,'/api/auth/mfa/verificar',token,{codigo},200);await agente.get('/api/admin/usuarios').expect(200);await agente.get('/api/financeiro/resumo').expect(403);});

  await t.test('suspensões e revogações têm efeito imediato e reativação não restaura sessão',async()=>{const conta=await criarEmpresaUsuario(adminDb,{prefixo:'suspensao'});const agente=request.agent(app);let token=await login(agente,conta.email);await agente.get('/api/clientes').expect(200);await adminDb.query("UPDATE usuarios SET situacao='SUSPENSO' WHERE id=$1",[conta.usuarioId]);await agente.get('/api/auth/sessao').expect(401);await adminDb.query("UPDATE usuarios SET situacao='ATIVO' WHERE id=$1",[conta.usuarioId]);await agente.get('/api/auth/sessao').expect(401);token=await login(agente,conta.email);await adminDb.query("UPDATE empresas SET situacao='SUSPENSA' WHERE id=$1",[conta.empresaId]);await agente.get('/api/clientes').expect(403);const outra=await adminDb.query("INSERT INTO empresas (nome) VALUES ('Empresa alternativa') RETURNING id");await adminDb.query("INSERT INTO configuracoes_empresa (empresa_id,nome) VALUES ($1,'Empresa alternativa')",[outra.rows[0].id]);await adminDb.query("INSERT INTO usuarios_empresas (usuario_id,empresa_id,papel) VALUES ($1,$2,'RESPONSAVEL')",[conta.usuarioId,outra.rows[0].id]);await post(agente,'/api/auth/empresa-ativa',token,{empresaId:outra.rows[0].id},200);await agente.get('/api/clientes').expect(200);});

  await t.test('ativação e recuperação expiram, são de uso único e revogam sessões',async()=>{const email=`pendente-${crypto.randomUUID()}@example.test`;const pendente=await adminDb.query("INSERT INTO usuarios (nome,email_normalizado,situacao) VALUES ('Pendente',$1,'PENDENTE') RETURNING id",[email]);const tokenAtivacao=await criarTokenAutenticacao(adminDb,{usuarioId:pendente.rows[0].id,finalidade:'ATIVACAO',pepper:config.tokenPepper});const agente=request.agent(app);let csrfToken=await csrf(agente);await post(agente,'/api/auth/ativacao',csrfToken,{token:tokenAtivacao,senha:senhaTeste},200);await post(agente,'/api/auth/ativacao',csrfToken,{token:tokenAtivacao,senha:senhaTeste},400);const conta=await criarEmpresaUsuario(adminDb,{prefixo:'recuperacao'});const autenticado=request.agent(app);await login(autenticado,conta.email);const tokenRecuperacao=await criarTokenAutenticacao(adminDb,{usuarioId:conta.usuarioId,finalidade:'RECUPERACAO_SENHA',pepper:config.tokenPepper});csrfToken=await csrf(agente);const nova='Nova senha longa para integração 2026!';await post(agente,'/api/auth/recuperacao/confirmar',csrfToken,{token:tokenRecuperacao,senha:nova},200);await autenticado.get('/api/auth/sessao').expect(401);await post(agente,'/api/auth/recuperacao/confirmar',csrfToken,{token:tokenRecuperacao,senha:nova},400);await login(request.agent(app),conta.email,nova);const expirado=await criarTokenAutenticacao(adminDb,{usuarioId:conta.usuarioId,finalidade:'RECUPERACAO_SENHA',pepper:config.tokenPepper});await adminDb.query("UPDATE tokens_autenticacao SET criado_em=now()-interval '2 minutes', expira_em=now()-interval '1 minute' WHERE token_hash IS NOT NULL AND usuario_id=$1 AND usado_em IS NULL",[conta.usuarioId]);await post(agente,'/api/auth/recuperacao/confirmar',csrfToken,{token:expirado,senha:senhaTeste},400);});

  await t.test('operação composta é atômica e recebimentos concorrentes não duplicam nem excedem saldo',async()=>{const conta=await criarEmpresaUsuario(adminDb,{prefixo:'financeiro'});const agente=request.agent(app);const token=await login(agente,conta.email);const cliente=(await post(agente,'/api/clientes',token,{nome:'Cliente financeiro',telefone:'',endereco:''},201)).body;const ordem=(await post(agente,'/api/ordens',token,{clienteId:cliente.id,descricao:'Serviço 400',valorServico:300,itens:[item()],dataAgendada:null},201)).body;await post(agente,`/api/ordens/${ordem.id}/conclusao`,token,{valorServico:300,itens:[item()],confirmarTotal:true,servicoGratuito:false,prazoDiasGarantia:90,pagamentoInicial:{valor:401,receberTotal:false,dataHora:new Date().toISOString(),formaPagamento:'PIX',observacao:'',chaveIdempotencia:'falha-composta'}},409);let preservada=(await agente.get(`/api/ordens/${ordem.id}`).expect(200)).body;assert.equal(preservada.status,'NOVO');assert.equal(preservada.garantia,null);assert.equal(preservada.recebimentos.length,0);const conclusao=(await post(agente,`/api/ordens/${ordem.id}/conclusao`,token,{valorServico:300,itens:[item()],confirmarTotal:true,servicoGratuito:false,prazoDiasGarantia:90,pagamentoInicial:{valor:150,receberTotal:false,dataHora:new Date().toISOString(),formaPagamento:'PIX',observacao:'',chaveIdempotencia:'entrada-150'}},200)).body;assert.equal(conclusao.ordem.saldoPendente,250);const pagamento={valor:250,dataHora:new Date().toISOString(),formaPagamento:'PIX',observacao:'',chaveIdempotencia:'quitacao-unica'};const repetidos=await Promise.all([post(agente,`/api/ordens/${ordem.id}/recebimentos`,token,pagamento,201),post(agente,`/api/ordens/${ordem.id}/recebimentos`,token,pagamento,201)]);assert.equal(repetidos[0].body.id,repetidos[1].body.id);await post(agente,`/api/ordens/${ordem.id}/recebimentos`,token,{...pagamento,valor:249},409);preservada=(await agente.get(`/api/ordens/${ordem.id}`).expect(200)).body;assert.equal(preservada.recebimentos.length,2);assert.equal(preservada.saldoPendente,0);await post(agente,'/api/despesas',token,{descricao:'Materiais',categoria:'Peças e materiais',valor:40,dataHora:new Date().toISOString(),formaPagamento:'PIX',ordemServicoId:ordem.id,observacao:''},201);await post(agente,'/api/despesas',token,{descricao:'Pró-labore',categoria:'Pró-labore',valor:100,dataHora:new Date().toISOString(),formaPagamento:'PIX',ordemServicoId:null,observacao:''},201);const resumo=(await agente.get('/api/financeiro/resumo').expect(200)).body;assert.equal(resumo.valorServicosConcluidos,400);assert.equal(resumo.recebidoNoPeriodo,400);assert.equal(resumo.despesasNoPeriodo,140);assert.equal(resumo.saldoMovimentacao,260);assert.equal(resumo.totalAReceber,0);const ordem2=(await post(agente,'/api/ordens',token,{clienteId:cliente.id,descricao:'Concorrência',valorServico:400,itens:[],dataAgendada:null},201)).body;await post(agente,`/api/ordens/${ordem2.id}/conclusao`,token,{valorServico:400,itens:[],confirmarTotal:true,servicoGratuito:false,prazoDiasGarantia:null,pagamentoInicial:{valor:150,receberTotal:false,dataHora:new Date().toISOString(),formaPagamento:'PIX',observacao:'',chaveIdempotencia:'entrada-ordem-2'}},200);const [x,y]=await Promise.all([agente.post(`/api/ordens/${ordem2.id}/recebimentos`).set('x-csrf-token',token).send({...pagamento,chaveIdempotencia:'concorrente-a'}),agente.post(`/api/ordens/${ordem2.id}/recebimentos`).set('x-csrf-token',token).send({...pagamento,chaveIdempotencia:'concorrente-b'})]);assert.deepEqual([x.status,y.status].sort(),[201,409]);});

  await t.test('importação valida antes, preserva histórico e reimportação não duplica', async () => {
    const conta = await criarEmpresaUsuario(adminDb, { prefixo: 'importacao' });
    const agente = request.agent(app);
    const token = await login(agente, conta.email);
    const invalido = backupValido();
    delete invalido.dados.ordens[0].valor;
    await post(agente, '/api/importacoes/preview', token, { backup: invalido }, 400);
    assert.equal((await agente.get('/api/clientes').expect(200)).body.length, 0);

    const valido = backupValido();
    let previa = (await post(agente, '/api/importacoes/preview', token, { backup: valido }, 201)).body;
    await post(agente, '/api/importacoes/confirmar', token, { previewId: previa.previewId, empresaDestinoId: conta.empresaId, confirmarDestino: true }, 201);
    let ordens = (await agente.get('/api/ordens').expect(200)).body;
    assert.equal(ordens.length, 1);
    assert.equal(ordens[0].valor, 346.65);
    assert.equal(ordens[0].saldoPendente, 0);
    assert.equal(ordens[0].divergenciaHistorica, true);

    previa = (await post(agente, '/api/importacoes/preview', token, { backup: valido }, 201)).body;
    assert.equal(previa.resumo.jaImportado, true);
    await post(agente, '/api/importacoes/confirmar', token, { previewId: previa.previewId, empresaDestinoId: conta.empresaId, confirmarDestino: true }, 200);

    const incremental = structuredClone(valido);
    incremental.exportadoEm = new Date(Date.now() + 1_000).toISOString();
    incremental.dados.clientes.push({ id: 'leg-c2', nome: 'Novo cliente legado', telefone: '', endereco: '' });
    previa = (await post(agente, '/api/importacoes/preview', token, { backup: incremental }, 201)).body;
    assert.ok(previa.resumo.registrosJaImportados > 0);
    await post(agente, '/api/importacoes/confirmar', token, { previewId: previa.previewId, empresaDestinoId: conta.empresaId, confirmarDestino: true }, 201);
    assert.equal((await agente.get('/api/clientes').expect(200)).body.length, 2);

    ordens = (await agente.get('/api/ordens').expect(200)).body;
    assert.equal(ordens.length, 1);
    const exportado = (await agente.get('/api/backup').expect(200)).body;
    assert.equal(exportado.dados.ordens[0].valor, 346.65);
    assert.equal(exportado.dados.ordens[0].itens[0].subtotal, 23.32);

    const poolReiniciado = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 3 });
    try {
      const appReiniciado = criarAplicacao({ config, pool: poolReiniciado });
      const novaInstancia = request.agent(appReiniciado);
      await login(novaInstancia, conta.email);
      assert.equal((await novaInstancia.get('/api/ordens').expect(200)).body.length, 1);
      assert.equal((await novaInstancia.get('/api/clientes').expect(200)).body.length, 2);
    } finally {
      await poolReiniciado.end();
    }
  });
});
