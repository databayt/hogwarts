// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import { hookToken } from "@/lib/sales-line/auth"
import { postSalesCard } from "@/lib/sales-line/notify"
import {
  applyStatus,
  createInboundChat,
  findChatByAddress,
  getLine,
  newestInbound,
  recordInbound,
  recordOut,
} from "@/lib/sales-line/store"
import { answerChat } from "@/components/sales-agent/answer"
import {
  handleCloudDelivery,
  handleDelivery,
} from "@/components/sales-agent/inbound"
import { POST } from "@/app/api/whatsapp/sales/[token]/route"

vi.mock("@/lib/db", () => ({
  db: {
    salesMessage: { findUnique: vi.fn() },
    salesChat: { update: vi.fn() },
  },
}))
vi.mock("@/components/sales-agent/answer", () => ({
  answerChat: vi.fn(async () => "answered"),
}))
vi.mock("@/lib/sales-line/notify", () => ({
  postSalesCard: vi.fn(async () => true),
}))
vi.mock("@/lib/sales-line/store", () => ({
  getLine: vi.fn(),
  applyStatus: vi.fn(),
  createInboundChat: vi.fn(),
  findChatByAddress: vi.fn(),
  newestInbound: vi.fn(),
  recordInbound: vi.fn(),
  recordOut: vi.fn(),
}))

const SECRET = "test-sales-secret"
const noSleep = async () => {}
const T0 = new Date("2026-12-10T10:00:00Z")

const upsert = (
  over: Record<string, unknown> = {},
  key: Record<string, unknown> = {}
) => ({
  event: "messages.upsert",
  instance: "balqalam-sales",
  data: {
    key: {
      id: "MSG1",
      fromMe: false,
      remoteJid: "249900000001@s.whatsapp.net",
      ...key,
    },
    message: { conversation: "كم السعر؟" },
    ...over,
  },
})

beforeEach(() => {
  vi.clearAllMocks()
  process.env.SALES_LINE_SECRET = SECRET
  delete process.env.SALES_LINE_ANSWER_UNKNOWN
  vi.mocked(getLine).mockResolvedValue({ instance: "balqalam-sales" } as never)
  vi.mocked(findChatByAddress).mockResolvedValue({
    id: "chat1",
    phone: "+249900000001",
    mode: "agent",
  } as never)
  vi.mocked(recordInbound).mockResolvedValue(true)
  vi.mocked(applyStatus).mockResolvedValue(true)
  vi.mocked(newestInbound).mockResolvedValue({
    evolutionId: "MSG1",
    createdAt: T0,
  } as never)
  vi.mocked(createInboundChat).mockResolvedValue({
    id: "chatNew",
    phone: "+249900000001",
    mode: "agent",
  } as never)
  vi.mocked(db.salesMessage.findUnique).mockResolvedValue(null as never)
})

// The burst clock: `now` is 30 s after the line arrived, so the quiet window has passed.
const deps = {
  sleep: noSleep,
  fromMeWaitMs: 0,
  now: () => new Date(T0.getTime() + 30_000),
}

describe("webhook route", () => {
  const post = (token: string, payload: unknown) =>
    POST(
      new Request("https://x.test/api/whatsapp/sales/" + token, {
        method: "POST",
        body: JSON.stringify(payload),
      }) as never,
      { params: Promise.resolve({ token }) }
    )

  it("a wrong token is a 404 and nothing runs", async () => {
    const res = await post("nope", upsert())
    expect(res.status).toBe(404)
    expect(findChatByAddress).not.toHaveBeenCalled()
  })

  it("no secret configured: even the empty token is a 404", async () => {
    delete process.env.SALES_LINE_SECRET
    expect((await post("", upsert())).status).toBe(404)
  })

  it("the right token is answered at once and the delivery is handled", async () => {
    vi.mocked(newestInbound).mockResolvedValue({
      evolutionId: "MSG1",
      createdAt: new Date(0),
    } as never)
    const res = await post(hookToken(), upsert())
    expect(res.status).toBe(200)
    await vi.waitFor(() =>
      expect(answerChat).toHaveBeenCalledWith("chat1", expect.anything())
    )
  })

  it("an event for another instance is ignored", async () => {
    const res = await post(hookToken(), {
      ...upsert(),
      instance: "someone-else",
    })
    expect(res.status).toBe(200)
    await new Promise((r) => setTimeout(r, 10))
    expect(findChatByAddress).not.toHaveBeenCalled()
  })
})

describe("receipts", () => {
  it("MESSAGES_UPDATE moves a message's status", async () => {
    await handleDelivery(
      {
        event: "messages.update",
        data: [
          { keyId: "A", status: "DELIVERY_ACK" },
          { keyId: "B", status: "READ" },
          { keyId: "C", status: "WHATEVER" },
        ],
      },
      deps
    )
    expect(applyStatus).toHaveBeenCalledWith("A", "delivered")
    expect(applyStatus).toHaveBeenCalledWith("B", "read")
    expect(applyStatus).toHaveBeenCalledTimes(2)
  })
})

