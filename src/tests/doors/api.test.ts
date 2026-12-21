// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import { GET, POST } from "@/app/api/sales/doors/route"

vi.mock("@/lib/db", () => ({
  db: {
    leadDoor: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
    },
  },
}))

const d = db.leadDoor as unknown as Record<string, ReturnType<typeof vi.fn>>
const KEY = "test-sales-secret"

const get = (key: string | null = KEY) =>
  GET(
    new Request("https://x.test/api/sales/doors", {
      headers: key ? { "x-sales-key": key } : {},
    })
  )
const post = (body: unknown, key: string | null = KEY) =>
  POST(
    new Request("https://x.test/api/sales/doors", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(key ? { "x-sales-key": key } : {}),
      },
      body: JSON.stringify(body),
    })
  )

beforeEach(() => {
  vi.stubEnv("SALES_LINE_SECRET", KEY)
  Object.values(d).forEach((f) => f.mockReset())
  vi.spyOn(console, "error").mockImplementation(() => {})
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

describe("auth", () => {
  it("refuses a missing or wrong key on both verbs", async () => {
    expect((await get(null)).status).toBe(401)
    expect((await get("nope")).status).toBe(401)
    expect((await post({ id: "a", answeredBy: "x" }, null)).status).toBe(401)
    expect((await post({ id: "a", answeredBy: "x" }, "nope")).status).toBe(401)
    expect(d.findMany).not.toHaveBeenCalled()
    expect(d.updateMany).not.toHaveBeenCalled()
  })
  it("refuses everyone when no secret is configured", async () => {
    vi.stubEnv("SALES_LINE_SECRET", "")
    expect((await get(KEY)).status).toBe(401)
  })
})

describe("GET", () => {
  it("returns the weekly summary and the open leads", async () => {
    const now = new Date()
    d.findMany
      .mockResolvedValueOnce([
        {
          id: "1",
          door: "site-contact",
          kind: "click",
          createdAt: now,
          firstAnsweredAt: null,
          stage: "none",
        },
        {
          id: "2",
          door: "site-contact",
          kind: "lead",
          createdAt: now,
          firstAnsweredAt: null,
          stage: "trial",
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "2",
          door: "site-contact",
          kind: "lead",
          createdAt: now,
          firstAnsweredAt: null,
          stage: "trial",
        },
      ])
    const body = await (await get()).json()
    expect(body.ready).toBe(true)
    expect(body.weeks[0]).toMatchObject({
      door: "site-contact",
      clicks: 1,
      leads: 1,
      notAnswered: 1,
      trials: 1,
    })
    expect(body.open).toEqual([
      { id: "2", door: "site-contact", ageMinutes: expect.any(Number) },
    ])
  })
  it("answers ready:false while the table does not exist", async () => {
    d.findMany.mockRejectedValue(
      Object.assign(new Error("x"), { code: "P2021" })
    )
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ready: false, weeks: [], open: [] })
  })
})

describe("POST", () => {
  it("marks a lead answered once", async () => {
    d.updateMany.mockResolvedValue({ count: 1 })
    const res = await post({ id: "lead1", answeredBy: "mutaz" })
    expect(res.status).toBe(200)
    expect(d.updateMany.mock.calls[0][0].where).toEqual({
      id: "lead1",
      kind: "lead",
      firstAnsweredAt: null,
    })
  })
  it("is idempotent for a lead already answered, 404 for an unknown id", async () => {
    d.updateMany.mockResolvedValue({ count: 0 })
    d.findFirst.mockResolvedValueOnce({ id: "lead1" })
    expect((await post({ id: "lead1", answeredBy: "x" })).status).toBe(200)
    d.findFirst.mockResolvedValueOnce(null)
    expect((await post({ id: "nope", answeredBy: "x" })).status).toBe(404)
  })
  it("rejects a bad body and a store failure cleanly", async () => {
    expect((await post({ id: "a" })).status).toBe(400)
    d.updateMany.mockRejectedValue(new Error("down"))
    expect((await post({ id: "a", answeredBy: "x" })).status).toBe(503)
  })
})

describe("POST an email lead", () => {
  const lead = {
    key: "a".repeat(32),
    door: "email-sales",
    receivedAt: "2026-12-21T08:00:00.000Z",
    answered: false,
  }
  it("creates one row per sender, and stamps the answer once", async () => {
    d.findFirst.mockResolvedValueOnce(null)
    expect((await post({ emailLead: lead })).status).toBe(200)
    expect(d.create.mock.calls[0][0].data).toMatchObject({
      kind: "lead",
      channel: "email",
      leadId: lead.key,
    })
    d.findFirst.mockResolvedValueOnce({ id: "1", firstAnsweredAt: null })
    expect(
      (await post({ emailLead: { ...lead, answered: true } })).status
    ).toBe(200)
    expect(d.create).toHaveBeenCalledTimes(1)
    expect(d.updateMany).toHaveBeenCalledTimes(1)
  })
  it("refuses an address in place of the hash, and says when it could not save", async () => {
    expect((await post({ emailLead: { ...lead, key: "a@b.co" } })).status).toBe(
      400
    )
    d.findFirst.mockRejectedValueOnce(new Error("down"))
    expect((await post({ emailLead: lead })).status).toBe(503)
  })
})
