import { describe, expect, it } from "vitest"

import { nextStepLine, salesLine, type LineSchool } from "@/lib/funnel/line"

const s = (companyId: string, stage: string, over: Partial<LineSchool> = {}): LineSchool => ({
  companyId, stage, messaged: false, replied: false, chat: false, ...over,
})
const counts = (l: ReturnType<typeof salesLine>) =>
  Object.fromEntries(l.steps.map((x) => [x.id, x.count]))

describe("salesLine", () => {
  it("counts a queued wave as shortlisted, never as messaged, and takes it out of ready", () => {
    const l = salesLine({
      queue: [
        { id: "a", lane: "whatsapp" },
        { id: "b", lane: "email" },
        { id: "c", lane: "whatsapp" },
      ],
      proposed: ["a", "q"], // q: an older wave's school, already out of the queue
      schools: [s("q", "CONTACTED"), s("t", "TRIAL"), s("d", "DISCOVERY")],
    })
    expect(counts(l)).toEqual({ ready: 2, shortlist: 2, messaged: 0, talking: 1, trial: 1, paying: 0 })
    expect(l.lanes).toEqual({ whatsapp: 1, email: 1 })
    expect(l.sources).toEqual({ wave: 0, chat: 0, people: 2 })
  })

  it("moves a school from the shortlist to messaged once its opener went out", () => {
    const l = salesLine({ queue: [], proposed: ["a", "b"], schools: [s("a", "CONTACTED", { messaged: true })] })
    expect(counts(l)).toMatchObject({ shortlist: 1, messaged: 1 })
  })

  it("says about 280 openers per paying school from the assumptions", () => {
    const l = salesLine({ queue: [{ id: "a", lane: "email" }], proposed: [], schools: [] })
    expect(l.math.perPaying).toBe(280)
    expect(l.math.assumed).toBe(true)
    expect(l.steps.every((x) => x.rate === null)).toBe(true)
  })

  it("uses a measured rate from ten schools on, and never divides by a measured zero", () => {
    const sent = (n: number, replied: number) =>
      Array.from({ length: n }, (_, i) => s(`m${i}`, i < replied ? "WARM" : "CONTACTED", { messaged: true, replied: i < replied }))
    expect(salesLine({ queue: [], proposed: [], schools: sent(9, 3) }).steps[3].rate).toBeNull()
    const l = salesLine({ queue: [], proposed: [], schools: sent(20, 4) })
    expect(l.steps[3].rate).toMatchObject({ rate: 0.2, n: 20 })
    expect(l.math.perPaying).toBe(Math.round(1 / (0.2 * 0.175 * 0.3)))
    expect(salesLine({ queue: [], proposed: [], schools: sent(20, 0) }).math.perPaying).toBe(280)
  })

  it("says where the open schools came from", () => {
    const l = salesLine({
      queue: [], proposed: [],
      schools: [s("a", "WARM", { chat: true }), s("b", "WARM", { messaged: true, replied: true }), s("c", "PAID"), s("d", "LOST")],
    })
    expect(l.sources).toEqual({ wave: 1, chat: 1, people: 1 })
  })
})

describe("nextStepLine", () => {
  const now = new Date("2026-12-08T10:00:00Z")
  it("says late, today, ahead or missing", () => {
    expect(nextStepLine("2026-11-15T09:00:00Z", now).en).toBe("Next step 23 days late")
    expect(nextStepLine("2026-12-08T18:00:00Z", now).en).toBe("Next step is today")
    expect(nextStepLine("2026-12-09T01:00:00Z", now).en).toBe("Next step in 1 day")
    expect(nextStepLine(null, now).en).toBe("No next step set")
    expect(nextStepLine("soon", now).en).toBe("No next step set")
  })
})
