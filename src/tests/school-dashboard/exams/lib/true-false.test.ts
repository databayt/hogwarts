import { describe, expect, it } from "vitest"

import { isTrueSelection } from "@/components/school-dashboard/exams/lib/true-false"

describe("isTrueSelection", () => {
  it("reads the web player's value", () => {
    expect(isTrueSelection("true")).toBe(true)
    expect(isTrueSelection("false")).toBe(false)
  })
  it("reads the option index (0 = True)", () => {
    expect(isTrueSelection("0")).toBe(true)
    expect(isTrueSelection("1")).toBe(false)
  })
  it("treats nothing selected as not true", () => {
    expect(isTrueSelection(undefined)).toBe(false)
    expect(isTrueSelection("")).toBe(false)
  })
})
