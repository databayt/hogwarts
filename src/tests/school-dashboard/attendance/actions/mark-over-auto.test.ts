// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { auth } from "@/auth"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import { getTenantContext } from "@/lib/tenant-context"
import { markAttendance } from "@/components/school-dashboard/attendance/actions/core"

// hogwarts#541 — a manual quick mark over a day that live-class auto
// attendance (method VIRTUAL, day row periodId null + per-period rows) has
// already written must override the day rows and create the missing ones.

vi.mock("@/lib/db", () => ({
  db: {
    student: { count: vi.fn() },
    absenceIntention: { findMany: vi.fn() },
    attendance: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
      createMany: vi.fn(),
    },
  },
}))
vi.mock("@/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/tenant-context", () => ({ getTenantContext: vi.fn() }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("server-only", () => ({}))

const SCHOOL = "school-1"
const DATE = "2026-11-29"

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getTenantContext).mockResolvedValue({ schoolId: SCHOOL } as never)
  vi.mocked(auth).mockResolvedValue({
    user: { id: "teacher-user", role: "TEACHER", schoolId: SCHOOL },
  } as never)
  vi.mocked(db.absenceIntention.findMany).mockResolvedValue([] as never)
  vi.mocked(db.attendance.updateMany).mockResolvedValue({ count: 0 } as never)
  vi.mocked(db.attendance.createMany).mockResolvedValue({ count: 0 } as never)
})

describe("markAttendance over live-class auto rows", () => {
  const records = [
    { studentId: "s1", status: "present" as const },
    { studentId: "s2", status: "absent" as const },
    { studentId: "s3", status: "present" as const },
  ]

  it("overrides the VIRTUAL day rows as MANUAL and creates only the missing one", async () => {
    vi.mocked(db.student.count).mockResolvedValue(3 as never)
    // Only s1 and s2 have a day row (periodId null) from the live class;
    // their per-period rows are not returned by the day lookup.
    vi.mocked(db.attendance.findMany).mockResolvedValue([
      { id: "day-s1", studentId: "s1" },
      { id: "day-s2", studentId: "s2" },
    ] as never)

    const res = await markAttendance({ sectionId: "sec", date: DATE, records })
    expect(res).toEqual({ success: true, data: { count: 3 } })

    const lookup = vi.mocked(db.attendance.findMany).mock.calls[0][0]!
    expect(lookup.where).toMatchObject({ periodId: null, sectionId: "sec" })

    const updates = vi.mocked(db.attendance.updateMany).mock.calls.map(
      (c) => c[0]
    )
    const byStatus = Object.fromEntries(
      updates.map((u) => [u.data.status as string, u])
    )
    expect(byStatus.PRESENT.where).toMatchObject({ id: { in: ["day-s1"] } })
    expect(byStatus.ABSENT.where).toMatchObject({ id: { in: ["day-s2"] } })
    for (const u of updates) {
      expect(u.data).toMatchObject({
        method: "MANUAL",
        markedBy: "teacher-user",
        deletedAt: null,
      })
    }

    const created = vi.mocked(db.attendance.createMany).mock.calls[0][0]
    expect(created.data).toHaveLength(1)
    expect(created.data[0]).toMatchObject({
      studentId: "s3",
      method: "MANUAL",
      status: "PRESENT",
    })
  })

  it("a day fully covered by auto rows is all updates, no create", async () => {
    vi.mocked(db.student.count).mockResolvedValue(3 as never)
    vi.mocked(db.attendance.findMany).mockResolvedValue([
      { id: "d1", studentId: "s1" },
      { id: "d2", studentId: "s2" },
      { id: "d3", studentId: "s3" },
    ] as never)
    const res = await markAttendance({ sectionId: "sec", date: DATE, records })
    expect(res.success).toBe(true)
    expect(db.attendance.createMany).not.toHaveBeenCalled()
  })

  it("reports the database error text instead of hiding it", async () => {
    vi.mocked(db.student.count).mockResolvedValue(3 as never)
    vi.mocked(db.attendance.findMany).mockResolvedValue([] as never)
    vi.mocked(db.attendance.createMany).mockRejectedValue(
      new Error("Unique constraint failed on the fields: (schoolId,...)")
    )
    vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await markAttendance({ sectionId: "sec", date: DATE, records })
    expect(res.success).toBe(false)
    if (!res.success) expect(res.error).toMatch(/Unique constraint/)
  })
})
