// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import { agentMayAnswer, replyBlocked, sendReply } from "@/lib/sales-line/cloud"
import { postSalesCard } from "@/lib/sales-line/notify"
import {
  claimInbound,
  getLine,
  recentMessages,
  recordOut,
  releaseInbound,
  settleInbound,
} from "@/lib/sales-line/store"
import { answerChat } from "@/components/sales-agent/answer"
import { claudeTurn } from "@/components/sales-agent/claude"
import { DEFAULT_FILM_URL } from "@/components/sales-agent/prompt"

vi.mock("@/lib/db", () => ({
  db: { salesChat: { findUnique: vi.fn(), update: vi.fn() } },
}))
vi.mock("@/components/sales-agent/claude", () => ({ claudeTurn: vi.fn() }))
vi.mock("@/lib/sales-line/cloud", () => ({
  agentMayAnswer: vi.fn(),
  replyBlocked: vi.fn(),
  sendReply: vi.fn(),
  ReplyRefusedError: class ReplyRefusedError extends Error {},
}))
vi.mock("@/lib/sales-line/notify", () => ({
  postSalesCard: vi.fn(async () => true),
}))
vi.mock("@/lib/sales-line/store", () => ({
  claimInbound: vi.fn(),
  getLine: vi.fn(),
  recentMessages: vi.fn(),
  recordOut: vi.fn(async () => null),
  releaseInbound: vi.fn(),
  settleInbound: vi.fn(),
}))

const noSleep = async () => {}
const chat = (over: Record<string, unknown> = {}) => ({
  id: "chat1",
  phone: "+249900000001",
  companyId: "co_1",
  wave: "w1",
  mode: "agent",
  stage: "new",
  qualify: {},
  optedOut: false,
  ...over,
})
const inbound = (text: string, id = "m1") => ({
  id,
  text,
  direction: "in",
  by: "agent",
  createdAt: new Date("2026-12-10T10:00:00Z"),
})

let twenty: { method: string; url: string; body: unknown }[]
let twentyStage = "CONTACTED"

beforeEach(() => {
  vi.clearAllMocks()
  twenty = []
  twentyStage = "CONTACTED"
  process.env.TWENTY_API_URL = "https://crm.test"
  process.env.TWENTY_API_KEY = "k"
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      twenty.push({
        method: init?.method ?? "GET",
        url,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      })
      return new Response(
        JSON.stringify({ data: { company: { stage: twentyStage } } }),
        { status: 200 }
      )
    })
  )
  vi.mocked(getLine).mockResolvedValue({
    paused: false,
    instance: "balqalam-sales",
  } as never)
  vi.mocked(db.salesChat.findUnique).mockResolvedValue(chat() as never)
  vi.mocked(db.salesChat.update).mockImplementation((async ({
    data,
  }: {
    data: object
  }) => ({ ...chat(), ...data })) as never)
  vi.mocked(claimInbound).mockResolvedValue([inbound("كم السعر؟")] as never)
  vi.mocked(recentMessages).mockResolvedValue([inbound("كم السعر؟")] as never)
  vi.mocked(agentMayAnswer).mockReturnValue(true)
  vi.mocked(replyBlocked).mockResolvedValue(null)
  vi.mocked(sendReply).mockImplementation(async () => ({
    id: `OUT${Math.random()}`,
  }))
  vi.mocked(claudeTurn).mockResolvedValue({
    ok: true,
    text: "السعر 24 ريال للطالب في السنة.\nكم طالب عندكم؟\n[[state: ask=students]]",
    costUsd: 0.001,
  })
})
afterEach(() => vi.unstubAllGlobals())

const patches = () =>
  twenty.filter((c) => c.method === "PATCH").map((c) => c.body)

describe("the first reply (Twenty WARM path)", () => {
  it("PATCHes stage WARM alone, then outreachStatus REPLIED — two calls, in that order", async () => {
    await answerChat("chat1", { sleep: noSleep })
    expect(patches().slice(0, 2)).toEqual([
      { stage: "WARM" },
      { outreachStatus: "REPLIED" },
    ])
    expect(db.salesChat.update).toHaveBeenCalledWith({
      where: { id: "chat1" },
      data: { stage: "warm" },
    })
  })

  it("leaves a school already past WARM where it is", async () => {
    twentyStage = "DEMO"
    await answerChat("chat1", { sleep: noSleep })
    expect(
      patches().some((p) => (p as { stage?: string }).stage === "WARM")
    ).toBe(false)
  })

  it("an inbound lead with no company touches nothing in Twenty but is still answered", async () => {
    vi.mocked(db.salesChat.findUnique).mockResolvedValue(
      chat({ companyId: null }) as never
    )
    expect(await answerChat("chat1", { sleep: noSleep })).toBe("answered")
    expect(twenty).toEqual([])
    expect(sendReply).toHaveBeenCalled()
  })
})

