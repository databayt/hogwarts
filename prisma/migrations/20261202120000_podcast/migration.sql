-- CreateEnum
CREATE TYPE "PodcastMediaType" AS ENUM ('AUDIO', 'VIDEO');

-- CreateEnum
CREATE TYPE "PodcastEpisodeStatus" AS ENUM ('DRAFT', 'PUBLISHED');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'podcast_episode';

-- CreateTable
CREATE TABLE "podcast_shows" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "description" TEXT,
    "coverUrl" TEXT,
    "accentColor" TEXT NOT NULL DEFAULT '#6b4a2f',
    "category" TEXT,
    "cadence" TEXT,
    "published" BOOLEAN NOT NULL DEFAULT true,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "podcast_shows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "podcast_episodes" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "showId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "mediaUrl" TEXT NOT NULL,
    "mediaKey" TEXT,
    "mediaType" "PodcastMediaType" NOT NULL DEFAULT 'AUDIO',
    "durationSec" INTEGER NOT NULL DEFAULT 0,
    "coverUrl" TEXT,
    "sizeBytes" BIGINT,
    "status" "PodcastEpisodeStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "podcast_episodes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "podcast_follows" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "showId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "podcast_follows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "podcast_progress" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "episodeId" TEXT NOT NULL,
    "positionSec" INTEGER NOT NULL DEFAULT 0,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "podcast_progress_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "podcast_shows_schoolId_published_order_idx" ON "podcast_shows"("schoolId", "published", "order");

-- CreateIndex
CREATE INDEX "podcast_shows_createdById_idx" ON "podcast_shows"("createdById");

-- CreateIndex
CREATE INDEX "podcast_episodes_schoolId_showId_publishedAt_idx" ON "podcast_episodes"("schoolId", "showId", "publishedAt");

-- CreateIndex
CREATE INDEX "podcast_episodes_schoolId_status_publishedAt_idx" ON "podcast_episodes"("schoolId", "status", "publishedAt");

-- CreateIndex
CREATE INDEX "podcast_episodes_createdById_idx" ON "podcast_episodes"("createdById");

-- CreateIndex
CREATE INDEX "podcast_follows_schoolId_showId_idx" ON "podcast_follows"("schoolId", "showId");

-- CreateIndex
CREATE INDEX "podcast_follows_schoolId_userId_idx" ON "podcast_follows"("schoolId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "podcast_follows_userId_showId_key" ON "podcast_follows"("userId", "showId");

-- CreateIndex
CREATE INDEX "podcast_progress_schoolId_userId_updatedAt_idx" ON "podcast_progress"("schoolId", "userId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "podcast_progress_userId_episodeId_key" ON "podcast_progress"("userId", "episodeId");

-- AddForeignKey
ALTER TABLE "podcast_shows" ADD CONSTRAINT "podcast_shows_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "podcast_shows" ADD CONSTRAINT "podcast_shows_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "podcast_episodes" ADD CONSTRAINT "podcast_episodes_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "podcast_episodes" ADD CONSTRAINT "podcast_episodes_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "podcast_episodes" ADD CONSTRAINT "podcast_episodes_showId_fkey" FOREIGN KEY ("showId") REFERENCES "podcast_shows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "podcast_follows" ADD CONSTRAINT "podcast_follows_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "podcast_follows" ADD CONSTRAINT "podcast_follows_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "podcast_follows" ADD CONSTRAINT "podcast_follows_showId_fkey" FOREIGN KEY ("showId") REFERENCES "podcast_shows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "podcast_progress" ADD CONSTRAINT "podcast_progress_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "podcast_progress" ADD CONSTRAINT "podcast_progress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "podcast_progress" ADD CONSTRAINT "podcast_progress_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "podcast_episodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
