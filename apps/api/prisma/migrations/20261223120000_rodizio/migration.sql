-- Rodízio dos campos criados: o dia de cada veículo no ciclo
CREATE TABLE "rodizio_veiculos" (
    "campo_id" TEXT NOT NULL,
    "veiculo_id" UUID NOT NULL,
    "slot" INTEGER NOT NULL,
    "atribuido_em" DATE NOT NULL,
    CONSTRAINT "rodizio_veiculos_pkey" PRIMARY KEY ("campo_id","veiculo_id")
);
CREATE INDEX "rodizio_veiculos_veiculo_id_idx" ON "rodizio_veiculos"("veiculo_id");
ALTER TABLE "rodizio_veiculos" ADD CONSTRAINT "rodizio_veiculos_veiculo_id_fkey" FOREIGN KEY ("veiculo_id") REFERENCES "veiculos"("id") ON DELETE CASCADE ON UPDATE CASCADE;
