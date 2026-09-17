export const shorthands = undefined;

export async function up(pgm) {
  pgm.sql(`
    CREATE TABLE grupos_conciliacao_financeira (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      transacao_bancaria_id uuid NOT NULL,
      confirmado_por uuid NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
      confirmado_em timestamptz NOT NULL DEFAULT now(),
      desfeito_por uuid REFERENCES usuarios(id) ON DELETE RESTRICT,
      desfeito_em timestamptz,
      motivo_desfazimento text,
      PRIMARY KEY (empresa_id,id),
      FOREIGN KEY (empresa_id,transacao_bancaria_id) REFERENCES transacoes_bancarias(empresa_id,id) ON DELETE RESTRICT
    );
    CREATE UNIQUE INDEX grupos_conciliacao_transacao_ativa_unica
      ON grupos_conciliacao_financeira(empresa_id,transacao_bancaria_id) WHERE desfeito_em IS NULL;
    CREATE TABLE itens_grupo_conciliacao_financeira (
      empresa_id uuid NOT NULL,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      grupo_id uuid NOT NULL,
      tipo_lancamento text NOT NULL CHECK (tipo_lancamento IN ('DESPESA','RECEBIMENTO')),
      lancamento_id uuid NOT NULL,
      valor_centavos bigint NOT NULL CHECK (valor_centavos > 0),
      desfeito_em timestamptz,
      PRIMARY KEY (empresa_id,id),
      UNIQUE (empresa_id,grupo_id,tipo_lancamento,lancamento_id),
      FOREIGN KEY (empresa_id,grupo_id) REFERENCES grupos_conciliacao_financeira(empresa_id,id) ON DELETE RESTRICT
    );
    CREATE UNIQUE INDEX itens_grupo_conciliacao_lancamento_ativo_unico
      ON itens_grupo_conciliacao_financeira(empresa_id,tipo_lancamento,lancamento_id)
      WHERE desfeito_em IS NULL;
  `);
}

export async function down(pgm) {
  pgm.sql('DROP TABLE IF EXISTS itens_grupo_conciliacao_financeira; DROP TABLE IF EXISTS grupos_conciliacao_financeira;');
}
