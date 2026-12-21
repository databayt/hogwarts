import { describe, expect, it } from "vitest"

import {
  buildOutToday,
  readStatus,
  type OutInput,
} from "@/lib/funnel/out-today"
import { approveProposal, buildProposal } from "@/lib/funnel/proposal"
import type { LedgerRow, Variant, WaveLedger } from "@/lib/funnel/waves"

const TZ = "Africa/Khartoum"
// 22:30 on the 20th in Khartoum is 19:30Z; 00:30 on the 21st there is 22:30Z on the 20th.
const now = new Date("2026-12-21T10:00:00Z")
const env = { deck: "https://example.test/deck" }
const config = {
  on: true,
  stockFloor: 20,
  digestEvery: 10,
  pauseMinutes: 60,
  dailyCap: 3,
  quietStart: "20:00",
  quietEnd: "09:00",
}
const v = (id: string, o: Partial<Variant> = {}): Variant => ({
  id,
  lane: "email",
  lang: "ar",
  active: true,
  parent: null,
  createdAt: "2026-12-01T00:00:00Z",
  subject: "s",
  body: [id],
  ...o,
})
const variants = [v("email-ar@4"), v("email-ar-f2@1", { touch: 2 })]
const row = (
  id: string,
  at: string,
  o: Partial<LedgerRow> = {},
  touches: { at: string; touch?: number }[] = [{ at }]
): LedgerRow => ({
  companyId: id,
  name: "x",
  lane: "email",
  seg: "sd-C",
  to: "a@b.sd",
  variant: "email-ar@4",
  at,
  status: "sent",
  events: touches.map((t) => ({
    at: t.at,
    kind: "touch" as const,
    touch: t.touch ?? 1,
  })),
  ...o,
})
const ledger = (wave: string, rows: LedgerRow[]): WaveLedger => ({
  wave,
  createdAt: "2026-12-01T00:00:00Z",
  rows,
})
const proposal = (wave: string, ids: string[], approved = true) => {
  const p = buildProposal(
    wave,
    ids.map((companyId) => ({
      companyId,
      lane: "email" as const,
      segment: "sd-C",
      variantId: "email-ar@4",
    })),
    variants,
    env
  )
  return approved ? approveProposal(p, "policy:test") : p
}
const input = (o: Partial<OutInput> = {}): OutInput => ({
  now,
  tz: TZ,
  ledgers: [],
  proposals: [],
  variants,
  env,
  emailPolicy: { ok: true },
  checked: new Set(),
  email: { config, status: null },
  whatsapp: { config: { ...config, on: false }, status: null },
  ...o,
})
const email = (o: Partial<OutInput> = {}) => buildOutToday(input(o)).lanes[0]

