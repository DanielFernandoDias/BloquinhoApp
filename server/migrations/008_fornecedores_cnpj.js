export const shorthands = undefined;

export async function up(pgm) {
  pgm.sql(`
    ALTER TABLE fornecedores ADD COLUMN cnpj text NOT NULL DEFAULT '';
    CREATE UNIQUE INDEX fornecedores_cnpj_empresa_idx
      ON fornecedores(empresa_id, cnpj) WHERE cnpj <> '';
  `);
}

export async function down(pgm) {
  pgm.sql(`
    DROP INDEX IF EXISTS fornecedores_cnpj_empresa_idx;
    ALTER TABLE fornecedores DROP COLUMN IF EXISTS cnpj;
  `);
}
