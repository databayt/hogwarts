import { describe, expect, it } from "vitest"

import { studentBand, systemOption } from "@/lib/sales-line/twenty"

describe("Twenty SELECT mapping for the chat's qualify answers", () => {
  it("bands the student count like funnel-schema.ts", () => {
    expect(studentBand(48)).toBe("MICRO")
    expect(studentBand(100)).toBe("SMALL")
    expect(studentBand(299)).toBe("SMALL")
    expect(studentBand(300)).toBe("MID")
    expect(studentBand(1000)).toBe("LARGE")
  })
  it("maps the agent's free text to a currentSystem option", () => {
    expect(systemOption("none")).toBe("NONE")
    expect(systemOption("paper")).toBe("PAPER")
    expect(systemOption("دفاتر")).toBe("PAPER")
    expect(systemOption("excel")).toBe("EXCEL")
    expect(systemOption("Some School App")).toBe("COMPETITOR")
    expect(systemOption("  ")).toBe("UNKNOWN")
  })
})
