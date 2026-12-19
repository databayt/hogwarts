/**
 * The outreach clock — pure half (no fs, no network, no clock but `now`).
 *
 * One short run every few minutes decides ONE thing: send the next opener,
 * close a finished cohort, or wait and say why. Nothing is held in memory
 * between runs, so a crash, a sleep or a reboot loses no place and cannot
 * send twice: the gap and the pause are read from the ledger's own times.
 *
 * D-20261212-loops-on-the-clock: no yes per wave. The guards are the standing
 * policy (exact text hashes), the daily cap, the hours, the gap, the line's
 * own pause and stop list, and the brake on failed messages below.
 */
import type { CohortAction } from "./cohort"
import {
  inSendWindow,
  JITTER_MAX_MS,
  JITTER_MIN_MS,
  localClock,
  type LineReceipt,
  type LineStatus,
} from "./send-gate"
import type { LedgerRow } from "./waves"

/** What the clock reads from kun's GET /api/machine/loops/outreach/config. */
export interface ClockConfig {
  /** hogwarts → the network asked for (whatsapp by default) is switched on. */
  on: boolean
  stockFloor: number
  digestEvery: number
  pauseMinutes: number
  dailyCap: number
  /** The QUIET window (default 20:00 → 09:00), the opposite of the line's sending window. */
  quietStart: string
  quietEnd: string
}

const isHHMM = (s: unknown): s is string =>
  typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s)
const isInt = (n: unknown, min: number): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= min

/** The config document → what the clock needs; null when any part is missing (the clock then waits). */
export function parseClockConfig(
  doc: unknown,
  brand = "hogwarts",
  network: "whatsapp" | "email" = "whatsapp"
): ClockConfig | null {
  const c = (doc as { config?: Record<string, unknown> } | null)?.config as
    | {
        brands?: Record<string, { networks?: Record<string, { on?: unknown }> }>
        numbers?: Record<string, unknown>
      }
    | undefined
  const n = c?.numbers
  const on = c?.brands?.[brand]?.networks?.[network]?.on
  if (!n || typeof on !== "boolean") return null
  const { stockFloor, digestEvery, pauseMinutes, dailyCap, quietStart, quietEnd } = n
  if (
    !isInt(stockFloor, 0) ||
    !isInt(digestEvery, 1) ||
    !isInt(pauseMinutes, 0) ||
    !isInt(dailyCap, 0) ||
    !isHHMM(quietStart) ||
    !isHHMM(quietEnd)
  )
    return null
  return { on, stockFloor, digestEvery, pauseMinutes, dailyCap, quietStart, quietEnd }
}

const minutesOf = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))

/** Inside the quiet window, which may wrap midnight. Equal ends = no quiet window. */
export function isQuiet(now: Date, c: Pick<ClockConfig, "quietStart" | "quietEnd">, tz: string): boolean {
  const { minutes: m } = localClock(now, tz)
  const a = minutesOf(c.quietStart)
  const b = minutesOf(c.quietEnd)
  if (a === b) return false
  return a < b ? m >= a && m < b : m >= a || m < b
}

