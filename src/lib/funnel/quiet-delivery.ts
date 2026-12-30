import type { LedgerRow } from "./waves"

/** A refused mailbox answers within minutes; a slow server gives up inside two days. */
export const QUIET_HOURS = 48

/**
 * A mailbox send (SMTP) has no receipt, only a bounce. It counts as delivered once
 * QUIET_HOURS have passed AND the reply inbox was read after that without finding one.
 * Returns the time it became true, or null.
 */
export function quietDeliveredAt(r: LedgerRow, inboxReadAt: number | null): string | null {
  if (r.lane !== "email" || r.status !== "sent" || r.resendId) return null
  if (r.events.some((e) => e.kind === "bounced" || e.kind === "complained" || e.kind === "delivered")) return null
  const due = new Date(r.at).getTime() + QUIET_HOURS * 3_600_000
  if (Number.isNaN(due) || inboxReadAt === null || inboxReadAt < due) return null
  return new Date(due).toISOString()
}
