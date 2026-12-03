-- Migração manual: aditivo à OS (2026-12-03).
--
-- O aditivo passa a ser um evento da própria OS (nº, data, documento, prazo) que inclui itens novos,
-- acrescenta quantidade a itens existentes e suprime. Os totais ficam no item:
--   "quantidadeAcrescida": soma dos acréscimos (cem-milésimos); "quantidade" segue sendo a original;
--   "aditivo_id": aditivo que incluiu o item (nulo = item da OS original).
-- "OrdemServicoAditivoItem" guarda o que cada aditivo fez em cada item (histórico).
-- Quantidade efetiva = quantidade + acrescida − suprimida.
--
-- Só acrescenta; rodar no Supabase antes do deploy do código.

BEGIN;

CREATE TYPE "AditivoItemTipo" AS ENUM ('INCLUSAO', 'ACRESCIMO', 'SUPRESSAO');

ALTER TABLE "OrdemServicoItem"
  ADD COLUMN "aditivo_id" TEXT,
  ADD COLUMN "quantidadeAcrescida" BIGINT NOT NULL DEFAULT 0;

CREATE TABLE "OrdemServicoAditivo" (
    "id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "dataAssinatura" TIMESTAMP(3) NOT NULL,
    "documento" TEXT NOT NULL,
    "observacao" TEXT,
    "prazoAcrescidoDias" INTEGER NOT NULL DEFAULT 0,
    "valorAcrescido" INTEGER NOT NULL DEFAULT 0,
    "valorSuprimido" INTEGER NOT NULL DEFAULT 0,
    "vinculosAntes" JSONB,
    "autor_id" TEXT,
    "autorNome" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ordemServico_id" TEXT NOT NULL,

    CONSTRAINT "OrdemServicoAditivo_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OrdemServicoAditivoItem" (
    "id" TEXT NOT NULL,
    "tipo" "AditivoItemTipo" NOT NULL,
    "quantidade" BIGINT NOT NULL,
    "aditivo_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,

    CONSTRAINT "OrdemServicoAditivoItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrdemServicoAditivo_ordemServico_id_numero_key" ON "OrdemServicoAditivo"("ordemServico_id", "numero");
CREATE INDEX "OrdemServicoAditivoItem_item_id_idx" ON "OrdemServicoAditivoItem"("item_id");
CREATE UNIQUE INDEX "OrdemServicoAditivoItem_aditivo_id_item_id_key" ON "OrdemServicoAditivoItem"("aditivo_id", "item_id");
CREATE INDEX "OrdemServicoItem_aditivo_id_idx" ON "OrdemServicoItem"("aditivo_id");

ALTER TABLE "OrdemServicoItem" ADD CONSTRAINT "OrdemServicoItem_aditivo_id_fkey" FOREIGN KEY ("aditivo_id") REFERENCES "OrdemServicoAditivo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrdemServicoAditivo" ADD CONSTRAINT "OrdemServicoAditivo_ordemServico_id_fkey" FOREIGN KEY ("ordemServico_id") REFERENCES "OrdemServico"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrdemServicoAditivoItem" ADD CONSTRAINT "OrdemServicoAditivoItem_aditivo_id_fkey" FOREIGN KEY ("aditivo_id") REFERENCES "OrdemServicoAditivo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrdemServicoAditivoItem" ADD CONSTRAINT "OrdemServicoAditivoItem_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "OrdemServicoItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
