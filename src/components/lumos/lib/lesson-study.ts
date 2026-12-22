// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { z } from "zod"

import {
  normalizeForSearch,
  parseTwin,
  type Block,
} from "@/components/school-dashboard/listings/subjects/textbook/parse"

/**
 * A lesson's study files as the catalog publishes them beside the textbook:
 * `summary.md`, `assignments.json`, `materials.json`. Pure: no network, no
 * database. A file that does not parse is treated as absent, so a bad publish
 * costs a section and never the lesson page.
 */
const Assignments = z.object({
  assignments: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(["homework", "assignment"]),
      title: z.string(),
      instructions: z.string(),
      tasks: z.array(z.string()),
      minutes: z.number().optional(),
      pages: z.array(z.number()).optional(),
    })
  ),
})

const Materials = z.object({
  materials: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(["video", "audio", "article", "book"]),
      title: z.string(),
      // An external link is rendered as an href: https and nothing else.
      url: z.url({ protocol: /^https$/ }),
      source: z.string(),
      lang: z.string(),
      why: z.string(),
    })
  ),
})

export type StudyAssignment = z.infer<typeof Assignments>["assignments"][number]
export type StudyMaterial = z.infer<typeof Materials>["materials"][number]

export interface LessonStudy {
  lang: string
  summary: Block[]
  assignments: StudyAssignment[]
  materials: StudyMaterial[]
}

export interface StudyFiles {
  summary: string | null
  assignments: string | null
  materials: string | null
}

function readJson<T>(schema: z.ZodType<T>, text: string | null): T | null {
  if (!text) return null
  try {
    return schema.safeParse(JSON.parse(text)).data ?? null
  } catch {
    return null
  }
}

/**
 * The files live at `c<N>/l<N>`, matched to a lesson by its order. A school
 * whose lesson list is older than the catalog's could land on a neighbour, so
 * the summary's own title must be this lesson's title. Null shows nothing.
 */
export function parseLessonStudy(
  files: StudyFiles,
  lessonTitle: string
): LessonStudy | null {
  if (!files.summary) return null
  const { meta, pages } = parseTwin(files.summary)
  if (
    !meta.title ||
    normalizeForSearch(meta.title).trim() !==
      normalizeForSearch(lessonTitle).trim()
  )
    return null
  const summary = pages.flatMap((p) => p.blocks)
  if (!summary.length) return null
  return {
    lang: meta.lang,
    summary,
    assignments: readJson(Assignments, files.assignments)?.assignments ?? [],
    materials: readJson(Materials, files.materials)?.materials ?? [],
  }
}
