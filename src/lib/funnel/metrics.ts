/**
 * Sales metrics — the pure half (no fs, no network, no clock but `asOf`).
 *
 * Reads plain per-school records (built by scripts/funnel/metrics.ts from the
 * wave ledgers + Twenty) and answers: where does the funnel leak, how fast does
 * it move, who is stalled, and what is the pipeline worth in SAR. Ids and
 * numbers only — nothing school-specific is stored here.
 *
 * Stage semantics (cumulative: a school counts at every stage up to its furthest):
 *   reached    a message was actually sent (ledger status "sent", or Twenty
 *              outreachStatus SENT / stage WARM or beyond)
 *   delivered  not bounced: Resend "delivered", or any reply, or a WhatsApp
 *              send (the phone reports no receipts, so a sent card stands in)
 *   replied    a "replied" event, or a person moved it to WARM
 *   qualified  Twenty stage DISCOVERY      tenant   DEMO (a tenant exists)
 *   trial      TRIAL                       quoted   PILOT (priced + running)
 *   paid       PAID
 */
import type { LedgerEvent, Lane } from "./waves"

export const STAGE_IDS = [
  "reached",
  "delivered",
  "replied",
  "qualified",
  "tenant",
  "trial",
  "quoted",
  "paid",
] as const
export type StageId = (typeof STAGE_IDS)[number]

export const STAGE_LABELS: Record<StageId, { en: string; ar: string }> = {
  reached: { en: "Reached", ar: "تم الوصول" },
  delivered: { en: "Delivered", ar: "وصلت الرسالة" },
  replied: { en: "Replied", ar: "ردّت" },
  qualified: { en: "Qualified", ar: "مؤهّلة" },
  tenant: { en: "Tenant created", ar: "أُنشئت المدرسة" },
  trial: { en: "In trial", ar: "في التجربة" },
  quoted: { en: "Quoted", ar: "عُرض السعر" },
  paid: { en: "Paid", ar: "دفعت" },
}

/** P(step succeeds | school is at the previous stage) — labelled PRIORS until
 * ≥ FIT_MIN_REACHED schools are reached, then shrunk toward the data. */
export const STEP_PRIORS: Record<Exclude<StageId, "reached">, number> = {
  delivered: 0.85,
  replied: 0.08,
  qualified: 0.5,
  tenant: 0.5,
  trial: 0.7,
  quoted: 0.6,
  paid: 0.5,
}
export const FIT_MIN_REACHED = 30
const SHRINK = 5 // pseudo-observations the prior is worth when fitting
export const PRICE_PER_STUDENT_SAR = 24
/** A guess, used only to value a school whose size nobody recorded. Not a price. */
export const ASSUMED_STUDENTS = 250
export const STALL_DAYS = 3

export const LEVERS: Record<
  Exclude<StageId, "reached">,
  { en: string; ar: string; action: string }
> = {
  delivered: {
    en: "Contact hygiene — fix the numbers and emails we send to",
    ar: "نظافة بيانات التواصل — تصحيح الأرقام والبريد",
    action: "/scrape contact gap",
  },
  replied: {
    en: "Opener variant — test a new first message",
    ar: "صيغة الرسالة الأولى — اختبار نص جديد",
    action: "pnpm crm:funnel-learn --propose",
  },
  qualified: {
    en: "Qualifying questions — ask what decides the school",
    ar: "أسئلة التأهيل — ما الذي يحسم قرار المدرسة",
    action: "funnel skill §3: revise the one question per gate",
  },
  tenant: {
    en: "Onboarding + support — get the school set up",
    ar: "التأهيل والدعم — تجهيز المدرسة",
    action: "/school-support, then onboarding checklist",
  },
  trial: {
    en: "Onboarding + support — make the trial succeed",
    ar: "التأهيل والدعم — إنجاح التجربة",
    action: "/school-support, then onboarding checklist",
  },
  quoted: {
    en: "Offer, terms and collection — the price and how it is asked for",
    ar: "العرض والشروط والتحصيل",
    action: "/pricing, /proposal",
  },
  paid: {
    en: "Offer, terms and collection — close and collect",
    ar: "العرض والشروط والتحصيل",
    action: "/pricing, /proposal",
  },
}

