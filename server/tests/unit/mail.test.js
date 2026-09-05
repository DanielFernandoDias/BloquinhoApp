import test from 'node:test';
import assert from 'node:assert/strict';
import { carregarConfig } from '../../config.js';
import { criarServicoEmail } from '../../services/mail.js';

const base = {
  NODE_ENV: 'production', DATABASE_URL: 'postgres://app@db.example.test/app', DATABASE_SSL: 'true', APP_ORIGIN: 'https://app.example.test',
  SMTP_FROM: 'Bloquinho <no-reply@example.test>', SESSION_SECRET: 's'.repeat(64), TOKEN_PEPPER: 'p'.repeat(32), MFA_ENCRYPTION_KEY: 'm'.repeat(32),
};

test('Resend usa HTTPS no backend, idempotência e não expõe a chave', async () => {
  let chamada;
  const config = carregarConfig({ ...base, EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 'resend-secret-synthetic' });
  const email = criarServicoEmail(config, { fetchImpl: async (...args) => { chamada = args; return new Response('{}', { status: 200 }); } });
  await email.enviar({ para: 'qa@example.test', assunto: 'Convite', texto: 'texto sintético', idempotencia: 'convite-sintetico-1' });
  assert.equal(chamada[0], 'https://api.resend.com/emails');
  assert.equal(chamada[1].method, 'POST');
  assert.equal(chamada[1].headers.Authorization, 'Bearer resend-secret-synthetic');
  assert.equal(chamada[1].headers['Idempotency-Key'], 'convite-sintetico-1');
  assert.equal(JSON.stringify(chamada[1].body).includes('resend-secret-synthetic'), false);
});

test('Resend sem chave impede produção e erro HTTP não vira sucesso', async () => {
  assert.throws(() => carregarConfig({ ...base, EMAIL_PROVIDER: 'resend' }), /RESEND_API_KEY/);
  const config = carregarConfig({ ...base, EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 'synthetic' });
  const email = criarServicoEmail(config, { fetchImpl: async () => new Response('{}', { status: 503 }) });
  await assert.rejects(email.enviar({ para: 'qa@example.test', assunto: 'Falha', texto: 'sintético' }), /e-mail/);
});

test('repetição conserva a mesma chave e falha de rede não confirma envio', async () => {
  const config = carregarConfig({ ...base, EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 'synthetic' });
  const chamadas = [];
  const email = criarServicoEmail(config, { fetchImpl: async (...args) => {
    chamadas.push(args);
    return new Response('{}', { status: 200 });
  } });
  const mensagem = { para: 'qa@example.test', assunto: 'Convite', texto: 'sintético', idempotencia: 'convite:hash-interno' };
  await email.enviar(mensagem);
  await email.enviar(mensagem);
  assert.equal(chamadas.length, 2);
  assert.equal(chamadas[0][1].headers['Idempotency-Key'], chamadas[1][1].headers['Idempotency-Key']);
  assert.match(chamadas[0][1].headers['Idempotency-Key'], /^convite:[a-z0-9-]+$/);
  assert.doesNotMatch(chamadas[0][1].headers['Idempotency-Key'], /@|token|senha|secret/i);

  const instavel = criarServicoEmail(config, { fetchImpl: async () => { throw new TypeError('network'); } });
  await assert.rejects(instavel.enviar(mensagem), /enviar/);
});

test('modo local só captura em ambiente não hospedado', async () => {
  const config = carregarConfig({ ...base, NODE_ENV: 'development', EMAIL_PROVIDER: 'local' });
  const email = criarServicoEmail(config);
  await email.enviar({ para: 'qa@example.test', assunto: 'Local', texto: 'sintético' });
  await assert.rejects(criarServicoEmail({ ...config, ambiente: 'production', email: { provider: 'local' } }).enviar({ para: 'x', assunto: 'x', texto: 'x' }), /configurado/);
});
