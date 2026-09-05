# Diagrama do banco de dados do BloquinhoApp

Este documento representa o schema criado pelas migrations `001_initial` e `002_app_permissions`.

## Visão geral

```mermaid
flowchart LR
  U[Usuários] --> UE[Vínculos usuário–empresa]
  E[Empresas] --> UE
  E --> C[Clientes]
  E --> P[Peças]
  C --> OS[Ordens de serviço]
  P --> IO[Itens da ordem]
  OS --> IO
  OS --> R[Recebimentos]
  OS --> D[Despesas]
  OS --> G[Garantias]
  U --> A[Autenticação e sessões]
  U --> AD[Auditoria administrativa]
  E --> I[Importações]
  U --> I
```

O centro do modelo é `empresas`. Cada registro operacional carrega `empresa_id`, e as chaves estrangeiras compostas impedem que dados de empresas diferentes sejam relacionados.

## Usuários, empresas e autenticação

```mermaid
erDiagram
  USUARIOS {
    uuid id PK
    text nome
    text email_normalizado UK
    text senha_hash
    timestamptz email_verificado_em
    text situacao
    boolean administrador_sistema
    text mfa_situacao
    text mfa_segredo_selado
    jsonb mfa_recuperacao_hashes
  }

  EMPRESAS {
    uuid id PK
    text nome
    text documento
    text situacao
    integer proximo_numero_os
  }

  USUARIOS_EMPRESAS {
    uuid usuario_id PK,FK
    uuid empresa_id PK,FK
    text papel
    text situacao
  }

  CONFIGURACOES_EMPRESA {
    uuid empresa_id PK,FK
    text nome
    text documento
    text endereco
    text telefone
    text chave_pix
    text imagem_perfil
    text mensagem_feedback
    text termo_garantia
  }

  TOKENS_AUTENTICACAO {
    uuid id PK
    uuid usuario_id FK
    text finalidade
    char_64 token_hash UK
    timestamptz expira_em
    timestamptz usado_em
  }

  USER_SESSIONS {
    varchar sid PK
    json sess
    timestamp expire
  }

  SESSOES_USUARIO {
    varchar sid PK,FK
    uuid usuario_id FK
    timestamptz ultima_atividade_em
    timestamptz expira_absolutamente_em
    timestamptz revogada_em
    char_64 ip_hash
    char_64 user_agent_hash
  }

  LIMITES_AUTENTICACAO {
    char_64 chave_hash PK
    text tipo
    integer tentativas
    timestamptz janela_iniciada_em
    timestamptz bloqueado_ate
  }

  AUDITORIA_ADMIN {
    bigserial id PK
    uuid ator_usuario_id FK
    text acao
    text alvo_tipo
    text alvo_id
    jsonb detalhes
    char_64 ip_hash
    timestamptz criado_em
  }

  USUARIOS ||--o{ USUARIOS_EMPRESAS : possui
  EMPRESAS ||--o{ USUARIOS_EMPRESAS : autoriza
  EMPRESAS ||--o| CONFIGURACOES_EMPRESA : configura
  USUARIOS ||--o{ TOKENS_AUTENTICACAO : recebe
  USER_SESSIONS ||--o| SESSOES_USUARIO : detalha
  USUARIOS ||--o{ SESSOES_USUARIO : autentica
  USUARIOS ||--o{ AUDITORIA_ADMIN : executa
```

`usuarios` representa a identidade que entra no sistema. `empresas` representa a operação proprietária dos dados. `usuarios_empresas` liga as duas entidades e guarda o papel e a situação do acesso.

O administrador global é indicado por `usuarios.administrador_sistema`. Isso não cria vínculo automático com nenhuma empresa. Para acessar dados operacionais, o usuário também precisa existir em `usuarios_empresas`.

Os valores originais de tokens, códigos de recuperação, IPs e agentes do navegador não são guardados diretamente. O banco recebe hashes. A tabela `limites_autenticacao` é independente porque sua chave pode representar uma origem ou uma conta sem expor o valor original.

## Operação e financeiro

