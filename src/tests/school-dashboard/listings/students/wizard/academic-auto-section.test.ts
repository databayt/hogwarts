// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * updateStudentAcademic — a grade with no section leaves the student without
 * a roster, bell or live rooms. A grade with exactly one section has nothing
 * to choose, so that section is used; none or several stay unassigned.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import { updateStudentAcademic } from "@/components/school-dashboard/listings/students/wizard/academic/actions"
import { authorizeWizardAction } from "@/components/school-dashboard/listings/students/wizard/authorize"

vi.mock("next/headers", () => ({ cookies: vi.fn() }))

vi.mock("@/lib/db", () => ({
  db: {
    section: { findFirst: vi.fn(), findMany: vi.fn() },
    academicGrade: { findFirst: vi.fn() },
    academicStream: { findFirst: vi.fn() },
    student: { updateMany: vi.fn() },
    timetable: { count: vi.fn() },
    school: { findUnique: vi.fn() },
  },
}))

vi.mock("@/lib/enrollment-sync", () => ({
  syncStudentSubjectEnrollments: vi.fn().mockResolvedValue(undefined),
}))
vi.mock("@/lib/fee-auto-assign", () => ({
  ensureStudentFeeAssignments: vi.fn().mockResolvedValue(undefined),
}))
vi.mock("@/components/translation/person", () => ({ getLabels: vi.fn() }))
vi.mock(
  "@/components/school-dashboard/listings/students/wizard/authorize",
  () => ({ authorizeWizardAction: vi.fn() })
)

const SCHOOL_ID = "school-1"
const GRADE = "grade-1"

const writtenSectionId = () =>
  vi.mocked(db.student.updateMany).mock.calls[0][0].data.sectionId

describe("updateStudentAcademic — single-section auto-pick", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(authorizeWizardAction).mockResolvedValue({
      ok: true,
      schoolId: SCHOOL_ID,
    } as never)
    vi.mocked(db.academicGrade.findFirst).mockResolvedValue({
      id: GRADE,
    } as never)
    vi.mocked(db.student.updateMany).mockResolvedValue({ count: 1 } as never)
    vi.mocked(db.timetable.count).mockResolvedValue(3)
  })

  it("auto-picks the grade's only section, scoped by school", async () => {
    vi.mocked(db.section.findMany).mockResolvedValue([
      { id: "sec-only" },
    ] as never)

    const res = await updateStudentAcademic("stu-1", { academicGradeId: GRADE })

    expect(res.success).toBe(true)
    expect(db.section.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { gradeId: GRADE, schoolId: SCHOOL_ID },
      })
    )
    expect(writtenSectionId()).toBe("sec-only")
    expect(db.timetable.count).toHaveBeenCalledWith({
      where: { schoolId: SCHOOL_ID, sectionId: "sec-only" },
    })
  })

  it("warns when the auto-picked section has no timetable", async () => {
    vi.mocked(db.section.findMany).mockResolvedValue([
      { id: "sec-only" },
    ] as never)
    vi.mocked(db.timetable.count).mockResolvedValue(0)

    const res = await updateStudentAcademic("stu-1", { academicGradeId: GRADE })

    expect(res.success && res.warning).toBeTruthy()
  })

  it("does not auto-pick when the grade has two sections", async () => {
    vi.mocked(db.section.findMany).mockResolvedValue([
      { id: "sec-a" },
      { id: "sec-b" },
    ] as never)

    await updateStudentAcademic("stu-1", { academicGradeId: GRADE })

    expect(writtenSectionId()).toBeNull()
    expect(db.timetable.count).not.toHaveBeenCalled()
  })

  it("leaves the section empty when the grade has none", async () => {
    vi.mocked(db.section.findMany).mockResolvedValue([])

    await updateStudentAcademic("stu-1", { academicGradeId: GRADE })

    expect(writtenSectionId()).toBeNull()
  })

  it("respects an explicit section and skips the lookup", async () => {
    vi.mocked(db.section.findFirst).mockResolvedValue({
      id: "sec-chosen",
    } as never)

    await updateStudentAcademic("stu-1", {
      academicGradeId: GRADE,
      sectionId: "sec-chosen",
    })

    expect(db.section.findMany).not.toHaveBeenCalled()
    expect(writtenSectionId()).toBe("sec-chosen")
  })
})
