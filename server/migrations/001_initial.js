export const shorthands = undefined;

export async function up(pgm) {
  pgm.sql(`
    CREATE EXTENSION IF NOT EXISTS pgcrypto;

    CREATE TABLE usuarios (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      nome text NOT NULL CHECK (btrim(nome) <> ''),
      email_normalizado text NOT NULL UNIQUE CHECK (email_normalizado = lower(btrim(email_normalizado))),
      senha_hash text,
      email_verificado_em timestamptz,
      situacao text NOT NULL DEFAULT 'PENDENTE' CHECK (situacao IN ('PENDENTE', 'ATIVO', 'SUSPENSO')),
      administrador_sistema boolean NOT NULL DEFAULT false,
      mfa_situacao text NOT NULL DEFAULT 'NAO_CONFIGURADO' CHECK (mfa_situacao IN ('NAO_CONFIGURADO', 'PENDENTE', 'ATIVO')),
      mfa_segredo_selado text,
      mfa_recuperacao_hashes jsonb NOT NULL DEFAULT '[]'::jsonb,
      senha_alterada_em timestamptz,
      criado_em timestamptz NOT NULL DEFAULT now(),
      atualizado_em timestamptz NOT NULL DEFAULT now(),
      CHECK ((situacao = 'PENDENTE') OR (senha_hash IS NOT NULL AND email_verificado_em IS NOT NULL)),
      CHECK ((mfa_situacao = 'NAO_CONFIGURADO') OR administrador_sistema)
    );

    CREATE TABLE empresas (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      nome text NOT NULL CHECK (btrim(nome) <> ''),
      documento text NOT NULL DEFAULT '',
      situacao text NOT NULL DEFAULT 'ATIVA' CHECK (situacao IN ('ATIVA', 'SUSPENSA')),
      proximo_numero_os integer NOT NULL DEFAULT 1 CHECK (proximo_numero_os > 0),
      criado_em timestamptz NOT NULL DEFAULT now(),
      atualizado_em timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE usuarios_empresas (
      usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      papel text NOT NULL CHECK (papel IN ('RESPONSAVEL', 'COLABORADOR')),
      situacao text NOT NULL DEFAULT 'ATIVO' CHECK (situacao IN ('ATIVO', 'SUSPENSO')),
      criado_em timestamptz NOT NULL DEFAULT now(),
      atualizado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (usuario_id, empresa_id)
    );
    CREATE INDEX usuarios_empresas_empresa_idx ON usuarios_empresas (empresa_id, situacao);

    CREATE TABLE configuracoes_empresa (
      empresa_id uuid PRIMARY KEY REFERENCES empresas(id) ON DELETE RESTRICT,
      nome text NOT NULL DEFAULT '',
      documento text NOT NULL DEFAULT '',
      endereco text NOT NULL DEFAULT '',
      telefone text NOT NULL DEFAULT '',
      chave_pix text NOT NULL DEFAULT '',
      imagem_perfil text NOT NULL DEFAULT '',
      mensagem_feedback text NOT NULL DEFAULT '',
      termo_garantia text NOT NULL DEFAULT '',
      atualizado_em timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE tokens_autenticacao (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      finalidade text NOT NULL CHECK (finalidade IN ('ATIVACAO', 'RECUPERACAO_SENHA')),
      token_hash char(64) NOT NULL UNIQUE,
      expira_em timestamptz NOT NULL,
      usado_em timestamptz,
      criado_em timestamptz NOT NULL DEFAULT now(),
      CHECK (expira_em > criado_em)
    );
    CREATE INDEX tokens_autenticacao_usuario_idx ON tokens_autenticacao (usuario_id, finalidade, expira_em);

    CREATE TABLE limites_autenticacao (
      chave_hash char(64) PRIMARY KEY,
      tipo text NOT NULL,
      tentativas integer NOT NULL DEFAULT 0 CHECK (tentativas >= 0),
      janela_iniciada_em timestamptz NOT NULL DEFAULT now(),
      bloqueado_ate timestamptz,
      atualizado_em timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE user_sessions (
      sid varchar NOT NULL PRIMARY KEY,
      sess json NOT NULL,
      expire timestamp(6) NOT NULL
    );
    CREATE INDEX user_sessions_expire_idx ON user_sessions (expire);

    CREATE TABLE sessoes_usuario (
      sid varchar PRIMARY KEY REFERENCES user_sessions(sid) ON DELETE CASCADE,
      usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      criada_em timestamptz NOT NULL DEFAULT now(),
      ultima_atividade_em timestamptz NOT NULL DEFAULT now(),
      expira_absolutamente_em timestamptz NOT NULL,
      revogada_em timestamptz,
      ip_hash char(64),
      user_agent_hash char(64),
      CHECK (expira_absolutamente_em > criada_em)
    );
    CREATE INDEX sessoes_usuario_ativas_idx ON sessoes_usuario (usuario_id, revogada_em);

    CREATE TABLE clientes (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      nome text NOT NULL CHECK (btrim(nome) <> ''),
      telefone text NOT NULL DEFAULT '',
      endereco text NOT NULL DEFAULT '',
      criado_em timestamptz NOT NULL DEFAULT now(),
      atualizado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id, id)
    );
    CREATE INDEX clientes_empresa_nome_idx ON clientes (empresa_id, nome);

    CREATE TABLE pecas (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      nome text NOT NULL CHECK (btrim(nome) <> ''),
      codigo text NOT NULL DEFAULT '',
      unidade text NOT NULL DEFAULT 'UNIDADE' CHECK (unidade IN ('UNIDADE', 'METRO', 'QUILOGRAMA')),
      custo_centavos bigint NOT NULL CHECK (custo_centavos >= 0),
      preco_venda_centavos bigint NOT NULL CHECK (preco_venda_centavos >= 0),
      criado_em timestamptz NOT NULL DEFAULT now(),
      atualizado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id, id)
    );
    CREATE INDEX pecas_empresa_nome_idx ON pecas (empresa_id, nome);

    CREATE TABLE ordens_servico (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      numero_interno integer NOT NULL CHECK (numero_interno > 0),
      cliente_id uuid NOT NULL,
      descricao text NOT NULL CHECK (btrim(descricao) <> ''),
      equipamento text NOT NULL DEFAULT '',
      marca text NOT NULL DEFAULT '',
      modelo text NOT NULL DEFAULT '',
      numero_serie text NOT NULL DEFAULT '',
      capacidade text NOT NULL DEFAULT '',
      defeito_relatado text NOT NULL DEFAULT '',
      diagnostico text NOT NULL DEFAULT '',
      servico_executado text NOT NULL DEFAULT '',
      observacao text NOT NULL DEFAULT '',
      observacoes_materiais text NOT NULL DEFAULT '',
      endereco text NOT NULL DEFAULT '',
      valor_servico_centavos bigint NOT NULL CHECK (valor_servico_centavos >= 0),
      valor_total_centavos bigint NOT NULL CHECK (valor_total_centavos >= 0),
      valor_recebido_legado_centavos bigint NOT NULL DEFAULT 0 CHECK (valor_recebido_legado_centavos >= 0),
      pagamento_legado_pendente_revisao boolean NOT NULL DEFAULT false,
      divergencia_historica boolean NOT NULL DEFAULT false,
      detalhes_divergencia_historica jsonb,
      servico_gratuito boolean NOT NULL DEFAULT false,
      status text NOT NULL CHECK (status IN ('NOVO', 'AGENDADO', 'EM_ANDAMENTO', 'AGUARDANDO_PECA', 'CONCLUIDA', 'CANCELADA')),
      status_antes_cancelamento text CHECK (status_antes_cancelamento IS NULL OR status_antes_cancelamento IN ('NOVO', 'AGENDADO', 'EM_ANDAMENTO', 'AGUARDANDO_PECA', 'CONCLUIDA')),
      data_abertura timestamptz NOT NULL DEFAULT now(),
      data_agendada timestamptz,
      data_conclusao timestamptz,
      data_cancelamento timestamptz,
      motivo_cancelamento text NOT NULL DEFAULT '',
      versao integer NOT NULL DEFAULT 1 CHECK (versao > 0),
      criado_em timestamptz NOT NULL DEFAULT now(),
      atualizado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id, id),
      UNIQUE (empresa_id, numero_interno),
      FOREIGN KEY (empresa_id, cliente_id) REFERENCES clientes(empresa_id, id) ON DELETE RESTRICT,
      CHECK ((status = 'CONCLUIDA') = (data_conclusao IS NOT NULL) OR status = 'CANCELADA'),
      CHECK ((valor_total_centavos = 0 AND servico_gratuito) OR NOT servico_gratuito)
    );
    CREATE INDEX ordens_empresa_status_idx ON ordens_servico (empresa_id, status, data_abertura DESC);

    CREATE TABLE itens_ordem (
      empresa_id uuid NOT NULL,
      ordem_id uuid NOT NULL,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      peca_id uuid,
      nome text NOT NULL CHECK (btrim(nome) <> ''),
      codigo text NOT NULL DEFAULT '',
      unidade text NOT NULL CHECK (unidade IN ('UNIDADE', 'METRO', 'QUILOGRAMA')),
      quantidade numeric(15,3) NOT NULL CHECK (quantidade > 0),
      custo_unitario_centavos bigint NOT NULL CHECK (custo_unitario_centavos >= 0),
      valor_unitario_centavos bigint NOT NULL CHECK (valor_unitario_centavos >= 0),
      subtotal_centavos bigint NOT NULL CHECK (subtotal_centavos >= 0),
      posicao integer NOT NULL CHECK (posicao >= 0),
      criado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id, ordem_id, id),
      FOREIGN KEY (empresa_id, ordem_id) REFERENCES ordens_servico(empresa_id, id) ON DELETE CASCADE,
      FOREIGN KEY (empresa_id, peca_id) REFERENCES pecas(empresa_id, id) ON DELETE RESTRICT,
      UNIQUE (empresa_id, ordem_id, posicao)
    );

    CREATE TABLE recebimentos (
      empresa_id uuid NOT NULL,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      ordem_id uuid NOT NULL,
      valor_centavos bigint NOT NULL CHECK (valor_centavos > 0),
      data_hora timestamptz NOT NULL,
      forma_pagamento text NOT NULL CHECK (btrim(forma_pagamento) <> ''),
      observacao text NOT NULL DEFAULT '',
      chave_idempotencia text,
      criado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id, id),
      FOREIGN KEY (empresa_id, ordem_id) REFERENCES ordens_servico(empresa_id, id) ON DELETE RESTRICT,
      UNIQUE (empresa_id, chave_idempotencia)
    );
    CREATE INDEX recebimentos_empresa_data_idx ON recebimentos (empresa_id, data_hora DESC);
    CREATE INDEX recebimentos_empresa_ordem_idx ON recebimentos (empresa_id, ordem_id);

    CREATE TABLE despesas (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      ordem_id uuid,
      descricao text NOT NULL CHECK (btrim(descricao) <> ''),
      categoria text NOT NULL CHECK (btrim(categoria) <> ''),
      valor_centavos bigint NOT NULL CHECK (valor_centavos > 0),
      data_hora timestamptz NOT NULL,
      forma_pagamento text NOT NULL CHECK (btrim(forma_pagamento) <> ''),
      observacao text NOT NULL DEFAULT '',
      criado_em timestamptz NOT NULL DEFAULT now(),
      atualizado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id, id),
      FOREIGN KEY (empresa_id, ordem_id) REFERENCES ordens_servico(empresa_id, id) ON DELETE RESTRICT
    );
    CREATE INDEX despesas_empresa_data_idx ON despesas (empresa_id, data_hora DESC);

    CREATE TABLE garantias (
      empresa_id uuid NOT NULL,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      ordem_id uuid NOT NULL,
      prazo_dias integer NOT NULL CHECK (prazo_dias > 0),
      data_inicio timestamptz NOT NULL,
      data_vencimento timestamptz NOT NULL,
      status text NOT NULL DEFAULT 'VIGENTE' CHECK (status IN ('VIGENTE', 'ACIONADA', 'CANCELADA', 'VENCIDA')),
      criado_em timestamptz NOT NULL DEFAULT now(),
      atualizado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id, id),
      FOREIGN KEY (empresa_id, ordem_id) REFERENCES ordens_servico(empresa_id, id) ON DELETE RESTRICT,
      UNIQUE (empresa_id, ordem_id),
      CHECK (data_vencimento > data_inicio)
    );
    CREATE INDEX garantias_empresa_vencimento_idx ON garantias (empresa_id, status, data_vencimento);

    CREATE TABLE auditoria_admin (
      id bigserial PRIMARY KEY,
      ator_usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
      acao text NOT NULL CHECK (btrim(acao) <> ''),
      alvo_tipo text NOT NULL CHECK (btrim(alvo_tipo) <> ''),
      alvo_id text NOT NULL CHECK (btrim(alvo_id) <> ''),
      detalhes jsonb NOT NULL DEFAULT '{}'::jsonb,
      ip_hash char(64),
      criado_em timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX auditoria_admin_data_idx ON auditoria_admin (criado_em DESC);

    CREATE FUNCTION impedir_alteracao_auditoria() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'O historico administrativo e somente leitura';
    END;
    $$;
    CREATE TRIGGER auditoria_admin_somente_append
      BEFORE UPDATE OR DELETE ON auditoria_admin
      FOR EACH ROW EXECUTE FUNCTION impedir_alteracao_auditoria();

    CREATE TABLE previews_importacao (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
      hash_backup char(64) NOT NULL,
      versao_origem integer NOT NULL,
      resumo jsonb NOT NULL,
      dados_validados jsonb NOT NULL,
      expira_em timestamptz NOT NULL,
      consumido_em timestamptz,
      criado_em timestamptz NOT NULL DEFAULT now(),
      CHECK (expira_em > criado_em)
    );
    CREATE INDEX previews_importacao_empresa_idx ON previews_importacao (empresa_id, expira_em);

    CREATE TABLE importacoes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
      hash_backup char(64) NOT NULL,
      versao_origem integer NOT NULL,
      resumo jsonb NOT NULL,
      inconsistencias jsonb NOT NULL DEFAULT '[]'::jsonb,
      criado_em timestamptz NOT NULL DEFAULT now(),
      UNIQUE (empresa_id, hash_backup)
    );

    CREATE TABLE mapeamentos_importacao (
      empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
      tipo text NOT NULL,
      id_origem text NOT NULL,
      id_destino uuid NOT NULL,
      hash_registro char(64) NOT NULL,
      importacao_id uuid NOT NULL REFERENCES importacoes(id) ON DELETE RESTRICT,
      criado_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id, tipo, id_origem)
    );
  `);
}

