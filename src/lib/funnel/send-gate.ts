/**
 * The send gate — the pure half of the WhatsApp line transport (hogwarts#597).
 * No fs, no network. The caller fetches the line's status and the ledgers and
 * passes them in; this decides whether ONE message may go now.
 *
 * Refuse unless ALL hold:
 *   1. the wave's proposal is approved, not superseded, and the row's variant
 *      body still hashes to the approved hash  (checkApproval / checkFollowUp)
 *   2. the line is not paused and the wave is not stopped
 *   3. the clock in the line's timezone is inside quietStart–quietEnd
 *      (that window is when sending is allowed; outside it the line is quiet)
 *   4. today's sent count for the lane is below the line's dailyCap
 * A 3–7 minute random pause separates two sends (`jitterMs`).
 */
import type { LedgerEvent, LedgerRow, WaveLedger } from "./waves"

export interface LineStatus {
  paused: boolean
  dailyCap: number
  /** "HH:MM", in `tz`. */
  quietStart: string
  quietEnd: string
  tz: string
  /** Waves stopped on the line: the field GET /api/sales/line returns. */
  stoppedWaves: string[]
}

export interface LineReceipt {
  messageId: string
  status: "sent" | "delivered" | "read" | "failed"
  at: string
}

export type Approval = { ok: true } | { ok: false; why: string }

export type GateResult =
  | { ok: true }
  /** `scope`: row = skip this school, run = stop the whole pass (it will not clear soon). */
  | { ok: false; why: string; scope: "row" | "run" }

const minutesOf = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number)
  return (h || 0) * 60 + (m || 0)
}

/** The wall clock in `tz`: calendar date and minutes since midnight. */
export function localClock(now: Date, tz: string): { date: string; minutes: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  )
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  }
}

/** Inside the allowed sending window of the line's timezone. */
export function inSendWindow(now: Date, line: Pick<LineStatus, "quietStart" | "quietEnd" | "tz">): boolean {
  const { minutes } = localClock(now, line.tz)
  return minutes >= minutesOf(line.quietStart) && minutes < minutesOf(line.quietEnd)
}

/** Touches the loop sent through the line today (the line's calendar day) for one lane. */
export function countSentToday(
  ledgers: WaveLedger[],
  lane: LedgerRow["lane"],
  now: Date,
  tz: string
): number {
  const today = localClock(now, tz).date
  let n = 0
  for (const l of ledgers)
    for (const r of l.rows) {
      if (r.lane !== lane) continue
      for (const e of r.events)
        if (e.kind === "touch" && e.transport === "line" && localClock(new Date(e.at), tz).date === today) n++
    }
  return n
}

export function checkSendGate(i: {
  approval: Approval
  wave: string
  line: LineStatus
  now: Date
  sentToday: number
}): GateResult {
  if (!i.approval.ok) return { ok: false, why: i.approval.why, scope: "row" }
  if (i.line.paused) return { ok: false, why: "the line is paused", scope: "run" }
  if (i.line.stoppedWaves.includes(i.wave))
    return { ok: false, why: `wave ${i.wave} is stopped on the line`, scope: "run" }
  if (!inSendWindow(i.now, i.line))
    return {
      ok: false,
      why: `outside sending hours (${i.line.quietStart}–${i.line.quietEnd} ${i.line.tz})`,
      scope: "run",
    }
  if (i.sentToday >= i.line.dailyCap)
    return { ok: false, why: `daily cap reached (${i.sentToday}/${i.line.dailyCap})`, scope: "run" }
  return { ok: true }
}

/** 3–7 minutes, uniform. */
export const JITTER_MIN_MS = 3 * 60_000
export const JITTER_MAX_MS = 7 * 60_000
export const jitterMs = (rand: () => number = Math.random): number =>
  Math.round(JITTER_MIN_MS + rand() * (JITTER_MAX_MS - JITTER_MIN_MS))

/** The messages a row has put through the line: the opener on the row, follow-ups on their touch events. */
function lineMessages(r: LedgerRow): { messageId: string; touch: number }[] {
  const out: { messageId: string; touch: number }[] = []
  if (r.messageId) out.push({ messageId: r.messageId, touch: 1 })
  for (const e of r.events)
    if (e.kind === "touch" && e.messageId && e.touch !== undefined && e.messageId !== r.messageId)
      out.push({ messageId: e.messageId, touch: e.touch })
  return out
}

export interface ReceiptStamp {
  companyId: string
  event: LedgerEvent
}

/**
 * The ledger events a batch of receipts adds. Idempotent: an event the row
 * already holds (same kind, same touch) is never planned again. `read` implies
 * `delivered`; `sent` adds nothing (the touch event already says so).
 */
export function planReceipts(rows: LedgerRow[], receipts: LineReceipt[]): ReceiptStamp[] {
  const byId = new Map(receipts.map((x) => [x.messageId, x]))
  const out: ReceiptStamp[] = []
  for (const r of rows) {
    for (const m of lineMessages(r)) {
      const rc = byId.get(m.messageId)
      if (!rc) continue
      const kinds =
        rc.status === "read"
          ? (["delivered", "read"] as const)
          : rc.status === "delivered"
            ? (["delivered"] as const)
            : rc.status === "failed"
              ? (["failed"] as const)
              : []
      for (const kind of kinds) {
        if (r.events.some((e) => e.kind === kind && e.touch === m.touch)) continue
        out.push({
          companyId: r.companyId,
          event: { at: rc.at, kind, touch: m.touch, messageId: m.messageId, transport: "line" },
        })
      }
    }
  }
  return out
}

/** Rows whose line messages still have a state to learn (not yet read or failed). */
export const needsReceipts = (r: LedgerRow): boolean =>
  lineMessages(r).some(
    (m) => !r.events.some((e) => (e.kind === "read" || e.kind === "failed") && e.touch === m.touch)
  )
