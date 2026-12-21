import { describe, expect, it } from "vitest"

import {
  computeMetrics,
  conv,
  FIT_MIN_REACHED,
  instalmentsDue,
  instalmentTotal,
  sumCollected,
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
  it("counts cumulatively, prices the pipeline, flags stalls", () => {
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
  it("prices each student at 24 with no minimum; an unknown school counts as 250", () => {
    expect(priceSAR(null)).toBe(6000)
    expect(priceSAR(1)).toBe(24)
    expect(priceSAR(100)).toBe(2400)
    expect(priceSAR(500)).toBe(12000)
  })
})

const worked = (id: string, stage: string, over: Partial<SchoolRecord> = {}) =>
  rec(id, {
    source: "worked",
    status: "queued",
    sentAt: "",
    events: [],
    stage,
    outreachStatus: null,
    lastOutreachAt: "2026-12-01T00:00:00Z",
    ...over,
  })

describe("worked deals (#571)", () => {
  const asOf = "2026-12-10T00:00:00Z"
  const input = (schools: SchoolRecord[]) => ({
    asOf,
    variants: [{ id: "email-ar@2", lane: "email" as const, active: true }],
    schools,
  })
  const base = [
    rec("a"),
    rec("b", { events: [{ at: "2026-12-02T00:00:00Z", kind: "replied" }] }),
  ]
  const extra = [
    worked("w1", "WARM"),
    worked("w2", "DISCOVERY"),
    worked("w3", "TRIAL"),
  ]

  it("counts them at their stage gates", () => {
    const c = Object.fromEntries(
      computeMetrics(input([...base, ...extra])).stages.map((s) => [s.id, s.count])
    )
    expect(c.qualified).toBe(2) // DISCOVERY + TRIAL
    expect(c.trial).toBe(1)
    expect(c.replied).toBe(4) // 1 wave reply + 3 worked at WARM or beyond
  })

  it("leaves the wave rates, variants and stalls untouched", () => {
    const a = computeMetrics(input(base))
    const b = computeMetrics(input([...base, ...extra]))
    const conv = (m: typeof a, id: string) => m.stages.find((s) => s.id === id)!.conv
    expect(conv(b, "delivered")).toEqual(conv(a, "delivered"))
    expect(conv(b, "replied")).toEqual(conv(a, "replied"))
    expect(b.variants).toEqual(a.variants)
    expect(b.segments).toEqual(a.segments)
    expect(b.stall.map((s) => s.companyId)).toEqual(a.stall.map((s) => s.companyId))
  })

  it("quotedSAR: a recorded quote wins, PILOT's formula price is the fallback", () => {
    const m = computeMetrics(
      input([
        worked("p1", "PILOT", { quoteSAR: 9000 }),
        worked("p2", "PILOT"),
        worked("t1", "TRIAL", { quoteSAR: 50000 }), // not quoted yet
      ])
    )
    expect(m.cash.quotedSAR).toBe(9000 + 6000)
  })
})

describe("money (#570)", () => {
  const sched = (over = {}) => ({
    companyId: "s1",
    currency: "SAR",
    instalments: [
      { due: "2026-12-12", amount: 1500, paidAt: null },
      { due: "2027-01-12", amount: 1500, paidAt: null },
    ],
    ...over,
  })

  it("sumCollected is 0 with nothing recorded", () => {
    expect(sumCollected({})).toBe(0)
  })
  it("never double counts one payment seen by several sources", () => {
    expect(
      sumCollected({
        ledgerPaid: [{ companyId: "s1", amount: 1500 }],
        payments: [{ companyId: "s1", amount: 1500, at: "x" }],
        instalments: [
          sched({ instalments: [{ due: "2026-12-12", amount: 1500, paidAt: "x" }] }),
        ],
      })
    ).toBe(1500)
  })
  it("adds schools and several payments of one school; ignores junk and non-SAR", () => {
    expect(
      sumCollected({
        payments: [
          { companyId: "s1", amount: 1500, at: "x" },
          { companyId: "s1", amount: 1500, at: "y" },
          { companyId: "s2", amount: 6000, at: "z" },
          { companyId: "s3", amount: NaN, at: "z" },
        ],
        instalments: [
          sched({ companyId: "s4", currency: "SDG", instalments: [{ due: "2026-12-01", amount: 9, paidAt: "x" }] }),
        ],
      })
    ).toBe(9000)
  })
  it("a hand-edited paidAt still counts", () => {
    expect(
      sumCollected({
        instalments: [
          sched({ instalments: [{ due: "2026-12-01", amount: 1500, paidAt: "2026-12-02" }] }),
        ],
      })
    ).toBe(1500)
  })
  it("instalmentTotal sums a SAR schedule", () => {
    expect(instalmentTotal(sched())).toBe(3000)
    expect(instalmentTotal(sched({ currency: "USD" }))).toBe(0)
  })

  const asOf = "2026-12-10T08:00:00Z"
  it("lists late and due-within-7-days unpaid instalments, one per school", () => {
    const due = instalmentsDue(
      [
        sched({ instalments: [
          { due: "2026-12-01", amount: 1500, paidAt: null },
          { due: "2026-12-12", amount: 1500, paidAt: null },
        ] }),
        sched({ companyId: "s2" }), // 12-12: in window
        sched({ companyId: "s3", instalments: [{ due: "2026-12-30", amount: 1, paidAt: null }] }),
        sched({ companyId: "s4", instalments: [{ due: "2026-12-01", amount: 1, paidAt: "2026-12-02" }] }),
      ],
      asOf
    )
    expect(due.map((d) => [d.companyId, d.late])).toEqual([
      ["s1", true],
      ["s2", false],
    ])
    expect(due[0]).toMatchObject({ due: "2026-12-01", amount: 1500 })
  })
  it("treats day 7 as inside and day 8 as outside", () => {
    const one = (due: string) =>
      instalmentsDue([sched({ instalments: [{ due, amount: 1, paidAt: null }] })], asOf)
    expect(one("2026-12-17")).toHaveLength(1)
    expect(one("2026-12-18")).toHaveLength(0)
  })
})
