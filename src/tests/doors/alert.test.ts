// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { describe, expect, it } from "vitest"

import { dueAlerts, isWorkingTime, workingMinutes } from "@/lib/doors/pure"
import { doorDue, type IndexItem } from "@/lib/funnel/triage"

// 2026-12-20 is a Sunday. Sudan is UTC+2, so 09:00 there is 07:00Z.
const at = (s: string) => new Date(`2026-12-${s}:00Z`)

describe("working time", () => {
  it("counts Sunday to Thursday, 9 to 17 in Sudan", () => {
    expect(workingMinutes(at("20T07:00"), at("20T08:30"))).toBe(90)
    expect(workingMinutes(at("20T14:30"), at("21T07:30"))).toBe(60) // over a night
    expect(workingMinutes(at("24T14:00"), at("27T07:15"))).toBe(75) // over Friday and Saturday
    expect(workingMinutes(at("25T07:00"), at("26T15:00"))).toBe(0)
  })
  it("is not working time at night or at the weekend", () => {
    expect(isWorkingTime(at("21T10:00"))).toBe(true)
    expect(isWorkingTime(at("21T20:00"))).toBe(false)
    expect(isWorkingTime(at("25T10:00"))).toBe(false)
  })
})

describe("dueAlerts", () => {
  const open = [
    { id: "old", door: "site-contact", ageMinutes: 90 },
    { id: "new", door: "email-sales", ageMinutes: 30 },
  ]
  it("tells each lead once, after one working hour, never at night", () => {
    expect(dueAlerts(open, [], at("21T10:00")).map((l) => l.id)).toEqual([
      "old",
    ])
    expect(dueAlerts(open, ["old"], at("21T10:00"))).toEqual([])
    expect(dueAlerts(open, [], at("21T20:00"))).toEqual([])
  })
  it("does not count the night as waiting", () => {
    const night = [{ id: "n", door: "d", ageMinutes: 16 * 60 }]
    expect(dueAlerts(night, [], at("21T07:30"))).toEqual([])
  })
})

describe("doorDue", () => {
  const item = (o: Partial<IndexItem>): IndexItem => ({
    mailbox: "m",
    messageId: "x",
    uid: 1,
    label: "lead",
    needsAnswer: true,
    needsPerson: false,
    answered: false,
    companyId: null,
    receivedAt: "",
    draft: "none",
    by: "rules",
    leadKey: "k",
    ...o,
  })
  it("records a lead once, then its answer once", () => {
    expect(doorDue(item({}))).toBe(true)
    expect(doorDue(item({ doorSaved: "open" }))).toBe(false)
    expect(doorDue(item({ doorSaved: "open", answered: true }))).toBe(true)
    expect(doorDue(item({ doorSaved: "answered", answered: true }))).toBe(false)
  })
  it("leaves out support, funding and mail without a key", () => {
    expect(doorDue(item({ label: "support" }))).toBe(false)
    expect(doorDue(item({ leadKey: undefined }))).toBe(false)
  })
})
