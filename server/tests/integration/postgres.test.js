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
import * as migration004 from '../../migrations/004_categoria_nome_normalizado.js';
import { concluirOAuth, desconectar, iniciarOAuth, obterConexao, sincronizar } from '../../services/mercado-pago.js';

const senhaTeste='Senha de integraÃ§Ã£o longa 2026!';
const config={ambiente:'test',porta:0,origem:'http://localhost:5173',databaseUrl:process.env.TEST_DATABASE_URL,databaseSsl:false,sessionSecret:'s'.repeat(64),tokenPepper:'p'.repeat(64),mfaEncryptionKey:'m'.repeat(64),sessionIdleMs:30*60_000,sessionAbsoluteMs:12*3_600_000,trustProxy:0,smtp:{host:'',port:1025,secure:false,user:'',password:'',from:'Bloquinho Teste <teste@localhost>'}};
const migrations=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..','migrations');

async function csrf(agente){return(await agente.get('/api/auth/csrf').expect(200)).body.token;}
async function login(agente,email,senha=senhaTeste){const token=await csrf(agente);const resposta=await agente.post('/api/auth/login').set('x-csrf-token',token).send({email,senha}).expect(200);return resposta.body.csrfToken;}
async function post(agente,caminho,token,body,status=200){const clienteValido=caminho==='/api/clientes'&&status===201?{cidade:'BrasÃ­lia',uf:'DF',...body}:body;return agente.post(caminho).set('x-csrf-token',token).send(clienteValido).expect(status);}
async function criarEmpresaUsuario(cliente,{prefixo,admin=false,senha=senhaTeste}){const hash=await criarHashSenha(senha);const email=`${prefixo}-${crypto.randomUUID()}@example.test`;let segredo=null;let selado=null;if(admin){segredo=criarSegredoMfa();selado=await selarSegredo(segredo,config.mfaEncryptionKey);}const usuario=await cliente.query(`INSERT INTO usuarios (nome,email_normalizado,senha_hash,email_verificado_em,situacao,administrador_sistema,mfa_situacao,mfa_segredo_selado,senha_alterada_em) VALUES ($1,$2,$3,now(),'ATIVO',$4,$5,$6,now()) RETURNING id`,[prefixo,email,hash,admin,admin?'ATIVO':'NAO_CONFIGURADO',selado]);let empresaId=null;if(!admin){const empresa=await cliente.query('INSERT INTO empresas (nome) VALUES ($1) RETURNING id',[`Empresa ${prefixo}`]);empresaId=empresa.rows[0].id;await cliente.query('INSERT INTO configuracoes_empresa (empresa_id,nome) VALUES ($1,$2)',[empresaId,`Empresa ${prefixo}`]);await cliente.query("INSERT INTO usuarios_empresas (usuario_id,empresa_id,papel) VALUES ($1,$2,'RESPONSAVEL')",[usuario.rows[0].id,empresaId]);}return{usuarioId:usuario.rows[0].id,empresaId,email,segredo};}
function item(nome='PeÃ§a',preco=50,quantidade=2){return{nome,codigo:'',unidade:'UNIDADE',quantidade,custoUnitario:20,valorUnitario:preco,pecaId:null};}
function backupValido(){return{formato:'bloquinho-backup',versao:4,exportadoEm:new Date().toISOString(),dados:{versao:4,proximoNumeroOS:2,clientes:[{id:'leg-c',nome:'Cliente legado',telefone:'',endereco:''}],pecas:[{id:'leg-p',nome:'Tubo legado',codigo:'',unidade:'METRO',custo:0,precoVenda:15.55}],ordens:[{id:'leg-o',numero:'OS-0099',clienteId:'leg-c',descricao:'HistÃ³rico',valorServico:300,valor:346.65,valorRecebidoLegado:0,status:'CONCLUIDA',dataAbertura:'2026-08-01T12:00:00.000Z',dataConclusao:'2026-08-02T12:00:00.000Z',itens:[{id:'leg-i1',pecaId:'leg-p',nome:'Tubo 1',codigo:'',unidade:'METRO',quantidade:1.5,custoUnitario:0,valorUnitario:15.55,subtotal:23.32},{id:'leg-i2',pecaId:'leg-p',nome:'Tubo 2',codigo:'',unidade:'METRO',quantidade:1.5,custoUnitario:0,valorUnitario:15.55,subtotal:23.33}]}],recebimentos:[{id:'leg-r',ordemServicoId:'leg-o',valor:346.65,dataHora:'2026-08-02T12:00:00.000Z',formaPagamento:'PIX'}],despesas:[],garantias:[]},prestador:{nome:'Empresa importada',documento:'',endereco:'',telefone:'',chavePix:'',imagemPerfil:'',mensagemFeedback:'',termoGarantia:''}};}

