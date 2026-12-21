// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

import {
  ENTERPRISE_STUDENTS,
  FALLBACK_RATES,
  INSTALMENT_COUNT,
  INSTALMENT_SHARE,
  MIN_ANNUAL_SAR,
  MINIMUM_STUDENTS,
  RATE_SAR_PER_STUDENT_YEAR,
  TRIAL_MONTHS,
  annualPriceSAR,
} from "@/components/saas-marketing/pricing/rates"
import funnel from "@/components/sales-agent/funnel.json"
import {
  FUNNEL_MARKETS,
  funnelTotal,
  stablePrompt,
} from "@/components/sales-agent/prompt"
import { decideInbound } from "@/components/sales-agent/steps-pure"

const AGENT_DIR = join(process.cwd(), "src/components/sales-agent")
const KUN = process.env.KUN_DIR || join(homedir(), "kun")
const KUN_FILE = join(KUN, "departments/sales/funnel/hogwarts/v2.json")
const MARKETS_FILE = join(KUN, "content/media/markets.json")

const STAGES = [
  "opener",
  "reply",
  "qualify",
  "value_demo",
  "price",
  "objection",
  "close",
  "payments",
]
const TARGETS = new Set([...STAGES, ...funnel.targets])
const lines = (x: unknown) => (x as string[]).join("\n")

type Stage = {
  id: string
  ar: string[]
  en: string[]
  branches?: { when: string; to: string; key?: string }[]
  objections?: { key: string; to: string }[]
  silence: { steps: { ar: string[]; en: string[]; afterDays: number }[]; then: string }
}
const stages = funnel.stages as unknown as Stage[]

describe("the funnel copy", () => {
  it("is the recorded hash of kun's file", () => {
    const copy = readFileSync(join(AGENT_DIR, "funnel.json"))
    const recorded = readFileSync(join(AGENT_DIR, "funnel.sha256"), "utf8").trim()
    expect(createHash("sha256").update(copy).digest("hex")).toBe(recorded)
  })

  it.skipIf(!existsSync(KUN_FILE))("is byte for byte kun's file (run sync-funnel.ts)", () => {
    expect(readFileSync(join(AGENT_DIR, "funnel.json")).equals(readFileSync(KUN_FILE))).toBe(true)
  })

  it("is funnel version 2 with all eight stages in English and Arabic", () => {
    expect(funnel.version).toBe(2)
    expect(stages.map((s) => s.id)).toEqual(STAGES)
    for (const s of stages) {
      expect(lines(s.ar).trim() && lines(s.en).trim(), s.id).toBeTruthy()
    }
  })

  it("points every branch at a stage or a reserved end", () => {
    for (const s of stages) {
      for (const b of [...(s.branches ?? []), ...(s.objections ?? [])])
        expect(TARGETS.has(b.to), `${s.id} -> ${b.to}`).toBe(true)
      expect(TARGETS.has(s.silence.then), `${s.id} silence`).toBe(true)
    }
  })
})

describe("the funnel prices are the approved prices", () => {
  it("sa is rates.ts exactly", () => {
    const sa = funnel.price.markets.sa
    expect(sa.perStudentYear).toBe(RATE_SAR_PER_STUDENT_YEAR)
    expect(sa.minimumYear).toBe(MIN_ANNUAL_SAR)
    expect(sa.currency.en).toBe("SAR")
    expect(funnel.price.studentsCovered).toBe(MINIMUM_STUDENTS)
    expect(funnel.price.instalments).toBe(INSTALMENT_COUNT)
    expect(funnel.price.instalmentShare).toBe(INSTALMENT_SHARE)
    expect(funnel.price.trialMonths).toBe(TRIAL_MONTHS)
    expect(funnel.price.personAboveStudents).toBe(ENTERPRISE_STUDENTS)
    for (const n of [10, 48, 250, 300, 1000])
      expect(funnelTotal("sa", n), String(n)).toBe(annualPriceSAR(n))
  })

  it("the USD markets are rates.ts converted at the USD rate", () => {
    for (const id of ["eg", "sd", "rw"] as const) {
      const m = funnel.price.markets[id]
      expect(m.currency.en).toBe("USD")
      expect(m.perStudentYear).toBeCloseTo(RATE_SAR_PER_STUDENT_YEAR * FALLBACK_RATES.USD, 2)
      expect(m.minimumYear).toBeCloseTo(MIN_ANNUAL_SAR * FALLBACK_RATES.USD, 0)
    }
  })

  it.skipIf(!existsSync(MARKETS_FILE))("equals markets.json for every market", () => {
    const table = JSON.parse(readFileSync(MARKETS_FILE, "utf8"))
    for (const id of FUNNEL_MARKETS) {
      expect(funnel.price.markets[id].perStudentYear, id).toBe(table[id].price)
      expect(funnel.price.markets[id].currency.en, id).toBe(table[id].currency)
    }
  })
})

