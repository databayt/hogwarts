import { describe, expect, it } from "vitest"

import registry from "../../../../scripts/funnel/templates/variants.json"

import {
  bucket,
  chooseVariant,
  incumbentOf,
  langFor,
  marketOf,
  MIN_SAMPLE,
  renderVariant,
  replyRate,
  variantStats,
  type LedgerRow,
  type Variant,
  type WaveLedger,
} from "@/lib/funnel/waves"

const v = (id: string, over: Partial<Variant> = {}): Variant => ({
  id,
  lane: "whatsapp",
  lang: "ar",
  active: true,
  parent: null,
  createdAt: "2026-08-22",
  body: ["مرحبا {school}", "{deck}"],
  ...over,
})

const row = (variant: string, events: LedgerRow["events"] = [], status: LedgerRow["status"] = "sent"): LedgerRow => ({
  companyId: Math.random().toString(36),
  name: "s",
  lane: "whatsapp",
  seg: "sd-A",
  to: "+249900000000",
  variant,
  at: "2026-09-28T00:00:00Z",
  status,
  events,
})

describe("renderVariant", () => {
  it("fills {school} and {deck} in subject and body", () => {
    const r = renderVariant(v("a", { subject: "عن {school}" }), { school: "مدرسة النيل", deck: "https://d" })
    expect(r.subject).toBe("عن مدرسة النيل")
    expect(r.text).toBe("مرحبا مدرسة النيل\nhttps://d")
  })
})

describe("variantStats + replyRate", () => {
  it("counts sends, ignores failed, excludes bounces from the denominator", () => {
    const l: WaveLedger = {
      wave: "w1",
      createdAt: "",
      rows: [
        row("a", [{ at: "", kind: "replied" }]),
        row("a", [{ at: "", kind: "bounced" }]),
        row("a"),
        row("a", [], "failed"),
      ],
    }
    const s = variantStats([l]).get("a")!
    expect(s.sent).toBe(3)
    expect(s.bounced).toBe(1)
    expect(s.replied).toBe(1)
    expect(replyRate(s)).toBeCloseTo(0.5)
  })
})

describe("chooseVariant", () => {
  it("one active variant → always it", () => {
    const vs = [v("wa-ar@1"), v("wa-ar@0", { active: false })]
    for (const id of ["x", "y", "z"]) expect(chooseVariant(id, "whatsapp", vs, new Map()).id).toBe("wa-ar@1")
  })

  it("is deterministic per company", () => {
    const vs = [v("a"), v("b", { createdAt: "2026-09-30" })]
    expect(chooseVariant("school-1", "whatsapp", vs, new Map()).id).toBe(
      chooseVariant("school-1", "whatsapp", vs, new Map()).id
    )
  })

  it("splits roughly 80/20 incumbent/challenger", () => {
    const vs = [v("old"), v("new", { createdAt: "2026-09-30" })]
    let challenger = 0
    for (let i = 0; i < 2000; i++) if (chooseVariant(`c${i}`, "whatsapp", vs, new Map()).id === "new") challenger++
    expect(challenger / 2000).toBeGreaterThan(0.15)
    expect(challenger / 2000).toBeLessThan(0.25)
  })

  it("the incumbent is the better proven variant, not merely the older", () => {
    const vs = [v("old"), v("new", { createdAt: "2026-09-30" })]
    const stats = new Map([
      ["old", { sent: MIN_SAMPLE, delivered: 0, bounced: 0, replied: 1, optedOut: 0 }],
      ["new", { sent: MIN_SAMPLE, delivered: 0, bounced: 0, replied: 4, optedOut: 0 }],
    ])
    expect(incumbentOf(vs, stats).id).toBe("new")
  })

  it("an unproven challenger does not displace the incumbent", () => {
    const vs = [v("old"), v("new", { createdAt: "2026-09-30" })]
    const stats = new Map([["new", { sent: 3, delivered: 0, bounced: 0, replied: 3, optedOut: 0 }]])
    expect(incumbentOf(vs, stats).id).toBe("old")
  })

  it("prefers the requested language, falls back to any active one in the lane", () => {
    const vs = [v("ar", { lane: "email" }), v("en", { lane: "email", lang: "en" })]
    expect(chooseVariant("x", "email", vs, new Map(), "en").id).toBe("en")
    expect(chooseVariant("x", "email", [vs[0]], new Map(), "en").id).toBe("ar")
  })

  it("throws when a lane has nothing active", () => {
    expect(() => chooseVariant("x", "email", [v("a")], new Map())).toThrow(/no active variant/)
  })
})