export async function down(pgm) {
  pgm.sql(`
    DROP TABLE IF EXISTS mapeamentos_importacao;
    DROP TABLE IF EXISTS importacoes;
    DROP TABLE IF EXISTS previews_importacao;
    DROP TRIGGER IF EXISTS auditoria_admin_somente_append ON auditoria_admin;
    DROP FUNCTION IF EXISTS impedir_alteracao_auditoria();
    DROP TABLE IF EXISTS auditoria_admin;
    DROP TABLE IF EXISTS garantias;
    DROP TABLE IF EXISTS despesas;
    DROP TABLE IF EXISTS recebimentos;
    DROP TABLE IF EXISTS itens_ordem;
    DROP TABLE IF EXISTS ordens_servico;
    DROP TABLE IF EXISTS pecas;
    DROP TABLE IF EXISTS clientes;
    DROP TABLE IF EXISTS sessoes_usuario;
    DROP TABLE IF EXISTS user_sessions;
    DROP TABLE IF EXISTS limites_autenticacao;
    DROP TABLE IF EXISTS tokens_autenticacao;
    DROP TABLE IF EXISTS configuracoes_empresa;
    DROP TABLE IF EXISTS usuarios_empresas;
    DROP TABLE IF EXISTS empresas;
    DROP TABLE IF EXISTS usuarios;
  `);
}