describe("inbound matching", () => {
  it("matches a known number by its E.164 form and answers once the chat is quiet", async () => {
    await handleDelivery(upsert(), deps)
    expect(findChatByAddress).toHaveBeenCalledWith("+249900000001", null)
    expect(recordInbound).toHaveBeenCalledWith(
      expect.objectContaining({
        chatId: "chat1",
        evolutionId: "MSG1",
        text: "كم السعر؟",
      })
    )
    expect(answerChat).toHaveBeenCalledWith("chat1", expect.anything())
  })

  it("on a personal line (the default) an unknown number is left alone: no chat, no answer, no card", async () => {
    vi.mocked(findChatByAddress).mockResolvedValue(null)
    await handleDelivery(upsert(), deps)
    await handleDelivery(
      upsert({}, { id: "MSG2", remoteJid: "9988776655@lid" }),
      deps
    )
    expect(createInboundChat).not.toHaveBeenCalled()
    expect(recordInbound).not.toHaveBeenCalled()
    expect(answerChat).not.toHaveBeenCalled()
    expect(postSalesCard).not.toHaveBeenCalled()
  })

  it("status updates are not chats", async () => {
    await handleDelivery(upsert({}, { remoteJid: "status@broadcast" }), deps)
    expect(findChatByAddress).not.toHaveBeenCalled()
  })

  it("with SALES_LINE_ANSWER_UNKNOWN=1 an unknown number is an inbound lead: a chat with no company, still answered", async () => {
    process.env.SALES_LINE_ANSWER_UNKNOWN = "1"
    vi.mocked(findChatByAddress).mockResolvedValue(null)
    await handleDelivery(upsert(), deps)
    expect(createInboundChat).toHaveBeenCalledWith("+249900000001", null)
    expect(answerChat).toHaveBeenCalledWith("chatNew", expect.anything())
  })

  it("with SALES_LINE_ANSWER_UNKNOWN=1 a hidden number we have never seen is a card for a person, not a guess", async () => {
    process.env.SALES_LINE_ANSWER_UNKNOWN = "1"
    vi.mocked(findChatByAddress).mockResolvedValue(null)
    await handleDelivery(upsert({}, { remoteJid: "9988776655@lid" }), deps)
    expect(createInboundChat).not.toHaveBeenCalled()
    expect(answerChat).not.toHaveBeenCalled()
    expect(postSalesCard).toHaveBeenCalledOnce()
  })

  it("a lid with its phone alongside is matched by both", async () => {
    await handleDelivery(
      upsert(
        {},
        {
          remoteJid: "9988776655@lid",
          remoteJidAlt: "249900000001@s.whatsapp.net",
        }
      ),
      deps
    )
    expect(findChatByAddress).toHaveBeenCalledWith(
      "+249900000001",
      "9988776655"
    )
  })

  it("a redelivered message is not answered twice", async () => {
    vi.mocked(recordInbound).mockResolvedValue(false)
    await handleDelivery(upsert(), deps)
    expect(answerChat).not.toHaveBeenCalled()
  })

  it("a burst: only the run holding the newest line answers", async () => {
    vi.mocked(newestInbound).mockResolvedValue({
      evolutionId: "MSG2",
      createdAt: T0,
    } as never)
    await handleDelivery(upsert(), deps) // MSG1 — MSG2 is newer
    expect(answerChat).not.toHaveBeenCalled()
  })

  it("a burst waits while the chat is still talking", async () => {
    const sleeps: number[] = []
    const d = {
      ...deps,
      sleep: async (ms: number) => void sleeps.push(ms),
      now: () => new Date(T0.getTime() + 5_000),
    }
    vi.mocked(newestInbound)
      .mockResolvedValueOnce({ evolutionId: "MSG1", createdAt: T0 } as never)
      .mockResolvedValue({
        evolutionId: "MSG1",
        createdAt: new Date(T0.getTime() - 60_000),
      } as never)
    await handleDelivery(upsert(), d)
    expect(sleeps).toEqual([15_250]) // 20 s quiet window − 5 s since the newest line + 250 ms
    expect(answerChat).toHaveBeenCalledOnce()
  })

  it("STOP never waits for the burst", async () => {
    vi.mocked(newestInbound).mockResolvedValue({
      evolutionId: "MSG1",
      createdAt: T0,
    } as never)
    const d = { ...deps, now: () => T0 }
    await handleDelivery(upsert({ message: { conversation: "إيقاف" } }), d)
    expect(answerChat).toHaveBeenCalledOnce()
  })

  it("a photo with no words is stored as an attachment", async () => {
    await handleDelivery(upsert({ message: { imageMessage: {} } }), deps)
    expect(recordInbound).toHaveBeenCalledWith(
      expect.objectContaining({ text: "[attachment]" })
    )
  })

  it("groups and non-phone jids are ignored", async () => {
    await handleDelivery(upsert({}, { remoteJid: "120363@g.us" }), deps)
    expect(findChatByAddress).not.toHaveBeenCalled()
  })
})

