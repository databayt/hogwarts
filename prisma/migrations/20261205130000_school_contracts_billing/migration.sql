-- School contracts + manual-transfer billing lane (#565). Additive only:
-- stripeInvoiceId becomes nullable, new nullable columns, two new tables.

-- AlterTable
ALTER TABLE "Receipt" ADD COLUMN     "confirmedById" TEXT,
ADD COLUMN     "method" TEXT,
ADD COLUMN     "number" TEXT,
ADD COLUMN     "paidAt" TIMESTAMP(3),
ADD COLUMN     "pdfUrl" TEXT;

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "contractId" TEXT,
ADD COLUMN     "dueAt" TIMESTAMP(3),
ADD COLUMN     "instalment" INTEGER,
ADD COLUMN     "instalments" INTEGER,
ADD COLUMN     "method" TEXT NOT NULL DEFAULT 'stripe',
ADD COLUMN     "number" TEXT,
ADD COLUMN     "pdfUrl" TEXT,
ADD COLUMN     "sentAt" TIMESTAMP(3),
ALTER COLUMN "stripeInvoiceId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "school_contracts" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "students" INTEGER NOT NULL,
    "market" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "yearlyTotal" INTEGER NOT NULL,
    "trialMonths" INTEGER NOT NULL DEFAULT 1,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "billingStart" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "sentAt" TIMESTAMP(3),
    "signedAt" TIMESTAMP(3),
    "signedFileUrl" TEXT,
    "crmCompanyId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "school_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_sequences" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "last" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "billing_sequences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "school_contracts_schoolId_idx" ON "school_contracts"("schoolId");

-- CreateIndex
CREATE INDEX "school_contracts_status_idx" ON "school_contracts"("status");

-- CreateIndex
CREATE UNIQUE INDEX "billing_sequences_kind_year_key" ON "billing_sequences"("kind", "year");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_number_key" ON "Receipt"("number");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_number_key" ON "invoices"("number");

-- CreateIndex
CREATE INDEX "invoices_contractId_idx" ON "invoices"("contractId");

-- AddForeignKey
ALTER TABLE "school_contracts" ADD CONSTRAINT "school_contracts_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "school_contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

