export const shorthands = undefined;

export async function up(pgm) {
  pgm.sql(`
    CREATE TABLE meios_pagamento (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      nome text NOT NULL CHECK (btrim(nome) <> ''),
      modalidade text NOT NULL CHECK (modalidade IN ('PIX','DEBITO','CREDITO')),
      parcelas integer NOT NULL DEFAULT 1 CHECK (parcelas BETWEEN 1 AND 12),
      prazo_recebimento text NOT NULL DEFAULT '',
      percentual_base numeric(9,4) NOT NULL DEFAULT 0 CHECK (percentual_base >= 0),
      percentual_adicional numeric(9,4) NOT NULL DEFAULT 0 CHECK (percentual_adicional >= 0),
      situacao text NOT NULL DEFAULT 'ATIVA' CHECK (situacao IN ('ATIVA','INATIVA')),
      criado_em timestamptz NOT NULL DEFAULT now(),
      atualizado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id,id),
      UNIQUE (empresa_id,nome,modalidade,parcelas)
    );
    ALTER TABLE recebimentos
      ADD COLUMN meio_pagamento_id uuid,
      ADD COLUMN meio_pagamento_nome text,
      ADD COLUMN parcelas integer,
      ADD COLUMN percentual_base numeric(9,4),
      ADD COLUMN percentual_adicional numeric(9,4),
      ADD COLUMN percentual_total numeric(9,4),
      ADD COLUMN taxa_calculada_centavos bigint,
      ADD COLUMN taxa_aplicada_centavos bigint,
      ADD COLUMN taxa_ajuste_motivo text,
      ADD COLUMN valor_liquido_centavos bigint,
      ADD CONSTRAINT recebimentos_meio_pagamento_fk FOREIGN KEY (empresa_id,meio_pagamento_id) REFERENCES meios_pagamento(empresa_id,id) ON DELETE RESTRICT;
    ALTER TABLE despesas ADD COLUMN recebimento_id uuid;
    ALTER TABLE despesas ADD CONSTRAINT despesas_recebimento_fk FOREIGN KEY (empresa_id,recebimento_id) REFERENCES recebimentos(empresa_id,id) ON DELETE RESTRICT;
    CREATE UNIQUE INDEX despesas_recebimento_unico_idx ON despesas(empresa_id,recebimento_id) WHERE recebimento_id IS NOT NULL;
    CREATE INDEX meios_pagamento_empresa_situacao_idx ON meios_pagamento(empresa_id,situacao,nome);
  `);
}

export async function down(pgm) {
  pgm.sql('ALTER TABLE despesas DROP CONSTRAINT IF EXISTS despesas_recebimento_fk; ALTER TABLE despesas DROP COLUMN IF EXISTS recebimento_id; ALTER TABLE recebimentos DROP CONSTRAINT IF EXISTS recebimentos_meio_pagamento_fk; ALTER TABLE recebimentos DROP COLUMN IF EXISTS meio_pagamento_id, DROP COLUMN IF EXISTS meio_pagamento_nome, DROP COLUMN IF EXISTS parcelas, DROP COLUMN IF EXISTS percentual_base, DROP COLUMN IF EXISTS percentual_adicional, DROP COLUMN IF EXISTS percentual_total, DROP COLUMN IF EXISTS taxa_calculada_centavos, DROP COLUMN IF EXISTS taxa_aplicada_centavos, DROP COLUMN IF EXISTS taxa_ajuste_motivo, DROP COLUMN IF EXISTS valor_liquido_centavos; DROP TABLE IF EXISTS meios_pagamento;');
}
