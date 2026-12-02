import { describe, expect, it } from "vitest"

import {
  computeMetrics,
  conv,
  FIT_MIN_REACHED,
  priceSAR,
  probabilities,
  rankBottlenecks,
  wilson,
  type SchoolRecord,
} from "@/lib/funnel/metrics"

const rec = (id: string, over: Partial<SchoolRecord> = {}): SchoolRecord => ({
  companyId: id,
  lane: "email",
  seg: "gulf-A",
  variantId: "email-ar@2",
  status: "sent",
  sentAt: "2026-12-01T00:00:00Z",
  events: [],
  stage: "CONTACTED",
  outreachStatus: "SENT",
  studentCount: null,
  lastOutreachAt: "2026-12-01T00:00:00Z",
  ...over,
})

describe("wilson", () => {
  it("matches the reference interval for 8/10", () => {
    const w = wilson(8, 10)
    expect(w.rate).toBeCloseTo(0.8, 5)
    expect(w.lo).toBeCloseTo(0.4902, 3)
    expect(w.hi).toBeCloseTo(0.9433, 3)
  })
  it("is vacuous at n=0 and never leaves [0,1]", () => {
    expect(wilson(0, 0)).toEqual({ rate: 0, lo: 0, hi: 1 })
    const z = wilson(0, 20)
    expect(z.lo).toBe(0)
    expect(z.hi).toBeGreaterThan(0.1)
    expect(wilson(20, 20).hi).toBe(1)
  })
})

describe("conv", () => {
  it("is null with nobody entering, else carries n", () => {
    expect(conv(0, 0)).toBeNull()
    expect(conv(1, 4)).toMatchObject({ rate: 0.25, n: 4 })
  })
})

describe("rankBottlenecks", () => {
  it("ranks the step furthest under its prior, weighted by volume", () => {
    // 100 reached → 90 delivered → 0 replied (prior 8%): the reply step leaks.
    const b = rankBottlenecks([100, 90, 0, 0, 0, 0, 0, 0])
    expect(b[0].stage).toBe("replied")
    expect(b[0].action).toBe("pnpm crm:funnel-learn --propose")
  })
  it("a leak on 10 entrants does not outrank the same leak on 1000", () => {
    const small = rankBottlenecks([10, 10, 0, 0, 0, 0, 0, 0])[0]
    const big = rankBottlenecks([1000, 1000, 0, 0, 0, 0, 0, 0])[0]
    expect(big.score).toBeGreaterThan(small.score)
  })
  it("skips steps nobody entered and scores 0 when at or above prior", () => {
    expect(rankBottlenecks([0, 0, 0, 0, 0, 0, 0, 0])).toEqual([])
    const ok = rankBottlenecks([10, 10, 5, 0, 0, 0, 0, 0])
    expect(ok.find((x) => x.stage === "delivered")!.score).toBe(0)
  })
})

describe("probabilities", () => {
  it("are labelled priors below the fit threshold, fitted at it", () => {
    expect(probabilities([FIT_MIN_REACHED - 1, 0, 0, 0, 0, 0, 0, 0]).source).toBe(
      "prior"
    )
    expect(probabilities([FIT_MIN_REACHED, 0, 0, 0, 0, 0, 0, 0]).source).toBe(
      "fitted"
    )
  })
  it("P(paid | paid) = 1 and shrinks monotonically toward the top", () => {
    const { probs } = probabilities([0, 0, 0, 0, 0, 0, 0, 0])
    expect(probs.paid).toBe(1)
    expect(probs.quoted).toBeCloseTo(0.5)
    expect(probs.reached).toBeLessThan(probs.replied)
  })
})

describe("computeMetrics", () => {
  const asOf = "2026-12-10T00:00:00Z"
  it("counts cumulatively, prices at the 6,000 minimum, flags stalls", () => {
    const m = computeMetrics({
      asOf,
      variants: [{ id: "email-ar@2", lane: "email", active: true }],
      schools: [
        rec("a"),
        rec("b", { events: [{ at: "2026-12-02T00:00:00Z", kind: "replied" }] }),
        rec("c", { stage: "TRIAL", studentCount: 500 }),
        rec("d", { status: "queued", outreachStatus: null, stage: "COLD" }),
      ],
    })
    const c = Object.fromEntries(m.stages.map((s) => [s.id, s.count]))
    expect(c.reached).toBe(3) // the queued one never went out
    expect(c.replied).toBe(2)
    expect(c.trial).toBe(1)
    expect(c.paid).toBe(0)
    expect(m.cash.probSource).toBe("prior")
    expect(m.cash.pipelineSAR).toBeGreaterThan(0)
    expect(m.stall.every((s) => s.daysSinceTouch >= 3)).toBe(true)
    expect(m.variants[0]).toMatchObject({ sent: 3, replied: 1 })
  })
  it("prices small and unknown schools at the yearly minimum", () => {
    expect(priceSAR(null)).toBe(6000)
    expect(priceSAR(100)).toBe(6000)
    expect(priceSAR(500)).toBe(12000)
  })
})
