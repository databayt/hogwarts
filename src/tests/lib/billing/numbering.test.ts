import { describe, expect, it } from "vitest"

import {
  formatNumber,
  nextNumber,
  type SequenceClient,
} from "@/lib/billing/numbering"

/** An in-memory stand-in for the INSERT ... ON CONFLICT counter. */
function fakeTx() {
  const rows = new Map<string, number>()
  const tx: SequenceClient = {
    async $queryRaw(_q: TemplateStringsArray, ...values: unknown[]) {
      const [, kind, year] = values as [string, string, number]
      const key = `${kind}:${year}`
      const next = (rows.get(key) ?? 0) + 1
      rows.set(key, next)
      return [{ last: next }] as never
    },
  }
  return { tx, rows }
}

describe("formatNumber", () => {
  it("pads to four digits with the kind prefix", () => {
    expect(formatNumber("invoice", 2026, 1)).toBe("BQ-2026-0001")
    expect(formatNumber("receipt", 2026, 42)).toBe("BQR-2026-0042")
    expect(formatNumber("invoice", 2027, 12345)).toBe("BQ-2027-12345")
  })
})

describe("nextNumber", () => {
  it("counts up per kind and year independently", async () => {
    const { tx } = fakeTx()
    expect(await nextNumber(tx, "invoice", 2026)).toBe("BQ-2026-0001")
    expect(await nextNumber(tx, "invoice", 2026)).toBe("BQ-2026-0002")
    expect(await nextNumber(tx, "receipt", 2026)).toBe("BQR-2026-0001")
    expect(await nextNumber(tx, "invoice", 2027)).toBe("BQ-2027-0001")
  })

  it("never repeats under concurrent calls", async () => {
    const { tx } = fakeTx()
    const all = await Promise.all(
      Array.from({ length: 20 }, () => nextNumber(tx, "invoice", 2026))
    )
    expect(new Set(all).size).toBe(20)
  })

  it("fails loudly when the counter returns nothing", async () => {
    const tx: SequenceClient = { $queryRaw: async () => [] as never }
    await expect(nextNumber(tx, "invoice", 2026)).rejects.toThrow()
  })
})
