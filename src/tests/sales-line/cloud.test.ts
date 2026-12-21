// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { createHmac } from "node:crypto"
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import {
  eventsFromCloud,
  FREE_REPLIES_PER_MONTH,
  replyBlocked,
  sendReply,
  wroteAt,
} from "@/lib/sales-line/cloud"
import { handleCloudDelivery } from "@/components/sales-agent/inbound"
import { POST as reply } from "@/app/api/sales/reply/route"
import { GET, POST } from "@/app/api/whatsapp/cloud/route"

const jobs: (() => unknown)[] = []
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: (f: () => unknown) => jobs.push(f),
}))
vi.mock("@/lib/db", () => ({
  db: {
    salesChat: { findUnique: vi.fn(), update: vi.fn() },
    salesMessage: { findFirst: vi.fn(), count: vi.fn() },
  },
}))
vi.mock("@/lib/sales-line/store", () => ({
  recordOut: vi.fn(async () => null),
}))
vi.mock("@/components/sales-agent/inbound", () => ({
  handleCloudDelivery: vi.fn(),
}))

const SECRET = "app-secret"
const now = new Date("2026-12-21T12:00:00Z")
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000)
const chat = { id: "c1", phone: "+10000000001", mode: "agent", optedOut: false }
const fetchSpy = vi.fn()

const payload = (value: object, phoneId = "PID") => ({
  object: "whatsapp_business_account",
  entry: [
    {
      changes: [
        {
          field: "messages",
          value: { metadata: { phone_number_id: phoneId }, ...value },
        },
      ],
    },
  ],
})
const text = (over: object = {}) => ({
  id: "wamid.1",
  from: "10000000001",
  timestamp: String(now.getTime() / 1000),
  type: "text",
  text: { body: "كم السعر؟" },
  ...over,
})
const hook = (body: string, signature?: string) =>
  new NextRequest("https://x.test/api/whatsapp/cloud", {
    method: "POST",
    body,
    headers: signature ? { "x-hub-signature-256": signature } : {},
  })
const sign = (body: string, key = SECRET) =>
  `sha256=${createHmac("sha256", key).update(body).digest("hex")}`

beforeEach(() => {
  vi.clearAllMocks()
  jobs.length = 0
  vi.stubGlobal("fetch", fetchSpy)
  vi.stubEnv("META_WA_TOKEN", "tok")
  vi.stubEnv("META_WA_PHONE_ID", "PID")
  vi.stubEnv("META_WA_APP_SECRET", SECRET)
  vi.stubEnv("META_WA_VERIFY_TOKEN", "verify")
  vi.stubEnv("SALES_LINE_SECRET", "key")
  fetchSpy.mockResolvedValue(Response.json({ messages: [{ id: "wamid.out" }] }))
  vi.mocked(db.salesChat.findUnique).mockResolvedValue(chat as never)
  vi.mocked(db.salesMessage.findFirst).mockResolvedValue({
    createdAt: hoursAgo(1),
  } as never)
  vi.mocked(db.salesMessage.count).mockResolvedValue(0)
})

describe("who may be written to", () => {
  it("sends one text to someone who wrote an hour ago", async () => {
    expect(await sendReply(chat, "أهلاً", { now })).toEqual({ id: "wamid.out" })
    const [url, init] = fetchSpy.mock.calls[0]
    expect(url).toMatch(
      /^https:\/\/graph\.facebook\.com\/v[\d.]+\/PID\/messages$/
    )
    expect(JSON.parse(init.body)).toMatchObject({
      to: chat.phone,
      type: "text",
      text: { body: "أهلاً" },
    })
  })

  it.each([
    ["someone who never wrote", null, 0, false, "never_wrote"],
    ["someone silent for 24 hours", 24, 0, false, "window"],
    ["someone who asked us to stop", 1, 0, true, "opted_out"],
    [
      "anyone once the free replies are used",
      1,
      FREE_REPLIES_PER_MONTH,
      false,
      "limit",
    ],
  ])(
    "refuses %s, and never calls Meta",
    async (_n, hours, used, optedOut, reason) => {
      vi.mocked(db.salesMessage.findFirst).mockResolvedValue(
        (hours === null ? null : { createdAt: hoursAgo(hours) }) as never
      )
      vi.mocked(db.salesMessage.count).mockResolvedValue(used)
      vi.mocked(db.salesChat.findUnique).mockResolvedValue({
        ...chat,
        optedOut,
      } as never)
      await expect(sendReply(chat, "hi", { now })).rejects.toMatchObject({
        reason,
      })
      expect(fetchSpy).not.toHaveBeenCalled()
    }
  )

  it("lets the one stop confirmation through", async () => {
    vi.mocked(db.salesChat.findUnique).mockResolvedValue({
      ...chat,
      optedOut: true,
    } as never)
    expect(await replyBlocked("c1", now, { stopConfirm: true })).toBeNull()
  })

  it("is closed while any setting is missing", async () => {
    vi.stubEnv("META_WA_APP_SECRET", "")
    expect(await replyBlocked("c1", now)).toBe("closed")
  })

  it("keeps the phone number out of the error", async () => {
    fetchSpy.mockResolvedValue(
      Response.json(
        { error: { code: 131047, message: `to ${chat.phone}` } },
        { status: 400 }
      )
    )
    const err = await sendReply(chat, "hi", { now }).catch((e) => e)
    expect(err.message).toContain("131047")
    expect(err.message).not.toContain(chat.phone)
  })
})

