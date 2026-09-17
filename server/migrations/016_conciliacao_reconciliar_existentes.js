export const shorthands = undefined;

export async function up(pgm) {
  pgm.sql(`
    ALTER TABLE conciliacoes_financeiras
      DROP CONSTRAINT IF EXISTS conciliacoes_financeiras_empresa_id_transacao_bancaria_id_key,
      DROP CONSTRAINT IF EXISTS conciliacoes_financeiras_empresa_id_tipo_lancamento_lancame_key;
    CREATE UNIQUE INDEX IF NOT EXISTS conciliacoes_financeiras_transacao_ativa_unica
      ON conciliacoes_financeiras(empresa_id, transacao_bancaria_id)
      WHERE desfeito_em IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS conciliacoes_financeiras_lancamento_ativo_unico
      ON conciliacoes_financeiras(empresa_id, tipo_lancamento, lancamento_id)
      WHERE desfeito_em IS NULL;
  `);
}

export async function down() {}
