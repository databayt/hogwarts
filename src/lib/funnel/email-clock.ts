/**
 * The email clock — pure half (no fs, no network, no clock but `now`).
 *
 * The email twin of clock.ts (D-20261212-loops-on-the-clock): one run decides
 * ONE thing, at most one email leaves, and every answer is read back from the
 * ledgers, so a crash or a reboot cannot send twice. It shares the loop
 * settings (its own switch, the daily cap, the quiet hours) and nothing else
 * with WhatsApp: a banned number must not stop email, nor the other way round.
 *
 * The brake exists because the mailbox is shared: Namecheap blocks the whole
 * domain, hi@ included, when one mailbox looks like a spammer.
 */
import { gapAfter, isQuiet, type ClockConfig } from "./clock"
import type { CohortAction } from "./cohort"
import { localClock } from "./send-gate"
import type { LedgerRow } from "./waves"

/** The calendar the email clock counts its day on (email-clock.ts and the out-today report share it). */
export const EMAIL_TZ = "Africa/Khartoum"

/** At least this long between two emails, plus clock.ts's 3–7 minutes. */
export const EMAIL_GAP_MS = 60 * 60_000
/** Replies must have been read this recently, or a school that answered could be written to again. */
export const INBOX_FRESH_MS = 2 * 3_600_000

const emailTouches = (rows: LedgerRow[]) =>
  rows
    .filter((r) => r.lane === "email")
    .flatMap((r) => r.events.filter((e) => e.kind === "touch").map((e) => Date.parse(e.at)))
    .filter(Number.isFinite)

/** Openers and follow-ups by email today, on `tz`'s calendar. A refused send counts too. */
export function emailsToday(rows: LedgerRow[], now: Date, tz: string): number {
  const today = localClock(now, tz).date
  return emailTouches(rows).filter((ms) => localClock(new Date(ms), tz).date === today).length
}

export function lastEmail(rows: LedgerRow[]): number | null {
  const ts = emailTouches(rows)
  return ts.length ? Math.max(...ts) : null
}

/** First emails and follow-ups a day for the whole domain, every lane together (hogwarts#653). */
export const DOMAIN_CAP = 3
/** The most it may ever be, and only while bounces stay under 3%. */
export const DOMAIN_CAP_MAX = 10

/**
 * Today's limit. The loop card can lower it, never raise it: above 3 needs at
 * least 30 emails sent and under 3% of the last 50 bounced, and it falls back
 * by itself when that stops being true.
 */
export function emailCap(rows: LedgerRow[], dailyCap: number): number {
  if (dailyCap < DOMAIN_CAP) return dailyCap
  const sent = rows
    .filter((r) => r.lane === "email" && r.status === "sent")
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 50)
  const bad = sent.filter((r) => r.events.some((e) => e.kind === "bounced" || e.kind === "complained")).length
  return sent.length >= 30 && bad / sent.length < 0.03 ? DOMAIN_CAP_MAX : DOMAIN_CAP
}

/**
 * Stop and ask a person: a send the mail server refused, any spam complaint,
 * or bounces (one of the first two emails, or two of the last ten). Only what
 * happened after `clearedAt` (a person looked) counts.
 */
export function emailBrake(rows: LedgerRow[], clearedAt: string | null): string | null {
  const since = clearedAt ? Date.parse(clearedAt) : 0
  const sent = rows
    .filter((r) => r.lane === "email" && Date.parse(r.at) > since)
    .sort((a, b) => b.at.localeCompare(a.at))
  // A skipped school is "failed" with a note and no touch; a refused send has the touch.
  if (sent.some((r) => r.status === "failed" && r.events.some((e) => e.kind === "touch")))
    return "the mail server refused an email"
  const out = sent.filter((r) => r.status === "sent")
  if (out.some((r) => r.events.some((e) => e.kind === "complained")))
    return "a school marked an email as spam"
  const last = out.slice(0, 10)
  const bounced = last.filter((r) => r.events.some((e) => e.kind === "bounced")).length
  if (bounced >= 2 || (bounced === 1 && last.length <= 2))
    return `${bounced} of the last ${last.length} email(s) bounced`
  return null
}

export type EmailStep =
  | { do: "wait"; why: string; needsPerson?: boolean }
  | { do: "digest"; cohort: string }
  | { do: "send" }

export function emailStep(i: {
  now: Date
  tz: string
  config: ClockConfig | null
  paused: boolean
  /** When the sales@ inbox was last read, ms. */
  inboxReadAt: number | null
  action: CohortAction
  finishedAt: number | null
  rows: LedgerRow[]
  clearedAt: string | null
  /** Emails other brands sent from the same domain, ms; null when they could not be read. */
  others?: number[] | null
}): EmailStep {
  if (i.paused) return { do: "wait", why: "the funnel is paused on this Mac" }
  if (!i.config) return { do: "wait", why: "the loop settings could not be read" }
  if (!i.config.on) return { do: "wait", why: "email is switched off for hogwarts in the loop settings" }
  const brake = emailBrake(i.rows, i.clearedAt)
  if (brake) return { do: "wait", why: `${brake}: look before more go out`, needsPerson: true }
  if (i.action.kind === "refuse") {
    if (!i.action.id) return { do: "wait", why: i.action.why, needsPerson: true }
    if (i.now.getTime() < (i.finishedAt ?? 0) + i.config.pauseMinutes * 60_000)
      return { do: "wait", why: `${i.action.id} is done: pausing before the next ten` }
    return { do: "digest", cohort: i.action.id }
  }
  if (isQuiet(i.now, i.config, i.tz))
    return { do: "wait", why: `quiet hours (${i.config.quietStart}–${i.config.quietEnd} ${i.tz})` }
  if (i.others === null) return { do: "wait", why: "today's sends could not be read from kun" }
  const others = i.others ?? []
  const today = localClock(i.now, i.tz).date
  const n = emailsToday(i.rows, i.now, i.tz) + others.filter((ms) => localClock(new Date(ms), i.tz).date === today).length
  const cap = emailCap(i.rows, i.config.dailyCap)
  if (n >= cap) return { do: "wait", why: `daily cap reached (${n}/${cap})` }
  const own = lastEmail(i.rows)
  const last = own === null && !others.length ? null : Math.max(own ?? 0, ...others)
  if (last !== null && i.now.getTime() < last + EMAIL_GAP_MS + gapAfter(last))
    return { do: "wait", why: "the gap since the last email" }
  if (i.inboxReadAt === null || i.now.getTime() - i.inboxReadAt > INBOX_FRESH_MS)
    return { do: "wait", why: "replies have not been read in the last 2 hours" }
  return { do: "send" }
}
