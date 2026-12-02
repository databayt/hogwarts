// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { describe, expect, it, vi } from "vitest"

import { reconcileSessionsForPatches } from "@/components/school-dashboard/timetable/assignments/apply"
import type { PlanSlot } from "@/components/school-dashboard/timetable/assignments/plan"

vi.mock("@/lib/db", () => ({ db: {} }))

const SCHOOL = "school-1"

function slot(id: string, over: Partial<PlanSlot> = {}): PlanSlot {
  return {
    id,
    dayOfWeek: 1,
    periodId: "p1",
    sectionId: "s1",
    subjectId: "english",
    teacherId: "teacher-a",
    classroomId: "room-1",
    fixed: false,
    ...over,
  }
}

function fakeTx() {
  const updateMany = vi.fn().mockResolvedValue({ count: 1 })
  return { tx: { conference: { updateMany } } as never, updateMany }
}

describe("reconcileSessionsForPatches", () => {
  it("hands a scheduled room to the new teacher when only the teacher changed", async () => {
    const { tx, updateMany } = fakeTx()
    const before = new Map([["slot-1", slot("slot-1")]])
    const res = await reconcileSessionsForPatches(
      tx,
      SCHOOL,
      [{ id: "slot-1", teacherId: "teacher-b", subjectId: "english" }],
      before
    )
    expect(res).toEqual({ reassigned: 1, cancelled: 0 })
    expect(updateMany).toHaveBeenCalledTimes(1)
    const arg = updateMany.mock.calls[0][0]
    expect(arg.data).toEqual({ teacherId: "teacher-b" })
    expect(arg.data.status).toBeUndefined()
    expect(arg.where).toMatchObject({
      schoolId: SCHOOL,
      timetableId: { in: ["slot-1"] },
      status: "scheduled",
    })
    expect(arg.where.scheduledStart.gt).toBeInstanceOf(Date)
  })

  it("cancels when the slot moves day or period", async () => {
    const { tx, updateMany } = fakeTx()
    const before = new Map([
      ["a", slot("a")],
      ["b", slot("b")],
    ])
    const res = await reconcileSessionsForPatches(
      tx,
      SCHOOL,
      [
        { id: "a", dayOfWeek: 2 },
        { id: "b", periodId: "p2", teacherId: "teacher-b" },
      ],
      before
    )
    expect(res.cancelled).toBe(1)
    expect(res.reassigned).toBe(0)
    expect(updateMany).toHaveBeenCalledTimes(1)
    expect(updateMany.mock.calls[0][0]).toMatchObject({
      where: { schoolId: SCHOOL, timetableId: { in: ["a", "b"] } },
      data: { status: "cancelled" },
    })
  })

  it("cancels when the subject changes or the teacher is released", async () => {
    const { tx, updateMany } = fakeTx()
    const before = new Map([
      ["a", slot("a")],
      ["b", slot("b")],
    ])
    await reconcileSessionsForPatches(
      tx,
      SCHOOL,
      [
        { id: "a", subjectId: "math", teacherId: "teacher-b" },
        { id: "b", teacherId: null },
      ],
      before
    )
    expect(updateMany).toHaveBeenCalledTimes(1)
    expect(updateMany.mock.calls[0][0]).toMatchObject({
      where: { timetableId: { in: ["a", "b"] } },
      data: { status: "cancelled" },
    })
  })

  it("leaves sessions alone for classroom-only or no-op teacher patches", async () => {
    const { tx, updateMany } = fakeTx()
    const before = new Map([["a", slot("a")]])
    await reconcileSessionsForPatches(
      tx,
      SCHOOL,
      [
        { id: "a", classroomId: "room-2" },
        { id: "a", teacherId: "teacher-a" },
      ],
      before
    )
    expect(updateMany).not.toHaveBeenCalled()
  })
})
