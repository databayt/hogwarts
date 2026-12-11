import { describe, expect, it } from "vitest"

import {
  DETAILS_CAP,
  capCheck,
  classifyPhone,
  gapLane,
  googleSignal,
  languageFor,
  lookedUp,
  matchCandidate,
  monthKey,
  nameSimilarity,
  sameCountry,
  type Candidate,
  type LedgerLine,
} from "@/lib/crm/places"
import { normalizePhone } from "../../../../scripts/crm/normalize-contacts"

const cand = (name: string, address = "Khartoum, Sudan", types = ["school"]): Candidate => ({
  id: `id-${name}`,
  name,
  address,
  types,
})

describe("gapLane", () => {
  it.each([
    ["phone", { schoolPhone: "+249912345678" }, "CONTACTABLE"],
    ["email", { principalContact: "a@b.sd" }, "CONTACTABLE"],
    ["fb page", { facebook: { primaryLinkUrl: "https://facebook.com/x" } }, "FB_PAGE"],
    ["fb group is not a page", { facebook: { primaryLinkUrl: "https://facebook.com/groups/x" } }, "MAP_ONLY"],
    ["website", { domainName: { primaryLinkUrl: "https://x.sd" } }, "WEBSITE"],
    ["nothing", {}, "MAP_ONLY"],
  ] as const)("%s", (_, c, lane) => expect(gapLane(c)).toBe(lane))
})

describe("nameSimilarity", () => {
  it.each<[string, string, string, "high" | "low"]>([
    ["same", "مدرسة الخرطوم شرق الخاصة", "مدرسة الخرطوم شرق الخاصة بنين", "high"],
    ["hamza fold", "مدرسة الإبداع", "مدرسه الابداع الأساسية", "high"],
    ["english", "Khartoum International Community School KICS", "KICS Khartoum Community School", "high"],
    ["typo", "مدرسة الأمل النموذجية", "مدرسة الامل النموزجية", "high"],
    ["different school", "مدرسة النور الخاصة", "مدرسة الأمل الخاصة", "low"],
    ["only generic words", "مدرسة", "مدرسة", "low"],
    ["cross script", "مدرسة الخرطوم", "Khartoum School", "low"],
  ])("%s", (_, a, b, want) => {
    const s = nameSimilarity(a, b)
    if (want === "high") expect(s).toBeGreaterThanOrEqual(0.6)
    else expect(s).toBeLessThan(0.6)
  })
})

describe("sameCountry", () => {
  it.each([
    ["Khartoum, Sudan", "SD", true],
    ["الخرطوم، السودان", "SD", true],
    ["Juba, South Sudan", "SD", false],
    ["Cairo, Egypt", "SD", false],
    ["Riyadh, Saudi Arabia", "SA", true],
    ["Somewhere", "XX", false],
    ["Khartoum, Sudan", "", false],
  ])("%s / %s", (addr, iso, want) => expect(sameCountry(addr, iso)).toBe(want))
})

describe("matchCandidate", () => {
  const school = { name: "مدرسة الخرطوم شرق الخاصة بنين", country: "SD" }

  it("accepts a clean match", () => {
    const d = matchCandidate(school, [cand("مدرسة الخرطوم شرق الخاصة")])
    expect(d.accept).toBe(true)
  })
  it.each<[string, Candidate[], string]>([
    ["no results", [], "no results"],
    ["weak name", [cand("مدرسة النور الخاصة")], "name too different"],
    ["wrong country", [cand("مدرسة الخرطوم شرق الخاصة", "Cairo, Egypt")], "not in the same country"],
    ["South Sudan is not Sudan", [cand("مدرسة الخرطوم شرق الخاصة", "Juba, South Sudan")], "not in the same country"],
    ["not a school", [cand("مطعم الخرطوم شرق", "Khartoum, Sudan", ["restaurant"])], "not a school"],
    [
      "ambiguous",
      [cand("مدرسة الخرطوم شرق الخاصة"), cand("مدرسة الخرطوم شرق الخاصة للبنات")],
      "ambiguous: two close candidates",
    ],
  ])("rejects: %s", (_, cs, reason) => {
    const d = matchCandidate(school, cs)
    expect(d.accept).toBe(false)
    if (!d.accept) expect(d.reason).toBe(reason)
  })
  it("rejects a name with nothing distinguishing", () => {
    const d = matchCandidate({ name: "مدرسة", country: "SD" }, [cand("مدرسة")])
    expect(d.accept).toBe(false)
  })
  it("a type-less place passes on a school word in its name", () => {
    expect(matchCandidate(school, [cand("مدرسة الخرطوم شرق الخاصة", "Khartoum, Sudan", [])]).accept).toBe(true)
  })
  it("a clearly weaker runner-up does not make it ambiguous", () => {
    const d = matchCandidate(school, [cand("مدرسة الخرطوم شرق الخاصة"), cand("مدرسة النور الخاصة")])
    expect(d.accept).toBe(true)
  })
})

