ALTER TABLE "LiveEvent" ADD COLUMN "privateNotice" TEXT;
ALTER TABLE "LiveQuestion" ADD COLUMN "sourceCode" TEXT, ADD COLUMN "maxSelections" INTEGER,
  ADD COLUMN "unknownOption" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "participantOnly" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX "LiveQuestion_eventId_sourceCode_key" ON "LiveQuestion"("eventId", "sourceCode");
ALTER TABLE "LiveParticipant" ADD COLUMN "profile" JSONB;
ALTER TABLE "LiveQuestion" DROP CONSTRAINT "LiveQuestion_type_check";
ALTER TABLE "LiveQuestion" ADD CONSTRAINT "LiveQuestion_type_check" CHECK (type IN ('choice', 'scale', 'quiz', 'multi'));