describe("bucket", () => {
  it("is stable and in 0–99", () => {
    expect(bucket("abc")).toBe(bucket("abc"))
    for (let i = 0; i < 100; i++) {
      const b = bucket(`k${i}`)
      expect(b).toBeGreaterThanOrEqual(0)
      expect(b).toBeLessThan(100)
    }
  })
})

describe("langFor", () => {
  it.each([
    ["American School of Doha", "gulf", "en"],
    ["Dubai College", "gulf", "en"],
    ["Khartoum International Community School (KICS)", "sd", "en"],
    ["Dhahran Ahsliyya Schools", "gulf", "ar"],
    ["St. Christopher's School Bahrain", "gulf", "en"],
    ["Cedar School", "gulf", "en"],
    ["Al Rawda Private School", "gulf", "ar"],
    ["Unity High School", "sd", "ar"],
    ["مدارس الخرطوم شرق الخاصة", "sd", "ar"],
    ["Khartoum international high schools مدارس الخرطو", "sd", "ar"],
    ["Anything", "other", "en"],
  ])("%s (%s) → %s", (name, rail, lang) => {
    expect(langFor(name, rail)).toBe(lang)
  })
})

describe("a text written for one market stays there", () => {
  const texts = registry.variants.filter((x) => x.lane === "email").map((x) => ({ ...x, active: true })) as Variant[]
  const pick = (rail: string, lang: "ar" | "en") =>
    Array.from({ length: 300 }, (_, i) => chooseVariant(`c${i}`, "email", texts, new Map(), lang, rail))
  it("never gives a school another market's price", () => {
    for (const rail of ["sd", "gulf", "eg"])
      for (const lang of ["ar", "en"] as const) for (const t of pick(rail, lang)) expect([undefined, rail]).toContain(t.market)
  })
  it("reads the country from the queue row's segment, and uses that country's own text", () => {
    for (const rail of ["gulf", "eg"])
      for (const t of pick(marketOf(`${rail}-C`), "ar")) expect(t.market).toBe(rail)
    // Sudan has no text of its own: the general one is written for it.
    expect(pick(marketOf("sd-C"), "ar").every((t) => !t.market)).toBe(true)
    expect(pick(marketOf("other-C"), "en").every((t) => !t.market)).toBe(true)
  })
  it("names no Sudan in a Gulf or Egypt text, and prices each in its own currency", () => {
    for (const t of texts.filter((x) => x.market)) {
      const all = [t.subject, ...t.body].join("\n")
      expect(all).not.toMatch(/سودان|Sudan/)
      if (t.market !== "gulf") expect(all).not.toMatch(/ريال|SAR/)
      if (t.market === "gulf") expect(all).not.toMatch(/دولار|\$/)
    }
  })
  it("opens with the founder's message everywhere: price per student, no minimum, a way to stop", () => {
    const live = texts.find((x) => x.id === "email-ar@4")!
    const gulf = texts.find((x) => x.id === "email-ar-gulf@1")!
    expect(gulf.body).toEqual(live.body)
    for (const t of texts.filter((x) => x.createdAt === "2026-12-21")) {
      expect(t.body.join(" ").split(/\s+/).length).toBeLessThanOrEqual(90)
      expect(t.body.join("\n")).not.toMatch(/6,000|1,600|minimum|حد أدنى/)
      expect(t.body.at(-1)).toMatch(/stop|إيقاف/)
    }
  })
})
