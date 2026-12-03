-- CreateEnum
CREATE TYPE "MagazineIssueStatus" AS ENUM ('DRAFT', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "MagazinePageKind" AS ENUM ('PAGE', 'GAME');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'magazine_issue';

-- CreateTable
CREATE TABLE "magazine_issues" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "editorLetter" TEXT,
    "coverKey" TEXT,
    "coverUrl" TEXT,
    "accentColor" TEXT NOT NULL DEFAULT '#6b4a2f',
    "pdfKey" TEXT,
    "status" "MagazineIssueStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "magazine_issues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "magazine_pages" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "imageKey" TEXT,
    "imageUrl" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "section" TEXT,
    "title" TEXT,
    "summary" TEXT,
    "kind" "MagazinePageKind" NOT NULL DEFAULT 'PAGE',

    CONSTRAINT "magazine_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "magazine_reads" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "lastPage" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "magazine_reads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "magazine_issues_schoolId_status_publishedAt_idx" ON "magazine_issues"("schoolId", "status", "publishedAt");

-- CreateIndex
CREATE INDEX "magazine_issues_createdById_idx" ON "magazine_issues"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "magazine_issues_schoolId_number_key" ON "magazine_issues"("schoolId", "number");

-- CreateIndex
CREATE INDEX "magazine_pages_issueId_order_idx" ON "magazine_pages"("issueId", "order");

-- CreateIndex
CREATE INDEX "magazine_pages_schoolId_idx" ON "magazine_pages"("schoolId");

-- CreateIndex
CREATE INDEX "magazine_reads_schoolId_userId_idx" ON "magazine_reads"("schoolId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "magazine_reads_userId_issueId_key" ON "magazine_reads"("userId", "issueId");

-- AddForeignKey
ALTER TABLE "magazine_issues" ADD CONSTRAINT "magazine_issues_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "magazine_issues" ADD CONSTRAINT "magazine_issues_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "magazine_pages" ADD CONSTRAINT "magazine_pages_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "magazine_pages" ADD CONSTRAINT "magazine_pages_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "magazine_issues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "magazine_reads" ADD CONSTRAINT "magazine_reads_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "magazine_reads" ADD CONSTRAINT "magazine_reads_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "magazine_reads" ADD CONSTRAINT "magazine_reads_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "magazine_issues"("id") ON DELETE CASCADE ON UPDATE CASCADE;
