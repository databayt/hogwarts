/**
 * The sales line — the six steps a sales person reads, with true counts and the
 * math to one paying school. Pure: no fs, no network, no clock but `now`.
 *
 *   ready      reachable, never messaged, in no open wave
 *   shortlist  in a proposed wave, opener not sent yet
 *   messaged   an opener really went out (a queued card is not a message)
 *   talking    WARM, DISCOVERY, DEMO    trial  TRIAL, PILOT    paying  PAID
 *
 * The first three describe outreach, the last three where schools stand now. A
 * school can be in talks without any message: people bring schools too, so
 * `sources` says where the open and paying ones came from.
 *
 * A rate is measured once MIN_N schools entered the step; until then only the
 * expected one (STEP_PRIORS, an assumption) exists, and the screen says so.
 */
import { conv, MIN_PRICE_SAR, STEP_PRIORS, type Conv } from "./metrics"

export const MIN_N = 10

export const LINE_IDS = [
  "ready",
  "shortlist",
  "messaged",
  "talking",
  "trial",
  "paying",
] as const
export type LineId = (typeof LINE_IDS)[number]

const P = STEP_PRIORS
/** Expected share of the previous step that reaches this one. */
export const EXPECTED = {
  talking: P.delivered * P.replied,
  trial: P.qualified * P.tenant * P.trial,
  paying: P.quoted * P.paid,
} as const

export interface LineSchool {
  companyId: string
  /** Twenty stage, upper case. */
  stage: string
  /** An opener really went out to it. */
  messaged: boolean
  /** It answered that opener. */
  replied: boolean
  /** It typed its contact into the website chat. */
  chat: boolean
}

export interface LineInput {
  /** The outreach queue: ids by lane. */
  queue: { id: string; lane: "whatsapp" | "email" }[]
  /** Schools of every wave proposal. */
  proposed: string[]
  schools: LineSchool[]
}

const TALKING = new Set(["WARM", "DISCOVERY", "DEMO"])
const TRIAL = new Set(["TRIAL", "PILOT"])

export function salesLine(input: LineInput) {
  const messaged = input.schools.filter((s) => s.messaged)
  const sentIds = new Set(messaged.map((s) => s.companyId))
  const stageOf = new Map(input.schools.map((s) => [s.companyId, s.stage]))
  const moved = (id: string) => {
    const st = stageOf.get(id) ?? ""
    return TALKING.has(st) || TRIAL.has(st) || st === "PAID" || st === "LOST"
  }
  const shortlist = new Set(
    input.proposed.filter((id) => !sentIds.has(id) && !moved(id))
  )
  const ready = input.queue.filter((q) => !shortlist.has(q.id))
  const talking = input.schools.filter((s) => TALKING.has(s.stage)).length
  const trial = input.schools.filter((s) => TRIAL.has(s.stage)).length
  const paying = input.schools.filter((s) => s.stage === "PAID").length

  const measured = (k: number, n: number): Conv | null =>
    n >= MIN_N ? conv(k, n) : null
  const rates: Record<"talking" | "trial" | "paying", Conv | null> = {
    talking: measured(messaged.filter((s) => s.replied).length, messaged.length),
    trial: measured(trial + paying, talking + trial + paying),
    paying: measured(paying, trial + paying),
  }
  const counts: Record<LineId, number> = {
    ready: ready.length,
    shortlist: shortlist.size,
    messaged: messaged.length,
    talking,
    trial,
    paying,
  }
  const steps = LINE_IDS.map((id) => ({
    id,
    count: counts[id],
    rate: id in rates ? rates[id as keyof typeof rates] : null,
    expected: id in EXPECTED ? EXPECTED[id as keyof typeof EXPECTED] : null,
  }))

  // Openers needed for one paying school; a measured step replaces its assumption
  // (a measured 0% keeps the assumption: 1/0 says nothing).
  const step = (id: keyof typeof rates) => rates[id]?.rate || EXPECTED[id]
  const perPaying = Math.round(1 / (step("talking") * step("trial") * step("paying")))
  const reachable = ready.length + shortlist.size
  const expectedPaying = reachable / perPaying

  const open = input.schools.filter(
    (s) => TALKING.has(s.stage) || TRIAL.has(s.stage) || s.stage === "PAID"
  )
  const from = (s: LineSchool) =>
    s.chat ? "chat" : s.messaged ? "wave" : ("people" as const)
  const sources = { wave: 0, chat: 0, people: 0 }
  for (const s of open) sources[from(s)]++

  return {
    steps,
    lanes: {
      whatsapp: ready.filter((q) => q.lane === "whatsapp").length,
      email: ready.filter((q) => q.lane === "email").length,
    },
    sources,
    math: {
      perPaying,
      reachable,
      expectedPaying: Math.round(expectedPaying * 10) / 10,
      expectedSAR: Math.round((expectedPaying * MIN_PRICE_SAR) / 100) * 100,
      assumed: !rates.talking || !rates.trial || !rates.paying,
    },
  }
}
export type SalesLine = ReturnType<typeof salesLine>

/** What the CRM says about a worked school's next step. The date only, never its text. */
export function nextStepLine(
  at: string | null | undefined,
  now: Date
): { en: string; ar: string } {
  const due = at ? Date.parse(at) : NaN
  if (Number.isNaN(due)) return { en: "No next step set", ar: "لا خطوة قادمة محددة" }
  const day = (ms: number) => Math.floor(ms / 86_400_000)
  const late = day(now.getTime()) - day(due)
  if (late > 0)
    return {
      en: `Next step ${late} day${late === 1 ? "" : "s"} late`,
      ar: `الخطوة القادمة متأخرة · ${late} يوم`,
    }
  if (late === 0) return { en: "Next step is today", ar: "الخطوة القادمة اليوم" }
  return {
    en: `Next step in ${-late} day${late === -1 ? "" : "s"}`,
    ar: `الخطوة القادمة بعد ${-late} يوم`,
  }
}
