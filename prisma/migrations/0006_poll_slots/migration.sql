-- Choix d'horaires (spécification 003, décision 050) : un jour proposé peut
-- porter des horaires, et l'on vote alors pour un horaire. Un jour sans
-- horaire reste un jour entier : aucune ligne existante ne change de sens.

-- CreateTable
CREATE TABLE "poll_slot" (
    "id" UUID NOT NULL,
    "poll_day_id" UUID NOT NULL,
    "start_minute" SMALLINT NOT NULL,
    "duration_minutes" SMALLINT,

    CONSTRAINT "poll_slot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "poll_slot_poll_day_id_start_minute_key" ON "poll_slot"("poll_day_id", "start_minute");

-- CreateIndex
CREATE UNIQUE INDEX "poll_slot_poll_day_id_id_key" ON "poll_slot"("poll_day_id", "id");

-- AddForeignKey
ALTER TABLE "poll_slot" ADD CONSTRAINT "poll_slot_poll_day_id_fkey" FOREIGN KEY ("poll_day_id") REFERENCES "poll_day"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
-- Une réponse peut porter plusieurs votes le même jour, un par horaire : la
-- clé (response_id, poll_day_id) laisse la place à un identifiant propre. Les
-- votes existants en reçoivent un ; la valeur par défaut ne sert qu'à cela.
ALTER TABLE "vote" DROP CONSTRAINT "vote_pkey",
ADD COLUMN     "id" UUID NOT NULL DEFAULT gen_random_uuid(),
ADD COLUMN     "poll_slot_id" UUID,
ADD CONSTRAINT "vote_pkey" PRIMARY KEY ("id");
ALTER TABLE "vote" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
-- De même pour les dates retenues : deux horaires du même jour peuvent l'être.
ALTER TABLE "retained_day" DROP CONSTRAINT "retained_day_pkey",
ADD COLUMN     "id" UUID NOT NULL DEFAULT gen_random_uuid(),
ADD COLUMN     "poll_slot_id" UUID,
ADD CONSTRAINT "retained_day_pkey" PRIMARY KEY ("id");
ALTER TABLE "retained_day" ALTER COLUMN "id" DROP DEFAULT;

-- CreateIndex
CREATE INDEX "vote_poll_slot_id_idx" ON "vote"("poll_slot_id");

-- AddForeignKey
ALTER TABLE "vote" ADD CONSTRAINT "vote_poll_day_id_poll_slot_id_fkey" FOREIGN KEY ("poll_day_id", "poll_slot_id") REFERENCES "poll_slot"("poll_day_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "retained_day" ADD CONSTRAINT "retained_day_poll_day_id_poll_slot_id_fkey" FOREIGN KEY ("poll_day_id", "poll_slot_id") REFERENCES "poll_slot"("poll_day_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- ---------------------------------------------------------------------------
-- Contraintes que Prisma ne sait pas déclarer (data-model.md).
-- ---------------------------------------------------------------------------

-- Une heure de début tient dans une journée ; une durée, quand il y en a une,
-- va de cinq minutes à vingt-quatre heures.
ALTER TABLE "poll_slot" ADD CONSTRAINT "poll_slot_start_minute_check"
  CHECK ("start_minute" BETWEEN 0 AND 1439);
ALTER TABLE "poll_slot" ADD CONSTRAINT "poll_slot_duration_minutes_check"
  CHECK ("duration_minutes" IS NULL OR "duration_minutes" BETWEEN 5 AND 1440);

-- L'unicité qu'assurait la clé primaire, en deux moitiés : un seul vote de
-- jour entier par réponse et par jour, un seul vote par réponse et par horaire.
CREATE UNIQUE INDEX "vote_response_day_whole_key" ON "vote"("response_id", "poll_day_id")
  WHERE "poll_slot_id" IS NULL;
CREATE UNIQUE INDEX "vote_response_slot_key" ON "vote"("response_id", "poll_slot_id")
  WHERE "poll_slot_id" IS NOT NULL;

-- De même : un jour entier retenu une fois, un horaire retenu une fois.
CREATE UNIQUE INDEX "retained_day_poll_day_whole_key" ON "retained_day"("poll_id", "poll_day_id")
  WHERE "poll_slot_id" IS NULL;
CREATE UNIQUE INDEX "retained_day_poll_slot_key" ON "retained_day"("poll_id", "poll_slot_id")
  WHERE "poll_slot_id" IS NOT NULL;

-- Un vote et une date retenue protègent leur horaire, comme ils protègent
-- leur jour (décision 027) : les clés sont différées, pour que la cascade d'un
-- sondage ou d'un compte supprimé passe, et qu'un retrait direct d'un horaire
-- coché ou retenu reste refusé à la validation.
ALTER TABLE "vote" ALTER CONSTRAINT "vote_poll_day_id_poll_slot_id_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "retained_day" ALTER CONSTRAINT "retained_day_poll_day_id_poll_slot_id_fkey" DEFERRABLE INITIALLY DEFERRED;
