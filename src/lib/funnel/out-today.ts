/**
 * What goes out today — the pure builder (no fs, no network, no clock but `now`).
 *
 * The report the Machine app draws for "Going out". It is built from the same
 * functions the email clock decides with (emailsToday, emailCap, nextAction,
 * checkFollowUp, nextCohortAction), so it can never describe a queue the clock
 * would not see. Ids only: no name, address or phone ever enters it.
 */
import { type ClockConfig } from "./clock"
import {
  cohortInfo,
  MAIL_COHORT_ID,
  nextCohortAction,
  type PolicyCheck,
} from "./cohort"
import { DOMAIN_CAP, emailCap, emailsToday } from "./email-clock"
import { nextAction, whatsappClosed } from "./followup"
import { checkFollowUp, type Proposal, type RenderEnv } from "./proposal"
import { countSentToday, localClock } from "./send-gate"
import {
  followUpVariant,
  type LedgerRow,
  type Variant,
  type WaveLedger,
} from "./waves"

export const NEXT_MAX = 20

export interface OutStatus {
  do: string
  why: string
  needsPerson: boolean
  at: string
}
export interface OutSent {
  companyId: string
  variant: string
  kind: "opener" | "followup"
  at: string
  status: "sent" | "failed" | "bounced"
}
export interface OutNext {
  companyId: string
  variant: string
  kind: "opener" | "followup"
}
export interface OutLane {
  brand: "hogwarts"
  lane: "schools"
  channel: "email" | "whatsapp"
  on: boolean | null
  cap: number
  sentToday: number
  status: OutStatus | null
  sent: OutSent[]
  next: OutNext[]
  ready: number
}
export interface OutToday {
  asOf: string
  tz: string
  day: string
  lanes: OutLane[]
}

/** What a clock's status file holds (any part may be missing or odd). */
export function readStatus(doc: unknown, fallbackAt: string): OutStatus | null {
  if (!doc || typeof doc !== "object") return null
  const d = doc as Record<string, unknown>
  if (typeof d.do !== "string" || typeof d.why !== "string") return null
  const at =
    typeof d.at === "string" && Number.isFinite(Date.parse(d.at))
      ? d.at
      : fallbackAt
  return { do: d.do, why: d.why, needsPerson: d.needsPerson === true, at }
}

export interface OutInput {
  now: Date
  tz: string
  /** Every ledger on disk (the e2e test waves are dropped here, as the clocks drop them). */
  ledgers: WaveLedger[]
  proposals: Proposal[]
  variants: Variant[]
  env: RenderEnv
  /** checkPolicy(loadPolicy("email"), variants, env). */
  emailPolicy: PolicyCheck
  /** Company ids a person checked as schools to write to. */
  checked: ReadonlySet<string>
  email: { config: ClockConfig | null; status: unknown }
  whatsapp: { config: ClockConfig | null; status: unknown }
}

const real = (ledgers: WaveLedger[]) =>
  ledgers.filter((l) => !l.wave.startsWith("e2e"))

/** Today's touches of one lane, on `tz`'s calendar, oldest first. */
function sentToday(
  ledgers: WaveLedger[],
  lane: LedgerRow["lane"],
  variants: Variant[],
  now: Date,
  tz: string
): OutSent[] {
  const today = localClock(now, tz).date
  const out: OutSent[] = []
  for (const row of real(ledgers).flatMap((l) => l.rows)) {
    if (row.lane !== lane) continue
    const opener = variants.find((v) => v.id === row.variant)
    for (const e of row.events) {
      if (e.kind !== "touch" || !Number.isFinite(Date.parse(e.at))) continue
      if (localClock(new Date(e.at), tz).date !== today) continue
      const n = e.touch ?? 1
      const follow =
        n >= 2 ? followUpVariant(variants, lane, opener?.lang ?? "ar", n) : null
      out.push({
        companyId: row.companyId,
        variant: follow?.id ?? row.variant,
        kind: n >= 2 ? "followup" : "opener",
        at: e.at,
        status:
          row.status === "failed"
            ? "failed"
            : row.events.some((x) => x.kind === "bounced")
              ? "bounced"
              : "sent",
      })
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at))
}