describe("capCheck: the hard cap", () => {
  it.each<[string, number, number, number | undefined, boolean, number]>([
    ["fresh month", 0, 0, undefined, true, 950],
    ["one under", 949, 0, undefined, true, 1],
    ["at the cap", 950, 0, undefined, false, 0],
    ["over the cap", 1200, 0, undefined, false, 0],
    ["limit binds first", 10, 4, 5, true, 1],
    ["limit reached", 10, 5, 5, false, 0],
    ["limit 0 means none", 10, 99, 0, true, 940],
  ])("%s", (_, month, run, limit, allowed, left) => {
    const v = capCheck({ detailsThisMonth: month, detailsThisRun: run, limit })
    expect(v.allowed).toBe(allowed)
    expect(v.left).toBe(left)
  })
  it("names the reason", () => {
    expect(capCheck({ detailsThisMonth: DETAILS_CAP, detailsThisRun: 0 }).why).toBe("monthly cap")
    expect(capCheck({ detailsThisMonth: 0, detailsThisRun: 3, limit: 3 }).why).toBe("run limit")
  })
  it("stays under Google's 1,000", () => expect(DETAILS_CAP).toBeLessThan(1000))
})

describe("lookedUp", () => {
  const l = (kind: LedgerLine["kind"], companyId: string): LedgerLine => ({ at: "x", kind, companyId })
  it("a school with a details line, or a rejection, is never repeated", () => {
    const s = lookedUp([l("details", "a"), l("reject", "b"), l("search", "c"), l("applied", "d")])
    expect([...s].sort()).toEqual(["a", "b"])
  })
})

describe("monthKey", () => {
  it("is YYYY-MM in UTC", () => expect(monthKey(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12"))
})

describe("classifyPhone", () => {
  it("a Sudanese mobile is a WhatsApp candidate", () => {
    const p = classifyPhone({ internationalPhoneNumber: "+249 91 234 5678", nationalPhoneNumber: "091 234 5678" }, "SD", normalizePhone)
    expect(p).toEqual({ e164: "+249912345678", reach: "MOBILE", whatsapp: true })
  })
  it("a landline is not", () => {
    const p = classifyPhone({ internationalPhoneNumber: "+249 83 377 1234" }, "SD", normalizePhone)
    expect(p?.reach).toBe("LANDLINE")
    expect(p?.whatsapp).toBe(false)
  })
  it("falls back to the national form", () => {
    const p = classifyPhone({ nationalPhoneNumber: "0912345678" }, "SD", normalizePhone)
    expect(p?.e164).toBe("+249912345678")
  })
  it("returns null for nothing or junk", () => {
    expect(classifyPhone({}, "SD", normalizePhone)).toBeNull()
    expect(classifyPhone({ nationalPhoneNumber: "123" }, "SD", normalizePhone)).toBeNull()
  })
})

describe("googleSignal", () => {
  it.each<[string, number | null | undefined, number | null | undefined, number]>([
    ["none", null, null, 0],
    ["zero", 0, 5, 0],
    ["one review, perfect stars: no rating bonus yet", 1, 5, 1],
    ["nine reviews", 9, 3, 3],
    ["nine reviews, good stars", 9, 4.5, 5],
    ["ninety-nine", 99, 3, 6],
    ["many reviews, great stars caps at 8", 5000, 4.8, 8],
    ["mid stars", 99, 3.7, 7],
    ["garbage", Number.NaN, 4, 0],
  ])("%s", (_, n, r, want) => expect(googleSignal(n, r)).toBe(want))
})

describe("languageFor", () => {
  it("picks the script of the name", () => {
    expect(languageFor("مدرسة الأمل")).toBe("ar")
    expect(languageFor("Al Amal School")).toBe("en")
  })
})