test('fluxo integrado com PostgreSQL real, isolamento, concorrÃªncia e importaÃ§Ã£o',{timeout:120_000},async(t)=>{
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

  await t.test('MFA configurado, administraÃ§Ã£o, convite, revogaÃ§Ã£o e troca de empresa', async () => {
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
    const empresa = (await post(agente, '/api/admin/empresas', token, { nome: 'Empresa sintÃ©tica QA' }, 201)).body;
    const email = `responsavel-${crypto.randomUUID()}@example.test`;
    const convite = (await post(agente, `/api/admin/empresas/${empresa.id}/convites`, token, { nome: 'ResponsÃ¡vel QA', email }, 201)).body;
    const { readdir, readFile } = await import('node:fs/promises');
    const mensagens = await Promise.all((await readdir('.local/mailbox')).filter(f => f.endsWith('.json')).map(async f => JSON.parse(await readFile(path.join('.local/mailbox', f), 'utf8'))));
    const mensagem = mensagens.find(m => m.para === email);
    assert.ok(mensagem);
    const ativacao = new URL(mensagem.texto.match(/http[^\s]+/)[0]).searchParams.get('token');
    const responsavel = request.agent(app);
    let rtoken = await csrf(responsavel);
    await post(responsavel, '/api/auth/ativacao', rtoken, { token: ativacao, senha: senhaTeste }, 200);
    rtoken = await login(responsavel, email);
    const cliente = (await post(responsavel, '/api/clientes', rtoken, { nome: 'PersistÃªncia QA' }, 201)).body;
    const outra = (await post(agente, '/api/admin/empresas', token, { nome: 'Segunda empresa QA' }, 201)).body;
    await post(agente, `/api/admin/empresas/${outra.id}/convites`, token, { nome: 'ResponsÃ¡vel QA', email }, 201);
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

  await t.test('identificadores e papÃ©is enviados pelo cliente nÃ£o ampliam acesso', async () => {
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

  await t.test('convite expirado nÃ£o ativa conta e senha curta nÃ£o consome convite', async () => {
    const email = `expiracao-${crypto.randomUUID()}@example.test`;
    const usuario = (await adminDb.query("INSERT INTO usuarios (nome,email_normalizado,situacao) VALUES ('ExpiraÃ§Ã£o QA',$1,'PENDENTE') RETURNING id", [email])).rows[0];
    const convite = await criarTokenAutenticacao(adminDb, { usuarioId: usuario.id, finalidade: 'ATIVACAO', pepper: config.tokenPepper });
    const agente = request.agent(app);
    const token = await csrf(agente);
    await post(agente, '/api/auth/ativacao', token, { token: convite, senha: 'x'.repeat(14) }, 400);
    assert.equal((await adminDb.query('SELECT usado_em FROM tokens_autenticacao WHERE usuario_id=$1', [usuario.id])).rows[0].usado_em, null);
    await adminDb.query("UPDATE tokens_autenticacao SET criado_em=now()-interval '2 minutes',expira_em=now()-interval '1 minute' WHERE usuario_id=$1", [usuario.id]);
    await post(agente, '/api/auth/ativacao', token, { token: convite, senha: senhaTeste }, 400);
    assert.equal((await adminDb.query('SELECT situacao FROM usuarios WHERE id=$1', [usuario.id])).rows[0].situacao, 'PENDENTE');
  });

  await t.test('duas empresas nÃ£o leem nem vinculam recursos entre si',async()=>{const a=await criarEmpresaUsuario(adminDb,{prefixo:'isolamento-a'});const b=await criarEmpresaUsuario(adminDb,{prefixo:'isolamento-b'});const agenteA=request.agent(app);const agenteB=request.agent(app);const tokenA=await login(agenteA,a.email);const tokenB=await login(agenteB,b.email);const clienteA=(await post(agenteA,'/api/clientes',tokenA,{nome:'Cliente A',telefone:'',endereco:''},201)).body;const pecaA=(await post(agenteA,'/api/pecas',tokenA,{nome:'PeÃ§a A',codigo:'',unidade:'UNIDADE',custo:10,precoVenda:20},201)).body;await agenteB.get(`/api/clientes/${clienteA.id}/historico`).expect(404);const clienteB=(await post(agenteB,'/api/clientes',tokenB,{nome:'Cliente B',telefone:'',endereco:''},201)).body;await post(agenteB,'/api/ordens',tokenB,{clienteId:clienteA.id,descricao:'InvasÃ£o',valorServico:0,itens:[],dataAgendada:null},400);await post(agenteB,'/api/ordens',tokenB,{clienteId:clienteB.id,descricao:'PeÃ§a cruzada',valorServico:0,itens:[{...item(),pecaId:pecaA.id}],dataAgendada:null},400);await post(agenteB,'/api/clientes',tokenB,{nome:'Tentativa',telefone:'',endereco:'',empresaId:a.empresaId},400);assert.equal((await agenteB.get('/api/ordens').expect(200)).body.length,0);});

  await t.test('administrador exige MFA e nÃ£o recebe acesso operacional implÃ­cito',async()=>{const adm=await criarEmpresaUsuario(adminDb,{prefixo:'admin',admin:true});const agente=request.agent(app);const token=await login(agente,adm.email);await agente.get('/api/admin/usuarios').expect(403);const codigo=await generate({secret:adm.segredo});await post(agente,'/api/auth/mfa/verificar',token,{codigo},200);await agente.get('/api/admin/usuarios').expect(200);await agente.get('/api/financeiro/resumo').expect(403);});

  await t.test('suspensÃµes e revogaÃ§Ãµes tÃªm efeito imediato e reativaÃ§Ã£o nÃ£o restaura sessÃ£o',async()=>{const conta=await criarEmpresaUsuario(adminDb,{prefixo:'suspensao'});const agente=request.agent(app);let token=await login(agente,conta.email);await agente.get('/api/clientes').expect(200);await adminDb.query("UPDATE usuarios SET situacao='SUSPENSO' WHERE id=$1",[conta.usuarioId]);await agente.get('/api/auth/sessao').expect(401);await adminDb.query("UPDATE usuarios SET situacao='ATIVO' WHERE id=$1",[conta.usuarioId]);await agente.get('/api/auth/sessao').expect(401);token=await login(agente,conta.email);await adminDb.query("UPDATE empresas SET situacao='SUSPENSA' WHERE id=$1",[conta.empresaId]);await agente.get('/api/clientes').expect(403);const outra=await adminDb.query("INSERT INTO empresas (nome) VALUES ('Empresa alternativa') RETURNING id");await adminDb.query("INSERT INTO configuracoes_empresa (empresa_id,nome) VALUES ($1,'Empresa alternativa')",[outra.rows[0].id]);await adminDb.query("INSERT INTO usuarios_empresas (usuario_id,empresa_id,papel) VALUES ($1,$2,'RESPONSAVEL')",[conta.usuarioId,outra.rows[0].id]);await post(agente,'/api/auth/empresa-ativa',token,{empresaId:outra.rows[0].id},200);await agente.get('/api/clientes').expect(200);});

  await t.test('ativaÃ§Ã£o e recuperaÃ§Ã£o expiram, sÃ£o de uso Ãºnico e revogam sessÃµes',async()=>{const email=`pendente-${crypto.randomUUID()}@example.test`;const pendente=await adminDb.query("INSERT INTO usuarios (nome,email_normalizado,situacao) VALUES ('Pendente',$1,'PENDENTE') RETURNING id",[email]);const tokenAtivacao=await criarTokenAutenticacao(adminDb,{usuarioId:pendente.rows[0].id,finalidade:'ATIVACAO',pepper:config.tokenPepper});const agente=request.agent(app);let csrfToken=await csrf(agente);await post(agente,'/api/auth/ativacao',csrfToken,{token:tokenAtivacao,senha:senhaTeste},200);await post(agente,'/api/auth/ativacao',csrfToken,{token:tokenAtivacao,senha:senhaTeste},400);const conta=await criarEmpresaUsuario(adminDb,{prefixo:'recuperacao'});const autenticado=request.agent(app);await login(autenticado,conta.email);const tokenRecuperacao=await criarTokenAutenticacao(adminDb,{usuarioId:conta.usuarioId,finalidade:'RECUPERACAO_SENHA',pepper:config.tokenPepper});csrfToken=await csrf(agente);const nova='Nova senha longa para integraÃ§Ã£o 2026!';await post(agente,'/api/auth/recuperacao/confirmar',csrfToken,{token:tokenRecuperacao,senha:nova},200);await autenticado.get('/api/auth/sessao').expect(401);await post(agente,'/api/auth/recuperacao/confirmar',csrfToken,{token:tokenRecuperacao,senha:nova},400);await login(request.agent(app),conta.email,nova);const expirado=await criarTokenAutenticacao(adminDb,{usuarioId:conta.usuarioId,finalidade:'RECUPERACAO_SENHA',pepper:config.tokenPepper});await adminDb.query("UPDATE tokens_autenticacao SET criado_em=now()-interval '2 minutes', expira_em=now()-interval '1 minute' WHERE token_hash IS NOT NULL AND usuario_id=$1 AND usado_em IS NULL",[conta.usuarioId]);await post(agente,'/api/auth/recuperacao/confirmar',csrfToken,{token:expirado,senha:senhaTeste},400);});

  await t.test('operaÃ§Ã£o composta Ã© atÃ´mica e recebimentos concorrentes nÃ£o duplicam nem excedem saldo',async()=>{const conta=await criarEmpresaUsuario(adminDb,{prefixo:'financeiro'});const agente=request.agent(app);const token=await login(agente,conta.email);const cliente=(await post(agente,'/api/clientes',token,{nome:'Cliente financeiro',telefone:'',endereco:''},201)).body;const ordem=(await post(agente,'/api/ordens',token,{clienteId:cliente.id,descricao:'ServiÃ§o 400',valorServico:300,itens:[item()],dataAgendada:null},201)).body;await post(agente,`/api/ordens/${ordem.id}/conclusao`,token,{valorServico:300,itens:[item()],confirmarTotal:true,servicoGratuito:false,prazoDiasGarantia:90,pagamentoInicial:{valor:401,receberTotal:false,dataHora:new Date().toISOString(),formaPagamento:'PIX',observacao:'',chaveIdempotencia:'falha-composta'}},409);let preservada=(await agente.get(`/api/ordens/${ordem.id}`).expect(200)).body;assert.equal(preservada.status,'NOVO');assert.equal(preservada.garantia,null);assert.equal(preservada.recebimentos.length,0);const conclusao=(await post(agente,`/api/ordens/${ordem.id}/conclusao`,token,{valorServico:300,itens:[item()],confirmarTotal:true,servicoGratuito:false,prazoDiasGarantia:90,pagamentoInicial:{valor:150,receberTotal:false,dataHora:new Date().toISOString(),formaPagamento:'PIX',observacao:'',chaveIdempotencia:'entrada-150'}},200)).body;assert.equal(conclusao.ordem.saldoPendente,250);const pagamento={valor:250,dataHora:new Date().toISOString(),formaPagamento:'PIX',observacao:'',chaveIdempotencia:'quitacao-unica'};const repetidos=await Promise.all([agente.post(`/api/ordens/${ordem.id}/recebimentos`).set('x-csrf-token',token).send(pagamento),agente.post(`/api/ordens/${ordem.id}/recebimentos`).set('x-csrf-token',token).send(pagamento)]);const estadoIdempotencia=await adminDb.query('SELECT id,valor_centavos,chave_idempotencia FROM recebimentos WHERE empresa_id=$1 AND ordem_id=$2 AND chave_idempotencia=$3',[conta.empresaId,ordem.id,pagamento.chaveIdempotencia]);assert.deepEqual(repetidos.map(r=>r.status).sort(),[201,201],JSON.stringify({respostas:repetidos.map(r=>({status:r.status,erro:r.body?.erro,corpo:r.body})),persistido:estadoIdempotencia.rows}));assert.equal(repetidos[0].body.id,repetidos[1].body.id);await post(agente,`/api/ordens/${ordem.id}/recebimentos`,token,{...pagamento,valor:249},409);preservada=(await agente.get(`/api/ordens/${ordem.id}`).expect(200)).body;assert.equal(preservada.recebimentos.length,2);assert.equal(preservada.saldoPendente,0);await post(agente,'/api/despesas',token,{descricao:'Materiais',categoria:'PeÃ§as e materiais',valor:40,dataHora:new Date().toISOString(),formaPagamento:'PIX',ordemServicoId:ordem.id,observacao:''},201);await post(agente,'/api/despesas',token,{descricao:'PrÃ³-labore',categoria:'PrÃ³-labore',valor:100,dataHora:new Date().toISOString(),formaPagamento:'PIX',ordemServicoId:null,observacao:''},201);const resumo=(await agente.get('/api/financeiro/resumo').expect(200)).body;assert.equal(resumo.valorServicosConcluidos,400);assert.equal(resumo.recebidoNoPeriodo,400);assert.equal(resumo.despesasNoPeriodo,140);assert.equal(resumo.saldoMovimentacao,260);assert.equal(resumo.totalAReceber,0);const ordem2=(await post(agente,'/api/ordens',token,{clienteId:cliente.id,descricao:'ConcorrÃªncia',valorServico:400,itens:[],dataAgendada:null},201)).body;await post(agente,`/api/ordens/${ordem2.id}/conclusao`,token,{valorServico:400,itens:[],confirmarTotal:true,servicoGratuito:false,prazoDiasGarantia:null,pagamentoInicial:{valor:150,receberTotal:false,dataHora:new Date().toISOString(),formaPagamento:'PIX',observacao:'',chaveIdempotencia:'entrada-ordem-2'}},200);const [x,y]=await Promise.all([agente.post(`/api/ordens/${ordem2.id}/recebimentos`).set('x-csrf-token',token).send({...pagamento,chaveIdempotencia:'concorrente-a'}),agente.post(`/api/ordens/${ordem2.id}/recebimentos`).set('x-csrf-token',token).send({...pagamento,chaveIdempotencia:'concorrente-b'})]);const somaFinal=await adminDb.query('SELECT COALESCE(sum(valor_centavos),0)::text total,count(*)::int quantidade FROM recebimentos WHERE empresa_id=$1 AND ordem_id=$2',[conta.empresaId,ordem2.id]);assert.deepEqual([x.status,y.status].sort(),[201,409],JSON.stringify({a:{status:x.status,erro:x.body.erro},b:{status:y.status,erro:y.body.erro},persistido:somaFinal.rows[0]}));assert.deepEqual(somaFinal.rows[0],{total:'40000',quantidade:2});});

  await t.test('ediÃ§Ã£o em atendimento, garantia, extrato por data e persistÃªncia apÃ³s logout', async () => {
    const conta = await criarEmpresaUsuario(adminDb, { prefixo: 'mvp-datas' });
    const agente = request.agent(app);
    let token = await login(agente, conta.email);
    const cliente = (await post(agente, '/api/clientes', token, { nome: 'Cliente sintÃ©tico' }, 201)).body;
    const peca = (await post(agente, '/api/pecas', token, { nome: 'PeÃ§a sintÃ©tica', unidade: 'UNIDADE', custo: 20, precoVenda: 100 }, 201)).body;
    const dados = { clienteId: cliente.id, descricao: 'Atendimento QA', valorServico: 250, itens: [{ ...item('PeÃ§a sintÃ©tica', 100, 1), pecaId: peca.id }], dataAgendada: null };
    let ordem = (await post(agente, '/api/ordens', token, dados, 201)).body;
    ordem = (await agente.patch(`/api/ordens/${ordem.id}/status`).set('x-csrf-token', token).send({ status: 'EM_ANDAMENTO', versao: ordem.versao }).expect(200)).body;
    ordem = (await agente.put(`/api/ordens/${ordem.id}`).set('x-csrf-token', token).send({ ...dados, valorServico: 300, diagnostico: 'DiagnÃ³stico revisado', versao: ordem.versao }).expect(200)).body;
    assert.equal(ordem.valor, 400);
    const pagamento = { valor: 150, dataHora: '2026-09-04T23:59:59-03:00', formaPagamento: 'PIX', observacao: '', chaveIdempotencia: 'data-parcial' };
    ordem = (await post(agente, `/api/ordens/${ordem.id}/conclusao`, token, { valorServico: 300, itens: dados.itens, confirmarTotal: true, prazoDiasGarantia: 90, pagamentoInicial: pagamento }, 200)).body.ordem;
    assert.equal(ordem.garantia.prazoDias, 90);
    assert.equal(ordem.saldoPendente, 250);
    await post(agente, `/api/ordens/${ordem.id}/recebimentos`, token, { ...pagamento, valor: 250, dataHora: '2026-09-05T00:00:00-03:00', chaveIdempotencia: 'data-restante' }, 201);
    for (const [categoria, valor] of [['PeÃ§as e materiais', 40], ['PrÃ³-labore', 100]]) await post(agente, '/api/despesas', token, { descricao: categoria, categoria, valor, dataHora: '2026-09-05T12:00:00-03:00', formaPagamento: 'PIX' }, 201);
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
    assert.equal(persistida.diagnostico, 'DiagnÃ³stico revisado');
    assert.equal(persistida.recebimentos.length, 2);
    assert.equal(persistida.saldoPendente, 0);
  });

  await t.test('importaÃ§Ã£o valida antes, preserva histÃ³rico e reimportaÃ§Ã£o nÃ£o duplica', async () => {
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

test('Mercado Pago consulta relatórios sem criar movimentação financeira', { timeout: 60_000 }, async () => {
  validarBancoTeste(process.env);
  await runner({databaseUrl:process.env.TEST_MIGRATIONS_DATABASE_URL,dir:migrations,direction:'up',migrationsTable:'pgmigrations',checkOrder:true,singleTransaction:true});
  const banco = new pg.Pool({ connectionString:process.env.TEST_DATABASE_URL, max:3 });
  try {
    const empresa = await criarEmpresaUsuario(banco, { prefixo:'mercado-pago' });
    const conta = (await banco.query("INSERT INTO contas_financeiras(empresa_id,nome,moeda,situacao,conciliacao_ativa) VALUES($1,'Mercado Pago','BRL','ATIVA',true) RETURNING id", [empresa.empresaId])).rows[0];
    const configMercado = { ...config, mercadoPago:{ clientId:'app-test', clientSecret:'segredo-nao-exposto', redirectUri:'http://localhost:5173/api/mercado-pago/callback' } };
    const inicio = await iniciarOAuth(banco, configMercado, empresa.empresaId, empresa.usuarioId, conta.id);
    const state = new URL(inicio.url).searchParams.get('state');
    assert.ok(state); assert.match(inicio.url, /code_challenge_method=S256/);
    const chamadas=[];
    const fakeFetch = async (url) => { chamadas.push(String(url)); if (String(url).endsWith('/oauth/token')) return new Response(JSON.stringify({ access_token:'token-secreto-teste', refresh_token:'refresh-secreto-teste', expires_in:3600 }), { status:200 }); if (String(url).endsWith('/list')) return new Response(JSON.stringify([{ status:'processed', format:'CSV', file_name:'settlement-test.csv' }]), { status:200 }); if (String(url).includes('settlement-test.csv')) return new Response('EXTERNAL_REFERENCE;SOURCE_ID;TRANSACTION_TYPE;SETTLEMENT_NET_AMOUNT;SETTLEMENT_CURRENCY;SETTLEMENT_DATE\nordem-1;mp-1;SETTLEMENT;100.00;BRL;2026-09-17T12:00:00Z\nordem-1;mp-1;REFUND;-20.00;BRL;2026-09-18T12:00:00Z\n', { status:200 }); throw new Error('endpoint inesperado'); };
    await concluirOAuth(banco, configMercado, { state, code:'codigo-falso', fetchImpl:fakeFetch });
    const selado = await banco.query('SELECT access_token_selado,refresh_token_selado FROM mercado_pago_conexoes WHERE empresa_id=$1', [empresa.empresaId]);
    assert.doesNotMatch(selado.rows[0].access_token_selado, /token-secreto-teste/); assert.doesNotMatch(selado.rows[0].refresh_token_selado, /refresh-secreto-teste/);
    const primeira = await sincronizar(banco, configMercado, empresa.empresaId, empresa.usuarioId, { fetchImpl:fakeFetch }); assert.deepEqual(primeira, { relatorios:1, transacoesImportadas:2 });
    const segunda = await sincronizar(banco, configMercado, empresa.empresaId, empresa.usuarioId, { fetchImpl:fakeFetch }); assert.deepEqual(segunda, { relatorios:1, transacoesImportadas:0 });
    const estado = await banco.query("SELECT i.origem,t.identificador_banco,t.valor_centavos::text FROM transacoes_bancarias t JOIN importacoes_financeiras i ON i.empresa_id=t.empresa_id AND i.id=t.importacao_id WHERE t.empresa_id=$1", [empresa.empresaId]);
    assert.equal(estado.rows.length, 2); assert.deepEqual(estado.rows.map((item) => item.valor_centavos).sort(), ['-2000','10000']); assert.ok(estado.rows.every((item) => item.origem === 'MERCADO_PAGO' && /^MP:[a-f0-9]{64}$/.test(item.identificador_banco)));
    assert.equal((await banco.query('SELECT count(*)::int total FROM despesas WHERE empresa_id=$1',[empresa.empresaId])).rows[0].total,0); assert.equal((await banco.query('SELECT count(*)::int total FROM recebimentos WHERE empresa_id=$1',[empresa.empresaId])).rows[0].total,0);
    assert.equal(chamadas.some((url)=>/\/v1\/(payments|payment|transfers|payouts|refunds)/.test(url)), false);
    assert.equal(chamadas.some((url)=>url.includes('/v1/account/settlement_report/list')), true); assert.equal(chamadas.some((url)=>url.includes('/v1/account/release_report')), false);
    await desconectar(banco,empresa.empresaId); assert.equal((await obterConexao(banco,empresa.empresaId)).situacao,'DESCONECTADA'); assert.equal((await banco.query('SELECT count(*)::int total FROM transacoes_bancarias WHERE empresa_id=$1',[empresa.empresaId])).rows[0].total,2);
  } finally { await banco.end(); }
});

test('conciliação importa extrato sem criar financeiro e exige vínculo manual isolado', { timeout: 30_000 }, async () => {
  const banco = new pg.Pool({ connectionString:process.env.TEST_DATABASE_URL, max:4 }); const app=criarAplicacao({config,pool:banco});
  try {
    const a=await criarEmpresaUsuario(banco,{prefixo:'conciliacao-a'}), b=await criarEmpresaUsuario(banco,{prefixo:'conciliacao-b'}); const aa=request.agent(app),ab=request.agent(app); const ta=await login(aa,a.email),tb=await login(ab,b.email);
    const conta=(await post(aa,'/api/conciliacao/contas',ta,{nome:'Conta teste'},201)).body; assert.equal(conta.conciliacaoAtiva,true);
    const contaSemConciliacao=(await post(aa,'/api/conciliacao/contas',ta,{nome:'Conta sem conciliação',conciliacaoAtiva:false},201)).body;
    assert.equal(contaSemConciliacao.conciliacaoAtiva,false);
    assert.equal((await aa.get('/api/conciliacao/contas').expect(200)).body.find((item)=>item.id===contaSemConciliacao.id).conciliacaoAtiva,false);
    const despesa=(await post(aa,'/api/despesas',ta,{descricao:'Tarifa bancária',categoria:'Outras despesas',valor:12.34,dataHora:'2026-09-15T12:00:00.000Z',formaPagamento:'PIX',ordemServicoId:null,observacao:''},201)).body;
    const arquivo={contaId:conta.id,origem:'CSV',nomeArquivo:'teste.csv',conteudo:'data;descricao;valor;id\n15/09/2026;Tarifa bancária;-12,34;bank-1\n16/09/2026;Entrada;100,00;bank-2\n',mapeamento:{data:'data',descricao:'descricao',valor:'valor',identificador:'id'}};
    await aa.post('/api/conciliacao/preview').set('x-csrf-token',ta).send({...arquivo,contaId:contaSemConciliacao.id}).expect(400);
    const previa=(await post(aa,'/api/conciliacao/preview',ta,arquivo,200)).body; assert.equal(previa.total,2); assert.equal(previa.duplicidadesConfirmadas,0);
    await post(aa,'/api/conciliacao/importacoes',ta,arquivo,201); assert.equal((await banco.query('SELECT count(*)::int total FROM despesas WHERE empresa_id=$1',[a.empresaId])).rows[0].total,1);
    await aa.post('/api/conciliacao/importacoes').set('x-csrf-token',ta).send(arquivo).expect(409);
    await aa.post('/api/conciliacao/importacoes').set('x-csrf-token',ta).send({...arquivo,mapeamento:{...arquivo.mapeamento,delimitador:'PONTO_VIRGULA',formatoData:'DD/MM/AAAA'}}).expect(409);
    const pendentes=(await aa.get(`/api/conciliacao/transacoes?contaId=${conta.id}`).expect(200)).body; const saida=pendentes.items.find(x=>x.valor===-12.34); assert.equal(pendentes.porPagina,10); assert.equal(saida.sugestoes[0].id,despesa.id);
    await ab.post('/api/conciliacao/confirmacoes').set('x-csrf-token',tb).send({transacaoId:saida.id,lancamentoId:despesa.id,tipoLancamento:'DESPESA'}).expect(409);
    await post(aa,'/api/conciliacao/confirmacoes',ta,{transacaoId:saida.id,lancamentoId:despesa.id,tipoLancamento:'DESPESA'},201);
    await aa.post('/api/conciliacao/confirmacoes').set('x-csrf-token',ta).send({transacaoId:saida.id,lancamentoId:despesa.id,tipoLancamento:'DESPESA'}).expect(409);
    assert.equal((await banco.query("SELECT situacao FROM transacoes_bancarias WHERE empresa_id=$1 AND id=$2",[a.empresaId,saida.id])).rows[0].situacao,'CONCILIADA');
    const vinculoOriginal=(await banco.query("SELECT id FROM conciliacoes_financeiras WHERE empresa_id=$1 AND transacao_bancaria_id=$2 AND desfeito_em IS NULL",[a.empresaId,saida.id])).rows[0];
    const financeiroAntes=await banco.query(`SELECT (SELECT count(*)::int FROM despesas WHERE empresa_id=$1) despesas,(SELECT valor_centavos FROM despesas WHERE empresa_id=$1 AND id=$2) valor,(SELECT count(*)::int FROM movimentacoes_estoque WHERE empresa_id=$1) estoque`,[a.empresaId,despesa.id]);
    await aa.post(`/api/conciliacao/confirmacoes/${vinculoOriginal.id}/desfazer`).set('x-csrf-token',ta).send({motivo:''}).expect(400);
    await ab.post(`/api/conciliacao/confirmacoes/${vinculoOriginal.id}/desfazer`).set('x-csrf-token',tb).send({motivo:'Empresa alheia'}).expect(404);
    await banco.query("UPDATE usuarios_empresas SET papel='COLABORADOR' WHERE usuario_id=$1 AND empresa_id=$2",[b.usuarioId,b.empresaId]);
    await ab.post(`/api/conciliacao/confirmacoes/${vinculoOriginal.id}/desfazer`).set('x-csrf-token',tb).send({motivo:'Sem permissão'}).expect(403);
    const desfazimentos=await Promise.all([aa.post(`/api/conciliacao/confirmacoes/${vinculoOriginal.id}/desfazer`).set('x-csrf-token',ta).send({motivo:'Vínculo revisado'}),aa.post(`/api/conciliacao/confirmacoes/${vinculoOriginal.id}/desfazer`).set('x-csrf-token',ta).send({motivo:'Repetição concorrente'})]);
    assert.deepEqual(desfazimentos.map((resposta)=>resposta.status).sort(),[200,404]);
    const depoisDesfazer=await banco.query(`SELECT t.situacao,c.desfeito_por,c.desfeito_em,c.motivo_desfazimento,(SELECT count(*)::int FROM despesas WHERE empresa_id=$1) despesas,(SELECT valor_centavos FROM despesas WHERE empresa_id=$1 AND id=$2) valor,(SELECT count(*)::int FROM movimentacoes_estoque WHERE empresa_id=$1) estoque FROM transacoes_bancarias t JOIN conciliacoes_financeiras c ON c.empresa_id=t.empresa_id AND c.transacao_bancaria_id=t.id WHERE t.empresa_id=$1 AND c.id=$3`,[a.empresaId,despesa.id,vinculoOriginal.id]);
    assert.equal(depoisDesfazer.rows[0].situacao,'PENDENTE'); assert.equal(depoisDesfazer.rows[0].desfeito_por,a.usuarioId); assert.ok(depoisDesfazer.rows[0].desfeito_em); assert.equal(depoisDesfazer.rows[0].motivo_desfazimento,'Vínculo revisado'); assert.deepEqual({despesas:depoisDesfazer.rows[0].despesas,valor:depoisDesfazer.rows[0].valor,estoque:depoisDesfazer.rows[0].estoque},{despesas:financeiroAntes.rows[0].despesas,valor:financeiroAntes.rows[0].valor,estoque:financeiroAntes.rows[0].estoque});
    await post(aa,'/api/conciliacao/confirmacoes',ta,{transacaoId:saida.id,lancamentoId:despesa.id,tipoLancamento:'DESPESA'},201);
    const vinculoNovo=(await banco.query("SELECT id FROM conciliacoes_financeiras WHERE empresa_id=$1 AND transacao_bancaria_id=$2 AND desfeito_em IS NULL",[a.empresaId,saida.id])).rows[0]; assert.notEqual(vinculoNovo.id,vinculoOriginal.id);
    await aa.post(`/api/conciliacao/confirmacoes/${vinculoOriginal.id}/desfazer`).set('x-csrf-token',ta).send({motivo:'Tentativa antiga'}).expect(404);
    assert.equal((await banco.query("SELECT situacao FROM transacoes_bancarias WHERE empresa_id=$1 AND id=$2",[a.empresaId,saida.id])).rows[0].situacao,'CONCILIADA');
  } finally { await banco.end(); }
});

test('compras confirmam estoque, agrupam pagamentos e preservam isolamento', { timeout: 120_000 }, async () => {
  const banco = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 6 }); const appCompras = criarAplicacao({ config, pool: banco });
  const ambienteAnterior = process.env.NODE_ENV; process.env.NODE_ENV = 'test';
  try {
    const a = await criarEmpresaUsuario(banco, { prefixo: 'compras-a' }); const b = await criarEmpresaUsuario(banco, { prefixo: 'compras-b' });
    const aa = request.agent(appCompras), ab = request.agent(appCompras); const ta = await login(aa, a.email), tb = await login(ab, b.email);
    const fornecedor = (await post(aa, '/api/fornecedores', ta, { nome: 'Fornecedor compras', situacao: 'ATIVA' }, 201)).body;
    const categoria = (await post(aa, '/api/categorias-despesa', ta, { nome: 'AquisiÃ§Ã£o', situacao: 'ATIVA' }, 201)).body;
    const produto = async (nome, tipo) => (await post(aa, '/api/pecas', ta, { nome, codigo: '', unidade: 'UNIDADE', custo: null, precoVenda: null, tipoProduto: tipo, marcaId: null, modeloEquipamentoId: null, codigoFabricante: '', descricao: '', observacao: '', situacao: 'ATIVA' }, 201)).body;
    const peca = await produto('PeÃ§a comprada', 'PECA'); const equipamento = await produto('MÃ¡quina comprada', 'EQUIPAMENTO_REVENDA'); const outro = await produto('Frete', 'OUTRO');
    const dados = { fornecedorId: fornecedor.id, dataCompra: '2026-09-15', numeroDocumento: 'NF-001', observacao: '', itens: [
      { produtoId: peca.id, categoriaDespesaId: categoria.id, quantidade: 2, custoUnitario: 100 },
      { produtoId: equipamento.id, categoriaDespesaId: categoria.id, quantidade: 2, custoUnitario: 300 },
      { produtoId: outro.id, categoriaDespesaId: categoria.id, quantidade: 1, custoUnitario: 50 },
    ] };
    const rascunho = (await post(aa, '/api/compras', ta, dados, 201)).body;
    assert.equal(rascunho.situacao, 'RASCUNHO'); assert.equal((await aa.get('/api/estoque').expect(200)).body.produtos.length, 0);
    await ab.get(`/api/compras/${rascunho.id}`).expect(404);
    process.env.TEST_COMPRA_FALHAR_APOS_ENTRADAS = '1';
    await aa.post(`/api/compras/${rascunho.id}/confirmar`).set('x-csrf-token', ta).send({}).expect(500);
    delete process.env.TEST_COMPRA_FALHAR_APOS_ENTRADAS;
    assert.equal((await banco.query('SELECT count(*)::int total FROM movimentacoes_estoque WHERE empresa_id=$1 AND compra_id=$2',[a.empresaId,rascunho.id])).rows[0].total, 0);
    assert.equal((await banco.query('SELECT count(*)::int total FROM unidades_equipamento WHERE empresa_id=$1 AND compra_id=$2',[a.empresaId,rascunho.id])).rows[0].total, 0);
    const confirmada = (await aa.post(`/api/compras/${rascunho.id}/confirmar`).set('x-csrf-token', ta).send({}).expect(200)).body;
    assert.equal(confirmada.situacao, 'CONFIRMADA'); assert.equal(confirmada.total, 850);
    await aa.post(`/api/compras/${rascunho.id}/confirmar`).set('x-csrf-token', ta).send({}).expect(200);
    const estoque = (await aa.get('/api/estoque').expect(200)).body;
    assert.equal(estoque.produtos.find((x) => x.produtoId === peca.id).quantidade, '2.000'); assert.equal(estoque.equipamentos.filter((x) => x.produtoId === equipamento.id).length, 2);
    const segunda = (await post(aa, '/api/compras', ta, { ...dados, numeroDocumento: 'NF-002', itens: [{ produtoId: peca.id, categoriaDespesaId: categoria.id, quantidade: 1, custoUnitario: 300 }] }, 201)).body;
    await aa.post(`/api/compras/${segunda.id}/confirmar`).set('x-csrf-token', ta).send({}).expect(200);
    const simultanea = (await post(aa, '/api/compras', ta, { ...dados, numeroDocumento: 'NF-CONCORRENTE', itens: [{ produtoId: equipamento.id, categoriaDespesaId: categoria.id, quantidade: 1, custoUnitario: 200 }] }, 201)).body;
    const confirmacoes = await Promise.all([aa.post(`/api/compras/${simultanea.id}/confirmar`).set('x-csrf-token', ta).send({}), aa.post(`/api/compras/${simultanea.id}/confirmar`).set('x-csrf-token', ta).send({})]);
    assert.deepEqual(confirmacoes.map((x) => x.status).sort(), [200, 200]);
    assert.equal((await banco.query('SELECT count(*)::int total FROM unidades_equipamento WHERE empresa_id=$1 AND compra_id=$2',[a.empresaId,simultanea.id])).rows[0].total, 1);
    const pagamento = (await post(aa, '/api/pagamentos-compras', ta, { fornecedorId: fornecedor.id, valor: 800, dataHora: '2026-09-15T12:00:00-03:00', formaPagamento: 'PIX', observacao: 'Agrupado', chaveIdempotencia: crypto.randomUUID(), alocacoes: [{ compraId: rascunho.id, valor: 500 }, { compraId: segunda.id, valor: 300 }] }, 201)).body;
    assert.equal(pagamento.alocacoes.length, 2);
    const resumo = (await aa.get('/api/financeiro/resumo').expect(200)).body;
    assert.equal(resumo.despesas.filter((x) => x.descricao.includes('Pagamento agrupado')).length, 1);
    const despesa = resumo.despesas.find((x) => x.descricao.includes('Pagamento agrupado'));
    await aa.put(`/api/despesas/${despesa.id}`).set('x-csrf-token', ta).send({ descricao: 'Alteração proibida', categoriaId: categoria.id, valor: 800, dataHora: despesa.dataHora, formaPagamento: 'PIX', observacao: '', ordemServicoId: null }).expect(409);
    await aa.delete(`/api/despesas/${despesa.id}`).set('x-csrf-token', ta).expect(409);
    await aa.post(`/api/compras/${rascunho.id}/cancelar`).set('x-csrf-token', ta).send({}).expect(409);
    const arquivo = (await aa.get('/api/backup').expect(200)).body;
    assert.equal(arquivo.versao, 10); assert.equal(arquivo.dados.compras.length, 3); assert.equal(arquivo.dados.itensCompra.length, 5);
    assert.equal(arquivo.dados.pagamentosCompra.length, 1); assert.equal(arquivo.dados.alocacoesPagamentoCompra.length, 2);
    assert.equal(arquivo.dados.unidadesEquipamento.length, 3); assert.equal(arquivo.dados.movimentacoesEstoque.length, 2);
    const previa = (await post(ab, '/api/importacoes/preview', tb, { backup: arquivo }, 201)).body;
    await post(ab, '/api/importacoes/confirmar', tb, { previewId: previa.previewId, empresaDestinoId: b.empresaId, confirmarDestino: true }, 201);
    const restauradas = await banco.query("SELECT c.situacao,count(i.id)::int itens FROM compras c JOIN itens_compra i ON i.empresa_id=c.empresa_id AND i.compra_id=c.id WHERE c.empresa_id=$1 GROUP BY c.id,c.situacao", [b.empresaId]);
    assert.equal(restauradas.rows.length, 3); assert.equal((await banco.query('SELECT count(*)::int total FROM pagamentos_compra WHERE empresa_id=$1',[b.empresaId])).rows[0].total, 1);
    assert.equal((await banco.query('SELECT count(*)::int total FROM movimentacoes_estoque WHERE empresa_id=$1',[b.empresaId])).rows[0].total, 2);
    const previaRepetida = (await post(ab, '/api/importacoes/preview', tb, { backup: arquivo }, 201)).body;
    await post(ab, '/api/importacoes/confirmar', tb, { previewId: previaRepetida.previewId, empresaDestinoId: b.empresaId, confirmarDestino: true }, 200);
    assert.equal((await banco.query('SELECT count(*)::int total FROM compras WHERE empresa_id=$1',[b.empresaId])).rows[0].total, 3);
    const cancelavel = (await post(aa, '/api/compras', ta, { ...dados, numeroDocumento: 'NF-CANCELAR', itens: [{ produtoId: peca.id, categoriaDespesaId: categoria.id, quantidade: 3, custoUnitario: 10 }] }, 201)).body;
    await aa.post(`/api/compras/${cancelavel.id}/confirmar`).set('x-csrf-token', ta).send({}).expect(200);
    await aa.post(`/api/compras/${cancelavel.id}/cancelar`).set('x-csrf-token', ta).send({}).expect(200);
    const estorno = await banco.query("SELECT tipo,quantidade::text FROM movimentacoes_estoque WHERE empresa_id=$1 AND compra_id=$2 ORDER BY tipo", [a.empresaId, cancelavel.id]);
    assert.deepEqual(estorno.rows, [{ tipo: 'ENTRADA_COMPRA', quantidade: '3.000' }, { tipo: 'ESTORNO_COMPRA', quantidade: '-3.000' }]);
    const concorrente = (await post(aa, '/api/compras', ta, { ...dados, numeroDocumento: 'NF-PAGAMENTO', itens: [{ produtoId: peca.id, categoriaDespesaId: categoria.id, quantidade: 1, custoUnitario: 100 }] }, 201)).body;
    await aa.post(`/api/compras/${concorrente.id}/confirmar`).set('x-csrf-token', ta).send({}).expect(200);
    const dadosPagamentoConcorrente = { fornecedorId: fornecedor.id, valor: 100, dataHora: '2026-09-15T15:00:00-03:00', formaPagamento: 'PIX', observacao: '', alocacoes: [{ compraId: concorrente.id, valor: 100 }] };
    const pagamentosConcorrentes = await Promise.all([aa.post('/api/pagamentos-compras').set('x-csrf-token', ta).send({ ...dadosPagamentoConcorrente, chaveIdempotencia: crypto.randomUUID() }), aa.post('/api/pagamentos-compras').set('x-csrf-token', ta).send({ ...dadosPagamentoConcorrente, chaveIdempotencia: crypto.randomUUID() })]);
    assert.deepEqual(pagamentosConcorrentes.map((x) => x.status).sort(), [201, 409]);
    assert.deepEqual((await banco.query(`SELECT count(*)::int quantidade,COALESCE(sum(a.valor_centavos),0)::text total FROM alocacoes_pagamento_compra a WHERE a.empresa_id=$1 AND a.compra_id=$2`, [a.empresaId, concorrente.id])).rows[0], { quantidade: 1, total: '10000' });
    await post(ab, '/api/compras', tb, { ...dados, fornecedorId: fornecedor.id }, 400);
    const categoriaInativa = await aa.put(`/api/categorias-despesa/${categoria.id}`).set('x-csrf-token', ta).send({ nome: categoria.nome, situacao: 'INATIVA' }).expect(200);
    assert.equal(categoriaInativa.body.situacao, 'INATIVA');
    await post(aa, '/api/compras', ta, dados, 409);
  } finally { delete process.env.TEST_COMPRA_FALHAR_APOS_ENTRADAS; if (ambienteAnterior === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = ambienteAnterior; await banco.end(); }
});

test('backup v5 restaura categorias, fornecedores e vÃ­nculo de despesa sem duplicar', { timeout: 120_000 }, async () => {
  validarBancoTeste(process.env);
  const banco = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 3 });
  const appV5 = criarAplicacao({ config, pool: banco });
  try {
    const origem = await criarEmpresaUsuario(banco, { prefixo: 'backup-v5-origem' });
    const destino = await criarEmpresaUsuario(banco, { prefixo: 'backup-v5-destino' });
    const agenteOrigem = request.agent(appV5); const tokenOrigem = await login(agenteOrigem, origem.email);
    const ativa = (await post(agenteOrigem, '/api/categorias-despesa', tokenOrigem, { nome: 'Insumos V5', situacao: 'ATIVA' }, 201)).body;
    const inativa = (await post(agenteOrigem, '/api/categorias-despesa', tokenOrigem, { nome: 'Legado V5', situacao: 'INATIVA' }, 201)).body;
    await post(agenteOrigem, '/api/fornecedores', tokenOrigem, { nome: 'Fornecedor ativo', situacao: 'ATIVA' }, 201);
    await post(agenteOrigem, '/api/fornecedores', tokenOrigem, { nome: 'Fornecedor inativo', situacao: 'INATIVA' }, 201);
    await post(agenteOrigem, '/api/despesas', tokenOrigem, { descricao: 'Despesa V5', categoriaId: ativa.id, valor: 18.75, dataHora: '2026-09-14T12:00:00-03:00', formaPagamento: 'PIX', observacao: '' }, 201);
    const arquivo = (await agenteOrigem.get('/api/backup').expect(200)).body;
    assert.equal(arquivo.versao, 10); assert.deepEqual(arquivo.dados.categoriasDespesa.map(x=>x.situacao).sort(), ['ATIVA','INATIVA']); assert.equal(arquivo.dados.fornecedores.length, 2); assert.equal(arquivo.dados.despesas[0].categoriaId, ativa.id);
    const agenteDestino = request.agent(appV5); const tokenDestino = await login(agenteDestino, destino.email);
    const previa = (await post(agenteDestino, '/api/importacoes/preview', tokenDestino, { backup: arquivo }, 201)).body;
    process.env.TEST_IMPORT_FAIL_AFTER_CADASTROS='1';
    await post(agenteDestino, '/api/importacoes/confirmar', tokenDestino, { previewId: previa.previewId, empresaDestinoId: destino.empresaId, confirmarDestino: true }, 500);
    delete process.env.TEST_IMPORT_FAIL_AFTER_CADASTROS;
    assert.equal((await banco.query('SELECT count(*)::int AS total FROM categorias_despesa WHERE empresa_id=$1',[destino.empresaId])).rows[0].total, 0);
    assert.equal((await banco.query('SELECT count(*)::int AS total FROM fornecedores WHERE empresa_id=$1',[destino.empresaId])).rows[0].total, 0);
    assert.equal((await banco.query('SELECT count(*)::int AS total FROM mapeamentos_importacao WHERE empresa_id=$1',[destino.empresaId])).rows[0].total, 0);
    assert.equal((await banco.query('SELECT count(*)::int AS total FROM importacoes WHERE empresa_id=$1',[destino.empresaId])).rows[0].total, 0);
    assert.equal((await banco.query('SELECT consumido_em FROM previews_importacao WHERE id=$1',[previa.previewId])).rows[0].consumido_em, null);
    const previaNova = (await post(agenteDestino, '/api/importacoes/preview', tokenDestino, { backup: arquivo }, 201)).body;
    await post(agenteDestino, '/api/importacoes/confirmar', tokenDestino, { previewId: previaNova.previewId, empresaDestinoId: destino.empresaId, confirmarDestino: true }, 201);
    const categorias = (await banco.query('SELECT id,nome,situacao FROM categorias_despesa WHERE empresa_id=$1 ORDER BY nome',[destino.empresaId])).rows;
    const fornecedores = (await banco.query('SELECT nome,situacao FROM fornecedores WHERE empresa_id=$1 ORDER BY nome',[destino.empresaId])).rows;
    const despesa = (await banco.query('SELECT d.categoria_id,c.nome FROM despesas d JOIN categorias_despesa c ON c.empresa_id=d.empresa_id AND c.id=d.categoria_id WHERE d.empresa_id=$1',[destino.empresaId])).rows[0];
    assert.deepEqual(categorias.map(x=>x.situacao).sort(), ['ATIVA','INATIVA']); assert.deepEqual(fornecedores.map(x=>x.situacao).sort(), ['ATIVA','INATIVA']); assert.equal(despesa.nome, 'Insumos V5'); assert.notEqual(despesa.categoria_id, ativa.id);
    const previa2 = (await post(agenteDestino, '/api/importacoes/preview', tokenDestino, { backup: arquivo }, 201)).body;
    await post(agenteDestino, '/api/importacoes/confirmar', tokenDestino, { previewId: previa2.previewId, empresaDestinoId: destino.empresaId, confirmarDestino: true }, 200);
    assert.equal((await banco.query('SELECT count(*)::int AS total FROM categorias_despesa WHERE empresa_id=$1',[destino.empresaId])).rows[0].total, 2);
    assert.equal((await banco.query('SELECT count(*)::int AS total FROM fornecedores WHERE empresa_id=$1',[destino.empresaId])).rows[0].total, 2);
    assert.equal((await banco.query('SELECT count(*)::int AS total FROM categorias_despesa WHERE empresa_id=$1',[origem.empresaId])).rows[0].total, 2);
    assert.equal(inativa.situacao, 'INATIVA');
  } finally { await banco.end(); }
});

test('cadastros isolam empresas e bloqueiam categoria inativa por id e texto', { timeout: 120_000 }, async () => {
  const banco=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL,max:3}); const appCad=criarAplicacao({config,pool:banco});
  try { const a=await criarEmpresaUsuario(banco,{prefixo:'cad-a'});const b=await criarEmpresaUsuario(banco,{prefixo:'cad-b'});const aa=request.agent(appCad),ab=request.agent(appCad);const ta=await login(aa,a.email),tb=await login(ab,b.email);
    const categoria=(await post(aa,'/api/categorias-despesa',ta,{nome:'  Material   geral ',situacao:'ATIVA'},201)).body; await post(aa,'/api/categorias-despesa',ta,{nome:'material geral',situacao:'ATIVA'},409);
    const fornecedor=(await post(aa,'/api/fornecedores',ta,{nome:'Fornecedor A',situacao:'ATIVA'},201)).body; await aa.put(`/api/fornecedores/${fornecedor.id}`).set('x-csrf-token',ta).send({nome:'Fornecedor editado',nomeFantasia:'F',contato:'C',telefone:'1',email:'',observacao:'',situacao:'INATIVA'}).expect(200); assert.equal((await aa.get('/api/categorias-despesa?busca=material').expect(200)).body.length,1);assert.equal((await ab.get('/api/categorias-despesa').expect(200)).body.length,0);
    await ab.put(`/api/categorias-despesa/${categoria.id}`).set('x-csrf-token',tb).send({nome:'Tentativa',situacao:'INATIVA'}).expect(404);await ab.put(`/api/fornecedores/${fornecedor.id}`).set('x-csrf-token',tb).send({nome:'Tentativa',situacao:'INATIVA'}).expect(404);
    const historica=(await post(aa,'/api/despesas',ta,{descricao:'histÃ³rica',categoriaId:categoria.id,valor:1,dataHora:'2026-09-14T12:00:00-03:00',formaPagamento:'PIX',observacao:''},201)).body;await aa.put(`/api/categorias-despesa/${categoria.id}`).set('x-csrf-token',ta).send({nome:'Material geral',situacao:'INATIVA'}).expect(200);await aa.put(`/api/despesas/${historica.id}`).set('x-csrf-token',ta).send({descricao:'histÃ³rica editada',categoriaId:categoria.id,valor:historica.valor,dataHora:historica.dataHora,formaPagamento:historica.formaPagamento,ordemServicoId:null,observacao:historica.observacao}).expect(200);await post(aa,'/api/despesas',ta,{descricao:'id inativo',categoriaId:categoria.id,valor:1,dataHora:'2026-09-14T12:00:00-03:00',formaPagamento:'PIX',observacao:''},409);await post(aa,'/api/despesas',ta,{descricao:'texto inativo',categoria:' MATERIAL  GERAL ',valor:1,dataHora:'2026-09-14T12:00:00-03:00',formaPagamento:'PIX',observacao:''},409);
    await post(ab,'/api/despesas',tb,{descricao:'outra empresa',categoriaId:categoria.id,valor:1,dataHora:'2026-09-14T12:00:00-03:00',formaPagamento:'PIX',observacao:''},404);assert.equal((await banco.query('SELECT nome,situacao FROM categorias_despesa WHERE empresa_id=$1',[a.empresaId])).rows[0].situacao,'INATIVA');
  } finally {await banco.end();}
});

test('despesa historica conserva categoria inativa e bloqueia troca ou empresa forjada', { timeout: 120_000 }, async () => {
  const banco=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL,max:3}); const appCad=criarAplicacao({config,pool:banco});
  try {
    const a=await criarEmpresaUsuario(banco,{prefixo:'cad-historica'}); const b=await criarEmpresaUsuario(banco,{prefixo:'cad-forjada'}); const agente=request.agent(appCad); const token=await login(agente,a.email);
    const original=(await post(agente,'/api/categorias-despesa',token,{nome:'Categoria original',situacao:'ATIVA'},201)).body;
    const outra=(await post(agente,'/api/categorias-despesa',token,{nome:'Categoria inativa',situacao:'INATIVA'},201)).body;
    const despesa=(await post(agente,'/api/despesas',token,{descricao:'historica',categoriaId:original.id,valor:10,dataHora:'2026-09-14T12:00:00-03:00',formaPagamento:'PIX',observacao:''},201)).body;
    await agente.put(`/api/categorias-despesa/${original.id}`).set('x-csrf-token',token).send({nome:'Categoria original renomeada',situacao:'INATIVA'}).expect(200);
    const preservada=await agente.put(`/api/despesas/${despesa.id}`).set('x-csrf-token',token).send({descricao:'historica atualizada',categoriaId:original.id,valor:10,dataHora:despesa.dataHora,formaPagamento:'DINHEIRO',ordemServicoId:null,observacao:'outro campo'}).expect(200);
    assert.equal(preservada.body.categoriaId,original.id); assert.equal(preservada.body.categoria,'Categoria original renomeada');
    await agente.put(`/api/despesas/${despesa.id}`).set('x-csrf-token',token).send({descricao:'troca bloqueada',categoriaId:outra.id,valor:10,dataHora:despesa.dataHora,formaPagamento:'DINHEIRO',ordemServicoId:null,observacao:''}).expect(409);
    await post(agente,'/api/categorias-despesa',token,{nome:'Empresa forjada',situacao:'ATIVA',empresa_id:b.empresaId},400);
    assert.equal((await banco.query("SELECT count(*)::int AS total FROM categorias_despesa WHERE empresa_id=$1 AND nome='Empresa forjada'",[a.empresaId])).rows[0].total,0);
    assert.equal((await banco.query("SELECT count(*)::int AS total FROM categorias_despesa WHERE empresa_id=$1 AND nome='Empresa forjada'",[b.empresaId])).rows[0].total,0);
  } finally { await banco.end(); }
});

test('migration 004 consolida categorias normalizadas sem perder despesas', { timeout: 120_000 }, async () => {
  const banco=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL,max:3}); const migrador=new pg.Pool({connectionString:process.env.TEST_MIGRATIONS_DATABASE_URL,max:1}); const appCad=criarAplicacao({config,pool:banco});
  try {
    const empresa=await criarEmpresaUsuario(banco,{prefixo:'mig-004'}); const agente=request.agent(appCad); const token=await login(agente,empresa.email);
    const categoria=(await post(agente,'/api/categorias-despesa',token,{nome:'Pecas especiais',situacao:'ATIVA'},201)).body;
    const despesa=(await post(agente,'/api/despesas',token,{descricao:'manter vinculo',categoriaId:categoria.id,valor:12,dataHora:'2026-09-14T12:00:00-03:00',formaPagamento:'PIX',observacao:''},201)).body;
    await migrador.query('DROP INDEX categorias_despesa_nome_normalizado_idx');
    const duplicada=(await banco.query("INSERT INTO categorias_despesa (empresa_id,nome,situacao) VALUES ($1,'Pecas  especiais','INATIVA') RETURNING id",[empresa.empresaId])).rows[0];
    await banco.query('UPDATE despesas SET categoria_id=$1 WHERE empresa_id=$2 AND id=$3',[duplicada.id,empresa.empresaId,despesa.id]);
    const comandos=[]; await migration004.up({sql: comando=>comandos.push(comando)}); await migrador.query(comandos.join('\n'));
    const categorias=(await banco.query('SELECT id,nome FROM categorias_despesa WHERE empresa_id=$1',[empresa.empresaId])).rows;
    const restaurada=(await banco.query('SELECT categoria_id FROM despesas WHERE empresa_id=$1 AND id=$2',[empresa.empresaId,despesa.id])).rows[0];
    assert.equal(categorias.length,1); assert.equal(categorias[0].nome,'Pecas especiais'); assert.equal(restaurada.categoria_id,categorias[0].id); assert.equal((await banco.query('SELECT count(*)::int AS total FROM despesas WHERE empresa_id=$1 AND id=$2',[empresa.empresaId,despesa.id])).rows[0].total,1);
  } finally { await migrador.query("CREATE UNIQUE INDEX IF NOT EXISTS categorias_despesa_nome_normalizado_idx ON categorias_despesa (empresa_id, lower(regexp_replace(btrim(nome),'\\s+',' ','g'))) ").catch(()=>{}); await migrador.end(); await banco.end(); }
});

