// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

import { lineProblem, personalOf, priceClause } from "@/lib/funnel/personal"
import {
  chooseVariant,
  followUpVariant,
  renderVariant,
  type Variant,
} from "@/lib/funnel/waves"

import { buildQueue } from "../../../../scripts/funnel/queue"

const { variants } = JSON.parse(
  readFileSync(
    join(process.cwd(), "scripts/funnel/templates/variants.json"),
    "utf8"
  )
) as { variants: Variant[] }

const opener = (lang: "ar" | "en", market: string) =>
  chooseVariant("c1", "email", variants, new Map(), lang, market)
const text = (
  lang: "ar" | "en",
  market: string,
  country: string,
  line?: string
) =>
  renderVariant(opener(lang, market), {
    school: lang === "ar" ? "مدارس النيل" : "Nile School",
    deck: "https://d",
    country,
    line,
  }).text

describe("the price in a first message", () => {
  it("is the price of the school's own country", () => {
    expect(text("ar", "sd", "SD")).toContain(
      "6.4 دولار للطالب في السنة. الشهر الأول مجاني."
    )
    expect(text("ar", "eg", "EG")).toContain("6.4 دولار")
    expect(text("ar", "gulf", "SA")).toContain("24 ريال للطالب في السنة.")
    expect(text("ar", "gulf", "AE")).toContain("24 درهم")
    expect(text("en", "sd", "SD")).toContain(
      "$6.40 per student a year. The first month is free."
    )
    expect(text("en", "gulf", "SA")).toContain("24 SAR per student")
    expect(text("en", "gulf", "AE")).toContain("24 AED per student")
  })
  it("is left out where no price is approved", () => {
    expect(priceClause("QA", "en")).toBe("")
    expect(text("en", "gulf", "QA")).toContain("\nThe first month is free.")
    expect(text("ar", "gulf", "QA")).toContain("\nالشهر الأول مجاني.")
    expect(text("en", "gulf", "QA")).not.toMatch(/SAR|\$/)
  })
  it("never leaves a placeholder or a double gap in a text that is sent", () => {
    for (const v of variants.filter((x) => x.active))
      for (const country of ["SD", "SA", "AE", "EG", "QA", ""]) {
        const m = renderVariant(v, {
          school: "Nile School",
          deck: "https://d",
          video: v.video?.url ?? "https://v",
          country,
        })
        expect(`${m.subject}\n${m.text}`).not.toMatch(/[{}]|\n\n\n/)
      }
  })
})

describe("the line for one school", () => {
  const line = "We saw your new campus in Bahri."
  it("sits after the greeting, and leaves no gap when empty", () => {
    expect(text("en", "sd", "SD", line)).toContain(
      `Hello Nile School,\n\n${line}\n\nMeet`
    )
    expect(text("en", "sd", "SD")).toContain("Hello Nile School,\n\nMeet")
    expect(text("ar", "sd", "SD")).toContain("مدارس النيل،\n\nقابل")
  })
  it("is taken as written", () => {
    expect(text("en", "sd", "SD", "Cost is $& here")).toContain(
      "Cost is $& here"
    )
  })
  it("refuses links, prices, blanks and long or broken lines", () => {
    expect(lineProblem(line)).toBeNull()
    expect(lineProblem("")).toBeNull()
    expect(lineProblem("See https://x.y")).toBe("no links")
    expect(lineProblem("See balqalam.com")).toBe("no links")
    expect(lineProblem("Only $5")).toBe("no prices")
    expect(lineProblem("بسعر 5 دولار")).toBe("no prices")
    expect(lineProblem("Hi {school}")).toBe("no placeholders")
    expect(lineProblem("a\nb")).toBe("one line only")
    expect(lineProblem("x".repeat(161))).toMatch(/160/)
  })
  it("is dropped from the message when the CRM holds a bad one", () => {
    expect(
      personalOf({ country: "sd", openingLine: "www.x.com" }, "sd")
    ).toEqual({ country: "SD", line: "" })
  })
})

describe("follow-ups keep the opener's language", () => {
  it("waits when the language has no text", () => {
    expect(followUpVariant(variants, "email", "en", 2)?.lang).toBe("en")
    const arabic = variants.filter((v) => v.lang === "ar")
    expect(followUpVariant(arabic, "email", "en", 2)).toBeNull()
  })
})

describe("schools of other countries", () => {
  const cairo = {
    id: "c-eg",
    name: "Cairo Modern School",
    stage: "COLD",
    country: "EG",
    principalContact: "info@school.example",
  }
  it("enter the queue only when a person checked them", () => {
    expect(buildQueue([cairo])).toHaveLength(0)
    expect(buildQueue([cairo], [], new Set(["other"]))).toHaveLength(0)
    expect(buildQueue([cairo], [], new Set(["c-eg"]))[0]).toMatchObject({
      lane: "email",
      country: "EG",
    })
  })
})
