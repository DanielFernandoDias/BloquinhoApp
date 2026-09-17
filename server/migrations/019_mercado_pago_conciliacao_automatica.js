export const shorthands = undefined;

export async function up(pgm) {
  pgm.sql(`
    ALTER TABLE conciliacoes_financeiras
      ADD COLUMN origem_confirmacao text NOT NULL DEFAULT 'MANUAL' CHECK (origem_confirmacao IN ('MANUAL','MERCADO_PAGO_AUTOMATICA')),
      ADD COLUMN motivo_confirmacao text NOT NULL DEFAULT '';
  `);
}

export async function down(pgm) {
  pgm.sql('ALTER TABLE conciliacoes_financeiras DROP COLUMN IF EXISTS motivo_confirmacao; ALTER TABLE conciliacoes_financeiras DROP COLUMN IF EXISTS origem_confirmacao;');
}
