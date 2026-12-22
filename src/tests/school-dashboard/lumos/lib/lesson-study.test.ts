// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { describe, expect, it } from "vitest"

import { parseLessonStudy } from "@/components/lumos/lib/lesson-study"

const summary = `---
title: "التلقيح الرجعي"
lang: ar
lessonHash: "bdffd18595cf8beb"
---

التلقيح الرجعي هو تلقيح فرد هجين مع أحد آبائه.

- التلقيح الاختباري تلقيح رجعي.

**المصطلحات**
`
const material = (url: string) => ({
  id: "m1",
  kind: "video",
  title: "t",
  url,
  source: "s",
  lang: "ar",
  why: "w",
})
const files = (over = {}) => ({
  summary,
  assignments: null,
  materials: null,
  ...over,
})

describe("parseLessonStudy", () => {
  it("reads the summary's blocks", () => {
    const s = parseLessonStudy(files(), "التلقيح الرجعي")
    expect(s?.lang).toBe("ar")
    expect(s?.summary.map((b) => b.kind)).toEqual([
      "paragraph",
      "list",
      "paragraph",
    ])
  })

  it("shows nothing when the file belongs to another lesson", () => {
    expect(parseLessonStudy(files(), "التلقيح الاختباري")).toBeNull()
    expect(parseLessonStudy(files({ summary: null }), "x")).toBeNull()
  })

  it("keeps the summary when a side file is broken", () => {
    const s = parseLessonStudy(
      files({ assignments: "<html>", materials: '{"materials":[{}]}' }),
      "التلقيح الرجعي"
    )
    expect(s?.assignments).toEqual([])
    expect(s?.materials).toEqual([])
  })

  it("never yields a link that is not https", () => {
    for (const url of ["javascript:alert(1)", "http://a.org/x"])
      expect(
        parseLessonStudy(
          files({ materials: JSON.stringify({ materials: [material(url)] }) }),
          "التلقيح الرجعي"
        )?.materials
      ).toEqual([])
    expect(
      parseLessonStudy(
        files({
          materials: JSON.stringify({
            materials: [material("https://a.org/x")],
          }),
        }),
        "التلقيح الرجعي"
      )?.materials
    ).toHaveLength(1)
  })
})
