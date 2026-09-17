export const shorthands = undefined;
export async function up(pgm) { pgm.sql(`
  ALTER TABLE configuracoes_empresa ADD COLUMN controle_estoque_ativo boolean NOT NULL DEFAULT false;
  ALTER TABLE itens_ordem ADD COLUMN custo_estoque_centavos bigint;
  ALTER TABLE movimentacoes_estoque DROP CONSTRAINT movimentacoes_estoque_tipo_check;
  ALTER TABLE movimentacoes_estoque ADD CONSTRAINT movimentacoes_estoque_tipo_check CHECK(tipo IN ('ENTRADA_COMPRA','ESTORNO_COMPRA','REGULARIZACAO_INICIAL','CONSUMO_OS','DEVOLUCAO_OS'));
  ALTER TABLE movimentacoes_estoque ALTER COLUMN compra_id DROP NOT NULL;
  ALTER TABLE movimentacoes_estoque ALTER COLUMN item_compra_id DROP NOT NULL;
  ALTER TABLE movimentacoes_estoque ADD COLUMN ordem_id uuid;
  ALTER TABLE movimentacoes_estoque ADD CONSTRAINT movimentacoes_estoque_ordem_fk FOREIGN KEY(empresa_id,ordem_id) REFERENCES ordens_servico(empresa_id,id) ON DELETE RESTRICT;
  ALTER TABLE movimentacoes_estoque ALTER COLUMN custo_unitario_centavos DROP NOT NULL;
  ALTER TABLE movimentacoes_estoque DROP CONSTRAINT movimentacoes_estoque_custo_unitario_centavos_check;
  ALTER TABLE movimentacoes_estoque ADD CONSTRAINT movimentacoes_estoque_custo_unitario_centavos_check CHECK(custo_unitario_centavos IS NULL OR custo_unitario_centavos>0);
  CREATE TABLE reservas_estoque (
    empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
    id uuid NOT NULL DEFAULT gen_random_uuid(), ordem_id uuid NOT NULL, produto_id uuid NOT NULL,
    quantidade numeric(15,3) NOT NULL CHECK(quantidade>0), situacao text NOT NULL DEFAULT 'RESERVADA' CHECK(situacao IN('RESERVADA','CONSUMIDA','LIBERADA')),
    criado_em timestamptz NOT NULL DEFAULT now(), atualizado_em timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(empresa_id,id), UNIQUE(empresa_id,ordem_id,produto_id),
    FOREIGN KEY(empresa_id,ordem_id) REFERENCES ordens_servico(empresa_id,id) ON DELETE RESTRICT,
    FOREIGN KEY(empresa_id,produto_id) REFERENCES pecas(empresa_id,id) ON DELETE RESTRICT
  );
  CREATE TABLE devolucoes_estoque (
    empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,id uuid NOT NULL DEFAULT gen_random_uuid(),
    reserva_id uuid NOT NULL, quantidade numeric(15,3) NOT NULL CHECK(quantidade>0),motivo text NOT NULL CHECK(btrim(motivo)<>''),data_hora timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(empresa_id,id),FOREIGN KEY(empresa_id,reserva_id) REFERENCES reservas_estoque(empresa_id,id) ON DELETE RESTRICT
  );
  CREATE TABLE regularizacoes_estoque (
    empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,id uuid NOT NULL DEFAULT gen_random_uuid(),produto_id uuid NOT NULL,
    quantidade numeric(15,3) NOT NULL CHECK(quantidade>0),custo_unitario_centavos bigint, motivo text NOT NULL CHECK(btrim(motivo)<>''),responsavel_id uuid NOT NULL,data_hora timestamptz NOT NULL DEFAULT now(),chave_idempotencia text,
    PRIMARY KEY(empresa_id,id),UNIQUE(empresa_id,chave_idempotencia),FOREIGN KEY(empresa_id,produto_id) REFERENCES pecas(empresa_id,id) ON DELETE RESTRICT,FOREIGN KEY(responsavel_id) REFERENCES usuarios(id) ON DELETE RESTRICT
  );
`); }
export async function down(pgm) { pgm.sql(`DROP TABLE IF EXISTS regularizacoes_estoque; DROP TABLE IF EXISTS devolucoes_estoque; DROP TABLE IF EXISTS reservas_estoque; ALTER TABLE movimentacoes_estoque DROP CONSTRAINT IF EXISTS movimentacoes_estoque_ordem_fk; ALTER TABLE movimentacoes_estoque DROP COLUMN IF EXISTS ordem_id; ALTER TABLE movimentacoes_estoque DROP CONSTRAINT IF EXISTS movimentacoes_estoque_custo_unitario_centavos_check; ALTER TABLE movimentacoes_estoque ADD CONSTRAINT movimentacoes_estoque_custo_unitario_centavos_check CHECK(custo_unitario_centavos>0); ALTER TABLE movimentacoes_estoque ALTER COLUMN custo_unitario_centavos SET NOT NULL; ALTER TABLE movimentacoes_estoque DROP CONSTRAINT IF EXISTS movimentacoes_estoque_tipo_check; ALTER TABLE movimentacoes_estoque ADD CONSTRAINT movimentacoes_estoque_tipo_check CHECK(tipo IN ('ENTRADA_COMPRA','ESTORNO_COMPRA')); ALTER TABLE movimentacoes_estoque ALTER COLUMN compra_id SET NOT NULL; ALTER TABLE movimentacoes_estoque ALTER COLUMN item_compra_id SET NOT NULL; ALTER TABLE itens_ordem DROP COLUMN IF EXISTS custo_estoque_centavos; ALTER TABLE configuracoes_empresa DROP COLUMN IF EXISTS controle_estoque_ativo;`); }
