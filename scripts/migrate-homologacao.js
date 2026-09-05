import process from 'node:process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runner } from 'node-pg-migrate';

const alvo = process.env.MIGRATION_TARGET;
const urlTexto = process.env.MIGRATIONS_DATABASE_URL;
const papel = process.env.MIGRATIONS_DATABASE_APP_ROLE;
if (alvo !== 'render-homologacao' || process.env.CONFIRM_MIGRATIONS !== 'yes') {
  throw new Error('Defina MIGRATION_TARGET=render-homologacao e CONFIRM_MIGRATIONS=yes para executar migrations.');
}
if (!urlTexto || !papel) throw new Error('MIGRATIONS_DATABASE_URL e MIGRATIONS_DATABASE_APP_ROLE são obrigatórios.');
const url = new URL(urlTexto);
const banco = decodeURIComponent(url.pathname.slice(1));
if (!url.hostname || ['localhost', '127.0.0.1', '::1'].includes(url.hostname) || /(?:dev|test|local)/i.test(banco)) {
  throw new Error('Destino local/desenvolvimento/teste recusado; informe explicitamente o banco de homologação.');
}
if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(papel)) throw new Error('Papel de migration inválido.');
process.env.NODE_ENV = 'production';
process.env.DATABASE_APP_ROLE = papel;
const diretorio = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'server', 'migrations');
const ssl = process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true, ...(process.env.DATABASE_CA_CERT ? { ca: process.env.DATABASE_CA_CERT } : {}) } : false;
if (process.env.NODE_ENV === 'production' && !ssl) throw new Error('Migrations de homologação exigem DATABASE_SSL=true.');
const aplicadas = await runner({ databaseUrl: { connectionString: urlTexto, ssl }, dir: diretorio, direction: 'up', migrationsTable: 'pgmigrations', checkOrder: true, singleTransaction: true });
console.log(JSON.stringify({ alvo, host: url.hostname, porta: url.port || '5432', banco, aplicadas: aplicadas.length }, null, 2));
