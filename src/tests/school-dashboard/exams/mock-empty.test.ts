// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  getMockExams,
  getSubjectsForMockFilter,
} from "@/components/school-dashboard/exams/mock/actions"
import { getExamForTaking } from "@/components/school-dashboard/exams/mock/take-actions"

const db = vi.hoisted(() => ({
  exam: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  subject: { findMany: vi.fn() },
}))

vi.mock("@/lib/db", () => ({ db }))
vi.mock("@/auth", () => ({
  auth: vi.fn().mockResolvedValue({ user: { id: "u1" } }),
}))
vi.mock("@/lib/tenant-context", () => ({
  getTenantContext: vi.fn().mockResolvedValue({ schoolId: null }),
}))
vi.mock("@/components/translation/localize", () => ({
  localize: vi.fn(async (_m: string, rows: unknown[]) => rows),
}))

const HAS_QUESTIONS = { some: {} }

beforeEach(() => vi.clearAllMocks())

// hogwarts#627: a published exam with no questions opened as a blank page.
describe("mock exams without questions", () => {
  it("are not listed", async () => {
    db.exam.findMany.mockResolvedValue([])
    await getMockExams()
    expect(db.exam.findMany.mock.calls[0][0].where.examQuestions).toEqual(
      HAS_QUESTIONS
    )
  })

  it("do not put their subject in the filter", async () => {
    db.subject.findMany.mockResolvedValue([])
    await getSubjectsForMockFilter()
    expect(
      db.subject.findMany.mock.calls[0][0].where.exams.some.examQuestions
    ).toEqual(HAS_QUESTIONS)
  })

  it("cannot be opened by link, and are not counted as used", async () => {
    db.exam.findFirst.mockResolvedValue(null)
    const res = await getExamForTaking("empty")
    expect(db.exam.findFirst.mock.calls[0][0].where.examQuestions).toEqual(
      HAS_QUESTIONS
    )
    expect(res.success).toBe(false)
    expect(db.exam.update).not.toHaveBeenCalled()
  })
})
