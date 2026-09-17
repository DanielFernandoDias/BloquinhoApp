export const shorthands = undefined;
export async function up(pgm) {
  pgm.sql(`
    WITH grupos AS (
      SELECT id,empresa_id,regexp_replace(btrim(nome),'\\s+',' ','g') AS nome_normalizado,
        first_value(id) OVER (
          PARTITION BY empresa_id,lower(regexp_replace(btrim(nome),'\\s+',' ','g'))
          ORDER BY id::text
        ) AS id_canonico
      FROM categorias_despesa
    )
    UPDATE despesas d SET categoria_id=g.id_canonico
    FROM grupos g WHERE d.empresa_id=g.empresa_id AND d.categoria_id=g.id AND g.id<>g.id_canonico;
    WITH grupos AS (
      SELECT id,empresa_id,first_value(id) OVER (
        PARTITION BY empresa_id,lower(regexp_replace(btrim(nome),'\\s+',' ','g'))
        ORDER BY id::text
      ) AS id_canonico
      FROM categorias_despesa
    ) DELETE FROM categorias_despesa c USING grupos g WHERE c.empresa_id=g.empresa_id AND c.id=g.id AND g.id<>g.id_canonico;
    UPDATE categorias_despesa SET nome=regexp_replace(btrim(nome),'\\s+',' ','g');
    DROP INDEX IF EXISTS categorias_despesa_nome_normalizado_idx;
    CREATE UNIQUE INDEX categorias_despesa_nome_normalizado_idx ON categorias_despesa (empresa_id, lower(regexp_replace(btrim(nome),'\\s+',' ','g')));
  `);
}
export async function down(pgm) { pgm.sql(`DROP INDEX IF EXISTS categorias_despesa_nome_normalizado_idx; CREATE UNIQUE INDEX categorias_despesa_nome_normalizado_idx ON categorias_despesa (empresa_id, lower(btrim(nome)));`); }
