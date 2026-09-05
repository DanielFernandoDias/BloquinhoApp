import test from 'node:test';
import assert from 'node:assert/strict';
import { bootstrapAdmin } from '../../scripts/bootstrap-admin.js';

function fakePool() {
  const state = { usuario: null, tokens: 0, auditorias: [] };
  return { state, async connect() { return {
    async query(sql, params = []) {
      if (sql.startsWith('BEGIN') || sql.startsWith('SET TRANSACTION') || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
      if (sql.startsWith('SELECT id, situacao')) return { rows: state.usuario ? [state.usuario] : [] };
      if (sql.startsWith('INSERT INTO usuarios')) { state.usuario = { id: 'admin-sintetico', situacao: 'PENDENTE', administrador_sistema: true }; return { rows: [state.usuario] }; }
      if (sql.startsWith('INSERT INTO tokens_autenticacao')) { state.tokens += 1; return { rows: [] }; }
      if (sql.startsWith('UPDATE tokens_autenticacao')) return { rows: [] };
      if (sql.includes('INSERT INTO auditoria')) { state.auditorias.push(params[1]); return { rows: [] }; }
      return { rows: [] };
    }, release() {},
  }; } };
}

const config = { origem: 'https://app.example.test', tokenPepper: 'p'.repeat(64) };

test('bootstrap envia ativação, falha sem perder recuperabilidade e reenvia pendente', async () => {
  const pool = fakePool();
  const chamadas = [];
  const email = { enviar: async (mensagem) => { chamadas.push(mensagem); if (chamadas.length === 1) throw new TypeError('network'); } };
  await assert.rejects(bootstrapAdmin({ config, pool, email, nome: 'Admin sintético', emailNormalizado: 'admin@example.test' }));
  assert.equal(pool.state.usuario.situacao, 'PENDENTE');
  assert.match(chamadas[0].idempotencia, /^admin-ativacao:[a-f0-9]+$/);
  assert.doesNotMatch(chamadas[0].idempotencia, /@|token|senha|secret/i);
  await assert.rejects(bootstrapAdmin({ config, pool, email, nome: 'Admin sintético', emailNormalizado: 'admin@example.test' }), /--reenviar/);
  const resultado = await bootstrapAdmin({ config, pool, email, nome: 'Admin sintético', emailNormalizado: 'admin@example.test', reenviar: true });
  assert.equal(resultado.reenvio, true);
  assert.equal(pool.state.tokens, 2);
  assert.equal(chamadas.length, 2);
  assert.notEqual(chamadas[0].idempotencia, chamadas[1].idempotencia);
  assert.deepEqual(pool.state.auditorias, ['ADMIN_INICIAL_CRIADO', 'ADMIN_ATIVACAO_REENVIADA']);
  assert.match(chamadas[1].texto, /token=/);
  assert.doesNotMatch(JSON.stringify(pool.state.auditorias), /token=|admin-sintetico|@example/);
});