describe("a person typing on the phone", () => {
  const fromMe = (id = "OUT9") =>
    upsert(
      { message: { conversation: "أهلا، معك زميلكم من بالقلم" } },
      { id, fromMe: true }
    )

  it("our own echo (an id we recorded) changes nothing", async () => {
    vi.mocked(db.salesMessage.findUnique).mockResolvedValue({
      id: "m",
    } as never)
    await handleDelivery(fromMe("OURS"), deps)
    expect(recordOut).not.toHaveBeenCalled()
    expect(db.salesChat.update).not.toHaveBeenCalled()
  })

  it("our own echo teaches the chat its @lid when the key carries both addresses", async () => {
    vi.mocked(db.salesMessage.findUnique).mockResolvedValue({
      id: "m",
    } as never)
    await handleDelivery(
      upsert(
        {},
        {
          id: "OURS",
          fromMe: true,
          remoteJid: "9988776655@lid",
          remoteJidAlt: "249900000001@s.whatsapp.net",
        }
      ),
      deps
    )
    expect(findChatByAddress).toHaveBeenCalledWith(
      "+249900000001",
      "9988776655"
    )
  })

  it("an id we never sent = a person typed: the chat goes to human and the agent is silent", async () => {
    await handleDelivery(fromMe(), deps)
    expect(recordOut).toHaveBeenCalledWith(
      expect.objectContaining({
        chatId: "chat1",
        evolutionId: "OUT9",
        by: "human",
      })
    )
    expect(db.salesChat.update).toHaveBeenCalledWith({
      where: { id: "chat1" },
      data: { mode: "human" },
    })
    expect(answerChat).not.toHaveBeenCalled()
  })

  it("on a personal line, typing in a chat that is not a school's records nothing", async () => {
    vi.mocked(findChatByAddress).mockResolvedValue(null)
    await handleDelivery(fromMe(), deps)
    expect(createInboundChat).not.toHaveBeenCalled()
    expect(recordOut).not.toHaveBeenCalled()
    expect(db.salesChat.update).not.toHaveBeenCalled()
  })

  it("with SALES_LINE_ANSWER_UNKNOWN=1 a person writing to a number we have no chat for opens it already in human mode", async () => {
    process.env.SALES_LINE_ANSWER_UNKNOWN = "1"
    vi.mocked(findChatByAddress).mockResolvedValue(null)
    vi.mocked(createInboundChat).mockResolvedValue({
      id: "chatH",
      mode: "human",
    } as never)
    await handleDelivery(fromMe(), deps)
    expect(createInboundChat).toHaveBeenCalledWith(
      "+249900000001",
      null,
      "human"
    )
    expect(recordOut).toHaveBeenCalledWith(
      expect.objectContaining({ chatId: "chatH", by: "human" })
    )
  })
})

describe("a delivery from the official API", () => {
  const now = new Date("2026-12-21T12:00:00Z")
  const delivery = (at: Date) => ({
    messages: [
      {
        key: {
          id: "wamid.9",
          fromMe: false,
          remoteJid: "10000000009@s.whatsapp.net",
        },
        message: { conversation: "كم السعر؟" },
        messageTimestamp: String(at.getTime() / 1000),
      },
    ],
    updates: [{ keyId: "wamid.8", status: "delivered" }],
  })

  it("makes a stranger a lead, dates the message by when it was written, and records receipts", async () => {
    vi.stubEnv("SALES_LINE_ANSWER_UNKNOWN", "")
    const wrote = new Date(now.getTime() - 30 * 3_600_000)
    vi.mocked(findChatByAddress).mockResolvedValue(null)
    vi.mocked(createInboundChat).mockResolvedValue({ id: "new" } as never)
    vi.mocked(recordInbound).mockResolvedValue(true)
    vi.mocked(newestInbound).mockResolvedValue({
      evolutionId: "wamid.9",
      createdAt: wrote,
    } as never)
    await handleCloudDelivery(delivery(wrote), { now: () => now })
    expect(createInboundChat).toHaveBeenCalledWith("+10000000009", null)
    expect(vi.mocked(recordInbound).mock.calls.at(-1)![0]).toMatchObject({
      chatId: "new",
      at: wrote,
    })
    expect(applyStatus).toHaveBeenCalledWith("wamid.8", "delivered")
    expect(answerChat).toHaveBeenCalledWith("new", expect.anything())
    vi.unstubAllEnvs()
  })
})
