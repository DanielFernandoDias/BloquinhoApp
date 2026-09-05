import pg from 'pg';

const { Pool, types } = pg;
types.setTypeParser(20, (valor) => valor);
types.setTypeParser(1700, (valor) => valor);

export function criarPool(config) {
  const pool = new Pool(opcoesPool(config));
  pool.on('error', () => console.error('Falha inesperada no pool PostgreSQL.'));
  return pool;
}

export function opcoesPool(config) {
  return {
    connectionString: config.databaseUrl,
    ssl: config.databaseSsl,
    max: config.databasePoolMax || 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: `bloquinho-${config.ambiente}`,
  };
}

export async function emTransacao(pool, trabalho, { isolamento = 'READ COMMITTED', repeticoes = 0 } = {}) {
  for (let tentativa = 0; ; tentativa += 1) {
    const cliente = await pool.connect();
    try {
      await cliente.query('BEGIN');
      await cliente.query(`SET TRANSACTION ISOLATION LEVEL ${isolamento}`);
      const resultado = await trabalho(cliente);
      await cliente.query('COMMIT');
      return resultado;
    } catch (erro) {
      await cliente.query('ROLLBACK');
      // Somente callbacks sem efeitos externos podem optar por repetição.
      if (tentativa < repeticoes && ['40001', '40P01'].includes(erro.code)) continue;
      throw erro;
    } finally {
      cliente.release();
    }
  }
}

export async function verificarConexao(pool) {
  const { rows } = await pool.query('SELECT current_database() AS banco, current_user AS usuario, version() AS versao');
  return rows[0];
}
