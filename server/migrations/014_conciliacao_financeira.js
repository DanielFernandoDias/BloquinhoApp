export const shorthands = undefined;

export async function up(pgm) {
  pgm.sql(`
    CREATE TABLE contas_financeiras (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(), nome text NOT NULL CHECK (btrim(nome)<>''), moeda char(3) NOT NULL DEFAULT 'BRL', situacao text NOT NULL DEFAULT 'ATIVA' CHECK (situacao IN ('ATIVA','INATIVA')), criado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id,id), UNIQUE (empresa_id,nome)
    );
    CREATE TABLE importacoes_financeiras (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(), conta_id uuid NOT NULL, origem text NOT NULL CHECK (origem IN ('OFX','CSV')), hash_arquivo text NOT NULL, nome_arquivo text NOT NULL, usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT, criado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id,id), UNIQUE (empresa_id,conta_id,hash_arquivo), FOREIGN KEY (empresa_id,conta_id) REFERENCES contas_financeiras(empresa_id,id) ON DELETE RESTRICT
    );
    CREATE TABLE transacoes_bancarias (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(), importacao_id uuid NOT NULL, identificador_banco text, data_hora timestamptz NOT NULL, descricao text NOT NULL, valor_centavos bigint NOT NULL CHECK (valor_centavos<>0), moeda char(3) NOT NULL DEFAULT 'BRL', dados_origem jsonb NOT NULL DEFAULT '{}'::jsonb, hash_linha text NOT NULL, situacao text NOT NULL DEFAULT 'PENDENTE' CHECK (situacao IN ('PENDENTE','CONCILIADA')), criado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id,id), UNIQUE (empresa_id,importacao_id,hash_linha), FOREIGN KEY (empresa_id,importacao_id) REFERENCES importacoes_financeiras(empresa_id,id) ON DELETE RESTRICT
    );
    CREATE UNIQUE INDEX transacoes_bancarias_id_banco_unico ON transacoes_bancarias(empresa_id,identificador_banco) WHERE identificador_banco IS NOT NULL;
    CREATE INDEX transacoes_bancarias_empresa_pendentes_idx ON transacoes_bancarias(empresa_id,situacao,data_hora DESC);
    CREATE TABLE conciliacoes_financeiras (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(), transacao_bancaria_id uuid NOT NULL, tipo_lancamento text NOT NULL CHECK (tipo_lancamento IN ('DESPESA','RECEBIMENTO')), lancamento_id uuid NOT NULL, confirmado_por uuid NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT, confirmado_em timestamptz NOT NULL DEFAULT now(), desfeito_por uuid REFERENCES usuarios(id) ON DELETE RESTRICT, desfeito_em timestamptz, motivo_desfazimento text NOT NULL DEFAULT '',
      PRIMARY KEY (empresa_id,id), UNIQUE (empresa_id,transacao_bancaria_id), UNIQUE (empresa_id,tipo_lancamento,lancamento_id), FOREIGN KEY (empresa_id,transacao_bancaria_id) REFERENCES transacoes_bancarias(empresa_id,id) ON DELETE RESTRICT
    );
    CREATE INDEX conciliacoes_financeiras_empresa_lancamento_idx ON conciliacoes_financeiras(empresa_id,tipo_lancamento,lancamento_id);
  `);
}

export async function down(pgm) { pgm.sql('DROP TABLE IF EXISTS conciliacoes_financeiras; DROP TABLE IF EXISTS transacoes_bancarias; DROP TABLE IF EXISTS importacoes_financeiras; DROP TABLE IF EXISTS contas_financeiras;'); }