/** Follow-ups the email clock would send: approved wave, gate open, due, oldest due first. */
function dueFollowUps(i: OutInput): OutNext[] {
  const due: { at: string; next: OutNext }[] = []
  for (const l of real(i.ledgers)) {
    const proposal = i.proposals.find((p) => p.wave === l.wave) ?? null
    if (!proposal?.approved) continue
    for (const row of l.rows) {
      if (row.lane !== "email") continue
      const act = nextAction(row, i.now)
      if (act.kind !== "touch") continue
      const g = checkFollowUp(proposal, row.companyId, act.n, i.variants, i.env)
      if (g.ok)
        due.push({
          at: act.dueAt,
          next: {
            companyId: row.companyId,
            variant: g.variant.id,
            kind: "followup",
          },
        })
    }
  }
  return due.sort((a, b) => a.at.localeCompare(b.at)).map((d) => d.next)
}

export function buildOutToday(i: OutInput): OutToday {
  const asOf = i.now.toISOString()
  const ledgers = real(i.ledgers)
  const rows = ledgers.flatMap((l) => l.rows)

  // The batch the clock is on: the same action the clock takes.
  const mail = i.proposals.filter((p) => MAIL_COHORT_ID.test(p.wave))
  const action = nextCohortAction(
    mail.map((p) =>
      cohortInfo(p, ledgers.find((l) => l.wave === p.wave)?.rows ?? [])
    ),
    i.emailPolicy,
    "email"
  )
  const openers: OutNext[] = []
  if (action.kind === "continue") {
    const p = mail.find((x) => x.wave === action.id)
    if (p?.approved && !p.superseded) {
      const known = new Set(
        (ledgers.find((l) => l.wave === p.wave)?.rows ?? []).map(
          (r) => r.companyId
        )
      )
      for (const r of p.rows)
        if (r.lane === "email" && !known.has(r.companyId))
          openers.push({
            companyId: r.companyId,
            variant: r.variantId,
            kind: "opener",
          })
    }
  }

  // Checked schools with no first email yet. Their order needs the CRM, so they are counted, not listed.
  const reached = new Set(
    rows.filter((r) => r.lane === "email").map((r) => r.companyId)
  )
  const ready = [...i.checked].filter((id) => !reached.has(id)).length

  const emailConfig = i.email.config
  const email: OutLane = {
    brand: "hogwarts",
    lane: "schools",
    channel: "email",
    on: emailConfig ? emailConfig.on : null,
    cap: emailCap(rows, emailConfig ? emailConfig.dailyCap : DOMAIN_CAP),
    sentToday: emailsToday(rows, i.now, i.tz),
    status: readStatus(i.email.status, asOf),
    sent: sentToday(ledgers, "email", i.variants, i.now, i.tz),
    next: [...dueFollowUps(i), ...openers].slice(0, NEXT_MAX),
    ready,
  }

  const closed = whatsappClosed(i.variants)
  const waConfig = i.whatsapp.config
  const waStatus =
    readStatus(i.whatsapp.status, asOf) ??
    (closed
      ? {
          do: "wait",
          why: "WhatsApp is closed for first messages",
          needsPerson: false,
          at: asOf,
        }
      : null)
  const whatsapp: OutLane = {
    brand: "hogwarts",
    lane: "schools",
    channel: "whatsapp",
    on: waConfig ? waConfig.on : null,
    cap: waConfig ? waConfig.dailyCap : 0,
    sentToday: countSentToday(ledgers, "whatsapp", i.now, i.tz),
    status: waStatus,
    sent: sentToday(ledgers, "whatsapp", i.variants, i.now, i.tz),
    next: [],
    ready: 0,
  }

  return {
    asOf,
    tz: i.tz,
    day: localClock(i.now, i.tz).date,
    lanes: [email, whatsapp],
  }
}
