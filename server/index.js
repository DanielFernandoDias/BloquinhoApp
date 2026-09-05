import process from 'node:process';
import { criarAplicacao } from './app.js';
import { carregarConfig } from './config.js';
import { criarPool, verificarConexao } from './db.js';
import { configurarEncerramento } from './lifecycle.js';

const major = Number(process.versions.node.split('.')[0]);
if (major < 24) throw new Error(`Node.js 24 LTS ou superior é obrigatório. Versão atual: ${process.versions.node}.`);

const config = carregarConfig();
const pool = criarPool(config);
try {
  await verificarConexao(pool);
} catch {
  await pool.end();
  console.error('PostgreSQL indisponível na inicialização.');
  process.exit(1);
}
const app = criarAplicacao({ config, pool });
const servidor = app.listen(config.porta, config.host, () => console.log(`Bloquinho API disponível na porta ${config.porta}.`));
configurarEncerramento({ servidor, pool, app });
servidor.on('error', async () => {
  console.error('Não foi possível iniciar o listener HTTP.');
  await pool.end();
  process.exitCode = 1;
});
