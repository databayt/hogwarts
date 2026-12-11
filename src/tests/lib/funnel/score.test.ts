import { describe, expect, it } from "vitest"

import {
  branchCounts,
  familyKey,
  pickByOrder,
  scoreSchool,
  tierOf,
  type ScoreInput,
} from "@/lib/funnel/score"

const base: ScoreInput = { name: "Alpha School", country: "SD", originCountry: "SD" }

describe("scoreSchool signals", () => {
  it.each<[string, ScoreInput, string, number]>([
    ["private word", { ...base, name: "Alpha Private School" }, "pays", 20],
    ["arabic private", { ...base, name: "مدارس الأمل الخاصة" }, "pays", 20],
    ["no pays word", base, "pays", 0],
    ["mobile", { ...base, hasMobile: true }, "mobile", 15],
    ["email", { ...base, hasEmail: true }, "email", 10],
    ["both", { ...base, hasMobile: true, hasEmail: true }, "both", 5],
    ["mobile only is not both", { ...base, hasMobile: true }, "both", 0],
    ["abroad Sudanese", { ...base, country: "SA" }, "abroad", 10],
    ["in Sudan is not abroad", base, "abroad", 0],
    ["no country is not abroad", { ...base, country: "" }, "abroad", 0],
    ["Khartoum in name", { ...base, name: "Alpha Khartoum School" }, "city", 10],
    ["Omdurman in address", { ...base, address: { addressCity: "أم درمان" } }, "city", 10],
    ["port sudan in text", { ...base, addressText: "Port Sudan" }, "city", 10],
    ["facebook source", { ...base, sourceReference: "fb:page:1" }, "facebook", 5],
    ["facebook link", { ...base, facebook: { primaryLinkUrl: "https://facebook.com/x" } }, "facebook", 5],
    ["no facebook", base, "facebook", 0],
    ["good name", base, "name", 10],
    ["too short", { ...base, name: "Al" }, "name", 0],
    ["junk", { ...base, junk: true }, "name", 0],
    ["no google data", base, "google", 0],
    ["nine google reviews", { ...base, googleReviews: 9, googleRating: 3 }, "google", 3],
    ["google reviews + stars", { ...base, googleReviews: 99, googleRating: 4.6 }, "google", 8],
    ["a lone 5.0 earns no stars", { ...base, googleReviews: 1, googleRating: 5 }, "google", 1],
  ])("%s", (_, c, signal, pts) => {
    expect(scoreSchool(c).signals[signal]).toBe(pts)
  })

  it("branches: a chain of three beats a pair beats a single", () => {
    const b = branchCounts(["Alpha School", "Alpha School - West", "Alpha School فرع الشرق", "Beta School", "Beta School 2"])
    expect(scoreSchool(base, { branches: b }).signals.branches).toBe(15)
    expect(scoreSchool({ ...base, name: "Beta School" }, { branches: b }).signals.branches).toBe(0)
    expect(scoreSchool({ ...base, name: "Gamma School" }, { branches: b }).signals.branches).toBe(0)
  })

  it("google reviews lift the total but never past 100, and never when held", () => {
    const plain = scoreSchool(base).score
    expect(scoreSchool({ ...base, googleReviews: 99, googleRating: 4.6 }).score).toBe(plain + 8)
    expect(scoreSchool({ ...base, googleReviews: 99, googleRating: 4.6, held: true }).score).toBe(0)
  })

  it("on-hold chain scores 0", () => {
    const r = scoreSchool({ ...base, hasMobile: true, hasEmail: true, held: true })
    expect(r.score).toBe(0)
    expect(r.tier).toBe("C")
  })

  it("a full house caps at 100 and lands tier A", () => {
    const b = branchCounts(["Alpha Private Khartoum School", "Alpha Private Khartoum School - 2", "Alpha Private Khartoum School - 3"])
    const r = scoreSchool(
      { ...base, name: "Alpha Private Khartoum School", country: "SA", sourceReference: "fb:1", hasMobile: true, hasEmail: true },
      { branches: b }
    )
    expect(r.score).toBe(100)
    expect(r.tier).toBe("A")
  })
})

describe("tiers", () => {
  it.each([
    [100, "A"], [60, "A"], [59, "B"], [35, "B"], [34, "C"], [0, "C"],
  ] as const)("%i → %s", (s, t) => expect(tierOf(s)).toBe(t))
})

describe("familyKey", () => {
  it("folds Arabic letters and strips branch suffixes", () => {
    expect(familyKey("مدرسة الإبداع - فرع بحري")).toBe(familyKey("مدرسه الابداع"))
  })
})

describe("pickByOrder", () => {
  const ranked = [90, 80, 70, 60, 50, 40, 30, 20, 10, 0]
  it("top is the head", () => expect(pickByOrder(ranked, 3, "top")).toEqual([90, 80, 70]))
  it("bottom is the tail, lowest first", () => expect(pickByOrder(ranked, 3, "bottom")).toEqual([0, 10, 20]))
  it("spread is evenly spaced across the ranking", () => expect(pickByOrder(ranked, 5, "spread")).toEqual([90, 70, 40, 20, 0]))
  it("never more than there is", () => expect(pickByOrder([1, 2], 5, "bottom")).toEqual([2, 1]))
})
