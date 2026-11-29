-- Support entries: a solved support case that goes live at once (chatbot +
-- help center read it at runtime). Additive and idempotent; applied by hand
-- (no _prisma_migrations table in production).

DO $$
BEGIN
  CREATE TYPE "SupportEntryStatus" AS ENUM ('LIVE', 'RETIRED', 'PROMOTED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "support_entries" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT,
  "guideSlug" TEXT,
  "symptom" VARCHAR(300) NOT NULL,
  "keywords" TEXT[],
  "answerAr" TEXT NOT NULL,
  "answerEn" TEXT NOT NULL,
  "source" VARCHAR(200),
  "status" "SupportEntryStatus" NOT NULL DEFAULT 'LIVE',
  "createdBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "promotedAt" TIMESTAMP(3),
  CONSTRAINT "support_entries_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "support_entries_status_schoolId_idx"
  ON "support_entries"("status", "schoolId");