describe("STOP", () => {
  beforeEach(() =>
    vi.mocked(claimInbound).mockResolvedValue([inbound("STOP")] as never)
  )

  it("opts the chat out, marks Twenty OPTED_OUT, sends exactly one confirmation and never calls Claude", async () => {
    expect(await answerChat("chat1", { sleep: noSleep })).toBe("stopped")
    expect(db.salesChat.update).toHaveBeenCalledWith({
      where: { id: "chat1" },
      data: { optedOut: true, stage: "stopped" },
    })
    expect(patches()).toEqual([{ outreachStatus: "OPTED_OUT" }])
    expect(sendReply).toHaveBeenCalledTimes(1)
    expect(claudeTurn).not.toHaveBeenCalled()
    expect(settleInbound).toHaveBeenCalled()
  })

  it("a STOP that arrived inside a burst still opts out and is never answered by Claude", async () => {
    vi.mocked(claimInbound).mockResolvedValue([
      inbound("السلام عليكم", "m1"),
      inbound("إيقاف", "m2"),
    ] as never)
    expect(await answerChat("chat1", { sleep: noSleep })).toBe("stopped")
    expect(claudeTurn).not.toHaveBeenCalled()
    expect(patches()).toEqual([{ outreachStatus: "OPTED_OUT" }])
  })

  it("answers an Arabic STOP in Arabic", async () => {
    vi.mocked(claimInbound).mockResolvedValue([inbound("إيقاف")] as never)
    await answerChat("chat1", { sleep: noSleep })
    expect(vi.mocked(sendReply).mock.calls[0][1]).toMatch(/[؀-ۿ]/)
  })

  it("a second STOP from an opted-out chat gets no reply at all", async () => {
    vi.mocked(db.salesChat.findUnique).mockResolvedValue(
      chat({ optedOut: true, stage: "stopped" }) as never
    )
    expect(await answerChat("chat1", { sleep: noSleep })).toBe("skipped")
    expect(sendReply).not.toHaveBeenCalled()
  })
})

describe("who the agent leaves alone", () => {
  it("a chat a person owns is not answered (but the first reply still warms the school)", async () => {
    vi.mocked(db.salesChat.findUnique).mockResolvedValue(
      chat({ mode: "human" }) as never
    )
    expect(await answerChat("chat1", { sleep: noSleep })).toBe("skipped")
    expect(sendReply).not.toHaveBeenCalled()
    expect(claudeTurn).not.toHaveBeenCalled()
  })

  it("a paused line sends nothing and gives the lines back for after the resume", async () => {
    vi.mocked(getLine).mockResolvedValue({
      paused: true,
      instance: "balqalam-sales",
    } as never)
    expect(await answerChat("chat1", { sleep: noSleep })).toBe("released")
    expect(sendReply).not.toHaveBeenCalled()
    expect(releaseInbound).toHaveBeenCalled()
    expect(settleInbound).not.toHaveBeenCalled()
  })

  it("lines another run already claimed are not answered again", async () => {
    vi.mocked(claimInbound).mockResolvedValue([])
    expect(await answerChat("chat1", { sleep: noSleep })).toBe("skipped")
    expect(sendReply).not.toHaveBeenCalled()
  })
})

describe("hand-off", () => {
  it("a discount ask skips Claude: one holding line, mode human, one card", async () => {
    vi.mocked(claimInbound).mockResolvedValue([
      inbound("نريد خصم كبير"),
    ] as never)
    expect(await answerChat("chat1", { sleep: noSleep })).toBe("handoff")
    expect(claudeTurn).not.toHaveBeenCalled()
    expect(sendReply).toHaveBeenCalledTimes(1)
    const update = vi
      .mocked(db.salesChat.update)
      .mock.calls.find(
        (c) => (c[0] as { data: { mode?: string } }).data.mode === "human"
      )
    expect(update).toBeTruthy()
    expect(postSalesCard).toHaveBeenCalledOnce()
    expect(vi.mocked(postSalesCard).mock.calls[0][0]).toContain("discount")
  })

  it("capped Claude sends nothing automatic and hands off", async () => {
    vi.mocked(claudeTurn).mockResolvedValue({ ok: false, reason: "capped" })
    expect(await answerChat("chat1", { sleep: noSleep })).toBe("handoff")
    expect(sendReply).not.toHaveBeenCalled()
    expect(vi.mocked(postSalesCard).mock.calls[0][0]).toContain("capped")
    expect(settleInbound).toHaveBeenCalled()
  })

  it("a hand-off the model asks for sends its line, then switches the chat to a person", async () => {
    vi.mocked(claudeTurn).mockResolvedValue({
      ok: true,
      text: "سأسأل زميلي عن هذه النقطة ويرد عليك.\n[[state: handoff=unknown]]",
      costUsd: 0.001,
    })
    expect(await answerChat("chat1", { sleep: noSleep })).toBe("handoff")
    expect(sendReply).toHaveBeenCalledTimes(1)
    expect(postSalesCard).toHaveBeenCalledOnce()
  })
})

