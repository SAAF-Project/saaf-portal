-- CreateTable
CREATE TABLE "LiveEvent" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "sponsor" TEXT NOT NULL DEFAULT '',
    "ownerUsername" TEXT NOT NULL,
    "operators" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'draft',
    "activeQuestionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiveEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiveQuestion" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "options" JSONB NOT NULL,
    "scaleMin" INTEGER NOT NULL DEFAULT 1,
    "scaleMax" INTEGER NOT NULL DEFAULT 5,
    "correctAnswer" TEXT,
    "answerSource" TEXT NOT NULL DEFAULT '',
    "aiSource" TEXT,
    "aiAnswer" TEXT,
    "aiNonce" TEXT,
    "aiCommitment" TEXT,
    "aiCommittedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'draft',
    "openedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "revealedAt" TIMESTAMP(3),

    CONSTRAINT "LiveQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiveParticipant" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LiveParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiveResponse" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "participantId" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiveResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiveRateWindow" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiveRateWindow_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "LiveEvent_code_key" ON "LiveEvent"("code");

-- CreateIndex
CREATE INDEX "LiveQuestion_eventId_status_idx" ON "LiveQuestion"("eventId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "LiveQuestion_eventId_position_key" ON "LiveQuestion"("eventId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "LiveParticipant_eventId_tokenHash_key" ON "LiveParticipant"("eventId", "tokenHash");

-- CreateIndex
CREATE INDEX "LiveResponse_questionId_value_idx" ON "LiveResponse"("questionId", "value");

-- CreateIndex
CREATE UNIQUE INDEX "LiveResponse_questionId_participantId_key" ON "LiveResponse"("questionId", "participantId");

-- CreateIndex
CREATE INDEX "LiveRateWindow_expiresAt_idx" ON "LiveRateWindow"("expiresAt");

-- AddForeignKey
ALTER TABLE "LiveQuestion" ADD CONSTRAINT "LiveQuestion_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "LiveEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveParticipant" ADD CONSTRAINT "LiveParticipant_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "LiveEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveResponse" ADD CONSTRAINT "LiveResponse_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "LiveQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveResponse" ADD CONSTRAINT "LiveResponse_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "LiveParticipant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Service locks define ordering; constraints also reject invalid direct writes.
ALTER TABLE "LiveEvent" ADD CONSTRAINT "LiveEvent_status_check" CHECK (status IN ('draft', 'live', 'ended'));
ALTER TABLE "LiveQuestion" ADD CONSTRAINT "LiveQuestion_status_check" CHECK (status IN ('draft', 'open', 'closed', 'revealed'));
ALTER TABLE "LiveQuestion" ADD CONSTRAINT "LiveQuestion_type_check" CHECK (type IN ('choice', 'scale', 'quiz'));
ALTER TABLE "LiveQuestion" ADD CONSTRAINT "LiveQuestion_options_check" CHECK (jsonb_typeof(options) = 'array');
CREATE UNIQUE INDEX "LiveQuestion_one_open_per_event" ON "LiveQuestion" ("eventId") WHERE status = 'open';
