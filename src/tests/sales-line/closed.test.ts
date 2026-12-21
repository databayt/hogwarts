// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { beforeEach, describe, expect, it, vi } from "vitest"

import { LineClosedError, sendLineText } from "@/lib/sales-line/evolution"
import { getLine, sentToday, updateLine } from "@/lib/sales-line/store"
import { POST as pair } from "@/app/api/sales/line/pair/route"
import { POST as control } from "@/app/api/sales/line/route"

import variants from "../../../scripts/funnel/templates/variants.json"

vi.mock("@/lib/db", () => ({
  db: { salesMessage: { count: vi.fn(async () => 0) } },
}))
vi.mock("@/lib/sales-line/store", () => ({
  getLine: vi.fn(),
  sentToday: vi.fn(),
  updateLine: vi.fn(),
}))

const SECRET = "test-sales-secret"
const fetchSpy = vi.fn()
const post = (body: unknown, key = SECRET) =>
  new Request("https://x.test/api/sales/line", {
    method: "POST",
    headers: { "content-type": "application/json", "x-sales-key": key },
    body: JSON.stringify(body),
  })

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal("fetch", fetchSpy)
  process.env.SALES_LINE_SECRET = SECRET
  process.env.EVOLUTION_API_URL = "https://bridge.test"
  process.env.EVOLUTION_API_KEY = "k"
  vi.mocked(getLine).mockResolvedValue({
    paused: true,
    stoppedWaves: [],
  } as never)
  vi.mocked(sentToday).mockResolvedValue(0)
})

/** The sales number was restricted twice through the unofficial bridge (hogwarts#643). */
describe("the sales WhatsApp line is closed", () => {
  it("never sends, and never calls the bridge", async () => {
    await expect(
      sendLineText("balqalam-sales", "+10000000000", "hi")
    ).rejects.toBeInstanceOf(LineClosedError)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("refuses to pair, with or without a number", async () => {
    for (const body of [{}, { number: "10000000000" }]) {
      const res = await pair(post(body))
      expect(res.status).toBe(410)
      expect(await res.json()).toEqual({ error: "bridge_retired" })
    }
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("still asks for the key first", async () => {
    expect((await pair(post({}, "wrong"))).status).toBe(401)
  })

  it("refuses to resume and leaves the line paused; pause still works", async () => {
    expect((await control(post({ action: "resume" }))).status).toBe(409)
    expect(updateLine).not.toHaveBeenCalled()
    expect((await control(post({ action: "pause" }))).status).toBe(200)
    expect(updateLine).toHaveBeenCalledWith({ paused: true })
  })

  it("has no active WhatsApp text to send, and still has an email one", () => {
    const active = variants.variants.filter((v) => "active" in v && v.active)
    expect(active.filter((v) => v.lane === "whatsapp")).toEqual([])
    expect(active.some((v) => v.lane === "email")).toBe(true)
  })
})
