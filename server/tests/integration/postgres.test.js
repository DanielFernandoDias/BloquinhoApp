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
import { validarBancoTeste } from '../../testing-database.js';

const senhaTeste='Senha de integração longa 2026!';
const config={ambiente:'test',porta:0,origem:'http://localhost:5173',databaseUrl:process.env.TEST_DATABASE_URL,databaseSsl:false,sessionSecret:'s'.repeat(64),tokenPepper:'p'.repeat(64),mfaEncryptionKey:'m'.repeat(64),sessionIdleMs:30*60_000,sessionAbsoluteMs:12*3_600_000,trustProxy:0,smtp:{host:'',port:1025,secure:false,user:'',password:'',from:'Bloquinho Teste <teste@localhost>'}};
const migrations=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..','migrations');

async function csrf(agente){return(await agente.get('/api/auth/csrf').expect(200)).body.token;}
async function login(agente,email,senha=senhaTeste){const token=await csrf(agente);const resposta=await agente.post('/api/auth/login').set('x-csrf-token',token).send({email,senha}).expect(200);return resposta.body.csrfToken;}
async function post(agente,caminho,token,body,status=200){return agente.post(caminho).set('x-csrf-token',token).send(body).expect(status);}
async function criarEmpresaUsuario(cliente,{prefixo,admin=false,senha=senhaTeste}){const hash=await criarHashSenha(senha);const email=`${prefixo}-${crypto.randomUUID()}@example.test`;let segredo=null;let selado=null;if(admin){segredo=criarSegredoMfa();selado=await selarSegredo(segredo,config.mfaEncryptionKey);}const usuario=await cliente.query(`INSERT INTO usuarios (nome,email_normalizado,senha_hash,email_verificado_em,situacao,administrador_sistema,mfa_situacao,mfa_segredo_selado,senha_alterada_em) VALUES ($1,$2,$3,now(),'ATIVO',$4,$5,$6,now()) RETURNING id`,[prefixo,email,hash,admin,admin?'ATIVO':'NAO_CONFIGURADO',selado]);let empresaId=null;if(!admin){const empresa=await cliente.query('INSERT INTO empresas (nome) VALUES ($1) RETURNING id',[`Empresa ${prefixo}`]);empresaId=empresa.rows[0].id;await cliente.query('INSERT INTO configuracoes_empresa (empresa_id,nome) VALUES ($1,$2)',[empresaId,`Empresa ${prefixo}`]);await cliente.query("INSERT INTO usuarios_empresas (usuario_id,empresa_id,papel) VALUES ($1,$2,'RESPONSAVEL')",[usuario.rows[0].id,empresaId]);}return{usuarioId:usuario.rows[0].id,empresaId,email,segredo};}
function item(nome='Peça',preco=50,quantidade=2){return{nome,codigo:'',unidade:'UNIDADE',quantidade,custoUnitario:20,valorUnitario:preco,pecaId:null};}
function backupValido(){return{formato:'bloquinho-backup',versao:4,exportadoEm:new Date().toISOString(),dados:{versao:4,proximoNumeroOS:2,clientes:[{id:'leg-c',nome:'Cliente legado',telefone:'',endereco:''}],pecas:[{id:'leg-p',nome:'Tubo legado',codigo:'',unidade:'METRO',custo:0,precoVenda:15.55}],ordens:[{id:'leg-o',numero:'OS-0099',clienteId:'leg-c',descricao:'Histórico',valorServico:300,valor:346.65,valorRecebidoLegado:0,status:'CONCLUIDA',dataAbertura:'2026-08-01T12:00:00.000Z',dataConclusao:'2026-08-02T12:00:00.000Z',itens:[{id:'leg-i1',pecaId:'leg-p',nome:'Tubo 1',codigo:'',unidade:'METRO',quantidade:1.5,custoUnitario:0,valorUnitario:15.55,subtotal:23.32},{id:'leg-i2',pecaId:'leg-p',nome:'Tubo 2',codigo:'',unidade:'METRO',quantidade:1.5,custoUnitario:0,valorUnitario:15.55,subtotal:23.33}]}],recebimentos:[{id:'leg-r',ordemServicoId:'leg-o',valor:346.65,dataHora:'2026-08-02T12:00:00.000Z',formaPagamento:'PIX'}],despesas:[],garantias:[]},prestador:{nome:'Empresa importada',documento:'',endereco:'',telefone:'',chavePix:'',imagemPerfil:'',mensagemFeedback:'',termoGarantia:''}};}