describe("out today", () => {
  it("has the two lanes and the clock's calendar day", () => {
    const r = buildOutToday(input())
    expect(r.tz).toBe(TZ)
    expect(r.day).toBe("2026-12-21")
    expect(r.lanes.map((l) => l.channel)).toEqual(["email", "whatsapp"])
    expect(r.lanes[0]).toMatchObject({
      brand: "hogwarts",
      lane: "schools",
      on: true,
      cap: 3,
      sentToday: 0,
      sent: [],
      next: [],
      ready: 0,
    })
  })

  it("counts today on the clock's time zone, not UTC", () => {
    // 21:30Z on the 20th is 23:30 in Khartoum (the 20th); 22:30Z is 00:30 on the 21st.
    const rows = [
      row("a", "2026-12-20T21:30:00Z"),
      row("b", "2026-12-20T22:30:00Z"),
    ]
    const l = email({ ledgers: [ledger("m1", rows)] })
    expect(l.sentToday).toBe(1)
    expect(l.sent.map((s) => s.companyId)).toEqual(["b"])
  })

  it("tells an opener from a follow-up, and a bounce from a send", () => {
    const rows = [
      row("a", "2026-12-10T08:00:00Z", {}, [
        { at: "2026-12-10T08:00:00Z" },
        { at: "2026-12-21T08:00:00Z", touch: 2 },
      ]),
      row("b", "2026-12-21T07:00:00Z", {
        events: [
          { at: "2026-12-21T07:00:00Z", kind: "touch", touch: 1 },
          { at: "2026-12-21T07:30:00Z", kind: "bounced" },
        ],
      }),
    ]
    const l = email({ ledgers: [ledger("m1", rows)] })
    expect(l.sent).toEqual([
      {
        companyId: "b",
        variant: "email-ar@4",
        kind: "opener",
        at: "2026-12-21T07:00:00Z",
        status: "bounced",
      },
      {
        companyId: "a",
        variant: "email-ar-f2@1",
        kind: "followup",
        at: "2026-12-21T08:00:00Z",
        status: "sent",
      },
    ])
    expect(l.sentToday).toBe(2)
  })

  it("lists due follow-ups first, then the open batch's schools with no ledger row", () => {
    const old = row("old", "2026-12-10T08:00:00Z") // touch 1 eleven days ago: touch 2 is due
    const sent = row("s1", "2026-12-21T07:00:00Z")
    const m1 = proposal("m1", ["old", "s1", "p1", "p2"])
    const l = email({ ledgers: [ledger("m1", [old, sent])], proposals: [m1] })
    expect(l.next).toEqual([
      { companyId: "old", variant: "email-ar-f2@1", kind: "followup" },
      { companyId: "p1", variant: "email-ar@4", kind: "opener" },
      { companyId: "p2", variant: "email-ar@4", kind: "opener" },
    ])
  })

  it("orders follow-ups by when they fell due", () => {
    const a = row("a", "2026-12-12T08:00:00Z")
    const b = row("b", "2026-12-05T08:00:00Z")
    const l = email({
      ledgers: [ledger("m1", [a, b])],
      proposals: [proposal("m1", ["a", "b"])],
    })
    expect(l.next.map((n) => n.companyId)).toEqual(["b", "a"])
  })

  it("skips a follow-up the gate would refuse, and one that is not due or already answered", () => {
    const due = row("due", "2026-12-10T08:00:00Z")
    const replied = row("rep", "2026-12-10T08:00:00Z", {
      events: [
        { at: "2026-12-10T08:00:00Z", kind: "touch", touch: 1 },
        { at: "2026-12-11T08:00:00Z", kind: "replied" },
      ],
    })
    const fresh = row("fresh", "2026-12-20T08:00:00Z")
    const ls = [ledger("m1", [due, replied, fresh])]
    expect(
      email({
        ledgers: ls,
        proposals: [proposal("m1", ["due", "rep", "fresh"])],
      }).next.map((n) => n.companyId)
    ).toEqual(["due"])
    expect(
      email({
        ledgers: ls,
        proposals: [proposal("m1", ["due", "rep", "fresh"], false)],
      }).next
    ).toEqual([])
    expect(
      email({
        ledgers: ls,
        proposals: [{ ...proposal("m1", ["due"]), superseded: true }],
      }).next
    ).toEqual([])
  })

  it("lists no openers when no batch is open, and counts the checked schools instead", () => {
    // m1 is complete and its checkpoint was not resumed: the clock stops there.
    const done = row("a", "2026-12-21T07:00:00Z")
    const m1 = { ...proposal("m1", ["a"]), size: 1 }
    const l = email({
      ledgers: [ledger("m1", [done])],
      proposals: [m1],
      checked: new Set(["a", "b", "c"]),
    })
    expect(l.next).toEqual([])
    expect(l.ready).toBe(2)
    // a stale policy opens no batch either
    const stale = email({
      proposals: [proposal("m1", ["p"])],
      emailPolicy: { ok: false, why: "stale" },
    })
    expect(stale.next).toEqual([])
  })

  it("keeps only 20 in next", () => {
    const ids = Array.from({ length: 30 }, (_, i) => `p${i}`)
    const l = email({ proposals: [proposal("m1", ids)] })
    expect(l.next).toHaveLength(20)
    expect(l.next[0].companyId).toBe("p0")
  })

  it("ignores the e2e test waves", () => {
    const l = email({
      ledgers: [ledger("e2e-1", [row("t", "2026-12-21T07:00:00Z")])],
      checked: new Set(["t"]),
    })
    expect(l.sentToday).toBe(0)
    expect(l.ready).toBe(1)
  })

  it("takes the cap from the clock's rule and null settings as unknown", () => {
    expect(
      email({ email: { config: { ...config, dailyCap: 2 }, status: null } }).cap
    ).toBe(2)
    const l = email({ email: { config: null, status: null } })
    expect(l.on).toBeNull()
    expect(l.cap).toBe(3)
  })

  it("reads the clock's own status file, and drops a bad one", () => {
    const st = {
      at: "2026-12-21T09:57:00Z",
      do: "wait",
      why: "the gap since the last email",
      needsPerson: true,
      cohort: "m1",
      sentToday: 1,
    }
    expect(email({ email: { config, status: st } }).status).toEqual({
      do: "wait",
      why: "the gap since the last email",
      needsPerson: true,
      at: st.at,
    })
    expect(readStatus({ do: 1 }, "x")).toBeNull()
    expect(readStatus(null, "x")).toBeNull()
    expect(readStatus({ do: "send", why: "" }, "fallback")).toEqual({
      do: "send",
      why: "",
      needsPerson: false,
      at: "fallback",
    })
  })

  it("keeps WhatsApp closed: waiting, nothing next, no send counted from the email lane", () => {
    const wa = buildOutToday(
      input({
        ledgers: [ledger("m1", [row("a", "2026-12-21T07:00:00Z")])],
        proposals: [proposal("m1", ["a", "b"])],
      })
    ).lanes[1]
    expect(wa).toMatchObject({
      channel: "whatsapp",
      on: false,
      sentToday: 0,
      sent: [],
      next: [],
    })
    expect(wa.status).toMatchObject({
      do: "wait",
      why: "WhatsApp is closed for first messages",
    })
  })

  it("carries ids only", () => {
    const l = email({
      ledgers: [ledger("m1", [row("a", "2026-12-21T07:00:00Z")])],
      proposals: [proposal("m1", ["a", "b"])],
    })
    const text = JSON.stringify(l)
    expect(text).not.toMatch(/a@b\.sd|"name"|"to"/)
  })
})
