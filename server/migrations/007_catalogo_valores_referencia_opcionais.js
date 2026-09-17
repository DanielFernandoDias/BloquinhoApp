export const shorthands = undefined;

// O catálogo pode existir sem preço ou custo de referência. Os itens já
// gravados em OS continuam com seus valores obrigatórios e históricos.
export async function up(pgm) {
  pgm.sql(`
    ALTER TABLE pecas
      ALTER COLUMN custo_centavos DROP NOT NULL,
      ALTER COLUMN preco_venda_centavos DROP NOT NULL;
  `);
}

export async function down(pgm) {
  pgm.sql(`
    UPDATE pecas SET custo_centavos = 0 WHERE custo_centavos IS NULL;
    UPDATE pecas SET preco_venda_centavos = 0 WHERE preco_venda_centavos IS NULL;
    ALTER TABLE pecas
      ALTER COLUMN custo_centavos SET NOT NULL,
      ALTER COLUMN preco_venda_centavos SET NOT NULL;
  `);
}