// ── Intervals ────────────────────────────────────────────────────────────────

export interface Interval {
  rate: number
  lo: number
  hi: number
}

/** Wilson score interval, 95%. n = 0 is the vacuous [0, 1]. */
export function wilson(k: number, n: number, z = 1.96): Interval {
  if (n <= 0) return { rate: 0, lo: 0, hi: 1 }
  const p = k / n
  const z2 = z * z
  const denom = 1 + z2 / n
  const centre = (p + z2 / (2 * n)) / denom
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom
  return {
    rate: p,
    lo: Math.max(0, centre - half),
    hi: Math.min(1, centre + half),
  }
}

export interface Conv extends Interval {
  n: number
}

/** Step conversion k/n with its interval, or null when nothing entered the step. */
export function conv(k: number, n: number): Conv | null {
  return n > 0 ? { ...wilson(k, n), n } : null
}

// ── Inputs / outputs ─────────────────────────────────────────────────────────

export interface SchoolRecord {
  companyId: string
  lane: Lane
  seg: string
  variantId: string
  /** Ledger row status. */
  status: "sent" | "queued" | "failed"
  /** When the message went out (ledger `at`) — only meaningful when sent. */
  sentAt: string
  events: LedgerEvent[]
  /** Twenty fields, null when unknown. */
  stage: string | null
  outreachStatus: string | null
  studentCount: number | null
  lastOutreachAt: string | null
  /** "worked" = a Twenty school past CONTACTED that sits in no wave ledger
   * (#571). It counts at its stage gates but never in the wave rates
   * (reached → delivered → replied), the variant/segment stats or the stall
   * list. Absent = "wave". */
  source?: "wave" | "worked"
  /** A recorded quote for this school, in SAR (null/absent = none). */
  quoteSAR?: number | null
}

export interface MetricsInput {
  asOf: string
  schools: SchoolRecord[]
  variants: { id: string; lane: Lane; active: boolean }[]
  /** Money actually banked, from `sumCollected` (recorded payments only). */
  collectedSAR?: number
}

const STAGE_RANK: Record<string, number> = {
  WARM: 2,
  DISCOVERY: 3,
  DEMO: 4,
  TRIAL: 5,
  PILOT: 6,
  PAID: 7,
}
// CONTACTED alone is NOT "reached": a queued WhatsApp card sits at CONTACTED
// with outreachStatus QUEUED until a person actually sends it.
const PAST_SHORTLIST = new Set([
  "WARM",
  "DISCOVERY",
  "DEMO",
  "TRIAL",
  "PILOT",
  "PAID",
])

const has = (s: SchoolRecord, k: LedgerEvent["kind"]) =>
  s.events.some((e) => e.kind === k)
const evAt = (s: SchoolRecord, k: LedgerEvent["kind"]) =>
  s.events.find((e) => e.kind === k)?.at

/** Furthest stage index (0..7) or -1 if never reached. */
export function levelOf(s: SchoolRecord): number {
  if (s.status === "failed") return -1
  const stage = (s.stage ?? "").toUpperCase()
  const stageLevel = STAGE_RANK[stage] ?? -1
  const reached =
    s.status === "sent" ||
    (s.outreachStatus ?? "").toUpperCase() === "SENT" ||
    PAST_SHORTLIST.has(stage)
  let level = reached ? 0 : -1
  if (level >= 0 && !has(s, "bounced")) {
    if (has(s, "delivered") || has(s, "replied") || s.lane === "whatsapp")
      level = 1
  }
  if (has(s, "replied")) level = Math.max(level, 2)
  return Math.max(level, stageLevel)
}

