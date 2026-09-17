import crypto from 'node:crypto';
import { parse as parseCsv } from 'csv-parse/sync';
import { emTransacao } from '../db.js';
import { conflito, naoEncontrado, validacao } from '../errors.js';
import { abrirSegredo, selarSegredo } from '../security/mfa.js';
import { paraCentavos } from '../domain/financeiro.js';

const API = 'https://api.mercadopago.com';
const hash = (v) => crypto.createHash('sha256').update(v).digest('hex');
const random = (n = 32) => crypto.randomBytes(n).toString('base64url');
const challenge = (v) => crypto.createHash('sha256').update(v).digest('base64url');
const configured = (config) => {
  if (!config.mercadoPago?.clientId || !config.mercadoPago?.clientSecret || !config.mercadoPago?.redirectUri) throw validacao('A integração Mercado Pago ainda não foi configurada pelo responsável técnico.');
};

async function requireAccount(pool, empresaId, contaId) {
  const r = await pool.query("SELECT id FROM contas_financeiras WHERE empresa_id=$1 AND id=$2 AND situacao='ATIVA' AND conciliacao_ativa=true", [empresaId, contaId]);
  if (!r.rowCount) throw validacao('Selecione uma conta financeira ativa com conciliação habilitada.');
}

export async function iniciarOAuth(pool, config, empresaId, usuarioId, contaFinanceiraId) {
  configured(config); await requireAccount(pool, empresaId, contaFinanceiraId);
  const state = random(), verifier = random(64);
  await pool.query("INSERT INTO mercado_pago_oauth_states(empresa_id,usuario_id,conta_financeira_id,state_hash,verifier_selado,expira_em) VALUES($1,$2,$3,$4,$5,now()+interval '10 minutes')", [empresaId, usuarioId, contaFinanceiraId, hash(state), await selarSegredo(verifier, config.mfaEncryptionKey)]);
  const url = new URL('https://auth.mercadopago.com/authorization');
  Object.entries({ response_type:'code', client_id:config.mercadoPago.clientId, redirect_uri:config.mercadoPago.redirectUri, state, code_challenge:challenge(verifier), code_challenge_method:'S256' }).forEach(([k,v]) => url.searchParams.set(k,v));
  return { url:url.toString() };
}

async function exchange(config, body, fetchImpl) {
  const r = await fetchImpl(`${API}/oauth/token`, { method:'POST', headers:{'content-type':'application/x-www-form-urlencoded'}, body:new URLSearchParams(body) });
  if (!r.ok) throw validacao('Não foi possível autorizar ou renovar a conexão Mercado Pago.');
  const token = await r.json();
  if (!token.access_token || !token.refresh_token) throw validacao('Resposta de autorização Mercado Pago incompleta.');
  return token;
}

export async function concluirOAuth(pool, config, { state, code, fetchImpl = fetch }) {
  configured(config);
  return emTransacao(pool, async (c) => {
    const r = await c.query('SELECT * FROM mercado_pago_oauth_states WHERE state_hash=$1 AND usado_em IS NULL AND expira_em>now() FOR UPDATE', [hash(state)]);
    if (!r.rowCount) throw naoEncontrado('Autorização Mercado Pago expirada ou já utilizada.');
    const pending = r.rows[0], verifier = await abrirSegredo(pending.verifier_selado, config.mfaEncryptionKey);
    const token = await exchange(config, { grant_type:'authorization_code', client_id:config.mercadoPago.clientId, client_secret:config.mercadoPago.clientSecret, code, redirect_uri:config.mercadoPago.redirectUri, code_verifier:verifier }, fetchImpl);
    await c.query('UPDATE mercado_pago_oauth_states SET usado_em=now() WHERE id=$1', [pending.id]);
    await c.query(`INSERT INTO mercado_pago_conexoes(empresa_id,conta_financeira_id,access_token_selado,refresh_token_selado,expira_em,situacao) VALUES($1,$2,$3,$4,now()+($5::int * interval '1 second'),'CONECTADA') ON CONFLICT (empresa_id) DO UPDATE SET conta_financeira_id=EXCLUDED.conta_financeira_id,access_token_selado=EXCLUDED.access_token_selado,refresh_token_selado=EXCLUDED.refresh_token_selado,expira_em=EXCLUDED.expira_em,situacao='CONECTADA',ultimo_erro='',atualizado_em=now()`, [pending.empresa_id, pending.conta_financeira_id, await selarSegredo(token.access_token,config.mfaEncryptionKey), await selarSegredo(token.refresh_token,config.mfaEncryptionKey), Number(token.expires_in || 0)]);
    return pending.empresa_id;
  });
}