test('clientes estruturados validam documentos, isolam empresa e preservam endereÃ§o histÃ³rico', { timeout: 120_000 }, async () => {
  const banco=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL,max:3}); const appClientes=criarAplicacao({config,pool:banco});
  try {
    const a=await criarEmpresaUsuario(banco,{prefixo:'cliente-estrutura-a'}); const b=await criarEmpresaUsuario(banco,{prefixo:'cliente-estrutura-b'}); const aa=request.agent(appClientes); const ab=request.agent(appClientes); const ta=await login(aa,a.email); const tb=await login(ab,b.email);
    const base={telefone:'11999999999',cep:'01001000',logradouro:'Praca da Se',numero:'100',complemento:'Sala 1',bairro:'Se',cidade:'Sao Paulo',uf:'SP',endereco:''};
    await aa.post('/api/clientes').set('x-csrf-token',ta).send({nome:'Sem cidade',...base,cidade:''}).expect(400);
    await aa.post('/api/clientes').set('x-csrf-token',ta).send({nome:'CPF invalido',tipoPessoa:'FISICA',documento:'52998224724',...base}).expect(400);
    const pf=(await aa.post('/api/clientes').set('x-csrf-token',ta).send({nome:'Pessoa fisica',tipoPessoa:'FISICA',documento:'529.982.247-25',...base}).expect(201)).body;
    await aa.post('/api/clientes').set('x-csrf-token',ta).send({nome:'Empresa forjada',...base,empresa_id:b.empresaId}).expect(400);
    const pj=(await aa.post('/api/clientes').set('x-csrf-token',ta).send({nome:'Pessoa juridica',tipoPessoa:'JURIDICA',documento:'12.ABC.345/01DE-35',...base,numero:'200'}).expect(201)).body;
    assert.equal(pf.documento,'52998224725'); assert.equal(pj.documento,'12ABC34501DE35'); assert.equal((await ab.get('/api/clientes').expect(200)).body.length,0);
    const ordem=(await post(aa,'/api/ordens',ta,{clienteId:pf.id,descricao:'Endereco histÃ³rico',valorServico:10,itens:[],dataAgendada:null,endereco:'forjado'},201)).body;
    assert.match(ordem.endereco,/Praca da Se/); assert.doesNotMatch(ordem.endereco,/forjado/);
    const { id: ignorarId, totalOS: ignorarTotal, ...dadosPf }=pf;
    await aa.put(`/api/clientes/${pf.id}`).set('x-csrf-token',ta).send({...dadosPf,logradouro:'Rua nova',cidade:'Campinas',uf:'SP'}).expect(200);
    assert.match((await aa.get(`/api/ordens/${ordem.id}`).expect(200)).body.endereco,/Praca da Se/);
    await ab.put(`/api/clientes/${pf.id}`).set('x-csrf-token',tb).send({...dadosPf,cidade:'Outra'}).expect(404);
    const legado=await banco.query("INSERT INTO clientes (empresa_id,nome,telefone,endereco) VALUES ($1,'Cliente legado','','Rua antiga') RETURNING id",[a.empresaId]);
    await post(aa,'/api/ordens',ta,{clienteId:legado.rows[0].id,descricao:'OS legado',valorServico:0,itens:[],dataAgendada:null},201);
    const arquivo=(await aa.get('/api/backup').expect(200)).body; assert.equal(arquivo.versao,10); assert.equal(arquivo.dados.clientes.find(c=>c.id===pj.id).documento,'12ABC34501DE35');
    const destino=await criarEmpresaUsuario(banco,{prefixo:'cliente-estrutura-d'}); const ad=request.agent(appClientes); const td=await login(ad,destino.email); const previa=(await post(ad,'/api/importacoes/preview',td,{backup:arquivo},201)).body;
    await post(ad,'/api/importacoes/confirmar',td,{previewId:previa.previewId,empresaDestinoId:destino.empresaId,confirmarDestino:true},201);
    const restaurado=(await banco.query("SELECT documento,logradouro,cidade,uf FROM clientes WHERE empresa_id=$1 AND nome='Pessoa juridica'",[destino.empresaId])).rows[0]; assert.deepEqual(restaurado,{documento:'12ABC34501DE35',logradouro:'Praca da Se',cidade:'Sao Paulo',uf:'SP'});
  } finally { await banco.end(); }
});

