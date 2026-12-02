// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
//
// LOCAL ONLY. Seeds one invented show with two episodes on the `demo` school,
// pointing at the small generated media in public/podcast-seed/ (no storage
// key: the mapper passes a plain "/path" URL through). Refuses any database
// that is not on localhost.
//
// The media is not committed; generate it first:
//   mkdir -p public/podcast-seed
//   ffmpeg -f lavfi -i sine=frequency=440:duration=30 public/podcast-seed/sine-440.mp3
//   ffmpeg -f lavfi -i testsrc=duration=10:size=640x360:rate=25 -f lavfi -i sine=duration=10 \
//     -shortest -pix_fmt yuv420p public/podcast-seed/test-video.mp4
//   pnpm tsx scripts/seed-podcast-demo.ts

import { db } from "../src/lib/db"

async function main() {
  const url = process.env.DATABASE_URL ?? ""
  if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
    throw new Error("Refusing to seed: DATABASE_URL is not localhost")
  }
  const school = await db.school.findFirst({ where: { domain: "demo" } })
  if (!school) throw new Error("No `demo` school in the local database")

  const existing = await db.podcastShow.findFirst({
    where: { schoolId: school.id, title: "إذاعة الإبداع FM 101" },
  })
  if (existing) {
    console.log("already seeded:", existing.id)
    return
  }

  const show = await db.podcastShow.create({
    data: {
      schoolId: school.id,
      title: "إذاعة الإبداع FM 101",
      author: "إدارة المدرسة",
      description: "إذاعة المدرسة: أخبار الأسبوع وقصص الطلاب (بيانات تجريبية).",
      accentColor: "#6b4a2f",
      category: "تعليم",
      cadence: "تُحدَّث أسبوعيًا",
      published: true,
      order: 0,
    },
  })
  const now = Date.now()
  await db.podcastEpisode.createMany({
    data: [
      {
        schoolId: school.id,
        showId: show.id,
        title: "صباح الخير يا مدرسة: الحلقة الأولى",
        description: "نغمة تجريبية مدتها ثلاثون ثانية.",
        mediaUrl: "/podcast-seed/sine-440.mp3",
        mediaType: "AUDIO",
        durationSec: 30,
        status: "PUBLISHED",
        publishedAt: new Date(now - 22 * 3600 * 1000),
      },
      {
        schoolId: school.id,
        showId: show.id,
        title: "جولة مصوّرة في الساحة",
        description: "مقطع فيديو تجريبي مدته عشر ثوانٍ.",
        mediaUrl: "/podcast-seed/test-video.mp4",
        mediaType: "VIDEO",
        durationSec: 10,
        status: "PUBLISHED",
        publishedAt: new Date(now - 3 * 24 * 3600 * 1000),
      },
    ],
  })
  console.log("seeded show", show.id, "on school", school.id)
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
