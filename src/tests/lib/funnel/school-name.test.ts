import { describe, expect, it } from "vitest"

import { schoolName } from "@/lib/funnel/school-name"

describe("schoolName", () => {
  it.each([
    [
      "Khartoum International School Alfayha branch",
      "مدارس الخرطوم انترناشونل",
    ],
    [
      "Khartoum international high schools مدارس الخرطوم العالمية العليا",
      "مدارس الخرطوم العالمية العليا",
    ],
    ["مدارس المعلم _بورتسودان", "مدارس المعلم بورتسودان"],
    ["مدراس البيارق الخاصة", "مدارس البيارق الخاصة"],
    ["اكاديمية السيسي الدامر", "أكاديمية السيسي الدامر"],
    ["مدرسة الجزيرة الخاصة‎", "مدرسة الجزيرة الخاصة"],
    ["مدارس القمة", "مدارس القمة"],
    ["مدارس Cambridge الدولية", "مدارس Cambridge الدولية"],
    ["Khartoum School for Girls Bahri branch", "Khartoum School for Girls Bahri branch"],
  ])("%s", (raw, said) => {
    expect(schoolName(raw, "ar")).toBe(said)
  })

  it("leaves an English name it cannot translate whole", () => {
    expect(schoolName("Unity High School", "ar")).toBe("Unity High School")
  })

  it("only drops the branch in an English message", () => {
    expect(
      schoolName("Khartoum International School Alfayha branch", "en")
    ).toBe("Khartoum International School")
  })
})