test('catÃ¡logo tÃ©cnico isola empresa e preserva produto e compatibilidade', { timeout: 120_000 }, async () => {
  const banco=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL,max:3});const appCatalogo=criarAplicacao({config,pool:banco});
  try{const a=await criarEmpresaUsuario(banco,{prefixo:'catalogo-a'}),b=await criarEmpresaUsuario(banco,{prefixo:'catalogo-b'});const aa=request.agent(appCatalogo),ab=request.agent(appCatalogo);const ta=await login(aa,a.email),tb=await login(ab,b.email);
    const tipo=(await post(aa,'/api/tipos-equipamento',ta,{nome:'  Geladeira  ',descricao:'Frio',situacao:'ATIVA'},201)).body;await post(aa,'/api/tipos-equipamento',ta,{nome:'geladeira',descricao:'',situacao:'ATIVA'},409);const marca=(await post(aa,'/api/marcas',ta,{nome:'Frigidaire',descricao:'',situacao:'ATIVA'},201)).body;const modelo=(await post(aa,'/api/modelos-equipamento',ta,{nome:'FX-1',tipoEquipamentoId:tipo.id,marcaId:marca.id,submodelo:'A',codigoFabricante:'PNC-1',anoModelo:'2026',tensao:'220V',capacidade:'300L',observacao:'',situacao:'ATIVA'},201)).body;const variante=(await post(aa,'/api/modelos-equipamento',ta,{nome:'FX-1',tipoEquipamentoId:tipo.id,marcaId:marca.id,submodelo:'A',codigoFabricante:'PNC-1',anoModelo:'2026',tensao:'127V',capacidade:'300L',observacao:'',situacao:'ATIVA'},201)).body;assert.notEqual(modelo.id,variante.id);
    const produto=(await post(aa,'/api/pecas',ta,{nome:'Compressor',codigo:'CP-1',unidade:'UNIDADE',custo:100,precoVenda:180,tipoProduto:'PECA',marcaId:marca.id,modeloEquipamentoId:modelo.id,codigoFabricante:'COMP-1',descricao:'',observacao:'',situacao:'ATIVA'},201)).body;await aa.put(`/api/pecas/${produto.id}/compatibilidades`).set('x-csrf-token',ta).send({modeloEquipamentoId:modelo.id,observacao:'CompatÃ­vel'}).expect(204);await aa.put(`/api/pecas/${produto.id}/compatibilidades`).set('x-csrf-token',ta).send({modeloEquipamentoId:variante.id,observacao:''}).expect(204);assert.equal((await aa.get(`/api/pecas/${produto.id}/compatibilidades`).expect(200)).body.length,2);await ab.get('/api/tipos-equipamento').expect(200).then(r=>assert.equal(r.body.length,0));await ab.put(`/api/pecas/${produto.id}/compatibilidades`).set('x-csrf-token',tb).send({modeloEquipamentoId:modelo.id,observacao:''}).expect(400);
  }finally{await banco.end();}
});

test('catÃ¡logo v7 preserva variantes, histÃ³rico de OS e restauraÃ§Ã£o sem duplicaÃ§Ã£o', { timeout: 120_000 }, async () => {
  const banco = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 4 }); const appCatalogo = criarAplicacao({ config, pool: banco });
  try {
    const origem = await criarEmpresaUsuario(banco, { prefixo: 'catalogo-v7-origem' }); const destino = await criarEmpresaUsuario(banco, { prefixo: 'catalogo-v7-destino' });
    const ao = request.agent(appCatalogo); const ad = request.agent(appCatalogo); const to = await login(ao, origem.email); const td = await login(ad, destino.email);
    const tipo = (await post(ao, '/api/tipos-equipamento', to, { nome: 'Refrigerador', descricao: 'Linha fria', situacao: 'ATIVA' }, 201)).body;
    const tipoInativo = (await post(ao, '/api/tipos-equipamento', to, { nome: 'Lavadora antiga', descricao: '', situacao: 'INATIVA' }, 201)).body;
    const marca = (await post(ao, '/api/marcas', to, { nome: 'Frio Bom', situacao: 'ATIVA' }, 201)).body;
    const marcaInativa = (await post(ao, '/api/marcas', to, { nome: 'Marca antiga', situacao: 'INATIVA' }, 201)).body;
    const modeloBase = { nome: 'RX 10', tipoEquipamentoId: tipo.id, marcaId: marca.id, submodelo: 'SÃ©rie A', codigoFabricante: 'PNC 100', anoModelo: '2026', capacidade: '300 L', observacao: '', situacao: 'ATIVA' };
    const modelo220 = (await post(ao, '/api/modelos-equipamento', to, { ...modeloBase, tensao: '220 V' }, 201)).body;
    const modelo127 = (await post(ao, '/api/modelos-equipamento', to, { ...modeloBase, tensao: '127 V' }, 201)).body;
    await post(ao, '/api/modelos-equipamento', to, { ...modeloBase, nome: '  rx   10 ', submodelo: ' sÃ©rie   a ', codigoFabricante: 'pnc  100', tensao: '220   v' }, 409);
    const modeloInativo = (await post(ao, '/api/modelos-equipamento', to, { nome: 'RX antigo', tipoEquipamentoId: tipoInativo.id, marcaId: marcaInativa.id, submodelo: '', codigoFabricante: '', anoModelo: '', tensao: '', capacidade: '', observacao: '', situacao: 'INATIVA' }, 201)).body;
    const generico = (await post(ao, '/api/pecas', to, { nome: 'Parafuso genÃ©rico', codigo: '', unidade: 'UNIDADE', tipoProduto: 'PECA', custo: null, precoVenda: null, marcaId: null, modeloEquipamentoId: null, codigoFabricante: '', descricao: '', observacao: '', situacao: 'ATIVA' }, 201)).body;
    assert.equal(generico.custo, null); assert.equal(generico.precoVenda, null);
    const produto = (await post(ao, '/api/pecas', to, { nome: 'Compressor histÃ³rico', codigo: 'CP-1', unidade: 'UNIDADE', custo: 100, precoVenda: 180, tipoProduto: 'PECA', marcaId: marca.id, modeloEquipamentoId: modelo220.id, codigoFabricante: '', descricao: '', observacao: '', situacao: 'ATIVA' }, 201)).body;
    await ao.put(`/api/pecas/${produto.id}/compatibilidades`).set('x-csrf-token', to).send({ modeloEquipamentoId: modelo220.id, observacao: 'Original' }).expect(204);
    await ao.put(`/api/pecas/${produto.id}/compatibilidades`).set('x-csrf-token', to).send({ modeloEquipamentoId: modelo127.id, observacao: '' }).expect(204);
    const cliente = (await post(ao, '/api/clientes', to, { nome: 'Cliente catÃ¡logo' }, 201)).body;
    const ordem = (await post(ao, '/api/ordens', to, { clienteId: cliente.id, descricao: 'HistÃ³rico de item', valorServico: 0, itens: [{ ...item('Compressor histÃ³rico', 180, 1), pecaId: produto.id, custoUnitario: 100 }], dataAgendada: null }, 201)).body;
    await ao.put(`/api/pecas/${produto.id}`).set('x-csrf-token', to).send({ nome: 'Compressor renomeado', codigo: produto.codigo, unidade: produto.unidade, custo: 120, precoVenda: 210, tipoProduto: produto.tipoProduto, marcaId: produto.marcaId, modeloEquipamentoId: produto.modeloEquipamentoId, codigoFabricante: produto.codigoFabricante, descricao: produto.descricao, observacao: produto.observacao, situacao: 'INATIVA' }).expect(200);
    const ordemHistorica = (await ao.get(`/api/ordens/${ordem.id}`).expect(200)).body; assert.equal(ordemHistorica.itens[0].nome, 'Compressor histÃ³rico'); assert.equal(ordemHistorica.itens[0].custoUnitario, 100);
    await post(ao, '/api/ordens', to, { clienteId: cliente.id, descricao: 'Produto inativo', valorServico: 0, itens: [{ ...item('Compressor renomeado', 210, 1), pecaId: produto.id }], dataAgendada: null }, 400);
    const equipamento = (await post(ao, '/api/pecas', to, { nome: 'Equipamento revenda', codigo: '', unidade: 'UNIDADE', custo: null, precoVenda: null, tipoProduto: 'EQUIPAMENTO_REVENDA', marcaId: null, modeloEquipamentoId: null, codigoFabricante: '', descricao: '', observacao: '', situacao: 'ATIVA' }, 201)).body;
    await post(ao, '/api/ordens', to, { clienteId: cliente.id, descricao: 'Equipamento nÃ£o Ã© peÃ§a', valorServico: 0, itens: [{ ...item('Equipamento revenda', 1, 1), pecaId: equipamento.id }], dataAgendada: null }, 400);
    const arquivo = (await ao.get('/api/backup').expect(200)).body;
    assert.equal(arquivo.versao, 10); assert.ok(arquivo.dados.tiposEquipamento.some((x) => x.id === tipoInativo.id && x.situacao === 'INATIVA')); assert.ok(arquivo.dados.marcas.some((x) => x.id === marcaInativa.id && x.situacao === 'INATIVA')); assert.ok(arquivo.dados.modelosEquipamento.some((x) => x.id === modeloInativo.id && x.situacao === 'INATIVA')); assert.equal(arquivo.dados.compatibilidadesPecaModelo.filter((x) => x.pecaId === produto.id).length, 2); assert.equal(arquivo.dados.pecas.find((x) => x.id === generico.id).custo, null);
    const previa = (await post(ad, '/api/importacoes/preview', td, { backup: arquivo }, 201)).body; assert.equal(previa.resumo.tiposEquipamento, 2); assert.equal(previa.resumo.compatibilidadesPecaModelo, 2);
    await post(ad, '/api/importacoes/confirmar', td, { previewId: previa.previewId, empresaDestinoId: destino.empresaId, confirmarDestino: true }, 201);
    const restaurado = await banco.query("SELECT p.id,p.nome,p.situacao,p.custo_centavos,p.modelo_equipamento_id FROM pecas p WHERE p.empresa_id=$1 AND p.nome='Compressor renomeado'", [destino.empresaId]);
    assert.equal(restaurado.rows.length, 1); assert.equal(restaurado.rows[0].situacao, 'INATIVA'); assert.equal(restaurado.rows[0].custo_centavos, '12000');
    const vinculos = await banco.query('SELECT count(*)::int AS total FROM compatibilidades_peca_modelo WHERE empresa_id=$1 AND peca_id=$2', [destino.empresaId, restaurado.rows[0].id]); assert.equal(vinculos.rows[0].total, 2);
    const itemRestaurado = await banco.query("SELECT i.peca_id,i.nome,i.custo_unitario_centavos FROM itens_ordem i JOIN ordens_servico o ON o.empresa_id=i.empresa_id AND o.id=i.ordem_id WHERE i.empresa_id=$1 AND o.descricao='HistÃ³rico de item'", [destino.empresaId]); assert.deepEqual(itemRestaurado.rows[0], { peca_id: restaurado.rows[0].id, nome: 'Compressor histÃ³rico', custo_unitario_centavos: '10000' });
    const previaReimportacao = (await post(ad, '/api/importacoes/preview', td, { backup: arquivo }, 201)).body; const repeticao = await post(ad, '/api/importacoes/confirmar', td, { previewId: previaReimportacao.previewId, empresaDestinoId: destino.empresaId, confirmarDestino: true }, 200); assert.equal(repeticao.body.jaImportado, true);
    assert.equal((await banco.query("SELECT count(*)::int AS total FROM pecas WHERE empresa_id=$1 AND nome='Compressor renomeado'", [destino.empresaId])).rows[0].total, 1);
    const legado = backupValido(); const previaLegada = await post(ad, '/api/importacoes/preview', td, { backup: legado }, 201); assert.equal(previaLegada.body.resumo.tiposEquipamento, 0);
  } finally { await banco.end(); }
});

