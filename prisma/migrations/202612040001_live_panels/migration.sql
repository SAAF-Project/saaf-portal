-- Panel intake is independent of the question currently on stage.
ALTER TABLE "LiveEvent" ADD COLUMN "activePanelKey" TEXT;
ALTER TABLE "LiveEvent" ADD COLUMN "showResults" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "LiveQuestion" ADD COLUMN "panelKey" TEXT;
DROP INDEX "LiveQuestion_one_open_per_event";
CREATE UNIQUE INDEX "LiveQuestion_one_open_legacy_per_event"
  ON "LiveQuestion" ("eventId") WHERE status = 'open' AND "panelKey" IS NULL;
CREATE INDEX "LiveQuestion_eventId_panelKey_idx" ON "LiveQuestion" ("eventId", "panelKey");
ALTER TABLE "LiveQuestion" ADD CONSTRAINT "LiveQuestion_panel_type_check"
  CHECK ("panelKey" IS NULL OR (NOT "participantOnly" AND type IN ('choice', 'scale')));
