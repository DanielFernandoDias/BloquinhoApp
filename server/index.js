import process from 'node:process';
import { criarAplicacao } from './app.js';
import { carregarConfig } from './config.js';
import { criarPool, verificarConexao } from './db.js';

const major = Number(process.versions.node.split('.')[0]);
if (major < 24) throw new Error(`Node.js 24 LTS ou superior é obrigatório. Versão atual: ${process.versions.node}.`);

const config = carregarConfig();
const pool = criarPool(config);
await verificarConexao(pool);
const app = criarAplicacao({ config, pool });
const servidor = app.listen(config.porta, '127.0.0.1', () => console.log(`Bloquinho API disponível na porta ${config.porta}.`));

async function encerrar(sinal) {
  console.log(`Encerrando a API (${sinal}).`);
  servidor.close(async () => {
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => encerrar('SIGINT'));
process.on('SIGTERM', () => encerrar('SIGTERM'));
