export const shorthands = undefined;

export async function up(pgm) {
  pgm.sql(`
    ALTER TABLE devolucoes_estoque ADD COLUMN chave_idempotencia text;
    ALTER TABLE devolucoes_estoque ADD CONSTRAINT devolucoes_estoque_chave_unica UNIQUE (empresa_id, chave_idempotencia);
  `);
}

export async function down(pgm) {
  pgm.sql(`
    ALTER TABLE devolucoes_estoque DROP CONSTRAINT IF EXISTS devolucoes_estoque_chave_unica;
    ALTER TABLE devolucoes_estoque DROP COLUMN IF EXISTS chave_idempotencia;
  `);
}