describe("the answer", () => {
  it("sends the model's lines and the film link once, recording each as an agent message", async () => {
    await answerChat("chat1", { sleep: noSleep })
    const sent = vi.mocked(sendReply).mock.calls.map((c) => c[1])
    expect(sent.some((t) => t.includes(DEFAULT_FILM_URL))).toBe(true)
    expect(sent).toHaveLength(1) // one message per reply: each counts against the free allowance
    expect(recordOut).toHaveBeenCalledTimes(1)
    expect(
      vi
        .mocked(recordOut)
        .mock.calls.every((c) => (c[0] as { by: string }).by === "agent")
    ).toBe(true)
    const saved = vi
      .mocked(db.salesChat.update)
      .mock.calls.map(
        (c) =>
          (c[0] as { data: { qualify?: { filmSent?: boolean } } }).data.qualify
      )
      .find(Boolean)
    expect(saved?.filmSent).toBe(true)
  })

  it("does not repeat the film once it was sent", async () => {
    vi.mocked(db.salesChat.findUnique).mockResolvedValue(
      chat({
        stage: "warm",
        qualify: { filmSent: true, asked: "students" },
      }) as never
    )
    vi.mocked(claimInbound).mockResolvedValue([inbound("٣٠٠ طالب")] as never)
    await answerChat("chat1", { sleep: noSleep })
    expect(
      vi
        .mocked(sendReply)
        .mock.calls.every((c) => !c[1].includes(DEFAULT_FILM_URL))
    ).toBe(true)
  })

  it("records a qualify answer, mirrors the fields to Twenty, and moves to DISCOVERY once all three are in", async () => {
    twentyStage = "WARM"
    vi.mocked(db.salesChat.findUnique).mockResolvedValue(
      chat({
        stage: "warm",
        qualify: {
          filmSent: true,
          studentCount: 300,
          currentSystem: "excel",
          asked: "decider",
        },
      }) as never
    )
    vi.mocked(claimInbound).mockResolvedValue([inbound("أنا المالك")] as never)
    vi.mocked(claudeTurn).mockResolvedValue({
      ok: true,
      text: "ممتاز! تحب نجهز لك مدرسة تجريبية بشهر مجاني؟\n[[state: decider=owner]]",
      costUsd: 0.001,
    })
    await answerChat("chat1", { sleep: noSleep })
    const ps = patches()
    expect(ps[0]).toEqual({
      studentCount: 300,
      studentCountBand: "MID",
      currentSystem: "EXCEL",
      decisionMaker: "owner",
      qualifyScore: 90,
    })
    expect(ps[1]).toEqual({ stage: "DISCOVERY" })
    const saved = vi
      .mocked(db.salesChat.update)
      .mock.calls.map((c) => (c[0] as { data: { stage?: string } }).data)
      .find((d) => d.stage === "discovery")
    expect(saved).toBeTruthy()
  })

  it("records a trial request and tells a person", async () => {
    vi.mocked(db.salesChat.findUnique).mockResolvedValue(
      chat({ stage: "warm", qualify: { filmSent: true } }) as never
    )
    vi.mocked(claudeTurn).mockResolvedValue({
      ok: true,
      text: "تمام، سنجهز مدرستكم التجريبية.\n[[state: trial=yes]]",
      costUsd: 0.001,
    })
    await answerChat("chat1", { sleep: noSleep })
    const saved = vi
      .mocked(db.salesChat.update)
      .mock.calls.map(
        (c) =>
          (c[0] as { data: { qualify?: { trialRequested?: boolean } } }).data
            .qualify
      )
      .find(Boolean)
    expect(saved?.trialRequested).toBe(true)
    expect(vi.mocked(postSalesCard).mock.calls[0][0]).toContain(
      "Trial requested"
    )
  })

  it("with the AI switched off a person gets the message and nothing is sent", async () => {
    vi.mocked(agentMayAnswer).mockReturnValue(false)
    expect(await answerChat("chat1", { sleep: noSleep })).toBe("handoff")
    expect(claudeTurn).not.toHaveBeenCalled()
    expect(sendReply).not.toHaveBeenCalled()
    expect(postSalesCard).toHaveBeenCalledOnce()
    expect(settleInbound).toHaveBeenCalled()
  })

  it("a chat we may not write to goes to a person before the model is asked", async () => {
    vi.mocked(replyBlocked).mockResolvedValue("window")
    expect(await answerChat("chat1", { sleep: noSleep })).toBe("handoff")
    expect(claudeTurn).not.toHaveBeenCalled()
    expect(sendReply).not.toHaveBeenCalled()
  })

  it("a reply that went out but could not be stored is not sent again", async () => {
    vi.mocked(recordOut).mockRejectedValueOnce(new Error("db"))
    expect(await answerChat("chat1", { sleep: noSleep })).toBe("answered")
    expect(releaseInbound).not.toHaveBeenCalled()
  })

  it("a bridge that is down leaves the lines for the sweep, unsettled", async () => {
    vi.mocked(sendReply).mockRejectedValue(new Error("down"))
    expect(await answerChat("chat1", { sleep: noSleep })).toBe("error")
    expect(releaseInbound).toHaveBeenCalled()
    expect(settleInbound).not.toHaveBeenCalled()
  })
})
