// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import { writeDoor, writeLeadOnce } from "@/lib/doors/store"

vi.mock("@/lib/db", () => ({
  db: { leadDoor: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn() } },
}))

const d = db.leadDoor as unknown as Record<string, ReturnType<typeof vi.fn>>

beforeEach(() => {
  Object.values(d).forEach((f) => f.mockReset())
  vi.spyOn(console, "error").mockImplementation(() => {})
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

describe("store", () => {
  it("never throws when the table is missing or the database is down", async () => {
    d.create.mockRejectedValue(Object.assign(new Error("x"), { code: "P2021" }))
    await expect(
      writeDoor({ door: "a", kind: "lead", channel: "form" })
    ).resolves.toBeNull()
    d.create.mockRejectedValue(new Error("down"))
    await expect(
      writeDoor({ door: "a", kind: "lead", channel: "form" })
    ).resolves.toBeNull()
    d.findFirst.mockRejectedValue(new Error("down"))
    await expect(
      writeLeadOnce({
        door: "a",
        kind: "lead",
        channel: "form",
        prospectId: "p",
      })
    ).resolves.toBeNull()
  })
  it("writes a bad door as unknown and drops a bad code", async () => {
    d.create.mockResolvedValue({ id: "r" })
    await writeDoor({
      door: "Bad Door",
      kind: "click",
      channel: "whatsapp",
      code: "zzz",
    })
    expect(d.create.mock.calls[0][0].data).toMatchObject({
      door: "unknown",
      code: undefined,
    })
  })
  it("counts a prospect once per channel", async () => {
    d.findFirst.mockResolvedValue({ id: "existing" })
    expect(
      await writeLeadOnce({
        door: "a",
        kind: "lead",
        channel: "form",
        prospectId: "p",
      })
    ).toBe("existing")
    expect(d.create).not.toHaveBeenCalled()
  })
  it("writes no personal fields", async () => {
    d.create.mockResolvedValue({ id: "r" })
    await writeDoor({
      door: "a",
      kind: "lead",
      channel: "form",
      prospectId: "p",
    })
    const keys = Object.keys(d.create.mock.calls[0][0].data)
    for (const k of keys) expect(k).not.toMatch(/name|phone|email|message|ip/i)
  })
})