export function priceSAR(students: number | null): number {
  const n = students && students > 0 ? students : ASSUMED_STUDENTS
  return n * PRICE_PER_STUDENT_SAR
}

const median = (xs: number[]) => {
  const a = [...xs].sort((x, y) => x - y)
  const m = Math.floor(a.length / 2)
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2
}
const days = (a: string, b: string) =>
  (new Date(b).getTime() - new Date(a).getTime()) / 864e5

/** Last stage index whose step rate is a WAVE rate: reached → delivered →
 * replied are measured on wave schools only, so a worked deal (which has no
 * send) can never dilute them. Later steps use every school. */
const WAVE_ONLY_UP_TO = 2

/** [k, n] of step i. `wave` = cumulative counts over wave schools only. */
function stepKN(counts: number[], wave: number[] | undefined, i: number) {
  const src = wave && i <= WAVE_ONLY_UP_TO ? wave : counts
  return [src[i], src[i - 1]] as const
}

/** P(paid | at stage): cumulative product of step rates from that stage on. */
export function probabilities(
  counts: number[],
  wave?: number[]
): { probs: Record<StageId, number>; source: "prior" | "fitted" } {
  const fitted = (wave ?? counts)[0] >= FIT_MIN_REACHED
  const step = (i: number) => {
    const id = STAGE_IDS[i] as Exclude<StageId, "reached">
    const prior = STEP_PRIORS[id]
    if (!fitted) return prior
    const [k, n] = stepKN(counts, wave, i)
    return (k + prior * SHRINK) / (n + SHRINK)
  }
  const probs = {} as Record<StageId, number>
  let acc = 1
  for (let i = STAGE_IDS.length - 1; i >= 0; i--) {
    probs[STAGE_IDS[i]] = acc
    if (i > 0) acc *= step(i)
  }
  return { probs, source: fitted ? "fitted" : "prior" }
}

export interface Bottleneck {
  stage: StageId
  conv: Conv
  prior: number
  /** Expected conversions lost vs the prior: (1 − rate/prior)⁺ × entrants. Higher = worse. */
  score: number
  lever_en: string
  lever_ar: string
  action: string
}

/** Rank step conversions by how far under their prior they run, weighted by volume. */
export function rankBottlenecks(counts: number[], wave?: number[]): Bottleneck[] {
  const out: Bottleneck[] = []
  for (let i = 1; i < STAGE_IDS.length; i++) {
    const id = STAGE_IDS[i] as Exclude<StageId, "reached">
    const [k, n] = stepKN(counts, wave, i)
    const c = conv(k, n)
    if (!c) continue
    const prior = STEP_PRIORS[id]
    const score = Math.max(0, 1 - c.rate / prior) * n
    out.push({
      stage: id,
      conv: c,
      prior,
      score,
      lever_en: LEVERS[id].en,
      lever_ar: LEVERS[id].ar,
      action: LEVERS[id].action,
    })
  }
  return out.sort((a, b) => b.score - a.score)
}

