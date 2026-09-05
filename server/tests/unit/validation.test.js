import test from 'node:test';
import assert from 'node:assert/strict';
import { emTransacao } from '../../db.js';
import { validarSenha } from '../../security/passwords.js';
import { tratarErro } from '../../errors.js';
import { validarBancoTeste } from '../../testing-database.js';

test('integração recusa variáveis ausentes, banco de desenvolvimento e migrations divergentes', () => {
  const env = { DATABASE_URL: 'postgres://dev@localhost/bloquinho_dev', TEST_DATABASE_URL: 'postgres://tester@localhost/bloquinho_test', TEST_MIGRATIONS_DATABASE_URL: 'postgres://owner@localhost/bloquinho_test', TEST_DATABASE_APP_ROLE: 'tester' };
  assert.doesNotThrow(() => validarBancoTeste(env));
  assert.throws(() => validarBancoTeste({}));
  assert.throws(() => validarBancoTeste({ ...env, DATABASE_URL: env.TEST_DATABASE_URL }));
  assert.throws(() => validarBancoTeste({ ...env, TEST_MIGRATIONS_DATABASE_URL: env.DATABASE_URL }));
  assert.throws(() => validarBancoTeste({ ...env, TEST_DATABASE_APP_ROLE: 'outro' }));
});

test('transação repete conflitos de serialização com rollback e limite', async () => {
  let chamadas = 0;
  let liberacoes = 0;
  const comandos = [];
  const pool = { connect: async () => ({ query: async sql => comandos.push(sql), release: () => liberacoes++ }) };
  const resultado = await emTransacao(pool, async () => {
    if (++chamadas === 1) throw Object.assign(new Error('conflito'), { code: '40001' });
    return 42;
  }, { isolamento: 'SERIALIZABLE', repeticoes: 2 });
  assert.equal(resultado, 42);
  assert.equal(liberacoes, 2);
  assert.equal(comandos.filter(c => c === 'ROLLBACK').length, 1);
  chamadas = 0;
  await assert.rejects(emTransacao(pool, async () => {
    chamadas++;
    throw Object.assign(new Error('conflito'), { code: '40001' });
  }, { repeticoes: 2 }));
  assert.equal(chamadas, 3);
  chamadas = 0;
  await assert.rejects(emTransacao(pool, async () => {
    chamadas++;
    throw Object.assign(new Error('validação'), { code: '23514' });
  }, { repeticoes: 2 }));
  assert.equal(chamadas, 1);
});

test('senha exige 15 caracteres e preserva limite superior', () => {
  assert.throws(() => validarSenha('x'.repeat(14)));
  assert.equal(validarSenha('x'.repeat(15)).length, 15);
  assert.throws(() => validarSenha('x'.repeat(257)));
});

test('erro interno não expõe conteúdo sensível no log nem na resposta', t => {
  const logs = [];
  t.mock.method(console, 'error', (...args) => logs.push(args.join(' ')));
  let resposta;
  const res = { status() { return this; }, json(body) { resposta = body; } };
  tratarErro(new Error('SEGREDO_SINTETICO_NAO_REGISTRAR'), {}, res, () => {});
  assert.equal(JSON.stringify({ logs, resposta }).includes('SEGREDO_SINTETICO_NAO_REGISTRAR'), false);
});
