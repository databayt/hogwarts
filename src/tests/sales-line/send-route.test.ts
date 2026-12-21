// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import {
  isBadNumber,
  LineClosedError,
  sendLineText,
} from "@/lib/sales-line/evolution"
import {
  chatForSend,
  findDuplicateTouch,
  getLine,
  recordOut,
  sentToday,
} from "@/lib/sales-line/store"
import { POST } from "@/app/api/sales/send/route"

vi.mock("@/lib/db", () => ({
  db: {
    salesChat: { findUnique: vi.fn() },
    salesMessage: { count: vi.fn(async () => 0) },
  },
}))
vi.mock("@/lib/sales-line/store", () => ({
  getLine: vi.fn(),
  sentToday: vi.fn(),
  chatForSend: vi.fn(),
  findDuplicateTouch: vi.fn(),
  recordOut: vi.fn(),
}))
vi.mock("@/lib/sales-line/evolution", () => ({
  sendLineText: vi.fn(),
  isBadNumber: vi.fn(() => false),
  LineClosedError: class LineClosedError extends Error {},
}))

const SECRET = "test-sales-secret"
const BODY = {
  companyId: "co_1",
  wave: "w1",
  variantId: "v1",
  touch: 1,
  to: "+249 90 000 0001",
  text: "السلام عليكم",
  bodyHash: "abc123",
}
const LINE = {
  paused: false,
  dailyCap: 10,
  quietStart: "00:00",
  quietEnd: "23:59",
  tz: "Africa/Khartoum",
  stoppedWaves: [] as string[],
  instance: "balqalam-sales",
}

const call = (body: unknown = BODY, key: string | null = SECRET) =>
  POST(
    new Request("https://x.test/api/sales/send", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(key ? { "x-sales-key": key } : {}),
      },
      body: JSON.stringify(body),
    })
  )

beforeEach(() => {
  vi.clearAllMocks()
  process.env.SALES_LINE_SECRET = SECRET
  vi.mocked(getLine).mockResolvedValue(LINE as never)
  vi.mocked(db.salesChat.findUnique).mockResolvedValue(null as never)
  vi.mocked(findDuplicateTouch).mockResolvedValue(null as never)
  vi.mocked(sentToday).mockResolvedValue(0)
  vi.mocked(sendLineText).mockResolvedValue({ id: "EVO1" })
  vi.mocked(chatForSend).mockResolvedValue({ id: "chat1" } as never)
  vi.mocked(recordOut).mockResolvedValue({} as never)
  vi.mocked(isBadNumber).mockReturnValue(false)
})

describe("POST /api/sales/send", () => {
  it("refuses a missing or wrong key and sends nothing", async () => {
    expect((await call(BODY, null)).status).toBe(401)
    expect((await call(BODY, "wrong")).status).toBe(401)
    expect(sendLineText).not.toHaveBeenCalled()
  })

  it("says the line is closed, and records nothing", async () => {
    vi.mocked(sendLineText).mockRejectedValue(new LineClosedError())
    const res = await call()
    expect(res.status).toBe(423)
    expect(await res.json()).toEqual({ error: "line_closed" })
    expect(recordOut).not.toHaveBeenCalled()
  })

  it("refuses everything when no secret is configured", async () => {
    delete process.env.SALES_LINE_SECRET
    expect((await call(BODY, "")).status).toBe(401)
    expect((await call(BODY, "undefined")).status).toBe(401)
  })

  it("a bad body is a 400", async () => {
    expect((await call({ ...BODY, text: "" })).status).toBe(400)
  })

  it("sends, records the message as a line touch and returns its id", async () => {
    const res = await call()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ messageId: "EVO1" })
    expect(sendLineText).toHaveBeenCalledWith(
      "balqalam-sales",
      "+249900000001",
      BODY.text
    )
    expect(chatForSend).toHaveBeenCalledWith({
      phone: "+249900000001",
      companyId: "co_1",
      wave: "w1",
    })
    expect(recordOut).toHaveBeenCalledWith(
      expect.objectContaining({
        chatId: "chat1",
        evolutionId: "EVO1",
        by: "line",
        bodyHash: "abc123",
        touch: 1,
      })
    )
  })

  it("a paused line is 423 paused", async () => {
    vi.mocked(getLine).mockResolvedValue({ ...LINE, paused: true } as never)
    const res = await call()
    expect(res.status).toBe(423)
    expect(await res.json()).toEqual({ error: "paused" })
    expect(sendLineText).not.toHaveBeenCalled()
  })

  it("a stopped wave is 423 wave_stopped, other waves still go", async () => {
    vi.mocked(getLine).mockResolvedValue({
      ...LINE,
      stoppedWaves: ["w1"],
    } as never)
    const res = await call()
    expect(res.status).toBe(423)
    expect(await res.json()).toEqual({ error: "wave_stopped" })
    expect((await call({ ...BODY, wave: "w2" })).status).toBe(200)
  })

  it("an opted-out phone is 409 and nothing is sent", async () => {
    vi.mocked(db.salesChat.findUnique).mockResolvedValue({
      id: "c",
      optedOut: true,
    } as never)
    const res = await call()
    expect(res.status).toBe(409)
    expect(sendLineText).not.toHaveBeenCalled()
  })

  it("the same touch is not sent twice", async () => {
    vi.mocked(db.salesChat.findUnique).mockResolvedValue({
      id: "c",
      optedOut: false,
    } as never)
    vi.mocked(findDuplicateTouch).mockResolvedValue({
      evolutionId: "EVO0",
    } as never)
    const res = await call()
    expect(await res.json()).toEqual({ messageId: "EVO0", duplicate: true })
    expect(sendLineText).not.toHaveBeenCalled()
  })

  it("a school that already replied gets no scripted touch (409 replied)", async () => {
    vi.mocked(db.salesChat.findUnique).mockResolvedValue({
      id: "c",
      optedOut: false,
    } as never)
    vi.mocked(findDuplicateTouch).mockResolvedValue(null as never)
    vi.mocked(db.salesMessage.count).mockResolvedValueOnce(1 as never)
    const res = await call({ ...BODY, touch: 2 })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: "replied" })
    expect(sendLineText).not.toHaveBeenCalled()
  })

  it("outside the send window is 423 quiet_hours; over the daily cap is 429", async () => {
    vi.mocked(getLine).mockResolvedValue({
      ...LINE,
      quietStart: "00:00",
      quietEnd: "00:00",
    } as never)
    const quiet = await call()
    expect(quiet.status).toBe(423)
    expect(await quiet.json()).toEqual({ error: "quiet_hours" })
    vi.mocked(getLine).mockResolvedValue(LINE as never)
    vi.mocked(sentToday).mockResolvedValue(10)
    const capped = await call()
    expect(capped.status).toBe(429)
    expect(await capped.json()).toEqual({ error: "daily_cap" })
  })

  it("Evolution down is 503 line_down and nothing is recorded", async () => {
    vi.mocked(sendLineText).mockRejectedValue(new Error("connect ECONNREFUSED"))
    const res = await call()
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: "line_down" })
    expect(recordOut).not.toHaveBeenCalled()
  })

  it("a number WhatsApp refuses is 422, not a line outage", async () => {
    vi.mocked(sendLineText).mockRejectedValue(new Error("400"))
    vi.mocked(isBadNumber).mockReturnValue(true)
    expect((await call()).status).toBe(422)
  })
})
