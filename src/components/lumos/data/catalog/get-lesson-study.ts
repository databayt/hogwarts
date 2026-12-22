// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
// Server-only read of the public catalog CDN. Call it only for a lesson that
// `getLessonWithProgress` returned: that is where hides and tenancy are checked.
import "server-only"

import { getCloudFrontUrl } from "@/lib/cloudfront-url"
import { db } from "@/lib/db"
import {
  catalogSibling,
  chapterSlug,
  lessonSlug,
} from "@/components/catalog/catalog-key"
import {
  parseLessonStudy,
  type LessonStudy,
} from "@/components/lumos/lib/lesson-study"

import type { LessonWithProgress } from "./get-lesson-with-progress"

async function fetchText(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(4000),
    })
    return res.ok ? await res.text() : null
  } catch {
    return null
  }
}

export async function getLessonStudy(
  lesson: LessonWithProgress
): Promise<LessonStudy | null> {
  try {
    const subject = await db.subject.findUnique({
      where: { id: lesson.chapter.course.id },
      select: { pdf: true },
    })
    // Only a catalog book has these files; a school's own upload does not.
    if (!subject?.pdf?.startsWith("catalog/")) return null
    const read = (file: string) =>
      fetchText(
        getCloudFrontUrl(
          catalogSibling(
            subject.pdf!,
            chapterSlug(lesson.chapter.position),
            lessonSlug(lesson.position),
            file
          )
        )
      )
    const [summary, assignments, materials] = await Promise.all([
      read("summary.md"),
      read("assignments.json"),
      read("materials.json"),
    ])
    return parseLessonStudy({ summary, assignments, materials }, lesson.title)
  } catch (error) {
    // An extra beside the lesson: it must never take the page down.
    console.error("[getLessonStudy]", { lessonId: lesson.id, error })
    return null
  }
}