describe("the prompt reads the funnel", () => {
  it("a Sudanese school sees Sudan's price and not SAR", () => {
    const p = stablePrompt("sd")
    expect(p).toContain("Sudan: 6.4 USD per student per year")
    expect(p).toContain("1,600 USD")
    expect(p).not.toContain("SAR")
    expect(p).not.toContain("Saudi")
    expect(p).not.toContain("24 ")
  })

  it("a Saudi school sees the riyal price only", () => {
    const p = stablePrompt("sa")
    expect(p).toContain("24 SAR per student per year")
    expect(p).not.toContain("USD")
  })

  it("with no country it lists them all and asks first", () => {
    const p = stablePrompt()
    for (const id of FUNNEL_MARKETS) expect(p).toContain(funnel.price.markets[id].name.en)
    expect(p).toMatch(/ask which country first/)
  })

  it("carries the pitch, the objection answers and the hand-off reasons from the file", () => {
    const p = stablePrompt("sd")
    expect(p).toContain(funnel.pitch.en)
    for (const o of (stages[5] as unknown as { objections: { en: string[] }[] }).objections)
      expect(p).toContain(o.en[0].replace(/\{video\}/g, "film_url").replace(/\{(\w+)\}/g, "<$1>"))
    for (const r of funnel.handoffReasons) expect(p).toContain(`${r.key} (${r.en})`)
    expect(p).toMatch(/Never send a cold first message on WhatsApp/)
  })

  it("is byte-stable for one market", () => {
    expect(stablePrompt("sd")).toBe(stablePrompt("sd"))
  })
})

describe("a discount hands off", () => {
  it("in Arabic and in English the inbound decision is a hand-off, and the file names the reason", () => {
    const base = { mode: "agent", optedOut: false, paused: false }
    for (const text of ["نريد خصم", "can we get a discount please"])
      expect(decideInbound({ ...base, text })).toEqual({
        decision: "handoff",
        reason: "discount",
      })
    expect(funnel.handoffReasons.map((r) => r.key)).toContain("discount")
    expect(funnel.anyStage.handoff.when).toMatch(/discount/)
    expect(stablePrompt("sd")).toMatch(/discount \(A discount or a price exception\)/)
  })
})

describe("a scripted conversation walks all eight stages", () => {
  const fill = (s: string, lang: "ar" | "en") => {
    const m = funnel.price.markets.sd
    const students = 300
    const total = funnelTotal("sd", students)
    const vars: Record<string, string> = {
      school: "School",
      video: "film",
      deck: "deck",
      students: String(students),
      price: String(m.perStudentYear),
      currency: m.currency[lang],
      minimum: String(m.minimumYear),
      students_covered: String(funnel.price.studentsCovered),
      total: String(total),
      instalment: String(total * funnel.price.instalmentShare),
    }
    return s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `UNFILLED:${k}`)
  }

  // What the school does at each stage, by branch condition, ending at "won".
  const script: [string, string][] = [
    ["opener", "Any reply"],
    ["reply", "The school shows interest or asks a question"],
    ["qualify", "All seven facts are known and the school wants to see the product"],
    ["value_demo", "The school asks the price"],
    ["price", "The school accepts the price"],
    ["close", "A clear yes from the person who decides"],
    ["payments", "The owner confirms the money arrived"],
  ]

  for (const lang of ["ar", "en"] as const) {
    it(`goes from the opener to paid in ${lang}`, () => {
      const seen: string[] = []
      let at = "opener"
      for (const [stage, when] of script) {
        expect(at).toBe(stage)
        const s = stages.find((x) => x.id === stage)!
        const said = fill(lines(s[lang]), lang)
        expect(said.trim(), stage).toBeTruthy()
        expect(said, stage).not.toContain("UNFILLED")
        seen.push(stage)
        const b = s.branches!.find((x) => x.when === when)
        expect(b, `${stage}: ${when}`).toBeTruthy()
        at = b!.to
      }
      expect(at).toBe("won")
      // The objection stage is walked from the price push-back and back to close.
      const price = stages[4].branches!.find((b) => b.key === "price")!
      expect(price.to).toBe("objection")
      const obj = stages[5]
      for (const o of obj.objections!) {
        expect(fill(lines((o as unknown as Record<string, string[]>)[lang]), lang), o.key).not.toContain("UNFILLED")
      }
      expect(obj.objections!.find((o) => o.key === "price")!.to).toBe("close")
      seen.push("objection")
      expect(new Set(seen)).toEqual(new Set(STAGES))
    })

    it(`the price stage quotes Sudan's price in ${lang}, in USD`, () => {
      const said = fill(lines(stages[4][lang]), lang)
      expect(said).toContain("6.4")
      expect(said).toContain("1600")
      expect(said).toContain("1920") // 300 x 6.4
      expect(said).toContain("480") // 1920 / 4
      expect(said).not.toMatch(/SAR|ريال/)
    })
  }
})
