import { describe, expect, it } from "vitest"

import { examWindowEnd } from "@/components/school-dashboard/exams/wizard/exam-wizard-v2/exam/window"

describe("examWindowEnd", () => {
  it("is start + duration when no open-until is set (one sitting)", () => {
    expect(examWindowEnd("09:00", 60)).toBe("10:00")
    expect(examWindowEnd("09:30", 45, "")).toBe("10:15")
  })
  it("keeps the exam open all day with a per-student timer", () => {
    expect(examWindowEnd("08:00", 40, "20:00")).toBe("20:00")
  })
  it("ignores an open-until that is not after the start", () => {
    expect(examWindowEnd("11:00", 60, "10:00")).toBe("12:00")
  })
  it("never runs past the end of the day", () => {
    expect(examWindowEnd("23:30", 60)).toBe("23:59")
  })
})