/** 3–7 minutes after a send, drawn from the send's own time: the same answer on every run. */
export function gapAfter(lastSendMs: number): number {
  let h = 2166136261
  for (const ch of String(lastSendMs)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0
  return JITTER_MIN_MS + (h % (JITTER_MAX_MS - JITTER_MIN_MS + 1))
}

/** The last opener or follow-up that left through the line, in ms; null when none did. */
export function lastLineSend(rows: LedgerRow[]): number | null {
  const ts = rows.flatMap((r) =>
    r.events
      .filter((e) => e.kind === "touch" && e.transport === "line")
      .map((e) => Date.parse(e.at))
  )
  return ts.length ? Math.max(...ts) : null
}

/** When a finished cohort settled its last school. */
export function settledAt(rows: LedgerRow[]): number | null {
  const ts = rows.map((r) => Date.parse(r.at)).filter(Number.isFinite)
  return ts.length ? Math.max(...ts) : null
}

/**
 * The brake: WhatsApp failed one of a cohort's first two messages, or three in
 * all. The number or the text has a problem, and more sends make it worse.
 */
export function failureBrake(receipts: LineReceipt[]): string | null {
  const failed = receipts.filter((r) => r.status === "failed").length
  if (failed >= 1 && receipts.length <= 2)
    return `WhatsApp failed ${failed} of the first ${receipts.length} message(s)`
  if (failed >= 3) return `WhatsApp failed ${failed} of ${receipts.length} messages`
  return null
}

export type ClockStep =
  | { do: "wait"; why: string; needsPerson?: boolean }
  | { do: "digest"; cohort: string }
  | { do: "send" }

/** What can be decided without asking the line. `send` here means: ask the line, then lineStep. */
export function localStep(i: {
  now: Date
  tz: string
  config: ClockConfig | null
  paused: boolean
  action: CohortAction
  /** settledAt of the cohort the action stopped at. */
  finishedAt: number | null
  lastSend: number | null
}): ClockStep {
  if (i.paused) return { do: "wait", why: "the funnel is paused on this Mac" }
  if (!i.config) return { do: "wait", why: "the loop settings could not be read" }
  if (!i.config.on) return { do: "wait", why: "WhatsApp is switched off for hogwarts in the loop settings" }
  if (i.action.kind === "refuse") {
    if (!i.action.id) return { do: "wait", why: i.action.why, needsPerson: true }
    const until = (i.finishedAt ?? 0) + i.config.pauseMinutes * 60_000
    if (i.now.getTime() < until)
      return { do: "wait", why: `${i.action.id} is done: pausing until ${localTime(until, i.tz)}` }
    return { do: "digest", cohort: i.action.id }
  }
  if (isQuiet(i.now, i.config, i.tz))
    return { do: "wait", why: `quiet hours (${i.config.quietStart}–${i.config.quietEnd} ${i.tz})` }
  if (i.lastSend !== null) {
    const next = i.lastSend + gapAfter(i.lastSend)
    if (i.now.getTime() < next) return { do: "wait", why: `next message at ${localTime(next, i.tz)}` }
  }
  return { do: "send" }
}

/** The line's side: linked, not paused, in hours, under both caps, and not failing. */
export function lineStep(i: {
  now: Date
  config: ClockConfig
  line: LineStatus & { sentToday?: number }
  linked: boolean
  /** Counted from the ledgers; the line's own count wins when it is higher. */
  sentToday: number
  receipts: LineReceipt[]
}): ClockStep {
  if (!i.linked)
    return { do: "wait", why: "the WhatsApp line is not linked: Kun app → Sales → Outreach → Line", needsPerson: true }
  if (i.line.paused) return { do: "wait", why: "the line is paused" }
  if (!inSendWindow(i.now, i.line))
    return { do: "wait", why: `outside the line's hours (${i.line.quietStart}–${i.line.quietEnd} ${i.line.tz})` }
  const cap = Math.min(i.config.dailyCap, i.line.dailyCap)
  const sent = Math.max(i.sentToday, i.line.sentToday ?? 0)
  if (sent >= cap) return { do: "wait", why: `daily cap reached (${sent}/${cap})` }
  const brake = failureBrake(i.receipts)
  if (brake) return { do: "wait", why: `${brake}: look before more go out`, needsPerson: true }
  return { do: "send" }
}

const localTime = (ms: number, tz: string) => {
  const { minutes } = localClock(new Date(ms), tz)
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`
}

/** One funnel version: the openers it sent and what its cohort showed. Ids, hashes and counts only. */
export interface FunnelVersion {
  version: number
  createdAt: string
  /** The cohort whose digest made this version; null for v1. */
  fromCohort: string | null
  openers: { id: string; bodyHash: string }[]
  learned: string[]
}

/** The version after `prev`, from the digest of `cohort`. Same cohort twice = the same version. */
export function nextVersion(
  prev: FunnelVersion | null,
  cohort: string,
  openers: FunnelVersion["openers"],
  learned: string[],
  now: Date
): FunnelVersion[] {
  if (prev?.fromCohort === cohort) return []
  const first: FunnelVersion = prev ?? {
    version: 1,
    createdAt: now.toISOString(),
    fromCohort: null,
    openers,
    learned: [],
  }
  const next: FunnelVersion = {
    version: first.version + 1,
    createdAt: now.toISOString(),
    fromCohort: cohort,
    openers,
    learned,
  }
  return prev ? [next] : [first, next]
}
