-- Résultats visibles avant d'avoir voté (décision 048) : une option du sondage,
-- activée par défaut - les sondages existants gardent leur comportement.

-- AlterTable
ALTER TABLE "poll" ADD COLUMN     "results_before_vote" BOOLEAN NOT NULL DEFAULT true;