```mermaid
erDiagram
  EMPRESAS {
    uuid id PK
    text nome
    text situacao
    integer proximo_numero_os
  }

  CLIENTES {
    uuid empresa_id PK,FK
    uuid id PK
    text nome
    text telefone
    text endereco
  }

  PECAS {
    uuid empresa_id PK,FK
    uuid id PK
    text nome
    text codigo
    text unidade
    bigint custo_centavos
    bigint preco_venda_centavos
  }

  ORDENS_SERVICO {
    uuid empresa_id PK,FK
    uuid id PK
    integer numero_interno UK
    uuid cliente_id FK
    text descricao
    bigint valor_servico_centavos
    bigint valor_total_centavos
    bigint valor_recebido_legado_centavos
    boolean divergencia_historica
    text status
    timestamptz data_abertura
    timestamptz data_conclusao
    integer versao
  }

  ITENS_ORDEM {
    uuid empresa_id PK,FK
    uuid ordem_id PK,FK
    uuid id PK
    uuid peca_id FK
    text nome
    text unidade
    numeric_15_3 quantidade
    bigint custo_unitario_centavos
    bigint valor_unitario_centavos
    bigint subtotal_centavos
    integer posicao
  }

  RECEBIMENTOS {
    uuid empresa_id PK,FK
    uuid id PK
    uuid ordem_id FK
    bigint valor_centavos
    timestamptz data_hora
    text forma_pagamento
    text chave_idempotencia UK
  }

  DESPESAS {
    uuid empresa_id PK,FK
    uuid id PK
    uuid ordem_id FK
    text descricao
    text categoria
    bigint valor_centavos
    timestamptz data_hora
    text forma_pagamento
  }

  GARANTIAS {
    uuid empresa_id PK,FK
    uuid id PK
    uuid ordem_id FK,UK
    integer prazo_dias
    timestamptz data_inicio
    timestamptz data_vencimento
    text status
  }

  EMPRESAS ||--o{ CLIENTES : possui
  EMPRESAS ||--o{ PECAS : possui
  EMPRESAS ||--o{ ORDENS_SERVICO : possui
  EMPRESAS ||--o{ DESPESAS : registra
  CLIENTES ||--o{ ORDENS_SERVICO : solicita
  ORDENS_SERVICO ||--o{ ITENS_ORDEM : contem
  PECAS o|--o{ ITENS_ORDEM : referencia
  ORDENS_SERVICO ||--o{ RECEBIMENTOS : recebe
  ORDENS_SERVICO o|--o{ DESPESAS : origina
  ORDENS_SERVICO ||--o| GARANTIAS : gera
```

As relações operacionais usam `empresa_id` junto com o identificador do recurso:

- Uma OS referencia o cliente por `(empresa_id, cliente_id)`.
- Um item referencia a OS por `(empresa_id, ordem_id)` e a peça por `(empresa_id, peca_id)`.
- Recebimentos, despesas e garantias referenciam a OS por `(empresa_id, ordem_id)`.

Por isso, uma OS da empresa A não consegue apontar para um cliente ou peça da empresa B, mesmo que alguém altere os UUIDs enviados pelo navegador.

Valores monetários são inteiros em centavos. Por exemplo, R$ 400,00 é armazenado como `40000`. Quantidades de material usam `numeric(15,3)`, permitindo valores como `1,500` metro sem depender de ponto flutuante.

O total da OS é preservado em `valor_total_centavos`. O total recebido e o saldo são derivados de `recebimentos` e do campo legado explicitamente registrado; concluir uma OS não significa que ela foi paga.

## Importações de backups

```mermaid
erDiagram
  USUARIOS {
    uuid id PK
    text email_normalizado
  }

  EMPRESAS {
    uuid id PK
    text nome
  }

  PREVIEWS_IMPORTACAO {
    uuid id PK
    uuid empresa_id FK
    uuid usuario_id FK
    char_64 hash_backup
    integer versao_origem
    jsonb resumo
    jsonb dados_validados
    timestamptz expira_em
    timestamptz consumido_em
  }

  IMPORTACOES {
    uuid id PK
    uuid empresa_id FK
    uuid usuario_id FK
    char_64 hash_backup UK
    integer versao_origem
    jsonb resumo
    jsonb inconsistencias
  }

  MAPEAMENTOS_IMPORTACAO {
    uuid empresa_id PK,FK
    text tipo PK
    text id_origem PK
    uuid id_destino
    char_64 hash_registro
    uuid importacao_id FK
  }

  EMPRESAS ||--o{ PREVIEWS_IMPORTACAO : recebe
  USUARIOS ||--o{ PREVIEWS_IMPORTACAO : solicita
  EMPRESAS ||--o{ IMPORTACOES : recebe
  USUARIOS ||--o{ IMPORTACOES : confirma
  EMPRESAS ||--o{ MAPEAMENTOS_IMPORTACAO : isola
  IMPORTACOES ||--o{ MAPEAMENTOS_IMPORTACAO : produz
```

`previews_importacao` guarda temporariamente dados já validados. A confirmação cria uma linha em `importacoes`, e `mapeamentos_importacao` relaciona cada identificador antigo ao UUID criado no banco. As restrições únicas por empresa impedem duplicação silenciosa em reimportações.

## Legenda

- `PK`: chave primária.
- `FK`: chave estrangeira.
- `UK`: restrição única.
- `||`: exatamente um.
- `o|`: zero ou um.
- `o{`: zero ou muitos.
- `timestamptz`: instante com fuso horário.
- `jsonb`: documento JSON validado pela aplicação e armazenado pelo PostgreSQL.

As tabelas `pgmigrations` e estruturas internas do PostgreSQL não aparecem nos diagramas porque servem ao controle das migrations e ao próprio banco, não ao domínio do BloquinhoApp.
