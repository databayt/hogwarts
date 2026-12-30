import { describe, expect, it } from "vitest"

import { quietDeliveredAt } from "@/lib/funnel/quiet-delivery"
import type { EventKind, LedgerRow } from "@/lib/funnel/waves"

const at = "2026-12-20T09:00:00.000Z"
const due = "2026-12-22T09:00:00.000Z"
const after = Date.parse(due) + 1
const row = (over: Partial<LedgerRow> = {}, kinds: EventKind[] = ["touch"]): LedgerRow => ({
  companyId: "c1", name: "", lane: "email", seg: "sd-C", to: "", variant: "email-ar@8", at, status: "sent",
  events: kinds.map((kind) => ({ at, kind })), ...over,
})

describe("quietDeliveredAt", () => {
  it("an SMTP send with no bounce after two days is delivered", () => {
    expect(quietDeliveredAt(row(), after)).toBe(due)
  })
  it("waits for the two days, and for an inbox read after them", () => {
    expect(quietDeliveredAt(row(), Date.parse(due) - 1)).toBeNull()
    expect(quietDeliveredAt(row(), null)).toBeNull()
  })
  it("a bounce, a complaint or an earlier receipt settles it", () => {
    for (const k of ["bounced", "complained", "delivered"] as const)
      expect(quietDeliveredAt(row({}, ["touch", k]), after)).toBeNull()
  })
  it("leaves Resend sends, WhatsApp and unsent rows alone", () => {
    expect(quietDeliveredAt(row({ resendId: "x" }), after)).toBeNull()
    expect(quietDeliveredAt(row({ lane: "whatsapp" }), after)).toBeNull()
    expect(quietDeliveredAt(row({ status: "failed" }), after)).toBeNull()
  })
})
