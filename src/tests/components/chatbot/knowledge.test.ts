// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import { knownAnswers, withKnown } from "@/components/chatbot/claude/prompt"
import {
  clearLiveEntries,
  loadLiveEntries,
  toTopics,
  type LiveEntry,
} from "@/components/chatbot/knowledge"
import { matchTopics, SUPPORT_TOPICS } from "@/components/chatbot/support"

vi.mock("@/lib/db", () => ({
  db: { supportEntry: { findMany: vi.fn() } },
}))

const entry = (over: Partial<LiveEntry> = {}): LiveEntry => ({
  id: "ckentry1",
  schoolId: null,
  guideSlug: "attendance",
  symptom: "Attendance page shows a blank grey screen",
  keywords: ["blank grey screen", "رمادية"],
  answerAr: "حدّث الصفحة ثم افتحها من جديد.",
  answerEn: "Refresh the page, then open it again.",
  createdAt: new Date("2026-11-29T10:00:00Z"),
  ...over,
})

const findMany = vi.mocked(db.supportEntry.findMany)

beforeEach(() => {
  vi.stubEnv("SUPPORT_LIVE_KB", "1")
  clearLiveEntries()
  findMany.mockReset()
})

describe("loadLiveEntries", () => {
  it("asks for LIVE, global plus the school's own", async () => {
    findMany.mockResolvedValue([entry()] as never)
    await loadLiveEntries("school-1")
    expect(findMany.mock.calls[0]![0]!.where).toEqual({
      status: "LIVE",
      OR: [{ schoolId: null }, { schoolId: "school-1" }],
    })
  })

  it("asks for global only without a school", async () => {
    findMany.mockResolvedValue([] as never)
    await loadLiveEntries(null)
    expect(findMany.mock.calls[0]![0]!.where).toEqual({
      status: "LIVE",
      OR: [{ schoolId: null }],
    })
  })

  it("caches 60 s per school key", async () => {
    findMany.mockResolvedValue([entry()] as never)
    await loadLiveEntries("a")
    await loadLiveEntries("a")
    expect(findMany).toHaveBeenCalledTimes(1)
    await loadLiveEntries("b")
    expect(findMany).toHaveBeenCalledTimes(2)
    vi.useFakeTimers()
    vi.setSystemTime(Date.now() + 61_000)
    await loadLiveEntries("a")
    vi.useRealTimers()
    expect(findMany).toHaveBeenCalledTimes(3)
  })

  it("never throws: a down database is no entries", async () => {
    findMany.mockRejectedValue(new Error("db down"))
    vi.spyOn(console, "error").mockImplementation(() => {})
    await expect(loadLiveEntries("x")).resolves.toEqual([])
  })
})

describe("toTopics + matchTopics", () => {
  it("shapes an entry like a guide", () => {
    const [t] = toTopics([entry()])
    expect(t!.slug).toBe("entry:ckentry1")
    expect(t!.guide).toBe(
      SUPPORT_TOPICS.find((g) => g.slug === "attendance")!.guide
    )
    expect(t!.answer.en).toContain("Refresh")
    expect(toTopics([entry({ guideSlug: null })])[0]!.guide).toBe(
      "/docs/support"
    )
  })

  it("scores a live entry beside the guides, without mutating them", () => {
    const before = SUPPORT_TOPICS.length
    const hit = matchTopics(["my page is a blank grey screen"], 2, undefined, {
      extra: toTopics([entry()]),
    })
    expect(hit[0]!.slug).toBe("entry:ckentry1")
    expect(SUPPORT_TOPICS).toHaveLength(before)
    expect(
      matchTopics(["my page is a blank grey screen"]).some((t) =>
        t.slug.startsWith("entry:")
      )
    ).toBe(false)
  })
})

describe("knownAnswers", () => {
  it("is empty with no entries, and the request keeps three blocks", () => {
    expect(knownAnswers("en", [])).toBe("")
    expect(withKnown("h", "", "m", "c")).toEqual(["h", "m", "c"])
  })

  it("tags the guide, uses the language, and is byte-stable", () => {
    const a = knownAnswers("ar", [
      entry(),
      entry({ id: "k2", guideSlug: null }),
    ])
    expect(a).toBe(
      knownAnswers("ar", [entry(), entry({ id: "k2", guideSlug: null })])
    )
    expect(a).toContain('<answer for="attendance">')
    expect(a).toContain("<answer>")
    expect(a).toContain("حدّث الصفحة")
    expect(a).not.toContain("Refresh")
    expect(a.startsWith("<known_answers>")).toBe(true)
  })

  it("drops an unknown guide slug and strips angle brackets", () => {
    const a = knownAnswers("en", [
      entry({ guideSlug: "not-a-guide", answerEn: "x <script> y" }),
    ])
    expect(a).not.toContain("for=")
    expect(a).not.toContain("<script>")
  })

  it("sits between the help center and the mode block", () => {
    expect(withKnown("h", "k", "m", "c")).toEqual(["h", "k", "m", "c"])
  })
})
