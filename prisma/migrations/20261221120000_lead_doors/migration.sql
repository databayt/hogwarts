-- hogwarts#660/#661: every lead records the door it came through and when it
-- was first answered. Plain and idempotent: safe to run twice, touches nothing
-- else. Take a Neon restore point first. No names, phones, emails, message
-- text or raw IP live in this table.

CREATE TABLE IF NOT EXISTS "lead_doors" (
    "id" TEXT NOT NULL,
    "door" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "campaign" TEXT,
    "source" TEXT,
    "medium" TEXT,
    "page" TEXT,
    "channel" TEXT NOT NULL,
    "code" TEXT,
    "prospectId" TEXT,
    "leadId" TEXT,
    "schoolId" TEXT,
    "companyId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "firstAnsweredAt" TIMESTAMP(3),
    "answeredBy" TEXT,
    "stage" TEXT NOT NULL DEFAULT 'none',

    CONSTRAINT "lead_doors_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "lead_doors_door_createdAt_idx" ON "lead_doors"("door", "createdAt");
CREATE INDEX IF NOT EXISTS "lead_doors_kind_createdAt_idx" ON "lead_doors"("kind", "createdAt");
CREATE INDEX IF NOT EXISTS "lead_doors_kind_firstAnsweredAt_createdAt_idx" ON "lead_doors"("kind", "firstAnsweredAt", "createdAt");
CREATE INDEX IF NOT EXISTS "lead_doors_code_idx" ON "lead_doors"("code");
CREATE INDEX IF NOT EXISTS "lead_doors_prospectId_idx" ON "lead_doors"("prospectId");
CREATE INDEX IF NOT EXISTS "lead_doors_schoolId_idx" ON "lead_doors"("schoolId");
