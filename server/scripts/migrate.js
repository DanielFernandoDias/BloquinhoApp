import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { runner } from 'node-pg-migrate';
import { carregarConfig } from '../config.js';

const config = carregarConfig();
const comando = process.argv[2] || 'up';
const diretorio = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

if (comando === 'status') {
  const cliente = new pg.Client({ connectionString: config.migrationsDatabaseUrl, ssl: config.databaseSsl });
  await cliente.connect();
  try {
    const existe = await cliente.query("SELECT to_regclass('public.pgmigrations') AS tabela");
    const aplicadas = existe.rows[0].tabela
      ? await cliente.query('SELECT name, run_on FROM pgmigrations ORDER BY id')
      : { rows: [] };
    if (aplicadas.rows.length === 0) console.log('Nenhuma migration aplicada.');
    for (const item of aplicadas.rows) console.log(`${item.name} - ${item.run_on.toISOString()}`);
  } finally {
    await cliente.end();
  }
} else {
  if (comando !== 'up') throw new Error('Este script aceita somente "up" ou "status". Reversões exigem procedimento manual revisado.');
  const aplicadas = await runner({
    databaseUrl: { connectionString: config.migrationsDatabaseUrl, ssl: config.databaseSsl },
    dir: diretorio,
    direction: 'up',
    migrationsTable: 'pgmigrations',
    checkOrder: true,
    singleTransaction: true,
  });
  console.log(aplicadas.length ? `${aplicadas.length} migration(s) aplicada(s).` : 'Banco já estava atualizado.');
}
