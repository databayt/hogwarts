-- Support reply: an approved answer reaches the person through the door they
-- used. Additive only.

-- AlterTable
ALTER TABLE "support_items" ADD COLUMN "userId" TEXT,
ADD COLUMN "reply" TEXT,
ADD COLUMN "repliedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "support_items_userId_idx" ON "support_items"("userId");

-- AddForeignKey
ALTER TABLE "support_items" ADD CONSTRAINT "support_items_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