async function readToken(c, config, empresaId, fetchImpl) {
  const r = await c.query("SELECT * FROM mercado_pago_conexoes WHERE empresa_id=$1 AND situacao='CONECTADA' FOR UPDATE", [empresaId]);
  if (!r.rowCount) throw validacao('Conecte uma conta Mercado Pago antes de atualizar os relatórios.');
  const connection = r.rows[0];
  if (connection.expira_em && new Date(connection.expira_em).getTime() > Date.now() + 60_000) return { connection, token:await abrirSegredo(connection.access_token_selado,config.mfaEncryptionKey) };
  const refresh = await abrirSegredo(connection.refresh_token_selado, config.mfaEncryptionKey);
  const token = await exchange(config, { grant_type:'refresh_token', client_id:config.mercadoPago.clientId, client_secret:config.mercadoPago.clientSecret, refresh_token:refresh }, fetchImpl);
  await c.query("UPDATE mercado_pago_conexoes SET access_token_selado=$2,refresh_token_selado=$3,expira_em=now()+($4::int * interval '1 second'),atualizado_em=now() WHERE empresa_id=$1", [empresaId, await selarSegredo(token.access_token,config.mfaEncryptionKey), await selarSegredo(token.refresh_token,config.mfaEncryptionKey), Number(token.expires_in || 0)]);
  return { connection, token:token.access_token };
}

function parseCents(v, name) { const text=String(v ?? '').trim(); if (!text) return 0n; const negative=text.startsWith('-'); const positive=negative || text.startsWith('+') ? text.slice(1) : text; const cents=paraCentavos(positive, name); return negative ? -cents : cents; }
function parseDate(v) { const date=new Date(String(v || '')); if (Number.isNaN(date.getTime())) throw validacao('Relatório Mercado Pago contém data inválida.'); return date.toISOString(); }
function readReport(csv) {
  let rows; try { rows=parseCsv(csv,{columns:true,bom:true,skip_empty_lines:true,trim:true,delimiter:[';',',']}); } catch { throw validacao('O relatório Mercado Pago não está em CSV válido.'); }
  return rows.flatMap((raw) => {
    const sourceId=String(raw.SOURCE_ID ?? raw.source_id ?? '').trim();
    const reference=String(raw.EXTERNAL_REFERENCE ?? raw.external_reference ?? '').trim();
    const tipo=String(raw.TRANSACTION_TYPE ?? raw.transaction_type ?? '').trim();
    const moeda=String(raw.SETTLEMENT_CURRENCY ?? raw.settlement_currency ?? '').trim().toUpperCase();
    if (moeda && moeda !== 'BRL') throw validacao('O relatório Mercado Pago precisa estar em BRL para esta conta financeira.');
    const amount=parseCents(raw.SETTLEMENT_NET_AMOUNT ?? raw.settlement_net_amount,'valor líquido de liquidação');
    if (!amount) return [];
    const dataHora=parseDate(raw.SETTLEMENT_DATE ?? raw.settlement_date ?? raw.TRANSACTION_DATE ?? raw.transaction_date);
    // SOURCE_ID identifica a operação, não necessariamente cada evento dela. A chave
    // reúne também o evento econômico para não descartar reembolso/estorno legítimo.
    const evento = sourceId ? `MP:${hash(`${sourceId}|${tipo}|${dataHora}|${amount}|${reference}`)}` : null;
    return [{ dataHora, descricao:String(tipo || raw.PAYMENT_METHOD || raw.payment_method || 'Movimentação Mercado Pago').trim(), valorCentavos:amount, identificadorBanco:evento, referenciaExterna:reference, dadosOrigem:raw }];
  });
}

