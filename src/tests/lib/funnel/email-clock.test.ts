import { describe, expect, it } from "vitest"

import { parseClockConfig } from "@/lib/funnel/clock"
import { nextCohortAction, nextCohortId } from "@/lib/funnel/cohort"
import { emailBrake, emailCap, emailsToday, emailStep } from "@/lib/funnel/email-clock"
import { matchBounce } from "@/lib/funnel/reply"
import type { LedgerEvent, LedgerRow } from "@/lib/funnel/waves"
import registry from "../../../../scripts/funnel/templates/variants.json"

const TZ = "Africa/Khartoum"
const now = new Date("2026-12-21T10:00:00Z") // 12:00 in Khartoum
const config = {
  on: true, stockFloor: 20, digestEvery: 10, pauseMinutes: 60, dailyCap: 3, quietStart: "20:00", quietEnd: "09:00",
}
const row = (at: string, extra: LedgerEvent[] = [], o: Partial<LedgerRow> = {}): LedgerRow => ({
  companyId: at, name: "x", lane: "email", seg: "sd-C", to: "a@b.sd", variant: "email-ar@4", at, status: "sent",
  events: [{ at, kind: "touch", touch: 1 }, ...extra], ...o,
})
const step = (o: object = {}) =>
  emailStep({
    now, tz: TZ, config, paused: false, inboxReadAt: now.getTime() - 60_000,
    action: { kind: "draw", id: "m1" }, finishedAt: null, rows: [], clearedAt: null, ...o,
  })

describe("email clock", () => {
  it("sends only when every guard is open", () => {
    expect(step()).toEqual({ do: "send" })
    for (const [o, why] of [
      [{ paused: true }, /paused/],
      [{ config: null }, /settings/],
      [{ config: { ...config, on: false } }, /switched off/],
      [{ now: new Date("2026-12-21T06:59:00Z") }, /quiet hours/],
      [{ now: new Date("2026-12-21T18:00:00Z") }, /quiet hours/],
      [{ inboxReadAt: null }, /replies have not been read/],
      [{ inboxReadAt: now.getTime() - 3 * 3_600_000 }, /replies have not been read/],
      [{ rows: [row("2026-12-21T09:30:00Z")] }, /gap/],
      [{ rows: ["07:01", "08:10", "08:20"].map((h) => row(`2026-12-21T${h}:00Z`)) }, /daily cap reached \(3\/3\)/],
      [{ action: { kind: "refuse", why: "no policy" } }, /no policy/],
    ] as const)
      expect(step(o)).toMatchObject({ do: "wait", why: expect.stringMatching(why) })
  })
  it("a WhatsApp touch is not an email", () => {
    expect(emailsToday([row("2026-12-21T09:30:00Z", [], { lane: "whatsapp" })], now, TZ)).toBe(0)
  })
  it("a finished ten pauses, then closes", () => {
    const action = { kind: "refuse", id: "m1", why: "" } as const
    expect(step({ action, finishedAt: now.getTime() - 60_000 }).do).toBe("wait")
    expect(step({ action, finishedAt: now.getTime() - 2 * 3_600_000 })).toEqual({ do: "digest", cohort: "m1" })
  })
})

describe("the domain's daily limit", () => {
  const sent = (n: number, bad = 0) =>
    Array.from({ length: n }, (_, i) => {
      const at = new Date(Date.parse("2026-11-01T09:00:00Z") + i * 3_600_000).toISOString()
      return row(at, i < bad ? [{ at, kind: "bounced" }] : [])
    })
  it("stays at 3 until 30 have gone out", () => {
    expect(emailCap([], 3)).toBe(3)
    expect(emailCap(sent(29), 3)).toBe(3)
  })
  it("rises to 10 while bounces stay under 3%, and falls back when they do not", () => {
    expect(emailCap(sent(30), 3)).toBe(10)
    expect(emailCap(sent(30, 1), 3)).toBe(3)
    expect(emailCap(sent(40, 1), 3)).toBe(10)
    expect(emailCap(sent(50, 2), 3)).toBe(3)
  })
  it("the loop card can lower it, never raise it", () => {
    expect(emailCap(sent(40), 1)).toBe(1)
    expect(emailCap(sent(5), 50)).toBe(3)
    expect(emailCap(sent(40), 50)).toBe(10)
  })
})

