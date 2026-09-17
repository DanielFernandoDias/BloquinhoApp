export const shorthands = undefined;

export async function up(pgm) {
  pgm.sql(`
    ALTER TABLE clientes
      ADD COLUMN tipo_pessoa text CHECK (tipo_pessoa IN ('FISICA','JURIDICA')),
      ADD COLUMN documento text NOT NULL DEFAULT '',
      ADD COLUMN cep text NOT NULL DEFAULT '',
      ADD COLUMN logradouro text NOT NULL DEFAULT '',
      ADD COLUMN numero text NOT NULL DEFAULT '',
      ADD COLUMN complemento text NOT NULL DEFAULT '',
      ADD COLUMN bairro text NOT NULL DEFAULT '',
      ADD COLUMN cidade text NOT NULL DEFAULT '',
      ADD COLUMN uf char(2) NOT NULL DEFAULT '' CHECK (uf = '' OR uf ~ '^[A-Z]{2}$');
    CREATE INDEX clientes_empresa_documento_idx ON clientes (empresa_id, documento) WHERE documento <> '';
  `);
}

export async function down(pgm) {
  pgm.sql(`
    DROP INDEX IF EXISTS clientes_empresa_documento_idx;
    ALTER TABLE clientes DROP COLUMN IF EXISTS uf, DROP COLUMN IF EXISTS cidade,
      DROP COLUMN IF EXISTS bairro, DROP COLUMN IF EXISTS complemento,
      DROP COLUMN IF EXISTS numero, DROP COLUMN IF EXISTS logradouro,
      DROP COLUMN IF EXISTS cep, DROP COLUMN IF EXISTS documento,
      DROP COLUMN IF EXISTS tipo_pessoa;
  `);
}
