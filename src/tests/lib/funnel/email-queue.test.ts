import { describe, expect, it } from "vitest"

import { emailStep } from "@/lib/funnel/email-clock"
import {
  businessEmail, businessStep, cleanText, emptyQueue, holdBusiness, isHeldBy, overrideFor, parsePacket, safeDrafts,
  screenStatus,
  saveBusiness, sendTimes, textHash, topBusiness, withOverride, type BusinessQueue, type BusinessRow,
} from "@/lib/funnel/email-queue"

const TZ = "Africa/Khartoum"
const now = new Date("2026-12-24T10:00:00Z") // 12:00 in Khartoum
const config = { on: true, stockFloor: 20, digestEvery: 10, pauseMinutes: 60, dailyCap: 3, quietStart: "20:00", quietEnd: "09:00" }
const row = (id: string, o: Partial<BusinessRow> = {}): BusinessRow => ({
  id, name: id, to: `${id}@gmail.com`, city: "kigali", finding: "NO_WEBSITE", subject: "S", body: "B", status: "queued", edited: false,
  approved: { by: "abdout", at: "", hash: textHash("S", "B") }, sentAt: null, note: "", ...o,
})
const q = (...rows: BusinessRow[]): BusinessQueue => ({ ...emptyQueue(), rows })
const send = (wave: string, at: string) => ({ wave, lane: "email", claimedAt: at })
const step = (o: object = {}) =>
  businessStep({ now, tz: TZ, config, paused: false, inboxReadAt: now.getTime() - 60_000, sends: [], queue: q(row("a"), row("b")), ...o })

