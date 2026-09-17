export const shorthands = undefined;

export async function up(pgm) {
  pgm.sql(`
    CREATE TABLE compras (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      fornecedor_id uuid NOT NULL,
      data_compra date NOT NULL,
      numero_documento text NOT NULL DEFAULT '',
      observacao text NOT NULL DEFAULT '',
      situacao text NOT NULL DEFAULT 'RASCUNHO' CHECK (situacao IN ('RASCUNHO','CONFIRMADA','CANCELADA')),
      total_centavos bigint NOT NULL DEFAULT 0 CHECK (total_centavos >= 0),
      criado_em timestamptz NOT NULL DEFAULT now(),
      atualizado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id,id),
      FOREIGN KEY (empresa_id,fornecedor_id) REFERENCES fornecedores(empresa_id,id) ON DELETE RESTRICT
    );
    CREATE INDEX compras_empresa_fornecedor_idx ON compras(empresa_id,fornecedor_id,data_compra DESC);

    CREATE TABLE itens_compra (
      empresa_id uuid NOT NULL,
      compra_id uuid NOT NULL,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      produto_id uuid NOT NULL,
      categoria_despesa_id uuid NOT NULL,
      descricao_produto text NOT NULL CHECK (btrim(descricao_produto) <> ''),
      tipo_produto text NOT NULL CHECK (tipo_produto IN ('PECA','EQUIPAMENTO_REVENDA','OUTRO')),
      unidade text NOT NULL CHECK (unidade IN ('UNIDADE','METRO','QUILOGRAMA')),
      quantidade numeric(15,3) NOT NULL CHECK (quantidade > 0),
      custo_unitario_centavos bigint NOT NULL CHECK (custo_unitario_centavos > 0),
      subtotal_centavos bigint NOT NULL CHECK (subtotal_centavos > 0),
      posicao integer NOT NULL CHECK (posicao >= 0),
      criado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id,compra_id,id),
      UNIQUE (empresa_id,compra_id,posicao),
      FOREIGN KEY (empresa_id,compra_id) REFERENCES compras(empresa_id,id) ON DELETE RESTRICT,
      FOREIGN KEY (empresa_id,produto_id) REFERENCES pecas(empresa_id,id) ON DELETE RESTRICT,
      FOREIGN KEY (empresa_id,categoria_despesa_id) REFERENCES categorias_despesa(empresa_id,id) ON DELETE RESTRICT
    );

    CREATE TABLE movimentacoes_estoque (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      produto_id uuid NOT NULL,
      compra_id uuid NOT NULL,
      item_compra_id uuid NOT NULL,
      tipo text NOT NULL CHECK (tipo IN ('ENTRADA_COMPRA','ESTORNO_COMPRA')),
      quantidade numeric(15,3) NOT NULL CHECK (quantidade <> 0),
      custo_unitario_centavos bigint NOT NULL CHECK (custo_unitario_centavos > 0),
      data_hora timestamptz NOT NULL DEFAULT now(),
      observacao text NOT NULL DEFAULT '',
      PRIMARY KEY (empresa_id,id),
      UNIQUE (empresa_id,compra_id,item_compra_id,tipo),
      FOREIGN KEY (empresa_id,produto_id) REFERENCES pecas(empresa_id,id) ON DELETE RESTRICT,
      FOREIGN KEY (empresa_id,compra_id,item_compra_id) REFERENCES itens_compra(empresa_id,compra_id,id) ON DELETE RESTRICT
    );
    CREATE INDEX movimentacoes_estoque_empresa_produto_idx ON movimentacoes_estoque(empresa_id,produto_id,data_hora DESC);

    CREATE TABLE unidades_equipamento (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      identificacao_interna text NOT NULL CHECK (btrim(identificacao_interna) <> ''),
      produto_id uuid NOT NULL,
      modelo_equipamento_id uuid,
      compra_id uuid NOT NULL,
      item_compra_id uuid NOT NULL,
      custo_aquisicao_centavos bigint NOT NULL CHECK (custo_aquisicao_centavos > 0),
      condicao text NOT NULL DEFAULT 'NOVO' CHECK (condicao IN ('NOVO','USADO','RECONDICIONADO')),
      numero_serie text NOT NULL DEFAULT '',
      situacao text NOT NULL DEFAULT 'DISPONIVEL' CHECK (situacao IN ('DISPONIVEL','CANCELADA')),
      criado_em timestamptz NOT NULL DEFAULT now(),
      atualizado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id,id),
      UNIQUE (empresa_id,identificacao_interna),
      FOREIGN KEY (empresa_id,produto_id) REFERENCES pecas(empresa_id,id) ON DELETE RESTRICT,
      FOREIGN KEY (empresa_id,modelo_equipamento_id) REFERENCES modelos_equipamento(empresa_id,id) ON DELETE RESTRICT,
      FOREIGN KEY (empresa_id,compra_id,item_compra_id) REFERENCES itens_compra(empresa_id,compra_id,id) ON DELETE RESTRICT
    );
    CREATE INDEX unidades_equipamento_empresa_produto_idx ON unidades_equipamento(empresa_id,produto_id,situacao);

    CREATE TABLE pagamentos_compra (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      fornecedor_id uuid NOT NULL,
      despesa_id uuid NOT NULL,
      valor_centavos bigint NOT NULL CHECK (valor_centavos > 0),
      data_hora timestamptz NOT NULL,
      forma_pagamento text NOT NULL CHECK (btrim(forma_pagamento) <> ''),
      observacao text NOT NULL DEFAULT '',
      chave_idempotencia text,
      criado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id,id),
      UNIQUE (empresa_id,chave_idempotencia),
      FOREIGN KEY (empresa_id,fornecedor_id) REFERENCES fornecedores(empresa_id,id) ON DELETE RESTRICT,
      FOREIGN KEY (empresa_id,despesa_id) REFERENCES despesas(empresa_id,id) ON DELETE RESTRICT
    );
    CREATE INDEX pagamentos_compra_empresa_fornecedor_idx ON pagamentos_compra(empresa_id,fornecedor_id,data_hora DESC);

    CREATE TABLE alocacoes_pagamento_compra (
      empresa_id uuid NOT NULL,
      pagamento_id uuid NOT NULL,
      compra_id uuid NOT NULL,
      valor_centavos bigint NOT NULL CHECK (valor_centavos > 0),
      PRIMARY KEY (empresa_id,pagamento_id,compra_id),
      FOREIGN KEY (empresa_id,pagamento_id) REFERENCES pagamentos_compra(empresa_id,id) ON DELETE RESTRICT,
      FOREIGN KEY (empresa_id,compra_id) REFERENCES compras(empresa_id,id) ON DELETE RESTRICT
    );
    CREATE INDEX alocacoes_pagamento_compra_empresa_compra_idx ON alocacoes_pagamento_compra(empresa_id,compra_id);
  `);
}

export async function down(pgm) {
  pgm.sql(`DROP TABLE IF EXISTS alocacoes_pagamento_compra; DROP TABLE IF EXISTS pagamentos_compra; DROP TABLE IF EXISTS unidades_equipamento; DROP TABLE IF EXISTS movimentacoes_estoque; DROP TABLE IF EXISTS itens_compra; DROP TABLE IF EXISTS compras;`);
}
