import { describe, expect, it } from "vitest"

import { buildQueue, isHeld, isJunkName, isSchoolName, isSudanese } from "../../../../scripts/funnel/queue"

const row = (id: string, name: string, phone: string, extra = {}) => ({
  id,
  name,
  stage: "COLD",
  tier: "B",
  country: "SA",
  originCountry: "SD",
  sourceReference: "sudafoot:sa:x",
  schoolPhone: phone,
  principalContact: null,
  outreachStatus: null,
  ...extra,
})

describe("buildQueue", () => {
  it("sends one message per recipient, to the shortest name", () => {
    const q = buildQueue([
      row("1", "مجمع الأمير سلطان التعليمي - القسم المتوسط", "+966557411272"),
      row("2", "مجمع الأمير سلطان التعليمي", "+966557411272"),
    ])
    expect(q.map((r) => r.id)).toEqual(["2"])
  })

  it("skips a recipient already messaged under another row", () => {
    const q = buildQueue([
      row("1", "Branch A", "+966557411272", { stage: "CONTACTED" }),
      row("2", "Branch B", "+966557411272"),
    ])
    expect(q).toHaveLength(0)
  })
})

describe("isJunkName", () => {
  it.each([
    ["لماذا أكاديمية السنار الحديثة ‼ رسالتنا : العمل معاً ... Facebook · Al Sanar 07‏/07‏/2024", true],
    ["Doha College", false],
    ["British International School Of Al Khobar المدرسة البريطانية العالمية بالخبر", false],
  ])("%s → %s", (name, junk) => expect(isJunkName(name)).toBe(junk))
})

describe("the target: Sudanese schools, in Sudan and abroad", () => {
  const c = (country: string, originCountry: string | null, sourceReference: string, name: string) => ({ id: "x", country, originCountry, sourceReference, name })
  it.each([
    ["in Sudan", c("SD", null, "", "مدارس المعلم"), true],
    ["abroad, from the directory of Sudanese schools", c("EG", "SD", "sudafoot:eg:x", "مدارس القمة"), true],
    ["abroad, the name says it", c("AE", "SD", "fb:x", "المدرسة السودانية بالخليج"), true],
    ["an Egyptian school the sweep tagged for «بحري»", c("EG", "SD", "fb:x", "مدرسة الجعافرة الابتدائية بحري"), false],
    ["a Gulf school", c("AE", null, "", "Aspin Nursery"), false],
  ])("%s", (_, x, want) => expect(isSudanese(x)).toBe(want))

  it("leaves clubs, colleges and people out", () => {
    for (const n of ["اكاديمية هاي كلاس للطيران فرع نيالا", "أكاديمية الدامر للبراعم والناشئين", "استاز في مدرسة شمبات", "Gezira College Of Technology"])
      expect(isSchoolName(n)).toBe(false)
    expect(isSchoolName("مدارس الشروق الخاصة الدمازين")).toBe(true)
  })

  it("holds a chain already in talks, whatever the hamza", () => {
    expect(isHeld("مدارس الابتكار الخاصة", ["الإبتكار"])).toBe(true)
    expect(isHeld("مدارس الشروق", ["الإبتكار", " "])).toBe(false)
  })
})
