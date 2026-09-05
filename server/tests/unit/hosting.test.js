import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import request from 'supertest';
import express from 'express';
import { carregarConfig } from '../../config.js';
import { criarAplicacao } from '../../app.js';
import { configurarEncerramento } from '../../lifecycle.js';
import { opcoesPool } from '../../db.js';

const ambiente = {
  NODE_ENV: 'development', DATABASE_URL: 'postgres://synthetic@localhost/example',
  SESSION_SECRET: 's'.repeat(64), TOKEN_PEPPER: 'p'.repeat(32), MFA_ENCRYPTION_KEY: 'm'.repeat(32),
};

test('PORT tem prioridade e ambiente hospedado escuta em todas as interfaces', () => {
  assert.equal(carregarConfig(ambiente).host, '127.0.0.1');
  assert.equal(carregarConfig({ ...ambiente, API_PORT: '3100' }).porta, 3100);
  const hospedado = carregarConfig({ ...ambiente, PORT: '8080', API_PORT: '3100' });
  assert.equal(hospedado.porta, 8080);
  assert.equal(hospedado.host, '0.0.0.0');
  assert.equal(carregarConfig({ ...ambiente, NODE_ENV: 'production', SMTP_HOST: 'smtp.example.test', DATABASE_SSL: 'true', APP_ORIGIN: 'https://app.example.test' }).host, '0.0.0.0');
  assert.throws(() => carregarConfig({ ...ambiente, PORT: '0' }));
});

test('proxy exige IP/CIDR explícito e produção exige origem HTTPS', () => {
  for (const TRUST_PROXY of ['true', '*', '1', '2', '0.0.0.0/0', '::/0', 'exemplo.test']) {
    assert.throws(() => carregarConfig({ ...ambiente, TRUST_PROXY }));
  }
  assert.equal(carregarConfig(ambiente).trustProxy, false);
  assert.deepEqual(carregarConfig({ ...ambiente, TRUST_PROXY: '127.0.0.1,::1/128' }).trustProxy, ['127.0.0.1', '::1/128']);
  assert.throws(() => carregarConfig({ ...ambiente, TRUST_PROXY: 'render-single-proxy' }));
  assert.equal(carregarConfig({ ...ambiente, NODE_ENV: 'production', SMTP_HOST: 'smtp.example.test', DATABASE_SSL: 'true', APP_ORIGIN: 'https://app.example.test', TRUST_PROXY: 'render-single-proxy' }).trustProxy, 1);
  assert.throws(() => carregarConfig({ ...ambiente, NODE_ENV: 'production', SMTP_HOST: 'smtp.example.test' }));
});

test('proxy Render de um salto controla Secure, protocolo e IP efetivo', async () => {
  const baseProducao = { ...ambiente, NODE_ENV: 'production', SMTP_HOST: 'smtp.example.test', DATABASE_SSL: 'true', APP_ORIGIN: 'https://app.example.test', TRUST_PROXY: 'render-single-proxy' };
  const pool = { query: async () => ({ rows: [] }) };
  const confiavel = criarAplicacao({ config: carregarConfig(baseProducao), pool });
  const segura = await request(confiavel).get('/api/auth/csrf').set('X-Forwarded-Proto', 'https').expect(200);
  assert.match(segura.headers['set-cookie'].join(';'), /Secure/);
  const ipApp = express(); ipApp.set('trust proxy', 1); ipApp.get('/', (req, res) => res.json({ ip: req.ip, seguro: req.secure }));
  const ip = await request(ipApp).get('/').set('X-Forwarded-For', 'cliente-forjado, cliente-real').expect(200);
  assert.equal(ip.body.ip, 'cliente-real');
  const http = await request(ipApp).get('/').set('X-Forwarded-Proto', 'http').expect(200);
  assert.equal(http.body.seguro, false);

  const naoConfiavel = criarAplicacao({ config: carregarConfig({ ...baseProducao, TRUST_PROXY: '192.0.2.10' }), pool });
  const forjada = await request(naoConfiavel).get('/api/auth/csrf').set('X-Forwarded-Proto', 'https').expect(200);
  assert.equal(forjada.headers['set-cookie'], undefined);
});

test('SSL do PostgreSQL valida certificado e pool é pequeno/configurável', async () => {
  const config = carregarConfig({ ...ambiente, DATABASE_SSL: 'true', DATABASE_CA_CERT: 'CA-SINTETICA', DATABASE_POOL_MAX: '5' });
  assert.deepEqual(config.databaseSsl, { rejectUnauthorized: true, ca: 'CA-SINTETICA' });
  const options = opcoesPool(config);
  assert.equal(options.max, 5);
  assert.equal(options.ssl.rejectUnauthorized, true);
  assert.equal(options.ssl.ca, 'CA-SINTETICA');
});

test('vida independe do banco; prontidão consulta banco e oculta erros', async () => {
  let consultas = 0, falhar = false;
  const pool = { query: async consulta => {
    consultas++;
    assert.equal(consulta.text, 'SELECT 1');
    if (falhar) throw new Error('credencial-sintetica-oculta');
    return { rows: [{ '?column?': 1 }] };
  } };
  const app = criarAplicacao({ config: carregarConfig(ambiente), pool });
  await request(app).get('/api/health').expect(200, { status: 'ok' });
  assert.equal(consultas, 0);
  const pronta = await request(app).get('/api/ready').expect(200, { status: 'pronto' });
  assert.match(pronta.headers['cache-control'], /no-store/);
  assert.equal(pronta.headers['set-cookie'], undefined);
  falhar = true;
  await request(app).get('/api/ready').expect(503, { status: 'indisponivel' });
  await request(app).get('/api/health').expect(200);
  app.locals.pronto = false;
  const antes = consultas;
  await request(app).get('/api/ready').expect(503);
  assert.equal(consultas, antes);
});

test('SIGTERM drena HTTP antes de fechar pool, sem fechamento duplicado', async () => {
  const ordem = [], processo = new EventEmitter();
  const app = { locals: { pronto: true } };
  let concluir;
  const servidor = { close: callback => { ordem.push('http'); concluir = callback; }, closeAllConnections() {} };
  const encerrar = configurarEncerramento({ servidor, pool: { end: async () => ordem.push('pool') }, app, processo });
  processo.emit('SIGTERM');
  processo.emit('SIGTERM');
  assert.equal(app.locals.pronto, false);
  assert.deepEqual(ordem, ['http']);
  concluir();
  await encerrar();
  assert.deepEqual(ordem, ['http', 'pool']);
  assert.equal(processo.exitCode, 0);
});