test('fornecedor aceita CNPJ opcional normalizado e rejeita CNPJ invÃ¡lido', { timeout: 120_000 }, async () => {
  const banco = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 2 }); const appFornecedores = criarAplicacao({ config, pool: banco });
  try {
    const empresa = await criarEmpresaUsuario(banco, { prefixo: 'fornecedor-cnpj' }); const agente = request.agent(appFornecedores); const token = await login(agente, empresa.email);
    const criado = (await post(agente, '/api/fornecedores', token, { nome: 'Fornecedor CNPJ', cnpj: '11.222.333/0001-81', situacao: 'ATIVA' }, 201)).body;
    assert.equal(criado.cnpj, '11222333000181');
    await post(agente, '/api/fornecedores', token, { nome: 'Fornecedor invÃ¡lido', cnpj: '11.222.333/0001-82', situacao: 'ATIVA' }, 400);
    await post(agente, '/api/fornecedores', token, { nome: 'Fornecedor duplicado', cnpj: '11222333000181', situacao: 'ATIVA' }, 409);
    const arquivo = (await agente.get('/api/backup').expect(200)).body; assert.equal(arquivo.dados.fornecedores.find((x) => x.id === criado.id).cnpj, '11222333000181');
  } finally { await banco.end(); }
});

test('reservas de estoque bloqueiam disponibilidade e preservam consumo histórico', { timeout: 120_000 }, async () => {
  const banco = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 4 });
  const appEstoque = criarAplicacao({ config, pool: banco });
  try {
    const conta = await criarEmpresaUsuario(banco, { prefixo: 'reservas' });
    const agente = request.agent(appEstoque); const token = await login(agente, conta.email);
    const categoria = (await post(agente, '/api/categorias-despesa', token, { nome: 'Estoque QA', situacao: 'ATIVA' }, 201)).body;
    assert.ok(categoria.id);
    const peca = (await post(agente, '/api/pecas', token, { nome: 'Válvula QA', codigo: '', unidade: 'UNIDADE', custo: null, precoVenda: null, tipoProduto: 'PECA', marcaId: null, modeloEquipamentoId: null, codigoFabricante: '', descricao: '', observacao: '', situacao: 'ATIVA' }, 201)).body;
    const regularizacao = await post(agente, '/api/estoque/regularizacoes', token, { produtoId: peca.id, quantidade: 1, custoUnitario: 12.34, motivo: 'Inventário inicial QA', dataHora: '2026-09-15T12:00:00-03:00', chaveIdempotencia: crypto.randomUUID() }, 201);
    assert.ok(regularizacao.body.id);
    await post(agente, '/api/estoque/ativar-controle', token, {}, 200);
    const cliente = (await post(agente, '/api/clientes', token, { nome: 'Cliente estoque QA' }, 201)).body;
    const itemEstoque = { nome: peca.nome, codigo: '', unidade: 'UNIDADE', quantidade: 1, custoUnitario: 12.34, valorUnitario: 30, pecaId: peca.id };
    const ordemResposta = await agente.post('/api/ordens').set('x-csrf-token', token).send({ clienteId: cliente.id, descricao: 'Reserva QA', valorServico: 0, itens: [itemEstoque], dataAgendada: null }); assert.equal(ordemResposta.status, 201, JSON.stringify(ordemResposta.body)); const ordem = ordemResposta.body;
    const controle = (await agente.get('/api/estoque/controle').expect(200)).body;
    assert.equal(controle.ativo, true); assert.equal(controle.reservas.filter((r) => r.ordemId === ordem.id)[0].situacao, 'RESERVADA');
    await post(agente, '/api/ordens', token, { clienteId: cliente.id, descricao: 'Sem saldo', valorServico: 0, itens: [itemEstoque], dataAgendada: null }, 409);
    await agente.post(`/api/ordens/${ordem.id}/estoque/aplicar`).set('x-csrf-token', token).send({}).expect(200);
    await agente.post(`/api/ordens/${ordem.id}/estoque/aplicar`).set('x-csrf-token', token).send({}).expect(200);
    const movimentos = await banco.query("SELECT tipo,quantidade::text,custo_unitario_centavos::text FROM movimentacoes_estoque WHERE empresa_id=$1 AND produto_id=$2 ORDER BY data_hora", [conta.empresaId, peca.id]);
    assert.deepEqual(movimentos.rows.map((m) => m.tipo), ['REGULARIZACAO_INICIAL', 'CONSUMO_OS']);
    assert.equal(movimentos.rows[1].custo_unitario_centavos, '1234');
    const reserva = (await banco.query("SELECT id FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2", [conta.empresaId, ordem.id])).rows[0];
    await post(agente, '/api/estoque/devolucoes', token, { reservaId: reserva.id, quantidade: 0.5, motivo: 'Material devolvido QA', aptaParaReutilizacao: true, chaveIdempotencia: crypto.randomUUID() }, 201);
    await post(agente, '/api/estoque/devolucoes', token, { reservaId: reserva.id, quantidade: 0.6, motivo: 'Excesso', aptaParaReutilizacao: true, chaveIdempotencia: crypto.randomUUID() }, 409);
    const cancelada = (await post(agente, '/api/ordens', token, { clienteId: cliente.id, descricao: 'Liberação QA', valorServico: 0, itens: [{ ...itemEstoque, quantidade: 0.5 }], dataAgendada: null }, 201)).body;
    await post(agente, `/api/ordens/${cancelada.id}/cancelamento`, token, { motivo: 'Cancelada QA' }, 200);
    assert.equal((await banco.query("SELECT situacao FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2", [conta.empresaId, cancelada.id])).rows[0].situacao, 'LIBERADA');
  } finally { await banco.end(); }
});

test('custo médio do estoque remanescente não mistura entradas já consumidas', { timeout: 120_000 }, async () => {
  const banco = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 3 }); const app = criarAplicacao({ config, pool: banco });
  try {
    const conta=await criarEmpresaUsuario(banco,{prefixo:'custo-remanescente'});const agente=request.agent(app);const token=await login(agente,conta.email);
    const peca=(await post(agente,'/api/pecas',token,{nome:'Custo remanescente',codigo:'',unidade:'UNIDADE',custo:null,precoVenda:null,tipoProduto:'PECA',marcaId:null,modeloEquipamentoId:null,codigoFabricante:'',descricao:'',observacao:'',situacao:'ATIVA'},201)).body;
    const cliente=(await post(agente,'/api/clientes',token,{nome:'Cliente custo'},201)).body;
    const regularizar=(quantidade,custo,chave)=>post(agente,'/api/estoque/regularizacoes',token,{produtoId:peca.id,quantidade,custoUnitario:custo,motivo:'Teste de custo',dataHora:'2026-09-16T12:00:00-03:00',chaveIdempotencia:chave},201);
    await regularizar(10,10,crypto.randomUUID());await post(agente,'/api/estoque/ativar-controle',token,{},200);
    const item=(quantidade)=>({pecaId:peca.id,nome:peca.nome,codigo:'',unidade:'UNIDADE',quantidade,custoUnitario:10,valorUnitario:20});
    const os1=(await post(agente,'/api/ordens',token,{clienteId:cliente.id,descricao:'Consumir lote 1',valorServico:0,itens:[item(10)],dataAgendada:null},201)).body;
    await agente.post(`/api/ordens/${os1.id}/estoque/aplicar`).set('x-csrf-token',token).send({}).expect(200);
    await regularizar(10,20,crypto.randomUUID());
    const os2=(await post(agente,'/api/ordens',token,{clienteId:cliente.id,descricao:'Consumir lote 2',valorServico:0,itens:[item(1)],dataAgendada:null},201)).body;
    await agente.post(`/api/ordens/${os2.id}/estoque/aplicar`).set('x-csrf-token',token).send({}).expect(200);
    const custos=await banco.query("SELECT ordem_id,custo_unitario_centavos::text FROM movimentacoes_estoque WHERE empresa_id=$1 AND produto_id=$2 AND tipo='CONSUMO_OS' ORDER BY data_hora",[conta.empresaId,peca.id]);
    assert.deepEqual(custos.rows.map(x=>x.custo_unitario_centavos),['1000','2000']);
  } finally { await banco.end(); }
});

test('complementação de custo desconhecido preserva estoque, isola empresas e não duplica', { timeout: 120_000 }, async () => {
  const banco = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 8 });
  const app = criarAplicacao({ config, pool: banco });
  try {
    const origem = await criarEmpresaUsuario(banco, { prefixo: 'custo-pendente-a' });
    const outra = await criarEmpresaUsuario(banco, { prefixo: 'custo-pendente-b' });
    const agente = request.agent(app); const invasor = request.agent(app);
    const token = await login(agente, origem.email); const tokenInvasor = await login(invasor, outra.email);
    const criarPeca = async (nome) => (await post(agente, '/api/pecas', token, { nome, codigo: '', unidade: 'UNIDADE', custo: null, precoVenda: null, tipoProduto: 'PECA', marcaId: null, modeloEquipamentoId: null, codigoFabricante: '', descricao: '', observacao: '', situacao: 'ATIVA' }, 201)).body;
    const peca = await criarPeca('Peça com custo pendente');
    const regularizacao = (await post(agente, '/api/estoque/regularizacoes', token, { produtoId: peca.id, quantidade: 2, custoUnitario: null, motivo: 'Saldo anterior sem nota', dataHora: '2026-09-16T12:00:00-03:00', chaveIdempotencia: crypto.randomUUID() }, 201)).body;
    const antes = await banco.query(`SELECT
      (SELECT count(*)::int FROM movimentacoes_estoque WHERE empresa_id=$1) AS movimentos,
      (SELECT count(*)::int FROM compras WHERE empresa_id=$1) AS compras,
      (SELECT count(*)::int FROM despesas WHERE empresa_id=$1) AS despesas,
      (SELECT COALESCE(sum(quantidade),0)::text FROM movimentacoes_estoque WHERE empresa_id=$1 AND produto_id=$2) AS fisico`, [origem.empresaId, peca.id]);
    await post(invasor, `/api/estoque/regularizacoes/${regularizacao.id}/custo`, tokenInvasor, { custoUnitario: 12.34, motivo: 'Tentativa alheia' }, 400);
    assert.equal((await banco.query('SELECT custo_unitario_centavos FROM regularizacoes_estoque WHERE empresa_id=$1 AND id=$2', [origem.empresaId, regularizacao.id])).rows[0].custo_unitario_centavos, null);
    await post(agente, `/api/estoque/regularizacoes/${regularizacao.id}/custo`, token, { custoUnitario: 12.34, motivo: 'Nota localizada' }, 200);
    const depois = await banco.query(`SELECT
      (SELECT count(*)::int FROM movimentacoes_estoque WHERE empresa_id=$1) AS movimentos,
      (SELECT count(*)::int FROM compras WHERE empresa_id=$1) AS compras,
      (SELECT count(*)::int FROM despesas WHERE empresa_id=$1) AS despesas,
      (SELECT COALESCE(sum(quantidade),0)::text FROM movimentacoes_estoque WHERE empresa_id=$1 AND produto_id=$2) AS fisico`, [origem.empresaId, peca.id]);
    assert.deepEqual(depois.rows[0], antes.rows[0]);
    const complemento = await banco.query('SELECT custo_unitario_centavos::text,motivo,responsavel_id FROM complementacoes_custo_estoque WHERE empresa_id=$1 AND regularizacao_id=$2', [origem.empresaId, regularizacao.id]);
    assert.deepEqual(complemento.rows[0], { custo_unitario_centavos: '1234', motivo: 'Nota localizada', responsavel_id: origem.usuarioId });
    assert.equal((await banco.query("SELECT count(*)::int AS total FROM auditoria_admin WHERE ator_usuario_id=$1 AND acao='ESTOQUE_CUSTO_COMPLEMENTADO' AND alvo_id=$2", [origem.usuarioId, regularizacao.id])).rows[0].total, 1);
    await post(agente, `/api/estoque/regularizacoes/${regularizacao.id}/custo`, token, { custoUnitario: 20, motivo: 'Não sobrescrever' }, 409);
    assert.equal((await banco.query('SELECT custo_unitario_centavos::text FROM regularizacoes_estoque WHERE empresa_id=$1 AND id=$2', [origem.empresaId, regularizacao.id])).rows[0].custo_unitario_centavos, '1234');
    await post(agente, `/api/estoque/regularizacoes/${regularizacao.id}/custo`, token, { custoUnitario: 0, motivo: 'Inválido' }, 400);
    const pendenteConcorrente = await criarPeca('Peça concorrente');
    const r2 = (await post(agente, '/api/estoque/regularizacoes', token, { produtoId: pendenteConcorrente.id, quantidade: 1, custoUnitario: null, motivo: 'Pendente concorrente', dataHora: '2026-09-16T12:00:00-03:00', chaveIdempotencia: crypto.randomUUID() }, 201)).body;
    const respostas = await Promise.all([1, 2].map(() => agente.post(`/api/estoque/regularizacoes/${r2.id}/custo`).set('x-csrf-token', token).send({ custoUnitario: 21, motivo: 'Mesmo custo' })));
    assert.deepEqual(respostas.map((r) => r.status).sort(), [200, 409]);
    assert.equal((await banco.query('SELECT count(*)::int AS total FROM complementacoes_custo_estoque WHERE empresa_id=$1 AND regularizacao_id=$2', [origem.empresaId, r2.id])).rows[0].total, 1);
    await banco.query("UPDATE usuarios_empresas SET papel='COLABORADOR' WHERE usuario_id=$1 AND empresa_id=$2", [outra.usuarioId, outra.empresaId]);
    await post(invasor, `/api/estoque/regularizacoes/${r2.id}/custo`, tokenInvasor, { custoUnitario: 25, motivo: 'Sem permissão' }, 403);
    await post(agente, '/api/estoque/ativar-controle', token, {}, 200);
    const cliente = (await post(agente, '/api/clientes', token, { nome: 'Cliente consumo pendente' }, 201)).body;
    const ordem = (await post(agente, '/api/ordens', token, { clienteId: cliente.id, descricao: 'Consumir custo complementado', valorServico: 0, itens: [{ pecaId: peca.id, nome: peca.nome, codigo: '', unidade: 'UNIDADE', quantidade: 1, custoUnitario: 0, valorUnitario: 20 }], dataAgendada: null }, 201)).body;
    await agente.post(`/api/ordens/${ordem.id}/estoque/aplicar`).set('x-csrf-token', token).send({}).expect(200);
    const consumo = await banco.query("SELECT custo_unitario_centavos::text FROM movimentacoes_estoque WHERE empresa_id=$1 AND ordem_id=$2 AND tipo='CONSUMO_OS'", [origem.empresaId, ordem.id]);
    assert.equal(consumo.rows[0].custo_unitario_centavos, '1234');
  } finally { await banco.end(); }
});

test('devolu��o de pe�as � idempotente, concorrente, isolada e preserva custo hist�rico', { timeout: 120_000 }, async () => {
  const banco = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 8 });
  const app = criarAplicacao({ config, pool: banco });
  try {
    const conta = await criarEmpresaUsuario(banco, { prefixo: 'devolucao-a' });
    const outra = await criarEmpresaUsuario(banco, { prefixo: 'devolucao-b' });
    const agente = request.agent(app); const alheio = request.agent(app);
    const token = await login(agente, conta.email); const tokenAlheio = await login(alheio, outra.email);
    const peca = (await post(agente, '/api/pecas', token, { nome: 'Pe�a devolv�vel', codigo: '', unidade: 'UNIDADE', custo: null, precoVenda: null, tipoProduto: 'PECA', marcaId: null, modeloEquipamentoId: null, codigoFabricante: '', descricao: '', observacao: '', situacao: 'ATIVA' }, 201)).body;
    await post(agente, '/api/estoque/regularizacoes', token, { produtoId: peca.id, quantidade: 10, custoUnitario: 18.75, motivo: 'Saldo para devolu��o', dataHora: '2026-09-16T12:00:00-03:00', chaveIdempotencia: crypto.randomUUID() }, 201);
    await post(agente, '/api/estoque/ativar-controle', token, {}, 200);
    const cliente = (await post(agente, '/api/clientes', token, { nome: 'Cliente devolu��o' }, 201)).body;
    const criarOS = async (descricao, quantidade) => (await post(agente, '/api/ordens', token, { clienteId: cliente.id, descricao, valorServico: 100, itens: [{ pecaId: peca.id, nome: peca.nome, codigo: '', unidade: 'UNIDADE', quantidade, custoUnitario: 18.75, valorUnitario: 40 }], dataAgendada: null }, 201)).body;
    const ordem = await criarOS('Devolu��o parcial', 5);
    await agente.post(`/api/ordens/${ordem.id}/estoque/aplicar`).set('x-csrf-token', token).send({}).expect(200);
    const reserva = (await banco.query('SELECT id FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2', [conta.empresaId, ordem.id])).rows[0];
    const financeiroAntes = await banco.query(`SELECT (SELECT count(*)::int FROM despesas WHERE empresa_id=$1) AS despesas, (SELECT count(*)::int FROM recebimentos WHERE empresa_id=$1) AS recebimentos`, [conta.empresaId]);
    const chave = crypto.randomUUID();
    await post(agente, '/api/estoque/devolucoes', token, { reservaId: reserva.id, quantidade: 2, motivo: 'N�o utilizada', aptaParaReutilizacao: true, chaveIdempotencia: chave }, 201);
    await post(agente, '/api/estoque/devolucoes', token, { reservaId: reserva.id, quantidade: 2, motivo: 'N�o utilizada', aptaParaReutilizacao: true, chaveIdempotencia: chave }, 200);
    let devolucoes = await banco.query('SELECT quantidade::text FROM devolucoes_estoque WHERE empresa_id=$1 AND reserva_id=$2', [conta.empresaId, reserva.id]);
    assert.deepEqual(devolucoes.rows.map((x) => x.quantidade), ['2.000']);
    await post(agente, '/api/estoque/devolucoes', token, { reservaId: reserva.id, quantidade: 3, motivo: 'Restante', aptaParaReutilizacao: true, chaveIdempotencia: crypto.randomUUID() }, 201);
    await post(agente, '/api/estoque/devolucoes', token, { reservaId: reserva.id, quantidade: 0.001, motivo: 'Excedente', aptaParaReutilizacao: true, chaveIdempotencia: crypto.randomUUID() }, 409);
    await post(agente, '/api/estoque/devolucoes', token, { reservaId: reserva.id, quantidade: 1, motivo: 'Sem confirma��o', aptaParaReutilizacao: false, chaveIdempotencia: crypto.randomUUID() }, 400);
    await post(alheio, '/api/estoque/devolucoes', tokenAlheio, { reservaId: reserva.id, quantidade: 1, motivo: 'Outra empresa', aptaParaReutilizacao: true, chaveIdempotencia: crypto.randomUUID() }, 400);
    const ordemConcorrente = await criarOS('Devolu��o concorrente', 2);
    await agente.post(`/api/ordens/${ordemConcorrente.id}/estoque/aplicar`).set('x-csrf-token', token).send({}).expect(200);
    const reservaConcorrente = (await banco.query('SELECT id FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2', [conta.empresaId, ordemConcorrente.id])).rows[0];
    const concorrentes = await Promise.all([1, 2].map(() => agente.post('/api/estoque/devolucoes').set('x-csrf-token', token).send({ reservaId: reservaConcorrente.id, quantidade: 1.5, motivo: 'Concorrente', aptaParaReutilizacao: true, chaveIdempotencia: crypto.randomUUID() })));
    assert.deepEqual(concorrentes.map((r) => r.status).sort(), [201, 409]);
    const totalConcorrente = await banco.query('SELECT COALESCE(sum(quantidade),0)::text AS total FROM devolucoes_estoque WHERE empresa_id=$1 AND reserva_id=$2', [conta.empresaId, reservaConcorrente.id]);
    assert.equal(totalConcorrente.rows[0].total, '1.500');
    const movimentos = await banco.query("SELECT tipo,quantidade::text,custo_unitario_centavos::text FROM movimentacoes_estoque WHERE empresa_id=$1 AND ordem_id=$2 ORDER BY data_hora", [conta.empresaId, ordem.id]);
    assert.deepEqual(movimentos.rows.map((x) => x.tipo), ['CONSUMO_OS', 'DEVOLUCAO_OS', 'DEVOLUCAO_OS']);
    assert.deepEqual(movimentos.rows.map((x) => x.custo_unitario_centavos), ['1875', '1875', '1875']);
    assert.equal((await banco.query(`SELECT (SELECT count(*)::int FROM despesas WHERE empresa_id=$1) AS despesas, (SELECT count(*)::int FROM recebimentos WHERE empresa_id=$1) AS recebimentos`, [conta.empresaId])).rows[0].despesas, financeiroAntes.rows[0].despesas);
    const recarregada = (await agente.get(`/api/ordens/${ordem.id}`).expect(200)).body;
    assert.deepEqual(recarregada.itens[0].estoque, { reservaId: reserva.id, situacao: 'CONSUMIDA', quantidadeSolicitada: 5, quantidadeReservada: 0, quantidadeAplicada: 5, quantidadeDevolvida: 5, quantidadeDevolvivel: 0, quantidadePendenteAplicacao: 0, custoEstimado: 18.75, custoHistorico: 18.75 });
    assert.equal((await banco.query("SELECT count(*)::int AS total FROM auditoria_admin WHERE ator_usuario_id=$1 AND acao='ESTOQUE_PECA_DEVOLVIDA'", [conta.usuarioId])).rows[0].total, 3);
    await banco.query("UPDATE usuarios_empresas SET papel='COLABORADOR' WHERE usuario_id=$1 AND empresa_id=$2", [conta.usuarioId, conta.empresaId]);
    await post(agente, '/api/estoque/devolucoes', token, { reservaId: reservaConcorrente.id, quantidade: 0.1, motivo: 'Sem permiss�o', aptaParaReutilizacao: true, chaveIdempotencia: crypto.randomUUID() }, 403);
  } finally { await banco.end(); }
});

