export const shorthands = undefined;

export async function up(pgm) {
  pgm.sql(`
    ALTER TABLE ordens_servico ADD COLUMN tipo_atendimento text NOT NULL DEFAULT 'SERVICO'
      CHECK (tipo_atendimento IN ('SERVICO','VENDA'));
    ALTER TABLE unidades_equipamento DROP CONSTRAINT IF EXISTS unidades_equipamento_situacao_check;
    ALTER TABLE unidades_equipamento ADD CONSTRAINT unidades_equipamento_situacao_check
      CHECK (situacao IN ('DISPONIVEL','RESERVADA_VENDA','VENDIDA','CANCELADA'));

    CREATE TABLE itens_venda (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      venda_id uuid NOT NULL,
      produto_id uuid,
      unidade_equipamento_id uuid,
      tipo_item text NOT NULL CHECK (tipo_item IN ('PECA','EQUIPAMENTO_REVENDA')),
      descricao text NOT NULL CHECK (btrim(descricao) <> ''),
      unidade text NOT NULL CHECK (unidade IN ('UNIDADE','METRO','QUILOGRAMA')),
      quantidade numeric(15,3) NOT NULL CHECK (quantidade > 0),
      valor_unitario_centavos bigint NOT NULL CHECK (valor_unitario_centavos >= 0),
      subtotal_centavos bigint NOT NULL CHECK (subtotal_centavos >= 0),
      custo_historico_centavos bigint,
      situacao text NOT NULL DEFAULT 'RESERVADO' CHECK (situacao IN ('RESERVADO','VENDIDO','CANCELADO')),
      posicao integer NOT NULL CHECK (posicao >= 0),
      criado_em timestamptz NOT NULL DEFAULT now(),
      atualizado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id,id),
      FOREIGN KEY (empresa_id,venda_id) REFERENCES ordens_servico(empresa_id,id) ON DELETE RESTRICT,
      FOREIGN KEY (empresa_id,produto_id) REFERENCES pecas(empresa_id,id) ON DELETE RESTRICT,
      FOREIGN KEY (empresa_id,unidade_equipamento_id) REFERENCES unidades_equipamento(empresa_id,id) ON DELETE RESTRICT,
      CHECK ((tipo_item='PECA' AND produto_id IS NOT NULL AND unidade_equipamento_id IS NULL) OR (tipo_item='EQUIPAMENTO_REVENDA' AND produto_id IS NOT NULL AND unidade_equipamento_id IS NOT NULL AND quantidade=1)),
      UNIQUE (empresa_id,venda_id,posicao)
    );
    CREATE UNIQUE INDEX itens_venda_unidade_ativa_unica ON itens_venda(empresa_id,unidade_equipamento_id)
      WHERE unidade_equipamento_id IS NOT NULL AND situacao IN ('RESERVADO','VENDIDO');
    CREATE INDEX itens_venda_empresa_venda_idx ON itens_venda(empresa_id,venda_id);

    CREATE TABLE preparacoes_unidade_equipamento (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      unidade_equipamento_id uuid NOT NULL,
      produto_id uuid NOT NULL,
      quantidade numeric(15,3) NOT NULL CHECK (quantidade > 0),
      custo_historico_centavos bigint NOT NULL CHECK (custo_historico_centavos > 0),
      motivo text NOT NULL CHECK (btrim(motivo) <> ''),
      chave_idempotencia text,
      criado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id,id),
      FOREIGN KEY (empresa_id,unidade_equipamento_id) REFERENCES unidades_equipamento(empresa_id,id) ON DELETE RESTRICT,
      FOREIGN KEY (empresa_id,produto_id) REFERENCES pecas(empresa_id,id) ON DELETE RESTRICT,
      UNIQUE (empresa_id,chave_idempotencia)
    );
    CREATE INDEX preparacoes_unidade_empresa_unidade_idx ON preparacoes_unidade_equipamento(empresa_id,unidade_equipamento_id);

    ALTER TABLE movimentacoes_estoque DROP CONSTRAINT IF EXISTS movimentacoes_estoque_tipo_check;
    ALTER TABLE movimentacoes_estoque ADD CONSTRAINT movimentacoes_estoque_tipo_check CHECK (tipo IN ('ENTRADA_COMPRA','ESTORNO_COMPRA','REGULARIZACAO_INICIAL','CONSUMO_OS','DEVOLUCAO_OS','PREPARACAO_VENDA'));
  `);
}

export async function down(pgm) {
  pgm.sql(`
    ALTER TABLE movimentacoes_estoque DROP CONSTRAINT IF EXISTS movimentacoes_estoque_tipo_check;
    ALTER TABLE movimentacoes_estoque ADD CONSTRAINT movimentacoes_estoque_tipo_check CHECK (tipo IN ('ENTRADA_COMPRA','ESTORNO_COMPRA','REGULARIZACAO_INICIAL','CONSUMO_OS','DEVOLUCAO_OS'));
    DROP TABLE IF EXISTS preparacoes_unidade_equipamento;
    DROP TABLE IF EXISTS itens_venda;
    ALTER TABLE unidades_equipamento DROP CONSTRAINT IF EXISTS unidades_equipamento_situacao_check;
    ALTER TABLE unidades_equipamento ADD CONSTRAINT unidades_equipamento_situacao_check CHECK (situacao IN ('DISPONIVEL','CANCELADA'));
    ALTER TABLE ordens_servico DROP COLUMN IF EXISTS tipo_atendimento;
  `);
}