export function computeMetrics(input: MetricsInput) {
  const { asOf } = input
  const levels = input.schools.map((s) => ({ s, level: levelOf(s) }))
  const counts = STAGE_IDS.map(
    (_, i) => levels.filter((x) => x.level >= i).length
  )

  // Cumulative counts over wave schools only: the denominator of the wave rates.
  const waveCounts = STAGE_IDS.map(
    (_, i) =>
      levels.filter((x) => x.s.source !== "worked" && x.level >= i).length
  )

  const stages = STAGE_IDS.map((id, i) => {
    const [k, n] = i === 0 ? [0, 0] : stepKN(counts, waveCounts, i)
    return {
      id,
      label_en: STAGE_LABELS[id].en,
      label_ar: STAGE_LABELS[id].ar,
      count: counts[i],
      conv: i === 0 ? null : conv(k, n),
    }
  })

  const velocity: { from: string; to: string; medianDays: number; n: number }[] =
    []
  const pair = (
    from: string,
    to: string,
    pairs: [string | undefined, string | undefined][]
  ) => {
    const d = pairs
      .filter((p): p is [string, string] => !!p[0] && !!p[1])
      .map(([a, b]) => days(a, b))
      .filter((x) => x >= 0)
    if (d.length) velocity.push({ from, to, medianDays: median(d), n: d.length })
  }
  const sent = levels.filter((x) => x.s.status === "sent")
  pair("reached", "delivered", sent.map((x) => [x.s.sentAt, evAt(x.s, "delivered")]))
  pair("reached", "replied", sent.map((x) => [x.s.sentAt, evAt(x.s, "replied")]))
  pair(
    "delivered",
    "replied",
    sent.map((x) => [evAt(x.s, "delivered"), evAt(x.s, "replied")])
  )

  const asOfMs = new Date(asOf).getTime()
  const stall = levels
    .filter(
      (x) =>
        x.level >= 0 &&
        x.level < 7 &&
        x.s.source !== "worked" && // a person already works these (Today "warm")
        !has(x.s, "opted_out") &&
        !["DORMANT", "LOST"].includes((x.s.stage ?? "").toUpperCase())
    )
    .map((x) => {
      const touch = [x.s.lastOutreachAt, x.s.status === "sent" ? x.s.sentAt : null]
        .filter((t): t is string => !!t)
        .map((t) => new Date(t).getTime())
      const last = touch.length ? Math.max(...touch) : null
      return {
        companyId: x.s.companyId,
        stage: STAGE_IDS[x.level],
        daysSinceTouch: last === null ? null : Math.floor((asOfMs - last) / 864e5),
      }
    })
    .filter(
      (x): x is { companyId: string; stage: StageId; daysSinceTouch: number } =>
        x.daysSinceTouch !== null && x.daysSinceTouch >= STALL_DAYS
    )
    .sort((a, b) => b.daysSinceTouch - a.daysSinceTouch)

  const group = (keyOf: (s: SchoolRecord) => string) => {
    const m = new Map<string, { sent: number; replied: number; bounced: number }>()
    for (const s of input.schools) {
      if (s.status !== "sent") continue
      const k = keyOf(s)
      const g = m.get(k) ?? { sent: 0, replied: 0, bounced: 0 }
      g.sent++
      if (has(s, "replied")) g.replied++
      if (has(s, "bounced")) g.bounced++
      m.set(k, g)
    }
    return m
  }
  const stat = (g?: { sent: number; replied: number; bounced: number }) => {
    const sent = g?.sent ?? 0
    const reachable = sent - (g?.bounced ?? 0)
    return { sent, replied: g?.replied ?? 0, ...wilson(g?.replied ?? 0, reachable) }
  }
  const byVariant = group((s) => s.variantId)
  const bySeg = group((s) => s.seg)
  const variants = input.variants.map((v) => ({
    id: v.id,
    lane: v.lane,
    active: v.active,
    ...stat(byVariant.get(v.id)),
  }))
  const segments = [...bySeg.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([id, g]) => ({ id, ...stat(g) }))

  const { probs, source } = probabilities(counts, waveCounts)
  // A recorded quote beats the formula price.
  const price = (s: SchoolRecord) =>
    s.quoteSAR && s.quoteSAR > 0 ? s.quoteSAR : priceSAR(s.studentCount)
  const sumPrice = (pred: (level: number) => boolean) =>
    levels.filter((x) => pred(x.level)).reduce((a, x) => a + price(x.s), 0)
  const pipelineSAR = Math.round(
    levels
      .filter((x) => x.level >= 0 && x.level < 7)
      .reduce((a, x) => a + probs[STAGE_IDS[x.level]] * price(x.s), 0)
  )

  return {
    asOf,
    stages,
    velocity,
    stall,
    variants,
    segments,
    cash: {
      quotedSAR: sumPrice((l) => l >= 6),
      collectedSAR: input.collectedSAR ?? 0,
      pipelineSAR,
      probabilities: probs,
      probSource: source,
    },
    bottlenecks: rankBottlenecks(counts, waveCounts),
  }
}