async function recordFailure(pool, empresaId) {
  await pool.query("INSERT INTO mercado_pago_sincronizacoes(empresa_id,situacao,detalhe) VALUES($1,'FALHA','Falha ao consultar relatórios Mercado Pago.')",[empresaId]);
  await pool.query("UPDATE mercado_pago_conexoes SET ultimo_erro='Falha ao consultar relatórios Mercado Pago.',atualizado_em=now() WHERE empresa_id=$1",[empresaId]);
}

// A referência só é considerada confiável quando o recebimento interno foi criado
// explicitamente com a chave "mercado-pago:<SOURCE_ID>". Data e valor nunca bastam.
async function conciliarReferenciaConfiavel(c, empresaId, usuarioId, transacaoId, referencia, valorCentavos) {
  const recebimento = await c.query("SELECT id FROM recebimentos WHERE empresa_id=$1 AND chave_idempotencia=$2 AND valor_centavos=$3 FOR UPDATE", [empresaId, `mercado-pago:${referencia}`, valorCentavos.toString()]);
  if (recebimento.rowCount !== 1) return false;
  const ja = await c.query("SELECT 1 FROM conciliacoes_financeiras WHERE empresa_id=$1 AND tipo_lancamento='RECEBIMENTO' AND lancamento_id=$2 AND desfeito_em IS NULL", [empresaId, recebimento.rows[0].id]);
  if (ja.rowCount) return false;
  await c.query("INSERT INTO conciliacoes_financeiras(empresa_id,transacao_bancaria_id,tipo_lancamento,lancamento_id,valor_centavos,confirmado_por,origem_confirmacao,motivo_confirmacao) VALUES($1,$2,'RECEBIMENTO',$3,$4,$5,'MERCADO_PAGO_AUTOMATICA',$6)", [empresaId, transacaoId, recebimento.rows[0].id, valorCentavos.toString(), usuarioId, 'Referência Mercado Pago única e valor/direção compatíveis.']);
  await c.query("UPDATE transacoes_bancarias SET situacao='CONCILIADA' WHERE empresa_id=$1 AND id=$2", [empresaId, transacaoId]);
  return true;
}

