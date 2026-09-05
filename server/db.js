import pg from 'pg';

const { Pool, types } = pg;
types.setTypeParser(20, (valor) => valor);
types.setTypeParser(1700, (valor) => valor);

export function criarPool(config) {
  const pool = new Pool({
    connectionString: config.databaseUrl,
    ssl: config.databaseSsl,
    max: config.ambiente === 'test' ? 5 : 15,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: `bloquinho-${config.ambiente}`,
  });
  pool.on('error', (erro) => console.error('Falha inesperada no pool PostgreSQL:', erro.message));
  return pool;
}

export async function emTransacao(pool, trabalho, { isolamento = 'READ COMMITTED' } = {}) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    await cliente.query(`SET TRANSACTION ISOLATION LEVEL ${isolamento}`);
    const resultado = await trabalho(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (erro) {
    await cliente.query('ROLLBACK');
    throw erro;
  } finally {
    cliente.release();
  }
}

export async function verificarConexao(pool) {
  const { rows } = await pool.query('SELECT current_database() AS banco, current_user AS usuario, version() AS versao');
  return rows[0];
}