export type SalesMetrics = ReturnType<typeof computeMetrics>

// ── Money: instalments and collected ─────────────────────────────────────────

/** One scheduled payment. `paidAt` null = unpaid. */
export interface Instalment {
  due: string // YYYY-MM-DD
  amount: number
  paidAt: string | null
}
/** One school's schedule (scripts/crm/.data/instalments.json). */
export interface SchoolInstalments {
  companyId: string
  currency: string
  instalments: Instalment[]
}
/** A banked payment, SAR (scripts/crm/.data/payments.json — written by
 * `log.ts --kind=paid --amount=<n>`; the home of payments from schools that
 * sit in no wave ledger). */
export interface Payment {
  companyId: string
  amount: number
  at: string
  by?: string
}

const isSar = (s: SchoolInstalments) => (s.currency || "SAR") === "SAR"
const pos = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && n > 0

/**
 * Money actually banked, SAR. One source of truth per school, no double count:
 * the same payment can sit in three places (a `paid` ledger event with an
 * amount, a payments.json row, an instalment's `paidAt`) because `log.ts
 * --kind=paid` writes all that apply. So each school contributes the LARGEST of
 * its three sums — never their total — and a hand-edited `paidAt` still counts.
 * Non-SAR schedules are ignored (no conversion is guessed).
 */
export function sumCollected(src: {
  ledgerPaid?: { companyId: string; amount: number }[]
  payments?: Payment[]
  instalments?: SchoolInstalments[]
}): number {
  const per = new Map<string, [number, number, number]>()
  const slot = (id: string) => {
    let v = per.get(id)
    if (!v) per.set(id, (v = [0, 0, 0]))
    return v
  }
  for (const p of src.ledgerPaid ?? []) if (pos(p.amount)) slot(p.companyId)[0] += p.amount
  for (const p of src.payments ?? []) if (pos(p.amount)) slot(p.companyId)[1] += p.amount
  for (const s of src.instalments ?? [])
    if (isSar(s))
      for (const i of s.instalments)
        if (i.paidAt && pos(i.amount)) slot(s.companyId)[2] += i.amount
  let total = 0
  for (const v of per.values()) total += Math.max(...v)
  return total
}

/** Total of a school's SAR schedule (the quote fallback when Twenty has none). */
export function instalmentTotal(s: SchoolInstalments): number {
  return isSar(s)
    ? s.instalments.reduce((a, i) => a + (pos(i.amount) ? i.amount : 0), 0)
    : 0
}

export interface DueInstalment {
  companyId: string
  amount: number
  currency: string
  due: string
  late: boolean
}

/** Per school, the earliest unpaid instalment that is late or due within
 * `windowDays` of `asOf` (dates compare as UTC days). */
export function instalmentsDue(
  schools: SchoolInstalments[],
  asOf: string,
  windowDays = 7
): DueInstalment[] {
  const today = asOf.slice(0, 10)
  const limit = new Date(new Date(today).getTime() + windowDays * 864e5)
    .toISOString()
    .slice(0, 10)
  const out: DueInstalment[] = []
  for (const s of schools) {
    const next = s.instalments
      .filter((i) => !i.paidAt && pos(i.amount) && /^\d{4}-\d{2}-\d{2}$/.test(i.due))
      .sort((a, b) => a.due.localeCompare(b.due))[0]
    if (next && next.due <= limit)
      out.push({
        companyId: s.companyId,
        amount: next.amount,
        currency: s.currency || "SAR",
        due: next.due,
        late: next.due < today,
      })
  }
  return out
}
