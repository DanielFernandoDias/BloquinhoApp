export const shorthands = undefined;
export async function up(pgm) { pgm.sql(`
  CREATE TABLE mercado_pago_conexoes (
    empresa_id uuid PRIMARY KEY REFERENCES empresas(id) ON DELETE RESTRICT,
    conta_financeira_id uuid,
    access_token_selado text NOT NULL, refresh_token_selado text NOT NULL,
    expira_em timestamptz, situacao text NOT NULL DEFAULT 'CONECTADA' CHECK (situacao IN ('CONECTADA','REVOGADA','DESCONECTADA')),
    conciliacao_automatica_ativa boolean NOT NULL DEFAULT false, ultima_sincronizacao_em timestamptz, ultimo_erro text NOT NULL DEFAULT '',
    saldo_historico_centavos bigint, saldo_referencia_em timestamptz, saldo_tipo text NOT NULL DEFAULT '',
    criado_em timestamptz NOT NULL DEFAULT now(), atualizado_em timestamptz NOT NULL DEFAULT now()
  );
  ALTER TABLE mercado_pago_conexoes ADD CONSTRAINT mercado_pago_conexoes_conta_fk FOREIGN KEY (empresa_id,conta_financeira_id) REFERENCES contas_financeiras(empresa_id,id) ON DELETE RESTRICT;
  CREATE TABLE mercado_pago_oauth_states (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT, usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT, conta_financeira_id uuid NOT NULL,
    state_hash text NOT NULL UNIQUE, verifier_selado text NOT NULL, expira_em timestamptz NOT NULL, usado_em timestamptz, criado_em timestamptz NOT NULL DEFAULT now()
  );
  ALTER TABLE mercado_pago_oauth_states ADD CONSTRAINT mercado_pago_oauth_states_conta_fk FOREIGN KEY (empresa_id,conta_financeira_id) REFERENCES contas_financeiras(empresa_id,id) ON DELETE RESTRICT;
  CREATE TABLE mercado_pago_sincronizacoes (
    empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT, id uuid NOT NULL DEFAULT gen_random_uuid(),
    situacao text NOT NULL CHECK (situacao IN ('SUCESSO','FALHA','PENDENTE')), periodo_inicio date, periodo_fim date, referencia_relatorio text NOT NULL DEFAULT '', detalhe text NOT NULL DEFAULT '', criado_em timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (empresa_id,id)
  );
  ALTER TABLE importacoes_financeiras DROP CONSTRAINT IF EXISTS importacoes_financeiras_origem_check;
  ALTER TABLE importacoes_financeiras ADD CONSTRAINT importacoes_financeiras_origem_check CHECK (origem IN ('OFX','CSV','MERCADO_PAGO'));
`); }
export async function down(pgm) { pgm.sql('DROP TABLE IF EXISTS mercado_pago_sincronizacoes; DROP TABLE IF EXISTS mercado_pago_oauth_states; DROP TABLE IF EXISTS mercado_pago_conexoes;'); }
