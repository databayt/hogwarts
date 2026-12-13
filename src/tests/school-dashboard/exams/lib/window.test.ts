import { describe, expect, it } from "vitest"

import { examInstant } from "@/components/school-dashboard/exams/lib/window"

// Run with TZ=UTC (the production container's clock): the answer must not
// depend on the server's zone.
describe("examInstant", () => {
  const day = new Date("2026-12-14T00:00:00.000Z") // <input type="date"> → UTC midnight

  it("reads the start time on the school's clock (Khartoum, UTC+2)", () => {
    expect(examInstant(day, "09:00", "Africa/Khartoum")?.toISOString()).toBe(
      "2026-12-14T07:00:00.000Z"
    )
  })

  it("keeps the day when the date was stored as the teacher's local midnight", () => {
    const localMidnight = new Date("2026-12-13T22:00:00.000Z")
    expect(
      examInstant(localMidnight, "09:00", "Africa/Khartoum")?.toISOString()
    ).toBe("2026-12-14T07:00:00.000Z")
  })

  it("handles Riyadh (UTC+3) and minutes", () => {
    expect(examInstant(day, "08:30", "Asia/Riyadh")?.toISOString()).toBe(
      "2026-12-14T05:30:00.000Z"
    )
  })

  it("returns null for a missing or broken time", () => {
    expect(examInstant(day, null, "Africa/Khartoum")).toBeNull()
    expect(examInstant(day, "xx", "Africa/Khartoum")).toBeNull()
  })
})
