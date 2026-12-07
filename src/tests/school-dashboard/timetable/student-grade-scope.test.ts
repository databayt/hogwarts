// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * getTimetableByStudentGrade — a student without a section must not receive
 * every grade's bell rows. The fallback grade is the student's own
 * academicGradeId; with neither, only school-wide periods (gradeId null).
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import { getTenantContext } from "@/lib/tenant-context"
import { resolveActiveTerm } from "@/lib/term-resolver"
import { getTimetableByStudentGrade } from "@/components/school-dashboard/timetable/actions"

vi.mock("@/auth", () => ({
  auth: vi.fn().mockResolvedValue({
    user: { id: "user-1", schoolId: "school-123", role: "STUDENT" },
  }),
}))

vi.mock("@/lib/tenant-context", () => ({ getTenantContext: vi.fn() }))

vi.mock("@/lib/db", () => ({
  db: {
    student: { findFirst: vi.fn() },
    period: { findMany: vi.fn() },
    timetable: { findMany: vi.fn() },
    term: { findFirst: vi.fn() },
    school: { findFirst: vi.fn() },
    schoolWeekConfig: { findFirst: vi.fn() },
  },
}))

vi.mock("@/components/school-dashboard/timetable/permissions", () => ({
  requireReadAccess: vi.fn().mockResolvedValue(undefined),
  requireAdminAccess: vi.fn().mockResolvedValue(undefined),
  requirePermission: vi.fn().mockResolvedValue(undefined),
  logTimetableAction: vi.fn().mockResolvedValue({}),
  filterTimetableByRole: vi.fn().mockImplementation((data: unknown) => data),
}))

vi.mock("@/lib/term-resolver", () => ({ resolveActiveTerm: vi.fn() }))
vi.mock("@/lib/school-name-format", () => ({
  schoolNameDisplay: vi.fn().mockResolvedValue("full"),
}))
vi.mock("@/components/school-dashboard/timetable/live-class-join", () => ({
  attachLiveClasses: vi.fn(),
  resolveTodayLive: vi.fn().mockResolvedValue({}),
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))

const SCHOOL_ID = "school-123"
const TERM_ID = "caaaaaaaaaaaaaaaaaaa00001"
const GRADE_OF_SECTION = "grade-of-section"
const OWN_GRADE = "grade-own"

const studentRow = (over: Record<string, unknown>) => ({
  id: "stu-1",
  firstName: "A",
  middleName: null,
  lastName: "B",
  sectionId: null,
  academicGradeId: null,
  section: null,
  studentYearLevels: [],
  ...over,
})

function periodWhere() {
  return vi.mocked(db.period.findMany).mock.calls[0][0]!.where
}

describe("getTimetableByStudentGrade — period scope", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getTenantContext).mockResolvedValue({
      schoolId: SCHOOL_ID,
      subdomain: "test-school",
      role: "STUDENT",
      locale: "en",
    } as never)
    vi.mocked(resolveActiveTerm).mockResolvedValue({
      term: { id: TERM_ID, yearId: "year-1" },
    } as never)
    vi.mocked(db.school.findFirst).mockResolvedValue({ name: "S" } as never)
    vi.mocked(db.schoolWeekConfig.findFirst).mockResolvedValue(null as never)
    vi.mocked(db.period.findMany).mockResolvedValue([])
    vi.mocked(db.timetable.findMany).mockResolvedValue([])
  })

  it("uses the section's grade when the student has a section", async () => {
    vi.mocked(db.student.findFirst).mockResolvedValue(
      studentRow({
        sectionId: "sec-1",
        academicGradeId: OWN_GRADE,
        section: { gradeId: GRADE_OF_SECTION },
      }) as never
    )

    await getTimetableByStudentGrade({ termId: TERM_ID })

    expect(periodWhere()).toMatchObject({
      OR: [{ gradeId: null }, { gradeId: GRADE_OF_SECTION }],
    })
    expect(
      vi.mocked(db.timetable.findMany).mock.calls[0][0]!.where
    ).toMatchObject({ sectionId: "sec-1" })
  })

  it("scopes a student without a section to their own grade, slots stay empty", async () => {
    vi.mocked(db.student.findFirst).mockResolvedValue(
      studentRow({ academicGradeId: OWN_GRADE }) as never
    )

    const res = await getTimetableByStudentGrade({ termId: TERM_ID })

    expect(periodWhere()).toMatchObject({
      OR: [{ gradeId: null }, { gradeId: OWN_GRADE }],
    })
    expect(
      vi.mocked(db.timetable.findMany).mock.calls[0][0]!.where
    ).toMatchObject({ id: { in: [] } })
    expect(res.slots).toEqual([])
  })

  it("gives a student with neither section nor grade only school-wide periods", async () => {
    vi.mocked(db.student.findFirst).mockResolvedValue(studentRow({}) as never)

    await getTimetableByStudentGrade({ termId: TERM_ID })

    const where = periodWhere()
    expect(where).toMatchObject({ schoolId: SCHOOL_ID, gradeId: null })
    expect(where).not.toHaveProperty("OR")
  })
})