describe("the Databayt clock", () => {
  it("sends the first queued email when every guard is open", () => {
    expect(step()).toEqual({ do: "send", id: "a" })
    expect(step({ queue: q(row("a", { status: "held" }), row("b")) })).toEqual({ do: "send", id: "b" })
  })
  it("waits when any guard is closed", () => {
    for (const [o, why] of [
      [{ paused: true }, /paused/],
      [{ config: null }, /settings/],
      [{ config: { ...config, on: false } }, /switched off/],
      [{ sends: null }, /could not be read/],
      [{ now: new Date("2026-12-24T06:59:00Z") }, /quiet hours/],
      [{ inboxReadAt: null }, /replies/],
      [{ inboxReadAt: now.getTime() - 3 * 3_600_000 }, /replies/],
      [{ queue: q() }, /empty/],
      [{ sends: [send("db1", "2026-12-24T07:05:00Z")] }, /today's email has gone out/],
      [{ sends: [send("m3", "2026-12-24T09:30:00Z")] }, /gap/],
      [{ sends: ["07:01", "08:10", "08:20"].map((h) => send("m3", `2026-12-24T${h}:00Z`)) }, /daily cap reached \(3\/3\)/],
      [{ config: { ...config, dailyCap: 0 } }, /gone out|cap/],
    ] as const)
      expect(step(o)).toMatchObject({ do: "wait", why: expect.stringMatching(why) })
  })
  it("never sends words nobody approved", () => {
    expect(step({ queue: q(row("a", { body: "changed in the file" })) })).toMatchObject({ do: "wait", needsPerson: true })
  })
  it("stops on a bounce or a refused send until a person looks", () => {
    const sentAt = "2026-12-23T08:00:00Z"
    for (const status of ["bounced", "failed"] as const) {
      expect(step({ queue: q(row("a", { status, sentAt }), row("b")) })).toMatchObject({ do: "wait", needsPerson: true })
      expect(step({ queue: { ...q(row("a", { status, sentAt }), row("b")), clearedAt: "2026-12-24T06:00:00Z" } })).toEqual({ do: "send", id: "b" })
    }
  })
})

describe("the school clock counts the other brand", () => {
  const school = (others: number[] | null) =>
    emailStep({ now, tz: TZ, config, paused: false, inboxReadAt: now.getTime(), action: { kind: "draw", id: "m1" }, finishedAt: null, rows: [], clearedAt: null, others })
  it("one day, one limit, one gap", () => {
    expect(school([])).toEqual({ do: "send" })
    expect(school([Date.parse("2026-12-24T09:30:00Z")])).toMatchObject({ why: expect.stringMatching(/gap/) })
    expect(school(["07:00", "07:10", "07:20"].map((h) => Date.parse(`2026-12-24T${h}:00Z`)))).toMatchObject({ why: expect.stringMatching(/3\/3/) })
    expect(school([Date.parse("2026-12-23T08:00:00Z")])).toEqual({ do: "send" })
    expect(school(null)).toMatchObject({ why: expect.stringMatching(/could not be read/) })
  })
  it("only the Databayt claims are the others", () => {
    expect(sendTimes([send("db1", "2026-12-24T07:00:00Z"), send("m3", "2026-12-24T08:00:00Z")], "databayt")).toHaveLength(1)
  })
})

describe("a person's changes", () => {
  it("a save is an approval of the new words", () => {
    const r = saveBusiness(q(row("a")), "a", " New ", "Hello\r\nthere", "abdout", now).rows[0]
    expect(r).toMatchObject({ subject: "New", body: "Hello\nthere", edited: true })
    expect(r.approved.hash).toBe(textHash("New", "Hello\nthere"))
  })
  it("hold, release and first", () => {
    const held = holdBusiness(q(row("a"), row("b")), "a", true)
    expect(held.rows[0].status).toBe("held")
    expect(holdBusiness(held, "a", false).rows[0].status).toBe("queued")
    expect(topBusiness(q(row("a"), row("b")), "b").rows.map((r) => r.id)).toEqual(["b", "a"])
  })
  it("a sent email cannot be changed", () => {
    const sent = q(row("a", { status: "sent", sentAt: now.toISOString() }))
    expect(() => saveBusiness(sent, "a", "x", "y", "abdout", now)).toThrow(/already left/)
    expect(() => holdBusiness(sent, "a", true)).toThrow(/already left/)
  })
  it("refuses empty words, long words and unfilled blanks", () => {
    for (const [s, b] of [["", "x"], ["a\nb", "x"], ["a", " "], ["a".repeat(151), "x"], ["a", "x".repeat(4001)], ["a", "Hello {school}"]]) expect(() => cleanText(s, b)).toThrow()
  })
  it("a school's own words apply to one touch only", () => {
    const o = { a: { touch: 2, subject: "S2", body: "B2", held: true, by: "abdout", at: "" } }
    expect(withOverride({ subject: "S", text: "B" }, overrideFor(o, "a", 2))).toEqual({ subject: "S2", text: "B2" })
    expect(withOverride({ subject: "S", text: "B" }, overrideFor(o, "a", 1))).toEqual({ subject: "S", text: "B" })
    expect([isHeldBy(o, "a", 2), isHeldBy(o, "a", 1), isHeldBy(o, "b", 2)]).toEqual([true, false, false])
  })
})

it("the screen is told one of its five states, whatever the row says", () => {
  expect(["queued", "held", "sent", "failed", "bounced"].map((s) => screenStatus(s, "n"))).toEqual(["queued", "held", "sent", "failed", "bounced"].map((status) => ({ status, note: "n" })))
  expect(screenStatus("replied", "")).toMatchObject({ status: "sent", note: expect.stringMatching(/replied/) })
  expect(screenStatus("opted_out", "")).toMatchObject({ status: "sent", note: expect.stringMatching(/stop/) })
})

describe("filling", () => {
  const md = (to: string, finding = "NO_WEBSITE") => `### Chez X — hospitality · ${finding}\n\nTo: ${to}\n\n> Hello Chez X team, I'm Osman. We build sites. Would you like a free mock-up? No obligation.\n`
  it("keeps one business per real Gmail address, and only findings that last", () => {
    const all = parsePacket([md("a@gmail.com"), md("b@gmail.com"), md("B@gmail.com"), md("x@none"), md("c@yahoo.com"), md("d@gmail.com", "BROKEN"), md("st.ann @gmail.com")].join("\n"))
    expect(all).toHaveLength(7)
    expect(safeDrafts(all, new Set()).map((d) => d.to)).toEqual(["a@gmail.com"])
    expect(safeDrafts(all, new Set(["a@gmail.com"]))).toEqual([])
  })
  it("writes an email with a way out", () => {
    const e = businessEmail(parsePacket(md("a@gmail.com"))[0])
    expect(e.subject).toBe("A website for Chez X")
    expect(e.body).toMatch(/^Hello Chez X team,\n\nI'm Osman\./)
    expect(e.body).toMatch(/\n\nWould you like/)
    expect(e.body).toMatch(/Reply "stop"/)
    expect(cleanText(e.subject, e.body)).toEqual(e)
  })
})
