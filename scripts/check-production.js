import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import pg from 'pg';
import request from 'supertest';
import { carregarConfig } from '../server/config.js';
import { criarAplicacao } from '../server/app.js';
import { validarBancoTeste } from '../server/testing-database.js';

validarBancoTeste(process.env);
const config = carregarConfig({
  ...process.env, NODE_ENV: 'production', DATABASE_URL: process.env.TEST_DATABASE_URL,
  APP_ORIGIN: 'https://app.example.test', SMTP_HOST: 'smtp.example.test', DATABASE_SSL: 'true', TRUST_PROXY: '127.0.0.1,::1',
});
const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
try {
  const app = criarAplicacao({ config, pool });
  for (const rota of ['/', '/login', '/app']) {
    const resposta = await request(app).get(rota).expect(200).expect('Content-Type', /text\/html/);
    assert.match(resposta.text, /<div id="root">/);
  }
  await request(app).get('/api/ready').expect(200, { status: 'pronto' });
  await request(app).get('/api/clientes').expect(401).expect('Content-Type', /application\/json/);
  const sw = await fs.readFile('dist/sw.js', 'utf8');
  assert.match(sw, /NetworkOnly/);
  const arquivos = await fs.readdir('dist/assets');
  const frontend = (await Promise.all(arquivos.filter(nome => nome.endsWith('.js')).map(nome => fs.readFile(`dist/assets/${nome}`, 'utf8')))).join('\n');
  assert.equal(/RESEND_API_KEY|DATABASE_URL|SESSION_SECRET|TOKEN_PEPPER|MFA_ENCRYPTION_KEY/.test(frontend), false);
  console.log('Produção: SPA e API na mesma origem; prontidão PostgreSQL e service worker verificados.');
} finally {
  await pool.end();
}
