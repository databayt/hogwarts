import { describe, expect, it } from "vitest"

import {
  approveProposal,
  buildProposal,
  checkApproval,
  supersedeProposal,
} from "@/lib/funnel/proposal"
import {
  checkSendGate,
  countSentToday,
  inSendWindow,
  jitterMs,
  JITTER_MAX_MS,
  JITTER_MIN_MS,
  localClock,
  needsReceipts,
  planReceipts,
  type LineStatus,
} from "@/lib/funnel/send-gate"
import type { LedgerRow, Variant, WaveLedger } from "@/lib/funnel/waves"

const line: LineStatus = {
  paused: false,
  dailyCap: 3,
  quietStart: "09:00",
  quietEnd: "20:00",
  tz: "Africa/Khartoum", // UTC+2, no DST
  waves: { w9: { stopped: false } },
}
// 10:00 UTC = 12:00 Khartoum
const noon = new Date("2026-12-10T10:00:00Z")
const ok = { ok: true } as const

describe("send window in the line's timezone", () => {
  it.each([
    ["2026-12-10T06:59:00Z", false], // 08:59 local
    ["2026-12-10T07:00:00Z", true], // 09:00 local
    ["2026-12-10T17:59:00Z", true], // 19:59 local
    ["2026-12-10T18:00:00Z", false], // 20:00 local
    ["2026-12-10T22:30:00Z", false], // 00:30 local next day
  ])("%s → %s", (iso, want) => expect(inSendWindow(new Date(iso), line)).toBe(want))

  it("localClock rolls the date with the timezone", () => {
    expect(localClock(new Date("2026-12-10T22:30:00Z"), line.tz).date).toBe("2026-12-11")
  })
})

describe("checkSendGate", () => {
  const base = { approval: ok, wave: "w9", line, now: noon, sentToday: 0 }
  it("lets an approved send through in hours under the cap", () =>
    expect(checkSendGate(base)).toEqual({ ok: true }))
  it("refuses an unapproved row (row scope)", () => {
    const g = checkSendGate({ ...base, approval: { ok: false, why: "no approval" } })
    expect(g).toEqual({ ok: false, why: "no approval", scope: "row" })
  })
  it("refuses while paused, stopped, quiet or capped (run scope)", () => {
    expect(checkSendGate({ ...base, line: { ...line, paused: true } })).toMatchObject({ ok: false, scope: "run" })
    expect(checkSendGate({ ...base, line: { ...line, waves: { w9: { stopped: true } } } })).toMatchObject({ ok: false, scope: "run" })
    expect(checkSendGate({ ...base, now: new Date("2026-12-10T19:00:00Z") })).toMatchObject({ ok: false, why: expect.stringMatching(/outside sending hours/) })
    expect(checkSendGate({ ...base, sentToday: 3 })).toMatchObject({ ok: false, why: expect.stringMatching(/daily cap/) })
    expect(checkSendGate({ ...base, sentToday: 2 }).ok).toBe(true)
  })
  it("another wave's stop does not stop this one", () =>
    expect(checkSendGate({ ...base, line: { ...line, waves: { w1: { stopped: true } } } }).ok).toBe(true))
})

describe("approval feeding the gate: approved, not superseded, hash unchanged", () => {
  const v: Variant = { id: "wa-ar@2", lane: "whatsapp", lang: "ar", active: true, parent: null, createdAt: "2026-12-02", body: ["hi {school}"] }
  const env = { deck: "https://d/x.pdf" }
  const rows = [{ companyId: "c1", lane: "whatsapp" as const, segment: "sd-A", variantId: "wa-ar@2" }]
  const p = approveProposal(buildProposal("w9", rows, [v], env), "owner")
  it("passes when unchanged", () => expect(checkApproval(p, "c1", [v], env).ok).toBe(true))
  it("fails when the body changed", () => expect(checkApproval(p, "c1", [{ ...v, body: ["x"] }], env).ok).toBe(false))
  it("fails when superseded", () => expect(checkApproval(supersedeProposal(p), "c1", [v], env).ok).toBe(false))
  it("fails when never approved", () => expect(checkApproval(buildProposal("w9", rows, [v], env), "c1", [v], env).ok).toBe(false))
})

describe("countSentToday", () => {
  const row = (lane: "whatsapp" | "email", at: string, transport?: "line"): LedgerRow => ({
    companyId: "x", name: "n", lane, seg: "sd-A", to: "t", variant: "v", at, status: "sent",
    events: [{ at, kind: "touch", touch: 1, transport }],
  })
  const l = (rows: LedgerRow[]): WaveLedger => ({ wave: "w9", createdAt: "", rows })
  it("counts line touches of the lane on the line's calendar day only", () => {
    const n = countSentToday(
      [l([
        row("whatsapp", "2026-12-10T08:00:00Z", "line"),
        row("whatsapp", "2026-12-10T09:00:00Z", "line"),
        row("whatsapp", "2026-12-09T08:00:00Z", "line"), // yesterday
        row("whatsapp", "2026-12-10T08:00:00Z"), // a card, not the line
        row("email", "2026-12-10T08:00:00Z", "line"),
        row("whatsapp", "2026-12-09T23:00:00Z", "line"), // 01:00 local today
      ])],
      "whatsapp", noon, line.tz
    )
    expect(n).toBe(3)
  })
})

describe("jitter", () => {
  it("is 3 to 7 minutes", () => {
    expect(jitterMs(() => 0)).toBe(JITTER_MIN_MS)
    expect(jitterMs(() => 1)).toBe(JITTER_MAX_MS)
    expect(jitterMs(() => 0.5)).toBe(5 * 60_000)
  })
})

describe("planReceipts", () => {
  const row: LedgerRow = {
    companyId: "c1", name: "n", lane: "whatsapp", seg: "sd-A", to: "+1", variant: "v", at: "t", status: "sent",
    messageId: "m1", transport: "line",
    events: [
      { at: "t", kind: "touch", touch: 1, messageId: "m1", transport: "line" },
      { at: "t", kind: "touch", touch: 2, messageId: "m2", transport: "line" },
    ],
  }
  it("read stamps delivered and read; failed stamps failed; sent adds nothing", () => {
    const out = planReceipts([row], [
      { messageId: "m1", status: "read", at: "a" },
      { messageId: "m2", status: "failed", at: "b" },
      { messageId: "zz", status: "read", at: "c" },
    ])
    expect(out.map((s) => `${s.event.kind}:${s.event.touch}`)).toEqual(["delivered:1", "read:1", "failed:2"])
    expect(planReceipts([row], [{ messageId: "m1", status: "sent", at: "a" }])).toEqual([])
  })
  it("is idempotent once stamped", () => {
    const stamped = { ...row, events: [...row.events, { at: "a", kind: "delivered" as const, touch: 1 }] }
    const out = planReceipts([stamped], [{ messageId: "m1", status: "delivered", at: "a" }])
    expect(out).toEqual([])
  })
  it("needsReceipts is false once every line message is read or failed", () => {
    expect(needsReceipts(row)).toBe(true)
    const done = { ...row, events: [...row.events, { at: "a", kind: "read" as const, touch: 1 }, { at: "a", kind: "failed" as const, touch: 2 }] }
    expect(needsReceipts(done)).toBe(false)
  })
})
