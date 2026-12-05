-- Support inbox: one row per feedback item from any door. Additive only.

-- CreateEnum
CREATE TYPE "SupportDoor" AS ENUM ('REPORT', 'CHATBOT', 'WHATSAPP');

-- CreateEnum
CREATE TYPE "SupportItemStatus" AS ENUM ('NEW', 'READ', 'GUIDE', 'CHANGE', 'DONE');

-- CreateTable
CREATE TABLE "support_items" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT,
    "door" "SupportDoor" NOT NULL,
    "senderRole" TEXT,
    "lang" TEXT,
    "text" TEXT NOT NULL,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "status" "SupportItemStatus" NOT NULL DEFAULT 'NEW',
    "caseId" TEXT,
    "issueNumber" INTEGER,
    "sourceRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "support_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "support_items_status_createdAt_idx" ON "support_items"("status", "createdAt");

-- CreateIndex
CREATE INDEX "support_items_updatedAt_idx" ON "support_items"("updatedAt");

-- CreateIndex
CREATE INDEX "support_items_schoolId_idx" ON "support_items"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "support_items_door_sourceRef_key" ON "support_items"("door", "sourceRef");

-- AddForeignKey
ALTER TABLE "support_items" ADD CONSTRAINT "support_items_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE SET NULL ON UPDATE CASCADE;
