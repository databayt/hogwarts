/**
 * The follow-up schedule — pure (no fs, no network, no clock but `now`).
 *
 * Owner policy D-20261202-sales-wave-yes: one recorded yes per wave covers its
 * recipients and exact bodies. After it the loop sends touch 1 and touch 2
 * (templates) for rows of APPROVED waves only; touches 3+ are DRAFTS for a
 * person, never auto-sent; any inbound reply stops that school's clock; after
 * four touches with no reply the school is DORMANT for 90 days and may then be
 * proposed again in a future wave.
 *
 * Gaps count from the PREVIOUS touch: touch 2 = touch 1 + 3d, touch 3 =
 * touch 2 + 7d, touch 4 = touch 3 + 14d, dormant = touch 4 + 7d. A touch's
 * time is when the loop queued/sent it (`touch` event) or a person logged it
 * (`sent` event); a legacy email row counts at `row.at`.
 */
import type { LedgerEvent, LedgerRow } from "./waves"

const DAY = 86_400_000

/** Days to wait after touch n-1 before touch n is due. Index = n. */
export const GAP_DAYS: Record<number, number> = { 2: 3, 3: 7, 4: 14 }
/** Four touches and then the clock stops. */
export const MAX_TOUCHES = 4
/** Touch 1-2 are templates the loop may send; 3+ are drafts for a person. */
export const MAX_AUTO_TOUCH = 2
/** Days after touch 4 with no reply before the school goes DORMANT. */
export const DORMANT_AFTER_DAYS = 7
/** DORMANT lasts this long, then the school is eligible for a new wave proposal. */
export const DORMANT_DAYS = 90
/** A draft nobody sent for this long parks the school as DORMANT too. */
export const DRAFT_EXPIRY_DAYS = 14

export type StopReason =
  | "replied"
  | "dormant"
  | "failed"
  | "bounced"
  | "opted_out"

export type NextAction =
  | { kind: "touch"; n: number; dueAt: string }
  | { kind: "draft"; n: number; dueAt: string }
  | { kind: "stop"; reason: StopReason }
  | { kind: "wait"; until: string | null; reason: string }

const iso = (ms: number) => new Date(ms).toISOString()
const t = (s: string) => Date.parse(s)

/** touch number -> earliest time it happened. */
export function touchTimes(row: LedgerRow): Map<number, number> {
  const m = new Map<number, number>()
  const put = (n: number, at: string) => {
    const ms = t(at)
    if (Number.isNaN(ms)) return
    const old = m.get(n)
    if (old === undefined || ms < old) m.set(n, ms)
  }
  for (const e of row.events)
    if (e.kind === "touch" || e.kind === "sent") put(e.touch ?? 1, e.at)
  // Legacy: an email row Resend accepted before touch events existed.
  if (!m.has(1) && row.status === "sent") put(1, row.at)
  return m
}

const has = (events: LedgerEvent[], k: LedgerEvent["kind"], touch?: number) =>
  events.some((e) => e.kind === k && (touch === undefined || e.touch === touch))

/** Why this row is out of the cadence for good (until re-entry), or null. */
export function stopReason(row: LedgerRow): StopReason | null {
  const ev = row.events
  if (has(ev, "replied")) return "replied"
  if (has(ev, "opted_out")) return "opted_out"
  if (has(ev, "bounced") || has(ev, "complained")) return "bounced"
  if (row.status === "failed") return "failed"
  if (has(ev, "dormant")) return "dormant"
  return null
}

export function nextAction(row: LedgerRow, now: Date): NextAction {
  const stop = stopReason(row)
  if (stop) return { kind: "stop", reason: stop }

  const times = touchTimes(row)
  if (!times.has(1))
    return { kind: "wait", until: null, reason: "touch 1 not sent yet" }

  const done = Math.max(...times.keys())
  const last = times.get(done)!

  if (done >= MAX_TOUCHES) {
    const at = last + DORMANT_AFTER_DAYS * DAY
    return now.getTime() >= at
      ? { kind: "stop", reason: "dormant" }
      : { kind: "wait", until: iso(at), reason: "waiting for a reply to touch 4" }
  }

  const n = done + 1
  const dueAt = last + GAP_DAYS[n] * DAY
  if (now.getTime() < dueAt)
    return { kind: "wait", until: iso(dueAt), reason: `touch ${n} not due yet` }

  if (n <= MAX_AUTO_TOUCH) return { kind: "touch", n, dueAt: iso(dueAt) }

  // Touch 3+: a draft for a person. Write it once; then wait for the person.
  if (has(row.events, "draft", n)) {
    const drafted = Math.min(
      ...row.events.filter((e) => e.kind === "draft" && e.touch === n).map((e) => t(e.at))
    )
    return now.getTime() >= drafted + DRAFT_EXPIRY_DAYS * DAY
      ? { kind: "stop", reason: "dormant" }
      : { kind: "wait", until: null, reason: `draft ${n} waits for a person` }
  }
  return { kind: "draft", n, dueAt: iso(dueAt) }
}

/** When a DORMANT school may be proposed in a new wave, or null if not dormant. */
export function reentryAt(row: LedgerRow): string | null {
  const d = row.events.filter((e) => e.kind === "dormant").map((e) => t(e.at))
  if (!d.length) return null
  return iso(Math.max(...d) + DORMANT_DAYS * DAY)
}

export function reentryEligible(row: LedgerRow, now: Date): boolean {
  const at = reentryAt(row)
  return at !== null && now.getTime() >= t(at)
}

/**
 * No WhatsApp text is active: the lane is closed on purpose (hogwarts#643). A
 * school first reached there waits; its follow-up is not a refusal, and counting
 * it as one turned the whole half-hourly job red.
 */
export const whatsappClosed = (
  variants: readonly { lane?: string; active?: boolean }[]
): boolean => !variants.some((v) => v.lane === "whatsapp" && v.active)