test('OS antigas exigem reserva expl�cita e edi��o preserva consumo hist�rico', { timeout: 120_000 }, async () => {
  const banco = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 8 });
  const app = criarAplicacao({ config, pool: banco });
  try {
    const conta = await criarEmpresaUsuario(banco, { prefixo: 'pendencias-reserva-a' });
    const outra = await criarEmpresaUsuario(banco, { prefixo: 'pendencias-reserva-b' });
    const agente = request.agent(app); const alheio = request.agent(app);
    const token = await login(agente, conta.email); const tokenAlheio = await login(alheio, outra.email);
    const peca = (await post(agente, '/api/pecas', token, { nome: 'Pe�a de OS antiga', codigo: '', unidade: 'UNIDADE', custo: null, precoVenda: null, tipoProduto: 'PECA', marcaId: null, modeloEquipamentoId: null, codigoFabricante: '', descricao: '', observacao: '', situacao: 'ATIVA' }, 201)).body;
    const cliente = (await post(agente, '/api/clientes', token, { nome: 'Cliente pend�ncias' }, 201)).body;
    const itens = (quantidade) => [{ pecaId: peca.id, nome: peca.nome, codigo: '', unidade: 'UNIDADE', quantidade, custoUnitario: 10, valorUnitario: 40 }];
    const criar = async (descricao, quantidade) => (await post(agente, '/api/ordens', token, { clienteId: cliente.id, descricao, valorServico: 0, itens: itens(quantidade), dataAgendada: null }, 201)).body;
    const antiga = await criar('OS anterior sem reserva', 2);
    const antigaParcial = await criar('OS anterior com reserva parcial', 4);
    assert.equal((await banco.query('SELECT count(*)::int AS total FROM reservas_estoque WHERE empresa_id=$1', [conta.empresaId])).rows[0].total, 0);
    await post(agente, '/api/estoque/regularizacoes', token, { produtoId: peca.id, quantidade: 5, custoUnitario: 10, motivo: 'Saldo inicial para pend�ncias', dataHora: '2026-09-16T12:00:00-03:00', chaveIdempotencia: crypto.randomUUID() }, 201);
    await post(agente, '/api/estoque/ativar-controle', token, {}, 200);
    let pendencias = (await agente.get('/api/estoque/pendencias-reserva').expect(200)).body;
    assert.deepEqual(pendencias.map((x) => x.id).sort(), [antiga.id, antigaParcial.id].sort());
    await agente.post(`/api/ordens/${antiga.id}/estoque/reservar`).set('x-csrf-token', token).send({}).expect(200);
    await agente.post(`/api/ordens/${antiga.id}/estoque/reservar`).set('x-csrf-token', token).send({}).expect(200);
    assert.equal((await banco.query("SELECT count(*)::int AS total FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2 AND situacao='RESERVADA'", [conta.empresaId, antiga.id])).rows[0].total, 1);
    await banco.query("INSERT INTO reservas_estoque(empresa_id,ordem_id,produto_id,quantidade) VALUES($1,$2,$3,1)", [conta.empresaId, antigaParcial.id, peca.id]);
    await agente.post(`/api/ordens/${antigaParcial.id}/estoque/reservar`).set('x-csrf-token', token).send({}).expect(409);
    const parcial = await banco.query('SELECT quantidade::text FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2', [conta.empresaId, antigaParcial.id]);
    assert.equal(parcial.rows[0].quantidade, '1.000');
    await alheio.post(`/api/ordens/${antiga.id}/estoque/reservar`).set('x-csrf-token', tokenAlheio).send({}).expect(404);
    assert.equal((await banco.query('SELECT quantidade::text FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2', [conta.empresaId, antiga.id])).rows[0].quantidade, '2.000');
    const editavel = await criar('OS para editar reserva', 1);
    const dadosAtualizar = (ordem, itensAtualizados) => ({ clienteId: ordem.clienteId, descricao: ordem.descricao, equipamento: ordem.equipamento, marca: ordem.marca, modelo: ordem.modelo, numeroSerie: ordem.numeroSerie, capacidade: ordem.capacidade, defeitoRelatado: ordem.defeitoRelatado, diagnostico: ordem.diagnostico, servicoExecutado: ordem.servicoExecutado, observacao: ordem.observacao, observacoesMateriais: ordem.observacoesMateriais, endereco: '', valorServico: ordem.valorServico, dataAgendada: ordem.dataAgendada, versao: ordem.versao, itens: itensAtualizados.map((item) => ({ id: item.id, pecaId: item.pecaId, nome: item.nome, codigo: item.codigo, unidade: item.unidade, quantidade: item.quantidade, custoUnitario: item.custoUnitario, valorUnitario: item.valorUnitario })) });
    let atual = (await agente.get(`/api/ordens/${editavel.id}`).expect(200)).body;
    let reduzida = dadosAtualizar(atual, atual.itens.map((item) => ({ ...item, quantidade: 0.5 })));
    atual = (await agente.put(`/api/ordens/${editavel.id}`).set('x-csrf-token', token).send(reduzida).expect(200)).body;
    assert.equal((await banco.query('SELECT quantidade::text FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2', [conta.empresaId, editavel.id])).rows[0].quantidade, '0.500');
    const semItens = dadosAtualizar(atual, []);
    await agente.put(`/api/ordens/${editavel.id}`).set('x-csrf-token', token).send(semItens).expect(200);
    assert.equal((await banco.query("SELECT situacao FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2", [conta.empresaId, editavel.id])).rows[0].situacao, 'LIBERADA');
    const aplicada = await criar('OS aplicada sem duplicar consumo', 0.5);
    await agente.post(`/api/ordens/${aplicada.id}/estoque/aplicar`).set('x-csrf-token', token).send({}).expect(200);
    atual = (await agente.get(`/api/ordens/${aplicada.id}`).expect(200)).body;
    const tentativaReducao = dadosAtualizar(atual, atual.itens.map((item) => ({ ...item, quantidade: 0.25 })));
    await agente.put(`/api/ordens/${aplicada.id}`).set('x-csrf-token', token).send(tentativaReducao).expect(409);
    const concluir = { prazoDiasGarantia: null, valorServico: atual.valorServico, itens: dadosAtualizar(atual, atual.itens).itens, servicoGratuito: false, confirmarTotal: true, versao: atual.versao, pagamentoInicial: null };
    await agente.post(`/api/ordens/${aplicada.id}/conclusao`).set('x-csrf-token', token).send(concluir).expect(200);
    assert.equal((await banco.query("SELECT count(*)::int AS total FROM movimentacoes_estoque WHERE empresa_id=$1 AND ordem_id=$2 AND tipo='CONSUMO_OS'", [conta.empresaId, aplicada.id])).rows[0].total, 1);
    const historico = (await agente.get(`/api/ordens/${aplicada.id}`).expect(200)).body.itens[0];
    assert.equal(historico.estoque.quantidadeAplicada, 0.5); assert.equal(historico.estoque.quantidadePendenteAplicacao, 0); assert.equal(historico.estoque.custoHistorico, 10);
  } finally { await banco.end(); }
});

test('backup v9 restores stock history, mappings, reimport and rollback', { timeout: 120_000 }, async () => {
  const banco = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 8 });
  const app = criarAplicacao({ config, pool: banco });
  try {
    const origem = await criarEmpresaUsuario(banco, { prefixo: 'backup-v9-origem' });
    const destino = await criarEmpresaUsuario(banco, { prefixo: 'backup-v9-destino' });
    const ao = request.agent(app), ad = request.agent(app);
    const to = await login(ao, origem.email), td = await login(ad, destino.email);
    const produto = async (nome) => (await post(ao, '/api/pecas', to, { nome, codigo: '', unidade: 'UNIDADE', custo: null, precoVenda: null, tipoProduto: 'PECA', marcaId: null, modeloEquipamentoId: null, codigoFabricante: '', descricao: '', observacao: '', situacao: 'ATIVA' }, 201)).body;
    const p1 = await produto('Peca estoque v9'); const p2 = await produto('Peca pendente v9');
    const cliente = (await post(ao, '/api/clientes', to, { nome: 'Cliente v9' }, 201)).body;
    const r1 = (await post(ao, '/api/estoque/regularizacoes', to, { produtoId: p1.id, quantidade: 5, custoUnitario: 10, motivo: 'Inventario v9', dataHora: '2026-09-16T12:00:00-03:00', chaveIdempotencia: crypto.randomUUID() }, 201)).body;
    const r2 = (await post(ao, '/api/estoque/regularizacoes', to, { produtoId: p2.id, quantidade: 3, custoUnitario: null, motivo: 'Custo pendente v9', dataHora: '2026-09-16T12:01:00-03:00', chaveIdempotencia: crypto.randomUUID() }, 201)).body;
    await post(ao, `/api/estoque/regularizacoes/${r2.id}/custo`, to, { custoUnitario: 12, motivo: 'Nota encontrada v9' }, 200);
    await post(ao, '/api/estoque/ativar-controle', to, {}, 200);
    const criarOs = async (descricao, quantidade) => (await post(ao, '/api/ordens', to, { clienteId: cliente.id, descricao, valorServico: 0, itens: [{ pecaId: p1.id, nome: p1.nome, codigo: '', unidade: 'UNIDADE', quantidade, custoUnitario: 10, valorUnitario: 20 }], dataAgendada: null }, 201)).body;
    const aberta = await criarOs('Reserva aberta v9', 1); const aplicada = await criarOs('Consumo parcial v9', 2);
    await ao.post(`/api/ordens/${aplicada.id}/estoque/aplicar`).set('x-csrf-token', to).send({}).expect(200);
    const reservaAplicada = (await banco.query('SELECT id FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2', [origem.empresaId, aplicada.id])).rows[0];
    await post(ao, '/api/estoque/devolucoes', to, { reservaId: reservaAplicada.id, quantidade: 1, motivo: 'Retorno v9', aptaParaReutilizacao: true, chaveIdempotencia: crypto.randomUUID() }, 201);
    const r3 = (await post(ao, '/api/estoque/regularizacoes', to, { produtoId: p1.id, quantidade: 1, custoUnitario: null, motivo: 'Pendente restaurada v9', dataHora: '2026-09-16T12:02:00-03:00', chaveIdempotencia: crypto.randomUUID() }, 201)).body;
    const arquivo = (await ao.get('/api/backup').expect(200)).body;
    assert.equal(arquivo.versao, 10); assert.equal(arquivo.dados.controleEstoqueAtivo, true);
    assert.equal(arquivo.dados.reservasEstoque.length, 2); assert.equal(arquivo.dados.devolucoesEstoque.length, 1); assert.equal(arquivo.dados.regularizacoesEstoque.length, 3); assert.equal(arquivo.dados.complementacoesCustoEstoque.length, 1);
    const previaConflito = (await post(ad, '/api/importacoes/preview', td, { backup: arquivo }, 201)).body;
    assert.equal(previaConflito.resumo.controleEstoque.conflito, true);
    await ad.post('/api/importacoes/confirmar').set('x-csrf-token', td).send({ previewId: previaConflito.previewId, empresaDestinoId: destino.empresaId, confirmarDestino: true }).expect(409);
    assert.equal((await banco.query('SELECT controle_estoque_ativo FROM configuracoes_empresa WHERE empresa_id=$1', [destino.empresaId])).rows[0].controle_estoque_ativo, false);
    assert.equal((await banco.query('SELECT count(*)::int total FROM importacoes WHERE empresa_id=$1', [destino.empresaId])).rows[0].total, 0);
    await banco.query('UPDATE configuracoes_empresa SET controle_estoque_ativo=true WHERE empresa_id=$1', [destino.empresaId]);
    const previa = (await post(ad, '/api/importacoes/preview', td, { backup: arquivo }, 201)).body;
    assert.equal(previa.resumo.reservasEstoque, 2); assert.equal(previa.resumo.controleEstoque.conflito, false);
    await post(ad, '/api/importacoes/confirmar', td, { previewId: previa.previewId, empresaDestinoId: destino.empresaId, confirmarDestino: true }, 201);
    const restaurado = await banco.query(`SELECT
      (SELECT count(*)::int FROM reservas_estoque WHERE empresa_id=$1) reservas,
      (SELECT count(*)::int FROM devolucoes_estoque WHERE empresa_id=$1) devolucoes,
      (SELECT count(*)::int FROM regularizacoes_estoque WHERE empresa_id=$1) regularizacoes,
      (SELECT count(*)::int FROM complementacoes_custo_estoque WHERE empresa_id=$1) complementacoes,
      (SELECT COALESCE(sum(quantidade),0)::text FROM movimentacoes_estoque WHERE empresa_id=$1) fisico`, [destino.empresaId]);
    assert.deepEqual(restaurado.rows[0], { reservas: 2, devolucoes: 1, regularizacoes: 3, complementacoes: 1, fisico: '8.000' });
    const vinculos = await banco.query(`SELECT r.situacao,d.quantidade::text devolvida,co.custo_unitario_centavos::text custo FROM reservas_estoque r JOIN devolucoes_estoque d ON d.empresa_id=r.empresa_id AND d.reserva_id=r.id JOIN regularizacoes_estoque re ON re.empresa_id=r.empresa_id JOIN complementacoes_custo_estoque co ON co.empresa_id=re.empresa_id AND co.regularizacao_id=re.id WHERE r.empresa_id=$1`, [destino.empresaId]);
    assert.equal(vinculos.rows[0].devolvida, '1.000'); assert.equal(vinculos.rows[0].custo, '1200');
    const saldos = await banco.query(`SELECT p.nome,
      COALESCE((SELECT sum(m.quantidade) FROM movimentacoes_estoque m WHERE m.empresa_id=p.empresa_id AND m.produto_id=p.id),0)::text fisico,
      COALESCE((SELECT sum(r.quantidade) FROM reservas_estoque r WHERE r.empresa_id=p.empresa_id AND r.produto_id=p.id AND r.situacao='RESERVADA'),0)::text reservado
      FROM pecas p WHERE p.empresa_id=$1 ORDER BY p.nome`, [destino.empresaId]);
    assert.deepEqual(saldos.rows.map(x=>({ ...x, reservado:Number(x.reservado).toFixed(3), disponivel:(Number(x.fisico)-Number(x.reservado)).toFixed(3) })), [{ nome:'Peca estoque v9', fisico:'5.000', reservado:'1.000', disponivel:'4.000' }, { nome:'Peca pendente v9', fisico:'3.000', reservado:'0.000', disponivel:'3.000' }]);
    const pendenteDestino = (await banco.query('SELECT id FROM regularizacoes_estoque WHERE empresa_id=$1 AND custo_unitario_centavos IS NULL', [destino.empresaId])).rows[0];
    await post(ad, `/api/estoque/regularizacoes/${pendenteDestino.id}/custo`, td, { custoUnitario: 14, motivo: 'Complementada apos restauracao' }, 200);
    const reservaDestino = (await banco.query("SELECT id,ordem_id FROM reservas_estoque WHERE empresa_id=$1 AND situacao='RESERVADA'", [destino.empresaId])).rows[0];
    await ad.post(`/api/ordens/${reservaDestino.ordem_id}/estoque/aplicar`).set('x-csrf-token', td).send({}).expect(200);
    await post(ad, '/api/estoque/devolucoes', td, { reservaId: reservaDestino.id, quantidade: 0.5, motivo: 'Devolucao apos restauracao', aptaParaReutilizacao: true, chaveIdempotencia: crypto.randomUUID() }, 201);
    assert.equal((await banco.query('SELECT count(*)::int total FROM complementacoes_custo_estoque WHERE empresa_id=$1 AND regularizacao_id=$2', [destino.empresaId, pendenteDestino.id])).rows[0].total, 1);
    assert.equal((await banco.query("SELECT count(*)::int total FROM movimentacoes_estoque WHERE empresa_id=$1 AND ordem_id=$2 AND tipo='DEVOLUCAO_OS'", [destino.empresaId, reservaDestino.ordem_id])).rows[0].total, 1);
    assert.equal((await banco.query('SELECT count(*)::int total FROM reservas_estoque WHERE empresa_id=$1', [origem.empresaId])).rows[0].total, 2);
    const outraPrevia = (await post(ad, '/api/importacoes/preview', td, { backup: arquivo }, 201)).body;
    await post(ad, '/api/importacoes/confirmar', td, { previewId: outraPrevia.previewId, empresaDestinoId: destino.empresaId, confirmarDestino: true }, 200);
    assert.equal((await banco.query('SELECT count(*)::int total FROM reservas_estoque WHERE empresa_id=$1', [destino.empresaId])).rows[0].total, 2);
    const alterado = structuredClone(arquivo); alterado.exportadoEm = new Date(Date.now() + 1000).toISOString();
    const previaFalha = (await post(ad, '/api/importacoes/preview', td, { backup: alterado }, 201)).body;
    const antes = await banco.query(`SELECT (SELECT count(*)::int FROM importacoes WHERE empresa_id=$1) importacoes,(SELECT count(*)::int FROM mapeamentos_importacao WHERE empresa_id=$1) mapas`, [destino.empresaId]);
    const ambienteAnteriorV9 = process.env.NODE_ENV; process.env.NODE_ENV = 'test'; process.env.TEST_IMPORT_FAIL_AFTER_ESTOQUE = '1';
    await ad.post('/api/importacoes/confirmar').set('x-csrf-token', td).send({ previewId: previaFalha.previewId, empresaDestinoId: destino.empresaId, confirmarDestino: true }).expect(500);
    delete process.env.TEST_IMPORT_FAIL_AFTER_ESTOQUE; process.env.NODE_ENV = ambienteAnteriorV9;
    const depois = await banco.query(`SELECT (SELECT count(*)::int FROM importacoes WHERE empresa_id=$1) importacoes,(SELECT count(*)::int FROM mapeamentos_importacao WHERE empresa_id=$1) mapas`, [destino.empresaId]);
    assert.deepEqual(depois.rows[0], antes.rows[0]);
    assert.equal((await banco.query('SELECT consumido_em FROM previews_importacao WHERE id=$1', [previaFalha.previewId])).rows[0].consumido_em, null);
    assert.equal((await ad.get('/api/estoque').expect(200)).body.produtos.length >= 2, true);
    assert.equal(r1.id !== r2.id && aberta.id !== aplicada.id, true);
  } finally { delete process.env.TEST_IMPORT_FAIL_AFTER_ESTOQUE; await banco.end(); }
});

