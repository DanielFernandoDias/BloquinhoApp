export const shorthands = undefined;

export async function up(pgm) {
  pgm.sql(`
    CREATE TABLE categorias_despesa (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      nome text NOT NULL CHECK (btrim(nome) <> ''),
      situacao text NOT NULL DEFAULT 'ATIVA' CHECK (situacao IN ('ATIVA','INATIVA')),
      criado_em timestamptz NOT NULL DEFAULT now(),
      atualizado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id,id),
      UNIQUE (empresa_id,nome)
    );
    CREATE UNIQUE INDEX categorias_despesa_nome_normalizado_idx ON categorias_despesa (empresa_id, lower(btrim(nome)));
    CREATE TABLE fornecedores (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      nome text NOT NULL CHECK (btrim(nome) <> ''),
      nome_fantasia text NOT NULL DEFAULT '', contato text NOT NULL DEFAULT '', telefone text NOT NULL DEFAULT '', email text NOT NULL DEFAULT '', observacao text NOT NULL DEFAULT '',
      situacao text NOT NULL DEFAULT 'ATIVA' CHECK (situacao IN ('ATIVA','INATIVA')),
      criado_em timestamptz NOT NULL DEFAULT now(), atualizado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id,id)
    );
    CREATE INDEX fornecedores_empresa_nome_idx ON fornecedores(empresa_id,nome);
    ALTER TABLE despesas ADD COLUMN categoria_id uuid;
    INSERT INTO categorias_despesa (empresa_id,nome)
      SELECT empresa_id,btrim(categoria) FROM despesas GROUP BY empresa_id,btrim(categoria)
      ON CONFLICT (empresa_id,nome) DO NOTHING;
    UPDATE despesas d SET categoria_id=c.id FROM categorias_despesa c WHERE c.empresa_id=d.empresa_id AND lower(btrim(c.nome))=lower(btrim(d.categoria));
    ALTER TABLE despesas ADD CONSTRAINT despesas_categoria_empresa_fk FOREIGN KEY (empresa_id,categoria_id) REFERENCES categorias_despesa(empresa_id,id) ON DELETE RESTRICT;
    CREATE INDEX despesas_empresa_categoria_idx ON despesas(empresa_id,categoria_id);
  `);
}

export async function down(pgm) { pgm.sql(`ALTER TABLE despesas DROP CONSTRAINT IF EXISTS despesas_categoria_empresa_fk; ALTER TABLE despesas DROP COLUMN IF EXISTS categoria_id; DROP TABLE IF EXISTS fornecedores; DROP TABLE IF EXISTS categorias_despesa;`); }