export async function sincronizar(pool, config, empresaId, usuarioId, { fetchImpl = fetch } = {}) {
  configured(config);
  try {
    const auth=await emTransacao(pool,(c)=>readToken(c,config,empresaId,fetchImpl));
    const listed=await fetchImpl(`${API}/v1/account/settlement_report/list`,{headers:{accept:'application/json',authorization:`Bearer ${auth.token}`}}); if(!listed.ok) throw validacao('Não foi possível consultar os relatórios Mercado Pago.');
    const reports=(await listed.json()); const ready=(Array.isArray(reports)?reports:[]).filter((r)=>typeof r.file_name === 'string' && /\.csv$/i.test(r.file_name));
    let imported=0;
    for (const report of ready) {
      const download=await fetchImpl(`${API}/v1/account/settlement_report/${encodeURIComponent(report.file_name)}`,{headers:{authorization:`Bearer ${auth.token}`}}); if(!download.ok) throw validacao('Não foi possível baixar um relatório Mercado Pago disponível.');
      const csv=await download.text(), transactions=readReport(csv), fileHash=hash(`MP:${report.file_name}:${csv}`);
      imported += await emTransacao(pool,async(c)=>{
        const duplicate=await c.query('SELECT id FROM importacoes_financeiras WHERE empresa_id=$1 AND conta_id=$2 AND hash_arquivo=$3 FOR UPDATE',[empresaId,auth.connection.conta_financeira_id,fileHash]); if(duplicate.rowCount) return 0;
        const imp=await c.query("INSERT INTO importacoes_financeiras(empresa_id,conta_id,origem,hash_arquivo,nome_arquivo,usuario_id) VALUES($1,$2,'MERCADO_PAGO',$3,$4,$5) RETURNING id",[empresaId,auth.connection.conta_financeira_id,fileHash,`Mercado Pago: ${report.file_name}`,usuarioId]); let count=0;
        for(const tx of transactions) { if(tx.identificadorBanco) { const old=await c.query('SELECT 1 FROM transacoes_bancarias WHERE empresa_id=$1 AND identificador_banco=$2',[empresaId,tx.identificadorBanco]); if(old.rowCount) continue; } const lineHash=hash(`${report.file_name}|${tx.identificadorBanco||''}|${tx.dataHora}|${tx.descricao}|${tx.valorCentavos}`); const inserted=await c.query('INSERT INTO transacoes_bancarias(empresa_id,importacao_id,identificador_banco,data_hora,descricao,valor_centavos,dados_origem,hash_linha) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8) RETURNING id',[empresaId,imp.rows[0].id,tx.identificadorBanco,tx.dataHora,tx.descricao,tx.valorCentavos.toString(),JSON.stringify({origem:'MERCADO_PAGO',referenciaRelatorio:report.file_name,referenciaExterna:tx.referenciaExterna||null,possivelSobreposicao:!tx.identificadorBanco,dados:tx.dadosOrigem}),lineHash]); if(auth.connection.conciliacao_automatica_ativa && tx.referenciaExterna && tx.valorCentavos>0n) await conciliarReferenciaConfiavel(c,empresaId,usuarioId,inserted.rows[0].id,tx.referenciaExterna,tx.valorCentavos); count++; } return count;
      });
    }
    await pool.query("INSERT INTO mercado_pago_sincronizacoes(empresa_id,situacao,detalhe) VALUES($1,'SUCESSO',$2)",[empresaId,`${ready.length} relatório(s) consultado(s)`]); await pool.query("UPDATE mercado_pago_conexoes SET ultima_sincronizacao_em=now(),ultimo_erro='',atualizado_em=now() WHERE empresa_id=$1",[empresaId]);
    return { relatorios:ready.length, transacoesImportadas:imported };
  } catch(error) { await recordFailure(pool,empresaId); throw error; }
}

export async function obterConexao(pool, empresaId) { const {rows}=await pool.query('SELECT situacao,conta_financeira_id AS "contaFinanceiraId",conciliacao_automatica_ativa AS "conciliacaoAutomaticaAtiva",ultima_sincronizacao_em AS "ultimaSincronizacaoEm",ultimo_erro AS "ultimoErro",saldo_historico_centavos AS "saldoHistoricoCentavos",saldo_referencia_em AS "saldoReferenciaEm",saldo_tipo AS "saldoTipo" FROM mercado_pago_conexoes WHERE empresa_id=$1',[empresaId]); return rows[0]||{situacao:'DESCONECTADA',contaFinanceiraId:null,conciliacaoAutomaticaAtiva:false,ultimaSincronizacaoEm:null,ultimoErro:'',saldoHistoricoCentavos:null,saldoReferenciaEm:null,saldoTipo:''}; }
export async function configurarConexao(pool, empresaId, dados) { const r=await pool.query("UPDATE mercado_pago_conexoes SET conciliacao_automatica_ativa=$2,atualizado_em=now() WHERE empresa_id=$1 AND situacao='CONECTADA' RETURNING conciliacao_automatica_ativa AS \"conciliacaoAutomaticaAtiva\"",[empresaId,dados.conciliacaoAutomaticaAtiva]); if(!r.rowCount) throw conflito('Conecte uma conta Mercado Pago antes de configurar a conciliação automática.'); return r.rows[0]; }
export async function desconectar(pool, empresaId) { await pool.query("UPDATE mercado_pago_conexoes SET situacao='DESCONECTADA',access_token_selado='',refresh_token_selado='',conciliacao_automatica_ativa=false,atualizado_em=now() WHERE empresa_id=$1",[empresaId]); return {ok:true}; }