test('reservas concorrentes disputam a última unidade sem excesso ou registros parciais', { timeout: 120_000 }, async () => {
  const banco = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 10 });
  const app = criarAplicacao({ config, pool: banco });
  try {
    for (let tentativa = 1; tentativa <= 3; tentativa += 1) {
      const conta = await criarEmpresaUsuario(banco, { prefixo: `ultima-unidade-${tentativa}` });
      const primeiro = request.agent(app), segundo = request.agent(app);
      const tokenPrimeiro = await login(primeiro, conta.email), tokenSegundo = await login(segundo, conta.email);
      const peca = (await post(primeiro, '/api/pecas', tokenPrimeiro, { nome: `Peça única ${tentativa}`, codigo: '', unidade: 'UNIDADE', custo: null, precoVenda: null, tipoProduto: 'PECA', marcaId: null, modeloEquipamentoId: null, codigoFabricante: '', descricao: '', observacao: '', situacao: 'ATIVA' }, 201)).body;
      await post(primeiro, '/api/estoque/regularizacoes', tokenPrimeiro, { produtoId: peca.id, quantidade: 1, custoUnitario: 10, motivo: 'Uma unidade disponível', dataHora: '2026-09-16T12:00:00-03:00', chaveIdempotencia: crypto.randomUUID() }, 201);
      await post(primeiro, '/api/estoque/ativar-controle', tokenPrimeiro, {}, 200);
      const cliente = (await post(primeiro, '/api/clientes', tokenPrimeiro, { nome: `Cliente concorrência ${tentativa}` }, 201)).body;
      const corpo = (descricao) => ({ clienteId: cliente.id, descricao, valorServico: 0, itens: [{ pecaId: peca.id, nome: peca.nome, codigo: '', unidade: 'UNIDADE', quantidade: 1, custoUnitario: 10, valorUnitario: 20 }], dataAgendada: null });
      const respostas = await Promise.all([
        primeiro.post('/api/ordens').set('x-csrf-token', tokenPrimeiro).send(corpo(`OS concorrente A ${tentativa}`)),
        segundo.post('/api/ordens').set('x-csrf-token', tokenSegundo).send(corpo(`OS concorrente B ${tentativa}`)),
      ]);
      assert.deepEqual(respostas.map((r) => r.status).sort(), [201, 409], JSON.stringify(respostas.map((r) => ({ status: r.status, erro: r.body.erro }))));
      const estado = await banco.query(`SELECT
        (SELECT COALESCE(sum(quantidade),0)::text FROM movimentacoes_estoque WHERE empresa_id=$1 AND produto_id=$2) fisico,
        (SELECT COALESCE(sum(quantidade),0)::text FROM reservas_estoque WHERE empresa_id=$1 AND produto_id=$2 AND situacao='RESERVADA') reservado,
        (SELECT count(*)::int FROM reservas_estoque WHERE empresa_id=$1 AND produto_id=$2) reservas,
        (SELECT count(*)::int FROM ordens_servico WHERE empresa_id=$1) ordens`, [conta.empresaId, peca.id]);
      assert.deepEqual(estado.rows[0], { fisico: '1.000', reservado: '1.000', reservas: 1, ordens: 1 });
    }
  } finally { await banco.end(); }
});

test('falha controlada ao aplicar estoque faz rollback e nova tentativa consome uma vez', { timeout: 120_000 }, async () => {
  const banco = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 6 });
  const app = criarAplicacao({ config, pool: banco });
  const ambienteAnterior = process.env.NODE_ENV;
  try {
    const conta = await criarEmpresaUsuario(banco, { prefixo: 'rollback-operacional' });
    const agente = request.agent(app); const token = await login(agente, conta.email);
    const peca = (await post(agente, '/api/pecas', token, { nome: 'Peça rollback operacional', codigo: '', unidade: 'UNIDADE', custo: null, precoVenda: null, tipoProduto: 'PECA', marcaId: null, modeloEquipamentoId: null, codigoFabricante: '', descricao: '', observacao: '', situacao: 'ATIVA' }, 201)).body;
    await post(agente, '/api/estoque/regularizacoes', token, { produtoId: peca.id, quantidade: 2, custoUnitario: 11, motivo: 'Saldo para rollback', dataHora: '2026-09-16T12:00:00-03:00', chaveIdempotencia: crypto.randomUUID() }, 201);
    await post(agente, '/api/estoque/ativar-controle', token, {}, 200);
    const cliente = (await post(agente, '/api/clientes', token, { nome: 'Cliente rollback operacional' }, 201)).body;
    const ordem = (await post(agente, '/api/ordens', token, { clienteId: cliente.id, descricao: 'Aplicação que falha', valorServico: 0, itens: [{ pecaId: peca.id, nome: peca.nome, codigo: '', unidade: 'UNIDADE', quantidade: 1, custoUnitario: 11, valorUnitario: 20 }], dataAgendada: null }, 201)).body;
    process.env.NODE_ENV = 'test'; process.env.TEST_ESTOQUE_FAIL_AFTER_MOVIMENTO = '1';
    await agente.post(`/api/ordens/${ordem.id}/estoque/aplicar`).set('x-csrf-token', token).send({}).expect(500);
    delete process.env.TEST_ESTOQUE_FAIL_AFTER_MOVIMENTO;
    const aposFalha = await banco.query(`SELECT
      (SELECT situacao FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2) reserva,
      (SELECT count(*)::int FROM movimentacoes_estoque WHERE empresa_id=$1 AND ordem_id=$2) consumos,
      (SELECT custo_estoque_centavos FROM itens_ordem WHERE empresa_id=$1 AND ordem_id=$2 AND peca_id=$3) custo,
      (SELECT status FROM ordens_servico WHERE empresa_id=$1 AND id=$2) status`, [conta.empresaId, ordem.id, peca.id]);
    assert.deepEqual(aposFalha.rows[0], { reserva: 'RESERVADA', consumos: 0, custo: null, status: 'NOVO' });
    await agente.post(`/api/ordens/${ordem.id}/estoque/aplicar`).set('x-csrf-token', token).send({}).expect(200);
    const aposSucesso = await banco.query(`SELECT
      (SELECT situacao FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2) reserva,
      (SELECT count(*)::int FROM movimentacoes_estoque WHERE empresa_id=$1 AND ordem_id=$2 AND tipo='CONSUMO_OS') consumos,
      (SELECT custo_estoque_centavos::text FROM itens_ordem WHERE empresa_id=$1 AND ordem_id=$2 AND peca_id=$3) custo`, [conta.empresaId, ordem.id, peca.id]);
    assert.deepEqual(aposSucesso.rows[0], { reserva: 'CONSUMIDA', consumos: 1, custo: '1100' });
  } finally { delete process.env.TEST_ESTOQUE_FAIL_AFTER_MOVIMENTO; if (ambienteAnterior === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = ambienteAnterior; await banco.end(); }
});

test('exclusão de OS bloqueia histórico de estoque e remove reserva sem movimentação', { timeout: 120_000 }, async () => {
  const banco = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 6 });
  const app = criarAplicacao({ config, pool: banco });
  try {
    const conta = await criarEmpresaUsuario(banco, { prefixo: 'exclusao-os-estoque' });
    const agente = request.agent(app); const token = await login(agente, conta.email);
    const peca = (await post(agente, '/api/pecas', token, { nome: 'Peça exclusão OS', codigo: '', unidade: 'UNIDADE', custo: null, precoVenda: null, tipoProduto: 'PECA', marcaId: null, modeloEquipamentoId: null, codigoFabricante: '', descricao: '', observacao: '', situacao: 'ATIVA' }, 201)).body;
    await post(agente, '/api/estoque/regularizacoes', token, { produtoId: peca.id, quantidade: 2, custoUnitario: 10, motivo: 'Saldo para exclusão', dataHora: '2026-09-16T12:00:00-03:00', chaveIdempotencia: crypto.randomUUID() }, 201);
    await post(agente, '/api/estoque/ativar-controle', token, {}, 200);
    const cliente = (await post(agente, '/api/clientes', token, { nome: 'Cliente exclusão' }, 201)).body;
    const criar = async (descricao) => (await post(agente, '/api/ordens', token, { clienteId: cliente.id, descricao, valorServico: 0, itens: [{ pecaId: peca.id, nome: peca.nome, codigo: '', unidade: 'UNIDADE', quantidade: 1, custoUnitario: 10, valorUnitario: 20 }], dataAgendada: null }, 201)).body;
    const comHistorico = await criar('OS com consumo');
    await agente.post(`/api/ordens/${comHistorico.id}/estoque/aplicar`).set('x-csrf-token', token).send({}).expect(200);
    const antes = await banco.query(`SELECT (SELECT count(*)::int FROM ordens_servico WHERE empresa_id=$1 AND id=$2) ordens,(SELECT count(*)::int FROM itens_ordem WHERE empresa_id=$1 AND ordem_id=$2) itens,(SELECT count(*)::int FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2) reservas,(SELECT count(*)::int FROM movimentacoes_estoque WHERE empresa_id=$1 AND ordem_id=$2) movimentos`, [conta.empresaId, comHistorico.id]);
    await agente.delete(`/api/ordens/${comHistorico.id}`).set('x-csrf-token', token).expect(409);
    const depois = await banco.query(`SELECT (SELECT count(*)::int FROM ordens_servico WHERE empresa_id=$1 AND id=$2) ordens,(SELECT count(*)::int FROM itens_ordem WHERE empresa_id=$1 AND ordem_id=$2) itens,(SELECT count(*)::int FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2) reservas,(SELECT count(*)::int FROM movimentacoes_estoque WHERE empresa_id=$1 AND ordem_id=$2) movimentos`, [conta.empresaId, comHistorico.id]);
    assert.deepEqual(depois.rows[0], antes.rows[0]);
    const semHistorico = await criar('OS somente reservada');
    await agente.delete(`/api/ordens/${semHistorico.id}`).set('x-csrf-token', token).expect(204);
    const removida = await banco.query(`SELECT (SELECT count(*)::int FROM ordens_servico WHERE empresa_id=$1 AND id=$2) ordens,(SELECT count(*)::int FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2) reservas`, [conta.empresaId, semHistorico.id]);
    assert.deepEqual(removida.rows[0], { ordens: 0, reservas: 0 });
  } finally { await banco.end(); }
});

test('cancelamento de compra bloqueia reservas e consumos sem pagamentos e preserva cancelamento seguro', { timeout: 120_000 }, async () => {
  const banco = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 8 });
  const app = criarAplicacao({ config, pool: banco });
  try {
    const conta = await criarEmpresaUsuario(banco, { prefixo: 'cancelamento-compra-estoque' });
    const agente = request.agent(app); const token = await login(agente, conta.email);
    const categoria = (await post(agente, '/api/categorias-despesa', token, { nome: 'Categoria compra estoque', situacao: 'ATIVA' }, 201)).body;
    const fornecedor = (await post(agente, '/api/fornecedores', token, { nome: 'Fornecedor compra estoque', situacao: 'ATIVA' }, 201)).body;
    const criarProduto = async (nome) => (await post(agente, '/api/pecas', token, { nome, codigo: '', unidade: 'UNIDADE', custo: null, precoVenda: null, tipoProduto: 'PECA', marcaId: null, modeloEquipamentoId: null, codigoFabricante: '', descricao: '', observacao: '', situacao: 'ATIVA' }, 201)).body;
    const criarCompraConfirmada = async (produto, documento) => { const compra = (await post(agente, '/api/compras', token, { fornecedorId: fornecedor.id, dataCompra: '2026-09-16', numeroDocumento: documento, observacao: '', itens: [{ produtoId: produto.id, categoriaDespesaId: categoria.id, quantidade: 1, custoUnitario: 10 }] }, 201)).body; await agente.post(`/api/compras/${compra.id}/confirmar`).set('x-csrf-token', token).send({}).expect(200); return compra; };
    const reservada = await criarProduto('Peça compra reservada'); const consumida = await criarProduto('Peça compra consumida'); const segura = await criarProduto('Peça compra segura');
    const compraReservada = await criarCompraConfirmada(reservada, 'RESERVA'); const compraConsumida = await criarCompraConfirmada(consumida, 'CONSUMO'); const compraSegura = await criarCompraConfirmada(segura, 'SEGURA');
    await post(agente, '/api/estoque/ativar-controle', token, {}, 200);
    const cliente = (await post(agente, '/api/clientes', token, { nome: 'Cliente cancelamento compra' }, 201)).body;
    const criarOS = async (produto, descricao) => (await post(agente, '/api/ordens', token, { clienteId: cliente.id, descricao, valorServico: 0, itens: [{ pecaId: produto.id, nome: produto.nome, codigo: '', unidade: 'UNIDADE', quantidade: 1, custoUnitario: 10, valorUnitario: 20 }], dataAgendada: null }, 201)).body;
    const osReservada = await criarOS(reservada, 'Reserva dependente');
    const osConsumida = await criarOS(consumida, 'Consumo dependente');
    await agente.post(`/api/ordens/${osConsumida.id}/estoque/aplicar`).set('x-csrf-token', token).send({}).expect(200);
    const verificarBloqueio = async (compra, produto, motivo) => {
      const antes = await banco.query(`SELECT (SELECT situacao FROM compras WHERE empresa_id=$1 AND id=$2) situacao,(SELECT count(*)::int FROM movimentacoes_estoque WHERE empresa_id=$1 AND compra_id=$2) movimentos,(SELECT count(*)::int FROM alocacoes_pagamento_compra WHERE empresa_id=$1 AND compra_id=$2) pagamentos,(SELECT COALESCE(sum(quantidade),0)::text FROM reservas_estoque WHERE empresa_id=$1 AND produto_id=$3 AND situacao='RESERVADA') reservado`, [conta.empresaId, compra.id, produto.id]);
      await agente.post(`/api/compras/${compra.id}/cancelar`).set('x-csrf-token', token).send({}).expect(409);
      const depois = await banco.query(`SELECT (SELECT situacao FROM compras WHERE empresa_id=$1 AND id=$2) situacao,(SELECT count(*)::int FROM movimentacoes_estoque WHERE empresa_id=$1 AND compra_id=$2) movimentos,(SELECT count(*)::int FROM alocacoes_pagamento_compra WHERE empresa_id=$1 AND compra_id=$2) pagamentos,(SELECT COALESCE(sum(quantidade),0)::text FROM reservas_estoque WHERE empresa_id=$1 AND produto_id=$3 AND situacao='RESERVADA') reservado`, [conta.empresaId, compra.id, produto.id]);
      assert.deepEqual(depois.rows[0], antes.rows[0], motivo);
      assert.equal(depois.rows[0].pagamentos, 0, 'o bloqueio testado não é financeiro');
    };
    await verificarBloqueio(compraReservada, reservada, 'reserva aberta preservada');
    await verificarBloqueio(compraConsumida, consumida, 'consumo histórico preservado');
    await agente.post(`/api/compras/${compraSegura.id}/cancelar`).set('x-csrf-token', token).send({}).expect(200);
    const cancelada = await banco.query(`SELECT (SELECT situacao FROM compras WHERE empresa_id=$1 AND id=$2) situacao,(SELECT count(*)::int FROM movimentacoes_estoque WHERE empresa_id=$1 AND compra_id=$2 AND tipo='ESTORNO_COMPRA') estornos`, [conta.empresaId, compraSegura.id]);
    assert.deepEqual(cancelada.rows[0], { situacao: 'CANCELADA', estornos: 1 });
    assert.equal(osReservada.id !== osConsumida.id, true);
  } finally { await banco.end(); }
});