describe("email brake", () => {
  const b: LedgerEvent = { at: "2026-12-20T09:00:00Z", kind: "bounced" }
  const ok = (n: number) => Array.from({ length: n }, (_, i) => row(`2026-12-1${i}T09:00:00Z`))
  it("stops on a refused send, a complaint and bounces", () => {
    expect(emailBrake([row("2026-12-20T08:00:00Z", [], { status: "failed" })], null)).toMatch(/refused/)
    expect(emailBrake([...ok(5), row("2026-12-20T08:00:00Z", [{ ...b, kind: "complained" }])], null)).toMatch(/spam/)
    expect(emailBrake([row("2026-12-20T08:00:00Z", [b])], null)).toMatch(/1 of the last 1/)
    expect(emailBrake([...ok(5), row("2026-12-20T08:00:00Z", [b])], null)).toBeNull()
    expect(emailBrake([...ok(5), row("2026-12-20T07:00:00Z", [b]), row("2026-12-20T08:00:00Z", [b])], null)).toMatch(/2 of/)
  })
  it("a skipped school does not stop it, and a person can clear it", () => {
    const skipped = row("2026-12-20T08:00:00Z", [], { status: "failed", events: [{ at: "x", kind: "note" }] })
    expect(emailBrake([skipped], null)).toBeNull()
    expect(emailBrake([row("2026-12-20T08:00:00Z", [b])], "2026-12-20T10:00:00Z")).toBeNull()
  })
})

describe("bounces read from the mailbox", () => {
  const t = [{ companyId: "1", email: "Info@School.sd", at: "2026-12-20T08:00:00Z" }]
  const at = new Date("2026-12-20T08:05:00Z")
  const m = { from: "MAILER-DAEMON@mx.example", subject: "Undelivered Mail Returned to Sender", body: "<info@school.sd>: host said: 550 no such user" }
  it("finds the school; not a warning, not another address, not a person", () => {
    expect(matchBounce(m, at, t)?.companyId).toBe("1")
    expect(matchBounce({ ...m, subject: "Delayed Mail (still being retried)" }, at, t)).toBeNull()
    expect(matchBounce({ ...m, body: "<xinfo@school.sd>: 550" }, at, t)).toBeNull()
    expect(matchBounce({ ...m, from: "a@b.sd", subject: "Re: hello" }, at, t)).toBeNull()
    expect(matchBounce(m, new Date("2026-12-20T07:00:00Z"), t)).toBeNull()
  })
})

describe("email is apart from WhatsApp", () => {
  it("own ids and own switch", () => {
    const ids = [{ id: "c4" }, { id: "m2" }]
    expect([nextCohortId(ids), nextCohortId(ids, "email")]).toEqual(["c5", "m3"])
    const open = { id: "c1", target: 10, sent: 1, resumed: false }
    expect(nextCohortAction([open], { ok: true }, "email")).toEqual({ kind: "draw", id: "m1" })
    const doc = { config: { brands: { hogwarts: { networks: { whatsapp: { on: false }, email: { on: true } } } }, numbers: config } }
    expect(parseClockConfig(doc)?.on).toBe(false)
    expect(parseClockConfig(doc, "hogwarts", "email")?.on).toBe(true)
  })
  it("the one active email opener is the retired WhatsApp opener plus the opt-out line", () => {
    const active = (lane: string) => registry.variants.filter((v) => v.active && v.lane === lane && !("touch" in v))
    const [mail, wa] = [active("email"), registry.variants.filter((v) => v.id === "wa-ar@7")]
    expect([mail.length, wa.length]).toEqual([1, 1])
    expect(active("whatsapp")).toEqual([]) // no first message by WhatsApp (hogwarts#643)
    expect(mail[0].body.slice(0, wa[0].body.length)).toEqual(wa[0].body)
    expect(mail[0].video).toEqual(wa[0].video)
    expect(mail[0].body.at(-1)).toContain("إيقاف")
  })
})