test('fluxo integrado com PostgreSQL real, isolamento, concorrência e importação',{timeout:120_000},async(t)=>{
  validarBancoTeste(process.env);
  process.env.NODE_ENV='test';
  await runner({databaseUrl:process.env.TEST_MIGRATIONS_DATABASE_URL,dir:migrations,direction:'up',migrationsTable:'pgmigrations',checkOrder:true,singleTransaction:true});
  const adminDb=new pg.Pool({connectionString:process.env.TEST_MIGRATIONS_DATABASE_URL,max:3});const pool=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL,max:10});const app=criarAplicacao({config,pool});
  t.after(async()=>{await pool.end();await adminDb.end();});
  const privilegios = await pool.query(`select has_schema_privilege(current_user, 'public', 'CREATE') as pode_criar, has_table_privilege(current_user, 'pgmigrations', 'SELECT') as pode_ler_migrations`);
  assert.equal(privilegios.rows[0].pode_criar, false);
  assert.equal(privilegios.rows[0].pode_ler_migrations, false);
  await assert.rejects(pool.query('create table public.nao_deve_existir (id integer)'));
  await assert.rejects(pool.query('select 1 from pgmigrations'));

  await t.test('401, CSRF, cookies e cache privado', async () => {
    await request(app).get('/api/ready').expect(200, { status: 'pronto' });
    for (const caminho of ['/api/clientes', '/api/ordens', '/api/financeiro/resumo', '/api/admin/usuarios']) {
      const resposta = await request(app).get(caminho).expect(401);
      assert.match(resposta.headers['cache-control'], /no-store/);
    }
    await request(app).post('/api/auth/login').send({}).expect(403);
    const agente = request.agent(app);
    const resposta = await agente.get('/api/auth/csrf').expect(200);
    const cookie = resposta.headers['set-cookie'].join(';');
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    const producao = criarAplicacao({ config: { ...config, ambiente: 'production', trustProxy: ['127.0.0.1', '::1'] }, pool });
    const segura = await request(producao).get('/api/auth/csrf').set('X-Forwarded-Proto', 'https').expect(200);
    assert.match(segura.headers['set-cookie'].join(';'), /Secure/);
    const naoConfiavel = criarAplicacao({ config: { ...config, ambiente: 'production', trustProxy: ['192.0.2.10'] }, pool });
    const forjada = await request(naoConfiavel).get('/api/auth/csrf').set('X-Forwarded-Proto', 'https').expect(200);
    assert.equal(forjada.headers['set-cookie'], undefined);
    const conta = await criarEmpresaUsuario(adminDb, { prefixo: 'csrf' });
    await login(agente, conta.email);
    await agente.post('/api/clientes').send({ nome: 'Sem CSRF' }).expect(403);
    assert.equal((await agente.get('/api/clientes').expect(200)).body.length, 0);
  });

  await t.test('MFA configurado, administração, convite, revogação e troca de empresa', async () => {
    const adm = await criarEmpresaUsuario(adminDb, { prefixo: 'admin-fluxo', admin: true });
    await adminDb.query("UPDATE usuarios SET mfa_situacao='NAO_CONFIGURADO',mfa_segredo_selado=NULL WHERE id=$1", [adm.usuarioId]);
    const agente = request.agent(app);
    let token = await login(agente, adm.email);
    await agente.get('/api/admin/empresas').expect(403);
    const preparo = (await post(agente, '/api/auth/mfa/preparar', token, {}, 200)).body;
    const confirmado = await post(agente, '/api/auth/mfa/confirmar', token, { codigo: await generate({ secret: preparo.segredo }) }, 200);
    assert.equal(confirmado.body.codigosRecuperacao.length, 8);
    token = await csrf(agente);
    for (const caminho of ['/api/clientes', '/api/ordens', '/api/financeiro/resumo']) await agente.get(caminho).expect(403);
    const empresa = (await post(agente, '/api/admin/empresas', token, { nome: 'Empresa sintética QA' }, 201)).body;
    const email = `responsavel-${crypto.randomUUID()}@example.test`;
    const convite = (await post(agente, `/api/admin/empresas/${empresa.id}/convites`, token, { nome: 'Responsável QA', email }, 201)).body;
    const { readdir, readFile } = await import('node:fs/promises');
    const mensagens = await Promise.all((await readdir('.local/mailbox')).filter(f => f.endsWith('.json')).map(async f => JSON.parse(await readFile(path.join('.local/mailbox', f), 'utf8'))));
    const mensagem = mensagens.find(m => m.para === email);
    assert.ok(mensagem);
    const ativacao = new URL(mensagem.texto.match(/http[^\s]+/)[0]).searchParams.get('token');
    const responsavel = request.agent(app);
    let rtoken = await csrf(responsavel);
    await post(responsavel, '/api/auth/ativacao', rtoken, { token: ativacao, senha: senhaTeste }, 200);
    rtoken = await login(responsavel, email);
    const cliente = (await post(responsavel, '/api/clientes', rtoken, { nome: 'Persistência QA' }, 201)).body;
    const outra = (await post(agente, '/api/admin/empresas', token, { nome: 'Segunda empresa QA' }, 201)).body;
    await post(agente, `/api/admin/empresas/${outra.id}/convites`, token, { nome: 'Responsável QA', email }, 201);
    await post(responsavel, '/api/auth/empresa-ativa', rtoken, { empresaId: outra.id }, 200);
    assert.equal((await responsavel.get('/api/clientes').expect(200)).body.length, 0);
    await post(responsavel, '/api/auth/empresa-ativa', rtoken, { empresaId: empresa.id }, 200);
    assert.equal((await responsavel.get('/api/clientes').expect(200)).body[0].id, cliente.id);
    await agente.patch(`/api/admin/usuarios/${convite.usuarioId}/situacao`).set('x-csrf-token', token).send({ situacao: 'SUSPENSO' }).expect(200);
    await responsavel.get('/api/clientes').expect(401);
    await agente.patch(`/api/admin/usuarios/${convite.usuarioId}/situacao`).set('x-csrf-token', token).send({ situacao: 'ATIVO' }).expect(200);
    await responsavel.get('/api/clientes').expect(401);
    rtoken = await login(responsavel, email);
    await post(responsavel, '/api/auth/empresa-ativa', rtoken, { empresaId: empresa.id }, 200);
    await adminDb.query('UPDATE sessoes_usuario SET revogada_em=now() WHERE usuario_id=$1', [convite.usuarioId]);
    await responsavel.get('/api/clientes').expect(401);
  });

  await t.test('identificadores e papéis enviados pelo cliente não ampliam acesso', async () => {
    const a = await criarEmpresaUsuario(adminDb, { prefixo: 'adulteracao-a' });
    const b = await criarEmpresaUsuario(adminDb, { prefixo: 'adulteracao-b' });
    const aa = request.agent(app), ab = request.agent(app);
    const ta = await login(aa, a.email), tb = await login(ab, b.email);
    const cliente = (await post(aa, '/api/clientes', ta, { nome: 'Empresa A' }, 201)).body;
    await ab.put(`/api/clientes/${cliente.id}`).set('x-csrf-token', tb).send({ nome: 'Adulterado' }).expect(404);
    await post(ab, '/api/auth/empresa-ativa', tb, { empresaId: a.empresaId }, 403);
    for (const extra of [{ papel: 'RESPONSAVEL' }, { administradorSistema: true }, { id: cliente.id }]) {
      await post(ab, '/api/clientes', tb, { nome: 'Adulterado', ...extra }, 400);
    }
    await adminDb.query("UPDATE usuarios_empresas SET papel='COLABORADOR' WHERE usuario_id=$1", [b.usuarioId]);
    await ab.put('/api/empresa').set('x-csrf-token', tb).send({ nome: 'Escalada', papel: 'RESPONSAVEL' }).expect(403);
    await post(ab, '/api/admin/empresas', tb, { nome: 'Escalada', administradorSistema: true }, 403);
    assert.equal((await aa.get('/api/clientes').expect(200)).body[0].nome, 'Empresa A');
  });

  await t.test('convite expirado não ativa conta e senha curta não consome convite', async () => {
    const email = `expiracao-${crypto.randomUUID()}@example.test`;
    const usuario = (await adminDb.query("INSERT INTO usuarios (nome,email_normalizado,situacao) VALUES ('Expiração QA',$1,'PENDENTE') RETURNING id", [email])).rows[0];
    const convite = await criarTokenAutenticacao(adminDb, { usuarioId: usuario.id, finalidade: 'ATIVACAO', pepper: config.tokenPepper });
    const agente = request.agent(app);
    const token = await csrf(agente);
    await post(agente, '/api/auth/ativacao', token, { token: convite, senha: 'x'.repeat(14) }, 400);
    assert.equal((await adminDb.query('SELECT usado_em FROM tokens_autenticacao WHERE usuario_id=$1', [usuario.id])).rows[0].usado_em, null);
    await adminDb.query("UPDATE tokens_autenticacao SET criado_em=now()-interval '2 minutes',expira_em=now()-interval '1 minute' WHERE usuario_id=$1", [usuario.id]);
    await post(agente, '/api/auth/ativacao', token, { token: convite, senha: senhaTeste }, 400);
    assert.equal((await adminDb.query('SELECT situacao FROM usuarios WHERE id=$1', [usuario.id])).rows[0].situacao, 'PENDENTE');
  });

  await t.test('duas empresas não leem nem vinculam recursos entre si',async()=>{const a=await criarEmpresaUsuario(adminDb,{prefixo:'isolamento-a'});const b=await criarEmpresaUsuario(adminDb,{prefixo:'isolamento-b'});const agenteA=request.agent(app);const agenteB=request.agent(app);const tokenA=await login(agenteA,a.email);const tokenB=await login(agenteB,b.email);const clienteA=(await post(agenteA,'/api/clientes',tokenA,{nome:'Cliente A',telefone:'',endereco:''},201)).body;const pecaA=(await post(agenteA,'/api/pecas',tokenA,{nome:'Peça A',codigo:'',unidade:'UNIDADE',custo:10,precoVenda:20},201)).body;await agenteB.get(`/api/clientes/${clienteA.id}/historico`).expect(404);const clienteB=(await post(agenteB,'/api/clientes',tokenB,{nome:'Cliente B',telefone:'',endereco:''},201)).body;await post(agenteB,'/api/ordens',tokenB,{clienteId:clienteA.id,descricao:'Invasão',valorServico:0,itens:[],dataAgendada:null},400);await post(agenteB,'/api/ordens',tokenB,{clienteId:clienteB.id,descricao:'Peça cruzada',valorServico:0,itens:[{...item(),pecaId:pecaA.id}],dataAgendada:null},400);await post(agenteB,'/api/clientes',tokenB,{nome:'Tentativa',telefone:'',endereco:'',empresaId:a.empresaId},400);assert.equal((await agenteB.get('/api/ordens').expect(200)).body.length,0);});

  await t.test('administrador exige MFA e não recebe acesso operacional implícito',async()=>{const adm=await criarEmpresaUsuario(adminDb,{prefixo:'admin',admin:true});const agente=request.agent(app);const token=await login(agente,adm.email);await agente.get('/api/admin/usuarios').expect(403);const codigo=await generate({secret:adm.segredo});await post(agente,'/api/auth/mfa/verificar',token,{codigo},200);await agente.get('/api/admin/usuarios').expect(200);await agente.get('/api/financeiro/resumo').expect(403);});

  await t.test('suspensões e revogações têm efeito imediato e reativação não restaura sessão',async()=>{const conta=await criarEmpresaUsuario(adminDb,{prefixo:'suspensao'});const agente=request.agent(app);let token=await login(agente,conta.email);await agente.get('/api/clientes').expect(200);await adminDb.query("UPDATE usuarios SET situacao='SUSPENSO' WHERE id=$1",[conta.usuarioId]);await agente.get('/api/auth/sessao').expect(401);await adminDb.query("UPDATE usuarios SET situacao='ATIVO' WHERE id=$1",[conta.usuarioId]);await agente.get('/api/auth/sessao').expect(401);token=await login(agente,conta.email);await adminDb.query("UPDATE empresas SET situacao='SUSPENSA' WHERE id=$1",[conta.empresaId]);await agente.get('/api/clientes').expect(403);const outra=await adminDb.query("INSERT INTO empresas (nome) VALUES ('Empresa alternativa') RETURNING id");await adminDb.query("INSERT INTO configuracoes_empresa (empresa_id,nome) VALUES ($1,'Empresa alternativa')",[outra.rows[0].id]);await adminDb.query("INSERT INTO usuarios_empresas (usuario_id,empresa_id,papel) VALUES ($1,$2,'RESPONSAVEL')",[conta.usuarioId,outra.rows[0].id]);await post(agente,'/api/auth/empresa-ativa',token,{empresaId:outra.rows[0].id},200);await agente.get('/api/clientes').expect(200);});

  await t.test('ativação e recuperação expiram, são de uso único e revogam sessões',async()=>{const email=`pendente-${crypto.randomUUID()}@example.test`;const pendente=await adminDb.query("INSERT INTO usuarios (nome,email_normalizado,situacao) VALUES ('Pendente',$1,'PENDENTE') RETURNING id",[email]);const tokenAtivacao=await criarTokenAutenticacao(adminDb,{usuarioId:pendente.rows[0].id,finalidade:'ATIVACAO',pepper:config.tokenPepper});const agente=request.agent(app);let csrfToken=await csrf(agente);await post(agente,'/api/auth/ativacao',csrfToken,{token:tokenAtivacao,senha:senhaTeste},200);await post(agente,'/api/auth/ativacao',csrfToken,{token:tokenAtivacao,senha:senhaTeste},400);const conta=await criarEmpresaUsuario(adminDb,{prefixo:'recuperacao'});const autenticado=request.agent(app);await login(autenticado,conta.email);const tokenRecuperacao=await criarTokenAutenticacao(adminDb,{usuarioId:conta.usuarioId,finalidade:'RECUPERACAO_SENHA',pepper:config.tokenPepper});csrfToken=await csrf(agente);const nova='Nova senha longa para integração 2026!';await post(agente,'/api/auth/recuperacao/confirmar',csrfToken,{token:tokenRecuperacao,senha:nova},200);await autenticado.get('/api/auth/sessao').expect(401);await post(agente,'/api/auth/recuperacao/confirmar',csrfToken,{token:tokenRecuperacao,senha:nova},400);await login(request.agent(app),conta.email,nova);const expirado=await criarTokenAutenticacao(adminDb,{usuarioId:conta.usuarioId,finalidade:'RECUPERACAO_SENHA',pepper:config.tokenPepper});await adminDb.query("UPDATE tokens_autenticacao SET criado_em=now()-interval '2 minutes', expira_em=now()-interval '1 minute' WHERE token_hash IS NOT NULL AND usuario_id=$1 AND usado_em IS NULL",[conta.usuarioId]);await post(agente,'/api/auth/recuperacao/confirmar',csrfToken,{token:expirado,senha:senhaTeste},400);});

  await t.test('operação composta é atômica e recebimentos concorrentes não duplicam nem excedem saldo',async()=>{const conta=await criarEmpresaUsuario(adminDb,{prefixo:'financeiro'});const agente=request.agent(app);const token=await login(agente,conta.email);const cliente=(await post(agente,'/api/clientes',token,{nome:'Cliente financeiro',telefone:'',endereco:''},201)).body;const ordem=(await post(agente,'/api/ordens',token,{clienteId:cliente.id,descricao:'Serviço 400',valorServico:300,itens:[item()],dataAgendada:null},201)).body;await post(agente,`/api/ordens/${ordem.id}/conclusao`,token,{valorServico:300,itens:[item()],confirmarTotal:true,servicoGratuito:false,prazoDiasGarantia:90,pagamentoInicial:{valor:401,receberTotal:false,dataHora:new Date().toISOString(),formaPagamento:'PIX',observacao:'',chaveIdempotencia:'falha-composta'}},409);let preservada=(await agente.get(`/api/ordens/${ordem.id}`).expect(200)).body;assert.equal(preservada.status,'NOVO');assert.equal(preservada.garantia,null);assert.equal(preservada.recebimentos.length,0);const conclusao=(await post(agente,`/api/ordens/${ordem.id}/conclusao`,token,{valorServico:300,itens:[item()],confirmarTotal:true,servicoGratuito:false,prazoDiasGarantia:90,pagamentoInicial:{valor:150,receberTotal:false,dataHora:new Date().toISOString(),formaPagamento:'PIX',observacao:'',chaveIdempotencia:'entrada-150'}},200)).body;assert.equal(conclusao.ordem.saldoPendente,250);const pagamento={valor:250,dataHora:new Date().toISOString(),formaPagamento:'PIX',observacao:'',chaveIdempotencia:'quitacao-unica'};const repetidos=await Promise.all([post(agente,`/api/ordens/${ordem.id}/recebimentos`,token,pagamento,201),post(agente,`/api/ordens/${ordem.id}/recebimentos`,token,pagamento,201)]);assert.equal(repetidos[0].body.id,repetidos[1].body.id);await post(agente,`/api/ordens/${ordem.id}/recebimentos`,token,{...pagamento,valor:249},409);preservada=(await agente.get(`/api/ordens/${ordem.id}`).expect(200)).body;assert.equal(preservada.recebimentos.length,2);assert.equal(preservada.saldoPendente,0);await post(agente,'/api/despesas',token,{descricao:'Materiais',categoria:'Peças e materiais',valor:40,dataHora:new Date().toISOString(),formaPagamento:'PIX',ordemServicoId:ordem.id,observacao:''},201);await post(agente,'/api/despesas',token,{descricao:'Pró-labore',categoria:'Pró-labore',valor:100,dataHora:new Date().toISOString(),formaPagamento:'PIX',ordemServicoId:null,observacao:''},201);const resumo=(await agente.get('/api/financeiro/resumo').expect(200)).body;assert.equal(resumo.valorServicosConcluidos,400);assert.equal(resumo.recebidoNoPeriodo,400);assert.equal(resumo.despesasNoPeriodo,140);assert.equal(resumo.saldoMovimentacao,260);assert.equal(resumo.totalAReceber,0);const ordem2=(await post(agente,'/api/ordens',token,{clienteId:cliente.id,descricao:'Concorrência',valorServico:400,itens:[],dataAgendada:null},201)).body;await post(agente,`/api/ordens/${ordem2.id}/conclusao`,token,{valorServico:400,itens:[],confirmarTotal:true,servicoGratuito:false,prazoDiasGarantia:null,pagamentoInicial:{valor:150,receberTotal:false,dataHora:new Date().toISOString(),formaPagamento:'PIX',observacao:'',chaveIdempotencia:'entrada-ordem-2'}},200);const [x,y]=await Promise.all([agente.post(`/api/ordens/${ordem2.id}/recebimentos`).set('x-csrf-token',token).send({...pagamento,chaveIdempotencia:'concorrente-a'}),agente.post(`/api/ordens/${ordem2.id}/recebimentos`).set('x-csrf-token',token).send({...pagamento,chaveIdempotencia:'concorrente-b'})]);assert.deepEqual([x.status,y.status].sort(),[201,409]);});

  await t.test('edição em atendimento, garantia, extrato por data e persistência após logout', async () => {
    const conta = await criarEmpresaUsuario(adminDb, { prefixo: 'mvp-datas' });
    const agente = request.agent(app);
    let token = await login(agente, conta.email);
    const cliente = (await post(agente, '/api/clientes', token, { nome: 'Cliente sintético' }, 201)).body;
    const peca = (await post(agente, '/api/pecas', token, { nome: 'Peça sintética', unidade: 'UNIDADE', custo: 20, precoVenda: 100 }, 201)).body;
    const dados = { clienteId: cliente.id, descricao: 'Atendimento QA', valorServico: 250, itens: [{ ...item('Peça sintética', 100, 1), pecaId: peca.id }], dataAgendada: null };
    let ordem = (await post(agente, '/api/ordens', token, dados, 201)).body;
    ordem = (await agente.patch(`/api/ordens/${ordem.id}/status`).set('x-csrf-token', token).send({ status: 'EM_ANDAMENTO', versao: ordem.versao }).expect(200)).body;
    ordem = (await agente.put(`/api/ordens/${ordem.id}`).set('x-csrf-token', token).send({ ...dados, valorServico: 300, diagnostico: 'Diagnóstico revisado', versao: ordem.versao }).expect(200)).body;
    assert.equal(ordem.valor, 400);
    const pagamento = { valor: 150, dataHora: '2026-09-04T23:59:59-03:00', formaPagamento: 'PIX', observacao: '', chaveIdempotencia: 'data-parcial' };
    ordem = (await post(agente, `/api/ordens/${ordem.id}/conclusao`, token, { valorServico: 300, itens: dados.itens, confirmarTotal: true, prazoDiasGarantia: 90, pagamentoInicial: pagamento }, 200)).body.ordem;
    assert.equal(ordem.garantia.prazoDias, 90);
    assert.equal(ordem.saldoPendente, 250);
    await post(agente, `/api/ordens/${ordem.id}/recebimentos`, token, { ...pagamento, valor: 250, dataHora: '2026-09-05T00:00:00-03:00', chaveIdempotencia: 'data-restante' }, 201);
    for (const [categoria, valor] of [['Peças e materiais', 40], ['Pró-labore', 100]]) await post(agente, '/api/despesas', token, { descricao: categoria, categoria, valor, dataHora: '2026-09-05T12:00:00-03:00', formaPagamento: 'PIX' }, 201);
    const resumo = (await agente.get('/api/financeiro/resumo').expect(200)).body;
    assert.deepEqual([resumo.recebidoNoPeriodo, resumo.despesasNoPeriodo, resumo.saldoMovimentacao, resumo.totalAReceber], [400, 140, 260, 0]);
    for (const [dia, recebido] of [['2026-09-04', 150], ['2026-09-05', 250]]) {
      const periodo = (await agente.get(`/api/financeiro/resumo?inicio=${dia}&fim=${dia}`).expect(200)).body;
      assert.equal(periodo.recebidoNoPeriodo, recebido);
      assert.equal(periodo.recebimentos.length, 1);
    }
    await post(agente, '/api/auth/logout', token, {}, 204);
    await agente.get('/api/ordens').expect(401);
    token = await login(agente, conta.email);
    const persistida = (await agente.get(`/api/ordens/${ordem.id}`).expect(200)).body;
    assert.equal(persistida.diagnostico, 'Diagnóstico revisado');
    assert.equal(persistida.recebimentos.length, 2);
    assert.equal(persistida.saldoPendente, 0);
  });

  await t.test('importação valida antes, preserva histórico e reimportação não duplica', async () => {
    const conta = await criarEmpresaUsuario(adminDb, { prefixo: 'importacao' });
    const agente = request.agent(app);
    const token = await login(agente, conta.email);
    const invalido = backupValido();
    delete invalido.dados.ordens[0].valor;
    await post(agente, '/api/importacoes/preview', token, { backup: invalido }, 400);
    assert.equal((await agente.get('/api/clientes').expect(200)).body.length, 0);

    const valido = backupValido();
    valido.usuarios = [{ email: 'identidade-simulada@example.test', senha: 'NAO_IMPORTAR', administradorSistema: true }];
    valido.permissoes = ['ADMIN'];
    valido.sessao = { usuarioId: 'simulado' };
    const identidadeAntes = (await adminDb.query('SELECT senha_hash,administrador_sistema FROM usuarios WHERE id=$1', [conta.usuarioId])).rows[0];
    let previa = (await post(agente, '/api/importacoes/preview', token, { backup: valido }, 201)).body;
    assert.equal(previa.resumo.destino.id, conta.empresaId);
    assert.deepEqual([previa.resumo.clientes, previa.resumo.pecas, previa.resumo.ordens, previa.resumo.totalOrdens, previa.resumo.totalRecebimentos], [1, 1, 1, 346.65, 346.65]);
    await post(agente, '/api/importacoes/confirmar', token, { previewId: previa.previewId, empresaDestinoId: crypto.randomUUID(), confirmarDestino: true }, 409);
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
    assert.equal(JSON.stringify(exportado).includes('NAO_IMPORTAR'), false);
    assert.equal((await adminDb.query("SELECT count(*)::int AS total FROM usuarios WHERE email_normalizado='identidade-simulada@example.test'")).rows[0].total, 0);
    const identidadeDepois = (await adminDb.query('SELECT senha_hash,administrador_sistema FROM usuarios WHERE id=$1', [conta.usuarioId])).rows[0];
    assert.equal(identidadeDepois.senha_hash === identidadeAntes.senha_hash, true);
    assert.equal(identidadeDepois.administrador_sistema, false);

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
