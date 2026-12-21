import { describe, expect, it } from "vitest"

import {
  DORMANT_AFTER_DAYS,
  DRAFT_EXPIRY_DAYS,
  GAP_DAYS,
  nextAction,
  reentryEligible,
  whatsappClosed,
} from "@/lib/funnel/followup"
import type { LedgerEvent, LedgerRow } from "@/lib/funnel/waves"

const D = 86_400_000
const T0 = Date.parse("2026-12-10T09:00:00Z")
const at = (days: number) => new Date(T0 + days * D).toISOString()
const now = (days: number) => new Date(T0 + days * D)
const row = (events: LedgerEvent[], extra: Partial<LedgerRow> = {}): LedgerRow => ({
  companyId: "c1",
  name: "s",
  lane: "email",
  seg: "sd-A",
  to: "x",
  variant: "wa-ar@2",
  at: at(0),
  status: "queued",
  events,
  ...extra,
})
const t1: LedgerEvent = { at: at(0), kind: "touch", touch: 1 }

describe("follow-up schedule", () => {
  it("waits when touch 1 has not gone", () => {
    expect(nextAction(row([]), now(5))).toMatchObject({ kind: "wait", until: null })
  })
  it("a legacy sent email row counts at row.at", () => {
    const r = row([], { status: "sent" })
    expect(nextAction(r, now(GAP_DAYS[2] + 0.1))).toMatchObject({ kind: "touch", n: 2 })
  })
  it("touch 2 waits, then is due 3 days after touch 1", () => {
    const r = row([t1])
    expect(nextAction(r, now(2))).toEqual({ kind: "wait", until: at(3), reason: "touch 2 not due yet" })
    expect(nextAction(r, now(3))).toEqual({ kind: "touch", n: 2, dueAt: at(3) })
  })
  it("a person's `sent` event counts as a touch", () => {
    const r = row([{ at: at(1), kind: "sent" }])
    expect(nextAction(r, now(4))).toMatchObject({ kind: "touch", n: 2 })
  })
  it("touch 3 is a draft, 7 days after touch 2, never a touch", () => {
    const r = row([t1, { at: at(3), kind: "touch", touch: 2 }])
    expect(nextAction(r, now(9)).kind).toBe("wait")
    expect(nextAction(r, now(10))).toMatchObject({ kind: "draft", n: 3 })
  })
  it("a written draft waits for a person, then expires to dormant", () => {
    const r = row([
      t1,
      { at: at(3), kind: "touch", touch: 2 },
      { at: at(10), kind: "draft", touch: 3 },
    ])
    expect(nextAction(r, now(11))).toMatchObject({ kind: "wait", until: null })
    expect(nextAction(r, now(10 + DRAFT_EXPIRY_DAYS))).toEqual({ kind: "stop", reason: "dormant" })
  })
  it("touch 4 is a draft 14 days after touch 3", () => {
    const r = row([
      t1,
      { at: at(3), kind: "touch", touch: 2 },
      { at: at(11), kind: "sent", touch: 3 },
    ])
    expect(nextAction(r, now(24))).toMatchObject({ kind: "wait" })
    expect(nextAction(r, now(25))).toMatchObject({ kind: "draft", n: 4 })
  })
  it("goes dormant 7 days after touch 4 with no reply", () => {
    const r = row([
      t1,
      { at: at(3), kind: "touch", touch: 2 },
      { at: at(11), kind: "sent", touch: 3 },
      { at: at(25), kind: "sent", touch: 4 },
    ])
    expect(nextAction(r, now(25 + DORMANT_AFTER_DAYS - 1)).kind).toBe("wait")
    expect(nextAction(r, now(25 + DORMANT_AFTER_DAYS))).toEqual({ kind: "stop", reason: "dormant" })
  })
  it("any reply stops the clock, even a late one", () => {
    expect(nextAction(row([t1, { at: at(1), kind: "replied" }]), now(30))).toEqual({ kind: "stop", reason: "replied" })
  })
  it("opt-out, bounce, complaint and a failed send stop it", () => {
    expect(nextAction(row([t1, { at: at(1), kind: "opted_out" }]), now(9))).toEqual({ kind: "stop", reason: "opted_out" })
    expect(nextAction(row([t1, { at: at(1), kind: "bounced" }]), now(9))).toEqual({ kind: "stop", reason: "bounced" })
    expect(nextAction(row([t1, { at: at(1), kind: "complained" }]), now(9))).toEqual({ kind: "stop", reason: "bounced" })
    expect(nextAction(row([t1], { status: "failed" }), now(9))).toEqual({ kind: "stop", reason: "failed" })
  })
  it("a dormant event is a stop, and re-entry opens after 90 days", () => {
    const r = row([t1, { at: at(40), kind: "dormant" }])
    expect(nextAction(r, now(41))).toEqual({ kind: "stop", reason: "dormant" })
    expect(reentryEligible(r, now(129))).toBe(false)
    expect(reentryEligible(r, now(130))).toBe(true)
    expect(reentryEligible(row([t1]), now(500))).toBe(false)
  })
})

describe("the WhatsApp lane while it is closed", () => {
  it("is closed only when no WhatsApp text is active", () => {
    const email = { lane: "email", active: true }
    expect(whatsappClosed([email, { lane: "whatsapp", active: false }])).toBe(true)
    expect(whatsappClosed([email, { lane: "whatsapp", active: true }])).toBe(false)
  })
})
