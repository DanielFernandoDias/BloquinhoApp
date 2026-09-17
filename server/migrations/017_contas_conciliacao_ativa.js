export const shorthands = undefined;

export async function up(pgm) {
  pgm.sql(`
    ALTER TABLE contas_financeiras
      ADD COLUMN conciliacao_ativa boolean NOT NULL DEFAULT true;
  `);
}

export async function down(pgm) {
  pgm.sql('ALTER TABLE contas_financeiras DROP COLUMN IF EXISTS conciliacao_ativa;');
}