describe("Meta's webhook", () => {
  it("takes a delivery only with Meta's signature over the exact body", async () => {
    const body = JSON.stringify(payload({ messages: [text()] }))
    for (const s of [
      undefined,
      "sha256=",
      "sha256=zz",
      sign(body, "other"),
      sign(body + " "),
    ])
      expect((await POST(hook(body, s))).status, String(s)).toBe(401)
    expect(jobs).toHaveLength(0)
    expect((await POST(hook(body, sign(body)))).status).toBe(200)
    await jobs[0]()
    expect(handleCloudDelivery).toHaveBeenCalledOnce()
  })

  it("answers the verify handshake, and nothing else", async () => {
    const ask = (token: string) =>
      GET(
        new NextRequest(
          `https://x.test/api/whatsapp/cloud?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=42`
        )
      )
    expect(await (await ask("verify")).text()).toBe("42")
    expect((await ask("wrong")).status).toBe(404)
  })

  it("does not exist until it is set up", async () => {
    vi.stubEnv("META_WA_TOKEN", "")
    const body = "{}"
    expect((await POST(hook(body, sign(body)))).status).toBe(404)
  })
})

describe("reading a delivery", () => {
  it("reads messages and receipts for our number only", () => {
    const v = {
      messages: [text()],
      statuses: [{ id: "wamid.out", status: "read" }],
    }
    const mine = eventsFromCloud(payload(v))
    expect(mine.messages[0]).toMatchObject({
      key: { id: "wamid.1", remoteJid: "10000000001@s.whatsapp.net" },
      message: { conversation: "كم السعر؟" },
    })
    expect(mine.updates).toEqual([{ keyId: "wamid.out", status: "read" }])
    expect(eventsFromCloud(payload(v, "OTHER"))).toEqual({
      messages: [],
      updates: [],
    })
  })

  it("skips reactions and groups, and keeps someone who hides their number", () => {
    const { messages } = eventsFromCloud(
      payload({
        messages: [
          text({ type: "reaction" }),
          text({ group_id: "g" }),
          text({ from: undefined, from_user_id: "US.7" }),
        ],
      })
    )
    expect(messages.map((m) => m.key?.remoteJid)).toEqual(["US.7@lid"])
  })

  it("dates a late delivery by when it was written, so it opens no new window", () => {
    const old = hoursAgo(30)
    const m = { messageTimestamp: String(old.getTime() / 1000) }
    expect(wroteAt(m, now)).toEqual(old)
    expect(wroteAt({ messageTimestamp: "x" }, now)).toEqual(now)
  })
})

describe("a person's answer", () => {
  const post = (body: object, key = "key") =>
    reply(
      new Request("https://x.test/api/sales/reply", {
        method: "POST",
        headers: { "x-sales-key": key },
        body: JSON.stringify(body),
      })
    )
  it("goes out under the same limits and takes the chat from the agent", async () => {
    expect((await post({ chatId: "c1", text: "hi" }, "no")).status).toBe(401)
    vi.mocked(db.salesMessage.findFirst).mockResolvedValue({
      createdAt: new Date(),
    } as never)
    expect((await post({ chatId: "c1", text: "hi" })).status).toBe(200)
    expect(db.salesChat.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { mode: "human" },
    })
    vi.mocked(db.salesMessage.findFirst).mockResolvedValue(null)
    const res = await post({ chatId: "c1", text: "hi" })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: "never_wrote" })
  })
})
