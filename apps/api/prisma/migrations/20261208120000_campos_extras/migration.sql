-- Campos extras do lançamento (configurados pelo admin)
ALTER TABLE "abastecimentos" ADD COLUMN "extras" JSONB NOT NULL DEFAULT '{}';
