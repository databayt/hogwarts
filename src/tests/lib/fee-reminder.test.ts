// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { describe, expect, it } from "vitest"

import { daysUntil, dueSoonEntry } from "@/lib/fee-reminder"

const now = new Date("2026-12-03T08:00:00Z")
const windowEnd = new Date("2026-12-10T08:00:00Z")
const schedule = [
  { amount: 250000, dueDate: "2026-11-20T00:00:00.000Z" },
  { amount: 250000, dueDate: "2026-12-06T00:00:00.000Z" },
  { amount: 250000, dueDate: "2027-01-20T00:00:00.000Z" },
]

describe("dueSoonEntry", () => {
  it("picks the instalment inside the window, with its own amount", () => {
    expect(dueSoonEntry(schedule, now, windowEnd)).toEqual({
      amount: 250000,
      dueDate: new Date("2026-12-06T00:00:00.000Z"),
    })
  })

  it("is null when nothing is due in the window or the schedule is not a list", () => {
    expect(dueSoonEntry(schedule.slice(2), now, windowEnd)).toBeNull()
    expect(dueSoonEntry(null, now, windowEnd)).toBeNull()
  })

  it("leaves the amount null when the entry has none", () => {
    expect(
      dueSoonEntry([{ dueDate: "2026-12-05T00:00:00Z" }], now, windowEnd)
    ).toEqual({ amount: null, dueDate: new Date("2026-12-05T00:00:00Z") })
  })
})

describe("daysUntil", () => {
  it("counts whole days left, at least 1", () => {
    expect(daysUntil(new Date("2026-12-06T00:00:00Z"), now)).toBe(3)
    expect(daysUntil(new Date("2026-12-03T09:00:00Z"), now)).toBe(1)
  })
})
