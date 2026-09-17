export const shorthands = undefined;

export async function up(pgm) {
  pgm.sql(`
    ALTER TABLE conciliacoes_financeiras
      ADD COLUMN IF NOT EXISTS valor_centavos bigint;
    UPDATE conciliacoes_financeiras c
       SET valor_centavos = COALESCE(
         (SELECT d.valor_centavos FROM despesas d WHERE c.tipo_lancamento='DESPESA' AND d.empresa_id=c.empresa_id AND d.id=c.lancamento_id),
         (SELECT r.valor_centavos FROM recebimentos r WHERE c.tipo_lancamento='RECEBIMENTO' AND r.empresa_id=c.empresa_id AND r.id=c.lancamento_id)
       )
     WHERE valor_centavos IS NULL;
    ALTER TABLE conciliacoes_financeiras
      ALTER COLUMN valor_centavos SET NOT NULL;
  `);
}

export async function down(pgm) {
  pgm.sql('ALTER TABLE conciliacoes_financeiras DROP COLUMN IF EXISTS valor_centavos;');
}
