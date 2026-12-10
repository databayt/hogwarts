-- CreateTable
CREATE TABLE "sales_line" (
    "id" TEXT NOT NULL DEFAULT 'main',
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "dailyCap" INTEGER NOT NULL DEFAULT 10,
    "quietStart" TEXT NOT NULL DEFAULT '09:00',
    "quietEnd" TEXT NOT NULL DEFAULT '20:00',
    "tz" TEXT NOT NULL DEFAULT 'Africa/Khartoum',
    "stoppedWaves" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "instance" TEXT NOT NULL DEFAULT 'balqalam-sales',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_chats" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "lid" TEXT,
    "companyId" TEXT,
    "wave" TEXT,
    "mode" TEXT NOT NULL DEFAULT 'agent',
    "stage" TEXT NOT NULL DEFAULT 'new',
    "qualify" JSONB NOT NULL DEFAULT '{}',
    "optedOut" BOOLEAN NOT NULL DEFAULT false,
    "lastAt" TIMESTAMP(3),
    "lastFrom" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_chats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_messages" (
    "id" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "evolutionId" TEXT,
    "text" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'sent',
    "by" TEXT NOT NULL,
    "bodyHash" TEXT,
    "touch" INTEGER,
    "claimToken" TEXT,
    "claimedAt" TIMESTAMP(3),
    "settledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sales_chats_phone_key" ON "sales_chats"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "sales_chats_lid_key" ON "sales_chats"("lid");

-- CreateIndex
CREATE INDEX "sales_chats_companyId_idx" ON "sales_chats"("companyId");

-- CreateIndex
CREATE INDEX "sales_chats_wave_idx" ON "sales_chats"("wave");

-- CreateIndex
CREATE UNIQUE INDEX "sales_messages_evolutionId_key" ON "sales_messages"("evolutionId");

-- CreateIndex
CREATE INDEX "sales_messages_chatId_createdAt_idx" ON "sales_messages"("chatId", "createdAt");

-- CreateIndex
CREATE INDEX "sales_messages_chatId_bodyHash_idx" ON "sales_messages"("chatId", "bodyHash");

-- CreateIndex
CREATE INDEX "sales_messages_direction_settledAt_idx" ON "sales_messages"("direction", "settledAt");

-- AddForeignKey
ALTER TABLE "sales_messages" ADD CONSTRAINT "sales_messages_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "sales_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;

