import { describe, expect, it } from "vitest"

import {
  addMonthsUTC,
  billingStartFor,
  contractYearlyTotal,
  currencyForMarket,
  instalmentSchedule,
  monthEndUTC,
  trialEndsAtFor,
} from "@/lib/billing/instalments"
import {
  annualPriceSAR,
} from "@/components/saas-marketing/pricing/rates"

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const iso = (x: Date) => x.toISOString().slice(0, 10)

describe("contractYearlyTotal", () => {
  it("is the rates.ts price in minor units", () => {
    expect(contractYearlyTotal(300, "SAR")).toBe(annualPriceSAR(300) * 100)
    expect(contractYearlyTotal(300, "SAR")).toBe(7200 * 100)
  })

  it("has no minimum: a school of one pays for one", () => {
    expect(contractYearlyTotal(1, "SAR")).toBe(24 * 100)
    expect(contractYearlyTotal(48, "SAR")).toBe(1152 * 100)
    expect(contractYearlyTotal(250, "SAR")).toBe(6000 * 100)
  })

  it("prices SDG at the parallel-market rate, not the official one", () => {
    const sdg = contractYearlyTotal(250, "SDG")
    // 6,000 SAR = 1,600 USD x 10,214 SDG/USD, in minor units
    expect(sdg).toBe(Math.round(6000 * 0.266667 * 10214) * 100)
    expect(sdg).toBeGreaterThan(contractYearlyTotal(250, "SAR") * 1000)
  })

  it("maps market to currency", () => {
    expect(currencyForMarket("SD")).toBe("SDG")
    expect(currencyForMarket("sa")).toBe("SAR")
    expect(currencyForMarket("EG")).toBe("SAR")
  })
})

describe("month arithmetic", () => {
  it("clamps the day when adding months", () => {
    expect(iso(addMonthsUTC(d("2027-01-31"), 1))).toBe("2027-02-28")
    expect(iso(addMonthsUTC(d("2028-01-31"), 1))).toBe("2028-02-29")
    expect(iso(addMonthsUTC(d("2026-12-10"), 1))).toBe("2027-01-10")
  })

  it("finds the month end", () => {
    expect(iso(monthEndUTC(d("2027-02-10")))).toBe("2027-02-28")
    expect(iso(monthEndUTC(d("2026-12-31")))).toBe("2026-12-31")
  })

  it("starts billing after the free months, or at once with none", () => {
    expect(iso(billingStartFor(d("2026-12-10"), 1))).toBe("2027-01-10")
    expect(iso(billingStartFor(d("2026-12-10"), 0))).toBe("2026-12-10")
    expect(trialEndsAtFor(d("2026-12-10"), 0)).toBeNull()
    expect(iso(trialEndsAtFor(d("2026-12-10"), 1)!)).toBe("2027-01-10")
  })
})

describe("instalmentSchedule", () => {
  it("makes 4 x 25% on 4 consecutive month-ends", () => {
    const s = instalmentSchedule({
      yearlyTotal: 600000,
      billingStart: d("2027-01-10"),
    })
    expect(s.map((x) => iso(x.dueAt))).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
    ])
    expect(s.map((x) => x.amount)).toEqual([150000, 150000, 150000, 150000])
    expect(s.map((x) => x.instalment)).toEqual([1, 2, 3, 4])
    expect(s.every((x) => x.instalments === 4)).toBe(true)
  })

  it("starts in the contract month when there is no trial", () => {
    const start = billingStartFor(d("2026-12-10"), 0)
    const s = instalmentSchedule({ yearlyTotal: 100, billingStart: start })
    expect(iso(s[0].dueAt)).toBe("2026-12-31")
    expect(iso(s[3].dueAt)).toBe("2027-03-31")
  })

  it("crosses a year end", () => {
    const s = instalmentSchedule({
      yearlyTotal: 400,
      billingStart: d("2026-11-15"),
    })
    expect(s.map((x) => iso(x.dueAt))).toEqual([
      "2026-11-30",
      "2026-12-31",
      "2027-01-31",
      "2027-02-28",
    ])
  })

  it("always sums to the yearly total, the remainder on the last", () => {
    for (const total of [600000, 600001, 600002, 600003, 7, 1_000_000_001]) {
      const s = instalmentSchedule({
        yearlyTotal: total,
        billingStart: d("2027-01-01"),
      })
      expect(s.reduce((a, x) => a + x.amount, 0)).toBe(total)
    }
    const odd = instalmentSchedule({
      yearlyTotal: 10,
      billingStart: d("2027-01-01"),
    })
    expect(odd.map((x) => x.amount)).toEqual([2, 2, 2, 4])
  })

  it("covers the instalment's own month", () => {
    const [first] = instalmentSchedule({
      yearlyTotal: 100,
      billingStart: d("2027-01-10"),
    })
    expect(iso(first.periodStart)).toBe("2027-01-01")
    expect(iso(first.periodEnd)).toBe("2027-01-31")
  })
})
