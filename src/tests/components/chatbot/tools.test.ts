// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import { recordSupportItem } from "@/lib/support/inbox"
import { clearLiveEntries } from "@/components/chatbot/knowledge"
import {
  buildTools,
  findRoute,
  openCase,
  searchCode,
  searchKb,
  toolsEnabledFor,
  type ToolContext,
} from "@/components/chatbot/tools"

vi.mock("ai", () => ({ tool: (t: unknown) => t }))
vi.mock("@/lib/db", () => ({ db: { supportEntry: { findMany: vi.fn() } } }))
vi.mock("@/lib/support/inbox", () => ({
  recordSupportItem: vi.fn(async () => "item-1"),
}))

const findMany = vi.mocked(db.supportEntry.findMany)
const record = vi.mocked(recordSupportItem)

const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({
  schoolId: "school-a",
  senderRole: "admin",
  lang: "en",
  sourceRef: "tool:a1",
  lastUserText: "the attendance page is blank",
  ...over,
})

const live = (over = {}) => ({
  id: "e1",
  schoolId: null,
  guideSlug: null,
  symptom: "Zebra widget shows a purple banner",
  keywords: ["zebra widget"],
  answerAr: "حدّث الصفحة.",
  answerEn: "Refresh the page. ".repeat(100),
  createdAt: new Date("2026-11-29"),
  ...over,
})

beforeEach(() => {
  vi.unstubAllEnvs()
  clearLiveEntries()
  findMany.mockReset()
  record.mockClear()
})

describe("search_kb", () => {
  it("returns guides with source and a trimmed answer", async () => {
    const r = await searchKb(ctx(), "how do I add a student")
    expect(r.length).toBeGreaterThan(0)
    expect(r.length).toBeLessThanOrEqual(5)
    expect(r[0]).toEqual({
      slug: expect.any(String),
      title: expect.any(String),
      answer: expect.any(String),
      source: "guide",
    })
    for (const x of r) expect(x.answer.length).toBeLessThanOrEqual(600)
  })

  it("never reads live entries while SUPPORT_LIVE_KB is off", async () => {
    findMany.mockResolvedValue([live()] as never)
    const r = await searchKb(ctx(), "zebra widget purple banner")
    expect(findMany).not.toHaveBeenCalled()
    expect(r.some((x) => x.source === "live")).toBe(false)
  })

  it("merges LIVE entries when the gate is on, answer trimmed", async () => {
    vi.stubEnv("SUPPORT_LIVE_KB", "1")
    findMany.mockResolvedValue([live()] as never)
    const r = await searchKb(ctx(), "zebra widget purple banner")
    const hit = r.find((x) => x.slug === "entry:e1")
    expect(hit).toMatchObject({ source: "live", title: live().symptom })
    expect(hit!.answer.length).toBeLessThanOrEqual(600)
  })

  it("scopes live rows to the school's id plus global ones", async () => {
    vi.stubEnv("SUPPORT_LIVE_KB", "1")
    findMany.mockResolvedValue([] as never)
    await searchKb(ctx({ schoolId: "school-a" }), "attendance")
    expect(findMany.mock.calls[0][0]!.where).toMatchObject({
      status: "LIVE",
      OR: [{ schoolId: null }, { schoolId: "school-a" }],
    })
    clearLiveEntries()
    await searchKb(ctx({ schoolId: null }), "attendance")
    expect(findMany.mock.calls[1][0]!.where).toMatchObject({
      OR: [{ schoolId: null }],
    })
  })

  it("answers in the user's language", async () => {
    const r = await searchKb(ctx({ lang: "ar" }), "إضافة طالب")
    expect(r[0].title).toMatch(/[؀-ۿ]/)
  })
})

describe("find_route / search_code", () => {
  it("finds the page for a task", () => {
    const r = findRoute(ctx(), "add a student")
    expect(r[0]).toMatchObject({ path: "/students" })
    expect(r[0]).toHaveProperty("label_ar")
    expect(r[0]).toHaveProperty("label_en")
  })

  it("searches the code index by Arabic or English label", () => {
    expect(searchCode(ctx(), "attendance").some((e) => e.route.startsWith("/attendance"))).toBe(true)
    expect(searchCode(ctx(), "الحضور").length).toBeGreaterThan(0)
  })

  it("returns only labels, routes and kinds — no code, env or secrets", () => {
    const rows = [...searchCode(ctx(), "settings"), ...findRoute(ctx(), "settings")]
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows)
      expect(Object.keys(r).sort()).toEqual(
        expect.arrayContaining(["label_ar", "label_en"])
      )
    const blob = JSON.stringify(rows)
    expect(blob).not.toMatch(/process\.env|import |function |SECRET|API_KEY|DATABASE_URL/)
    for (const r of searchCode(ctx(), "settings"))
      expect(Object.keys(r).sort()).toEqual(["kind", "label_ar", "label_en", "route"])
  })

  it("returns nothing for a query with no usable words", () => {
    expect(searchCode(ctx(), "the a")).toEqual([])
  })
})

describe("open_case", () => {
  it("writes a CHATBOT inbox item with the user's message and the tenant", async () => {
    expect(await openCase(ctx(), "Attendance blank")).toEqual({ ok: true })
    expect(record).toHaveBeenCalledWith({
      door: "CHATBOT",
      sourceRef: "tool:a1",
      text: "Attendance blank\n\nUser: the attendance page is blank",
      schoolId: "school-a",
      senderRole: "admin",
      userId: null,
      lang: "en",
    })
  })

  it("carries the signed-in user's id", async () => {
    await openCase(ctx({ userId: "u1" }), "Attendance blank")
    expect(record).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: "u1" })
    )
  })

  it("reports ok:false when the inbox could not write", async () => {
    record.mockResolvedValueOnce(null)
    expect(await openCase(ctx(), "x y z")).toEqual({ ok: false })
  })
})

describe("buildTools", () => {
  it("exposes the four tools, and a throwing tool returns an empty result", async () => {
    const t = buildTools(ctx()) as Record<string, { execute: (a: unknown) => Promise<unknown> }>
    expect(Object.keys(t).sort()).toEqual(["find_route", "open_case", "search_code", "search_kb"])
    record.mockRejectedValueOnce(new Error("db down"))
    expect(await t.open_case.execute({ summary: "help me" })).toEqual({ ok: false })
    vi.stubEnv("SUPPORT_LIVE_KB", "1")
    findMany.mockRejectedValue(new Error("db down"))
    expect(Array.isArray(await t.search_kb.execute({ query: "attendance" }))).toBe(true)
  })
})

describe("toolsEnabledFor", () => {
  it("allows gpt-oss, blocks unknown models and the kill switch", () => {
    expect(toolsEnabledFor("openai/gpt-oss-20b")).toBe(true)
    expect(toolsEnabledFor("gemma2-9b-it")).toBe(false)
    vi.stubEnv("CHATBOT_TOOLS", "0")
    expect(toolsEnabledFor("openai/gpt-oss-20b")).toBe(false)
  })
})
