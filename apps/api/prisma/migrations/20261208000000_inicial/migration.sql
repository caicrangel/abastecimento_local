-- CreateEnum
CREATE TYPE "Perfil" AS ENUM ('ADMIN', 'ABASTECEDOR');

-- CreateEnum
CREATE TYPE "TipoVeiculo" AS ENUM ('ONIBUS', 'APOIO', 'MAQUINA');

-- CreateEnum
CREATE TYPE "StatusMovimento" AS ENUM ('ABERTO', 'FECHADO');

-- CreateEnum
CREATE TYPE "Situacao" AS ENUM ('PENDENTE', 'ABASTECIDO', 'NAO_ABASTECIDO');

-- CreateTable
CREATE TABLE "usuarios" (
    "id" UUID NOT NULL,
    "nome" TEXT NOT NULL,
    "login" TEXT NOT NULL,
    "senha_hash" TEXT NOT NULL,
    "perfil" "Perfil" NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "trocar_senha" BOOLEAN NOT NULL DEFAULT true,
    "ultimo_acesso" TIMESTAMPTZ(6),
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usuarios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessoes" (
    "id" TEXT NOT NULL,
    "usuario_id" UUID NOT NULL,
    "expira_em" TIMESTAMPTZ(6) NOT NULL,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "user_agent" TEXT,
    "ip" TEXT,

    CONSTRAINT "sessoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "veiculos" (
    "id" UUID NOT NULL,
    "numero_ordem" TEXT NOT NULL,
    "placa" TEXT,
    "tipo" "TipoVeiculo" NOT NULL,
    "modelo" TEXT,
    "tanque_diesel_l" DECIMAL(6,1) NOT NULL,
    "tanque_arla_l" DECIMAL(5,1),
    "usa_roleta" BOOLEAN NOT NULL,
    "usa_arla" BOOLEAN NOT NULL,
    "abastecimento_diario_obrigatorio" BOOLEAN NOT NULL DEFAULT false,
    "controla_pendencia" BOOLEAN NOT NULL DEFAULT true,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "observacao" TEXT,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "veiculos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "movimentos" (
    "id" UUID NOT NULL,
    "data_referencia" DATE NOT NULL,
    "status" "StatusMovimento" NOT NULL,
    "aberto_em" TIMESTAMPTZ(6) NOT NULL,
    "aberto_por" UUID NOT NULL,
    "fechado_automaticamente" BOOLEAN NOT NULL DEFAULT false,
    "fechado_em" TIMESTAMPTZ(6),
    "fechado_por" UUID,
    "observacao" TEXT,

    CONSTRAINT "movimentos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "movimento_veiculos" (
    "id" UUID NOT NULL,
    "movimento_id" UUID NOT NULL,
    "veiculo_id" UUID NOT NULL,
    "situacao" "Situacao" NOT NULL,
    "na_lista" BOOLEAN NOT NULL DEFAULT true,
    "motivo_id" UUID,
    "observacao" TEXT,
    "ciencia_por" UUID,
    "ciencia_em" TIMESTAMPTZ(6),
    "ciencia_texto" TEXT,
    "lote_id" UUID,
    "roleta" BIGINT,
    "roleta_anterior" BIGINT,
    "passageiros" INTEGER,
    "movimentos_acumulados" INTEGER,
    "roleta_nao_lida_motivo" TEXT,
    "roleta_flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "roleta_lida_por" UUID,
    "roleta_lida_em" TIMESTAMPTZ(6),
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_por" UUID,

    CONSTRAINT "movimento_veiculos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "abastecimentos" (
    "id" UUID NOT NULL,
    "client_uuid" UUID NOT NULL,
    "movimento_id" UUID NOT NULL,
    "veiculo_id" UUID NOT NULL,
    "usuario_id" UUID NOT NULL,
    "arla_l" DECIMAL(5,1),
    "diesel_l" DECIMAL(6,1) NOT NULL,
    "odometro_km" INTEGER,
    "foto_path" TEXT NOT NULL,
    "foto_bytes" INTEGER,
    "registrado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "registrado_em_aparelho" TIMESTAMPTZ(6),
    "flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "justificativa" TEXT,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "abastecimentos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "motivos_nao_abastecimento" (
    "id" UUID NOT NULL,
    "descricao" TEXT NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "ordem" INTEGER NOT NULL DEFAULT 0,
    "sistema" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "motivos_nao_abastecimento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auditoria" (
    "id" BIGSERIAL NOT NULL,
    "entidade" TEXT NOT NULL,
    "entidade_id" UUID,
    "acao" TEXT NOT NULL,
    "antes" JSONB,
    "depois" JSONB,
    "justificativa" TEXT,
    "usuario_id" UUID,
    "em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auditoria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "configuracoes" (
    "chave" TEXT NOT NULL,
    "valor" JSONB NOT NULL,
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_por" UUID,

    CONSTRAINT "configuracoes_pkey" PRIMARY KEY ("chave")
);

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_login_key" ON "usuarios"("login");

-- CreateIndex
CREATE INDEX "sessoes_usuario_id_idx" ON "sessoes"("usuario_id");

-- CreateIndex
CREATE UNIQUE INDEX "veiculos_numero_ordem_key" ON "veiculos"("numero_ordem");

-- CreateIndex
CREATE UNIQUE INDEX "movimentos_data_referencia_key" ON "movimentos"("data_referencia");

-- CreateIndex
CREATE INDEX "movimento_veiculos_movimento_id_situacao_idx" ON "movimento_veiculos"("movimento_id", "situacao");

-- CreateIndex
CREATE INDEX "movimento_veiculos_veiculo_id_idx" ON "movimento_veiculos"("veiculo_id");

-- CreateIndex
CREATE UNIQUE INDEX "movimento_veiculos_movimento_id_veiculo_id_key" ON "movimento_veiculos"("movimento_id", "veiculo_id");

-- CreateIndex
CREATE UNIQUE INDEX "abastecimentos_client_uuid_key" ON "abastecimentos"("client_uuid");

-- CreateIndex
CREATE INDEX "abastecimentos_veiculo_id_registrado_em_idx" ON "abastecimentos"("veiculo_id", "registrado_em" DESC);

-- CreateIndex
CREATE INDEX "abastecimentos_movimento_id_idx" ON "abastecimentos"("movimento_id");

-- CreateIndex
CREATE UNIQUE INDEX "abastecimentos_movimento_id_veiculo_id_key" ON "abastecimentos"("movimento_id", "veiculo_id");

-- CreateIndex
CREATE UNIQUE INDEX "motivos_nao_abastecimento_descricao_key" ON "motivos_nao_abastecimento"("descricao");

-- CreateIndex
CREATE INDEX "auditoria_entidade_entidade_id_idx" ON "auditoria"("entidade", "entidade_id");

-- CreateIndex
CREATE INDEX "auditoria_em_idx" ON "auditoria"("em");

-- AddForeignKey
ALTER TABLE "sessoes" ADD CONSTRAINT "sessoes_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimentos" ADD CONSTRAINT "movimentos_aberto_por_fkey" FOREIGN KEY ("aberto_por") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimentos" ADD CONSTRAINT "movimentos_fechado_por_fkey" FOREIGN KEY ("fechado_por") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimento_veiculos" ADD CONSTRAINT "movimento_veiculos_movimento_id_fkey" FOREIGN KEY ("movimento_id") REFERENCES "movimentos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimento_veiculos" ADD CONSTRAINT "movimento_veiculos_veiculo_id_fkey" FOREIGN KEY ("veiculo_id") REFERENCES "veiculos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimento_veiculos" ADD CONSTRAINT "movimento_veiculos_motivo_id_fkey" FOREIGN KEY ("motivo_id") REFERENCES "motivos_nao_abastecimento"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimento_veiculos" ADD CONSTRAINT "movimento_veiculos_ciencia_por_fkey" FOREIGN KEY ("ciencia_por") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "abastecimentos" ADD CONSTRAINT "abastecimentos_movimento_id_fkey" FOREIGN KEY ("movimento_id") REFERENCES "movimentos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "abastecimentos" ADD CONSTRAINT "abastecimentos_veiculo_id_fkey" FOREIGN KEY ("veiculo_id") REFERENCES "veiculos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "abastecimentos" ADD CONSTRAINT "abastecimentos_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ===== Regras que o Prisma não declara no schema =====

-- Só um movimento ABERTO por vez (RN-01 / seção 10)
CREATE UNIQUE INDEX "movimentos_um_aberto" ON "movimentos" ("status") WHERE "status" = 'ABERTO';

-- NÃO ABASTECIDO exige motivo e ciência (RN-09)
ALTER TABLE "movimento_veiculos" ADD CONSTRAINT "mv_nao_abastecido_ciencia"
  CHECK ("situacao" <> 'NAO_ABASTECIDO' OR ("motivo_id" IS NOT NULL AND "ciencia_por" IS NOT NULL AND "ciencia_em" IS NOT NULL));

-- Valores não negativos
ALTER TABLE "abastecimentos" ADD CONSTRAINT "abast_diesel_positivo" CHECK ("diesel_l" > 0);
ALTER TABLE "abastecimentos" ADD CONSTRAINT "abast_arla_nao_negativo" CHECK ("arla_l" IS NULL OR "arla_l" >= 0);
ALTER TABLE "movimento_veiculos" ADD CONSTRAINT "mv_roleta_nao_negativa" CHECK ("roleta" IS NULL OR "roleta" >= 0);

-- Motivos padrão de não abastecimento (editáveis em Configurações)
INSERT INTO "motivos_nao_abastecimento" ("id", "descricao", "ordem", "sistema", "ativo") VALUES
  (gen_random_uuid(), 'Manutenção', 1, false, true),
  (gen_random_uuid(), 'Reserva', 2, false, true),
  (gen_random_uuid(), 'Avaria/Acidente', 3, false, true),
  (gen_random_uuid(), 'Recolhido sem abastecer', 4, false, true),
  (gen_random_uuid(), 'Não informado', 5, false, true),
  (gen_random_uuid(), 'Outro', 6, false, true),
  (gen_random_uuid(), 'Lançamento excluído', 99, true, true);