test('vendas de revenda reservam e consomem estoque, vendem unidade física e preservam margem', { timeout: 120_000 }, async () => {
  const banco = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 10 });
  const app = criarAplicacao({ config, pool: banco });
  const ambienteAnterior = process.env.NODE_ENV;
  try {
    const conta = await criarEmpresaUsuario(banco, { prefixo: 'vendas-revenda-a' });
    const outra = await criarEmpresaUsuario(banco, { prefixo: 'vendas-revenda-b' });
    const agente = request.agent(app), concorrente = request.agent(app), alheio = request.agent(app);
    const token = await login(agente, conta.email), tokenConcorrente = await login(concorrente, conta.email), tokenAlheio = await login(alheio, outra.email);
    const categoria = (await post(agente, '/api/categorias-despesa', token, { nome:'Categoria revenda', situacao:'ATIVA' }, 201)).body;
    const fornecedor = (await post(agente, '/api/fornecedores', token, { nome:'Fornecedor revenda', situacao:'ATIVA' }, 201)).body;
    const produto = async (nome, tipo='PECA') => (await post(agente, '/api/pecas', token, { nome, codigo:'', unidade:'UNIDADE', custo:null, precoVenda:null, tipoProduto:tipo, marcaId:null, modeloEquipamentoId:null, codigoFabricante:'', descricao:'', observacao:'', situacao:'ATIVA' }, 201)).body;
    const pecaVenda = await produto('Peça avulsa para venda'); const pecaPreparacao = await produto('Peça para preparação'); const equipamento = await produto('Equipamento próprio', 'EQUIPAMENTO_REVENDA');
    await post(agente, '/api/estoque/regularizacoes', token, { produtoId:pecaVenda.id, quantidade:4, custoUnitario:10, motivo:'Estoque de peça avulsa', dataHora:'2026-09-16T12:00:00-03:00', chaveIdempotencia:crypto.randomUUID() }, 201);
    await post(agente, '/api/estoque/regularizacoes', token, { produtoId:pecaPreparacao.id, quantidade:3, custoUnitario:10, motivo:'Estoque de preparação', dataHora:'2026-09-16T12:00:00-03:00', chaveIdempotencia:crypto.randomUUID() }, 201);
    const compra = (await post(agente, '/api/compras', token, { fornecedorId:fornecedor.id, dataCompra:'2026-09-16', numeroDocumento:'NF-REV-1', observacao:'', itens:[{ produtoId:equipamento.id, categoriaDespesaId:categoria.id, quantidade:2, custoUnitario:300 }] }, 201)).body;
    await agente.post(`/api/compras/${compra.id}/confirmar`).set('x-csrf-token', token).send({}).expect(200);
    const unidades = (await banco.query("SELECT id,situacao FROM unidades_equipamento WHERE empresa_id=$1 AND produto_id=$2 ORDER BY identificacao_interna", [conta.empresaId, equipamento.id])).rows;
    assert.deepEqual(unidades.map((u) => u.situacao), ['DISPONIVEL','DISPONIVEL']);
    await post(agente, '/api/estoque/ativar-controle', token, {}, 200);
    const cliente = (await post(agente, '/api/clientes', token, { nome:'Cliente de venda' }, 201)).body;
    const chavePreparacao = crypto.randomUUID();
    const preparacao = await post(agente, `/api/unidades-equipamento/${unidades[0].id}/preparacoes`, token, { produtoId:pecaPreparacao.id, quantidade:1, motivo:'Revisão antes da venda', chaveIdempotencia:chavePreparacao }, 201);
    assert.equal(preparacao.body.custoTotal, 10);
    const repetirPreparacao = await post(agente, `/api/unidades-equipamento/${unidades[0].id}/preparacoes`, token, { produtoId:pecaPreparacao.id, quantidade:1, motivo:'Revisão antes da venda', chaveIdempotencia:chavePreparacao }, 201);
    assert.equal(repetirPreparacao.body.id, preparacao.body.id);
    const historicoPreparacao = (await agente.get(`/api/unidades-equipamento/${unidades[0].id}/preparacoes`).expect(200)).body;
    assert.deepEqual(historicoPreparacao.map((registro) => ({ produtoNome:registro.produtoNome, quantidade:registro.quantidade, custoHistorico:registro.custoHistorico, motivo:registro.motivo })), [{ produtoNome:pecaPreparacao.nome, quantidade:'1.000', custoHistorico:10, motivo:'Revisão antes da venda' }]);
    await alheio.get(`/api/unidades-equipamento/${unidades[0].id}/preparacoes`).expect(404);
    const corpoVenda = (unidadeId, descricao='Venda mista') => ({ clienteId:cliente.id, descricao, itens:[{ tipo:'PECA', produtoId:pecaVenda.id, quantidade:1, valorUnitario:100, descricao:'Peça avulsa histórica' }, { tipo:'EQUIPAMENTO_REVENDA', unidadeEquipamentoId:unidadeId, valorUnitario:400, descricao:'Equipamento preparado' }] });
    const venda = (await post(agente, '/api/vendas', token, corpoVenda(unidades[0].id), 201)).body;
    assert.equal(venda.situacao, 'NOVO'); assert.equal(venda.total, 500); assert.equal(venda.itens.find((i) => i.tipo === 'EQUIPAMENTO_REVENDA').custoPreparacao, 10);
    await agente.post(`/api/ordens/${venda.id}/cancelamento`).set('x-csrf-token', token).send({ motivo:'Não pode contornar venda' }).expect(409);
    await post(agente, '/api/vendas', token, { clienteId:cliente.id, descricao:'Venda sem saldo', itens:[{ tipo:'PECA', produtoId:pecaVenda.id, quantidade:4, valorUnitario:50, descricao:'' }] }, 409);
    assert.equal((await banco.query("SELECT situacao FROM unidades_equipamento WHERE empresa_id=$1 AND id=$2", [conta.empresaId, unidades[0].id])).rows[0].situacao, 'RESERVADA_VENDA');
    const reserva = await banco.query("SELECT quantidade::text,situacao FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2 AND produto_id=$3", [conta.empresaId, venda.id, pecaVenda.id]);
    assert.deepEqual(reserva.rows[0], { quantidade:'1.000', situacao:'RESERVADA' });
    const conclusoes = await Promise.all([agente.post(`/api/vendas/${venda.id}/concluir`).set('x-csrf-token', token).send({}), concorrente.post(`/api/vendas/${venda.id}/concluir`).set('x-csrf-token', tokenConcorrente).send({})]);
    assert.deepEqual(conclusoes.map((r) => r.status).sort(), [200,200]);
    const concluida = (await agente.get(`/api/vendas/${venda.id}`).expect(200)).body;
    assert.equal(concluida.situacao, 'CONCLUIDA'); assert.equal(concluida.margemBruta, 180); assert.equal(concluida.recebido, 0); assert.equal(concluida.saldoPendente, 500);
    assert.equal((await banco.query("SELECT count(*)::int total FROM movimentacoes_estoque WHERE empresa_id=$1 AND ordem_id=$2 AND tipo='CONSUMO_OS'", [conta.empresaId, venda.id])).rows[0].total, 1);
    assert.equal((await banco.query("SELECT situacao FROM unidades_equipamento WHERE empresa_id=$1 AND id=$2", [conta.empresaId, unidades[0].id])).rows[0].situacao, 'VENDIDA');
    await post(agente, `/api/ordens/${venda.id}/recebimentos`, token, { valor:200, dataHora:'2026-09-16T14:00:00-03:00', formaPagamento:'PIX', observacao:'Entrada da venda', chaveIdempotencia:crypto.randomUUID() }, 201);
    assert.equal((await agente.get(`/api/vendas/${venda.id}`).expect(200)).body.recebido, 200);
    await agente.post(`/api/vendas/${venda.id}/cancelar`).set('x-csrf-token', token).send({ motivo:'Não permitido após conclusão' }).expect(409);

    const concorrencia = await Promise.all([
      agente.post('/api/vendas').set('x-csrf-token', token).send(corpoVenda(unidades[1].id, 'Disputa unidade')),
      concorrente.post('/api/vendas').set('x-csrf-token', tokenConcorrente).send(corpoVenda(unidades[1].id, 'Disputa unidade')),
    ]);
    assert.deepEqual(concorrencia.map((r) => r.status).sort(), [201,409]);
    const vendaAberta = concorrencia.find((r) => r.status === 201).body;
    await agente.post(`/api/vendas/${vendaAberta.id}/cancelar`).set('x-csrf-token', token).send({ motivo:'Cliente desistiu' }).expect(200);
    assert.equal((await banco.query("SELECT situacao FROM unidades_equipamento WHERE empresa_id=$1 AND id=$2", [conta.empresaId, unidades[1].id])).rows[0].situacao, 'DISPONIVEL');
    assert.equal((await banco.query("SELECT situacao FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2 AND produto_id=$3", [conta.empresaId, vendaAberta.id, pecaVenda.id])).rows[0].situacao, 'LIBERADA');
    await alheio.post('/api/vendas').set('x-csrf-token', tokenAlheio).send(corpoVenda(unidades[1].id, 'Tentativa externa')).expect(400);
    assert.equal((await banco.query("SELECT situacao FROM unidades_equipamento WHERE empresa_id=$1 AND id=$2", [conta.empresaId, unidades[1].id])).rows[0].situacao, 'DISPONIVEL');

    const vendaFalha = (await post(agente, '/api/vendas', token, { clienteId:cliente.id, descricao:'Venda com rollback', itens:[{ tipo:'PECA', produtoId:pecaVenda.id, quantidade:1, valorUnitario:50, descricao:'' }] }, 201)).body;
    process.env.NODE_ENV='test'; process.env.TEST_VENDA_FAIL_AFTER_CONSUMO='1';
    await agente.post(`/api/vendas/${vendaFalha.id}/concluir`).set('x-csrf-token', token).send({}).expect(500);
    delete process.env.TEST_VENDA_FAIL_AFTER_CONSUMO;
    const rollback = await banco.query(`SELECT (SELECT status FROM ordens_servico WHERE empresa_id=$1 AND id=$2) situacao,(SELECT situacao FROM reservas_estoque WHERE empresa_id=$1 AND ordem_id=$2) reserva,(SELECT count(*)::int FROM movimentacoes_estoque WHERE empresa_id=$1 AND ordem_id=$2) movimentos`, [conta.empresaId, vendaFalha.id]);
    assert.deepEqual(rollback.rows[0], { situacao:'NOVO', reserva:'RESERVADA', movimentos:0 });
    await agente.post(`/api/vendas/${vendaFalha.id}/concluir`).set('x-csrf-token', token).send({}).expect(200);

    const ordemServico = (await post(agente, '/api/ordens', token, { clienteId:cliente.id, descricao:'Serviço preservado', valorServico:100, itens:[], dataAgendada:null }, 201)).body;
    assert.ok(ordemServico.id); assert.equal((await banco.query('SELECT tipo_atendimento FROM ordens_servico WHERE empresa_id=$1 AND id=$2', [conta.empresaId, ordemServico.id])).rows[0].tipo_atendimento, 'SERVICO');
    const vendaAbertaV10 = (await post(agente, '/api/vendas', token, { clienteId:cliente.id, descricao:'Venda aberta para restauracao v10', itens:[{ tipo:'PECA', produtoId:pecaVenda.id, quantidade:1, valorUnitario:70, descricao:'Peca reservada v10' }] }, 201)).body;
    const arquivoV10 = (await agente.get('/api/backup').expect(200)).body;
    assert.equal(arquivoV10.versao, 10);
    assert.equal(arquivoV10.dados.ordens.find((ordem) => ordem.id === venda.id).tipoAtendimento, 'VENDA');
    assert.equal(arquivoV10.dados.itensVenda.filter((item) => item.vendaId === venda.id).length, 2);
    assert.equal(arquivoV10.dados.preparacoesUnidadeEquipamento.length, 1);
    assert.equal(arquivoV10.dados.unidadesEquipamento.find((unidade) => unidade.id === unidades[0].id).situacao, 'VENDIDA');
    const origemAntes = await banco.query("SELECT count(*)::int movimentos,(SELECT count(*)::int FROM recebimentos WHERE empresa_id=$1) recebimentos FROM movimentacoes_estoque WHERE empresa_id=$1", [conta.empresaId]);
    await post(alheio, '/api/estoque/ativar-controle', tokenAlheio, {}, 200);
    const previaV10 = (await post(alheio, '/api/importacoes/preview', tokenAlheio, { backup:arquivoV10 }, 201)).body;
    assert.equal(previaV10.resumo.itensVenda, arquivoV10.dados.itensVenda.length); assert.equal(previaV10.resumo.preparacoesUnidadeEquipamento, 1);
    await post(alheio, '/api/importacoes/confirmar', tokenAlheio, { previewId:previaV10.previewId, empresaDestinoId:outra.empresaId, confirmarDestino:true }, 201);
    const restauradasV10 = await banco.query("SELECT (SELECT count(*)::int FROM itens_venda WHERE empresa_id=$1) itens_venda,(SELECT count(*)::int FROM preparacoes_unidade_equipamento WHERE empresa_id=$1) preparacoes,(SELECT count(*)::int FROM recebimentos WHERE empresa_id=$1) recebimentos,(SELECT situacao FROM unidades_equipamento WHERE empresa_id=$1 AND identificacao_interna=(SELECT identificacao_interna FROM unidades_equipamento WHERE empresa_id=$2 AND id=$3)) unidade_vendida,(SELECT count(*)::int FROM reservas_estoque r JOIN ordens_servico o ON o.empresa_id=r.empresa_id AND o.id=r.ordem_id WHERE r.empresa_id=$1 AND o.descricao='Venda aberta para restauracao v10' AND r.situacao='RESERVADA') reserva_aberta", [outra.empresaId, conta.empresaId, unidades[0].id]);
    assert.deepEqual(restauradasV10.rows[0], { itens_venda:6, preparacoes:1, recebimentos:1, unidade_vendida:'VENDIDA', reserva_aberta:1 });
    const saldosRestaurados = await banco.query("SELECT p.nome,coalesce(sum(m.quantidade),0)::text fisico,coalesce((SELECT sum(r.quantidade) FROM reservas_estoque r WHERE r.empresa_id=p.empresa_id AND r.produto_id=p.id AND r.situacao='RESERVADA'),0)::text reservado,(coalesce(sum(m.quantidade),0)-coalesce((SELECT sum(r.quantidade) FROM reservas_estoque r WHERE r.empresa_id=p.empresa_id AND r.produto_id=p.id AND r.situacao='RESERVADA'),0))::text disponivel FROM pecas p LEFT JOIN movimentacoes_estoque m ON m.empresa_id=p.empresa_id AND m.produto_id=p.id WHERE p.empresa_id=$1 AND p.nome IN ($2,$3) GROUP BY p.empresa_id,p.id,p.nome ORDER BY p.nome", [outra.empresaId, pecaPreparacao.nome, pecaVenda.nome]);
    assert.deepEqual(saldosRestaurados.rows, [{ nome:pecaPreparacao.nome, fisico:'2.000', reservado:'0', disponivel:'2.000' }, { nome:pecaVenda.nome, fisico:'2.000', reservado:'1.000', disponivel:'1.000' }].sort((a,b)=>a.nome.localeCompare(b.nome)));
    const vendaConcluidaDestino = (await banco.query("SELECT id FROM ordens_servico WHERE empresa_id=$1 AND descricao='Venda mista'", [outra.empresaId])).rows[0];
    const detalhesVendaRestaurada = (await alheio.get(`/api/vendas/${vendaConcluidaDestino.id}`).expect(200)).body;
    assert.deepEqual({ situacao:detalhesVendaRestaurada.situacao, total:detalhesVendaRestaurada.total, recebido:detalhesVendaRestaurada.recebido, saldoPendente:detalhesVendaRestaurada.saldoPendente, margemBruta:detalhesVendaRestaurada.margemBruta }, { situacao:'CONCLUIDA', total:500, recebido:200, saldoPendente:300, margemBruta:180 });
    const vendaAbertaDestino = (await banco.query("SELECT id FROM ordens_servico WHERE empresa_id=$1 AND descricao='Venda aberta para restauracao v10'", [outra.empresaId])).rows[0];
    const movimentosAntesConclusao = (await banco.query("SELECT count(*)::int total FROM movimentacoes_estoque WHERE empresa_id=$1 AND tipo='CONSUMO_OS'", [outra.empresaId])).rows[0].total;
    await alheio.post(`/api/vendas/${vendaAbertaDestino.id}/concluir`).set('x-csrf-token', tokenAlheio).send({}).expect(200);
    const movimentosDepoisConclusao = (await banco.query("SELECT count(*)::int total FROM movimentacoes_estoque WHERE empresa_id=$1 AND tipo='CONSUMO_OS'", [outra.empresaId])).rows[0].total;
    assert.equal(movimentosDepoisConclusao, movimentosAntesConclusao + 1);
    assert.deepEqual((await banco.query("SELECT count(*)::int movimentos,(SELECT count(*)::int FROM recebimentos WHERE empresa_id=$1) recebimentos FROM movimentacoes_estoque WHERE empresa_id=$1", [conta.empresaId])).rows[0], origemAntes.rows[0]);
    const previaReimportacao = (await post(alheio, '/api/importacoes/preview', tokenAlheio, { backup:arquivoV10 }, 201)).body;
    const reimportacao = await post(alheio, '/api/importacoes/confirmar', tokenAlheio, { previewId:previaReimportacao.previewId, empresaDestinoId:outra.empresaId, confirmarDestino:true }, 200);
    assert.equal(reimportacao.body.jaImportado, true);
    assert.equal((await banco.query('SELECT count(*)::int total FROM itens_venda WHERE empresa_id=$1', [outra.empresaId])).rows[0].total, 6);
    const rollbackDestino = await criarEmpresaUsuario(banco, { prefixo:'vendas-v10-rollback' }); const agenteRollback=request.agent(app); const tokenRollback=await login(agenteRollback, rollbackDestino.email);
    await post(agenteRollback, '/api/estoque/ativar-controle', tokenRollback, {}, 200);
    const previaRollback = (await post(agenteRollback, '/api/importacoes/preview', tokenRollback, { backup:arquivoV10 }, 201)).body;
    process.env.TEST_IMPORT_FAIL_AFTER_ESTOQUE='1';
    await agenteRollback.post('/api/importacoes/confirmar').set('x-csrf-token', tokenRollback).send({ previewId:previaRollback.previewId, empresaDestinoId:rollbackDestino.empresaId, confirmarDestino:true }).expect(500);
    delete process.env.TEST_IMPORT_FAIL_AFTER_ESTOQUE;
    const rollbackV10 = await banco.query("SELECT (SELECT count(*)::int FROM itens_venda WHERE empresa_id=$1) itens_venda,(SELECT count(*)::int FROM preparacoes_unidade_equipamento WHERE empresa_id=$1) preparacoes,(SELECT count(*)::int FROM mapeamentos_importacao WHERE empresa_id=$1) mapeamentos,(SELECT count(*)::int FROM importacoes WHERE empresa_id=$1) importacoes,(SELECT consumido_em IS NULL FROM previews_importacao WHERE empresa_id=$1 AND id=$2) previa_livre", [rollbackDestino.empresaId, previaRollback.previewId]);
    assert.deepEqual(rollbackV10.rows[0], { itens_venda:0, preparacoes:0, mapeamentos:0, importacoes:0, previa_livre:true });
  } finally { delete process.env.TEST_VENDA_FAIL_AFTER_CONSUMO; if (ambienteAnterior === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV=ambienteAnterior; await banco.end(); }
});
