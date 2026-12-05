// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import { dispatchNotification } from "@/lib/dispatch-notification"
import { recordSupportItem } from "@/lib/support/inbox"
import { GET, PATCH } from "@/app/api/support/inbox/route"

vi.mock("@/lib/db", () => ({
  db: {
    supportItem: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
    },
    chatbotMessage: { findUnique: vi.fn(), create: vi.fn() },
    chatbotThread: { updateMany: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}))
vi.mock("@/lib/dispatch-notification", () => ({
  dispatchNotification: vi.fn(async () => "n1"),
}))
vi.mock("@/lib/support/evidence-url", () => ({
  withEvidenceUrls: vi.fn(async (a: unknown) => a),
}))

const d = vi.mocked(db, true)
const notify = vi.mocked(dispatchNotification)

const patch = (body: unknown) =>
  PATCH(
    new Request("http://x", {
      method: "PATCH",
      headers: { authorization: "Bearer tok" },
      body: JSON.stringify(body),
    })
  )

const row = (over: Record<string, unknown> = {}) => ({
  id: "i1",
  schoolId: "s1",
  door: "CHATBOT",
  senderRole: null,
  lang: "en",
  text: "q",
  attachments: [],
  status: "DONE",
  caseId: null,
  issueNumber: null,
  sourceRef: "msg:m1",
  reply: "Do this",
  repliedAt: new Date(),
  createdAt: new Date(),
  updatedAt: new Date(),
  school: null,
  ...over,
})

function current(over: Record<string, unknown> = {}) {
  d.supportItem.findUnique.mockResolvedValue({
    door: "CHATBOT",
    sourceRef: "msg:m1",
    userId: "u1",
    schoolId: "s1",
    lang: "en",
    repliedAt: null,
    ...over,
  } as never)
  d.supportItem.update.mockResolvedValue(
    row({ door: over.door ?? "CHATBOT" }) as never
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv("SUPPORT_INBOX_TOKEN", "tok")
  d.chatbotMessage.findUnique.mockResolvedValue({
    threadId: "t1",
    schoolId: "s1",
  } as never)
  d.chatbotMessage.create.mockResolvedValue({} as never)
  d.chatbotThread.updateMany.mockResolvedValue({ count: 1 } as never)
})

describe("PATCH reply", () => {
  it("chatbot: appends a support message to the thread and notifies", async () => {
    current()
    const res = await patch({ id: "i1", reply: "  Do this  " })
    const json = await res.json()
    expect(json.delivered).toBe("thread")
    expect(json.ok).toBe(true)
    const data = d.chatbotMessage.create.mock.calls[0][0].data as {
      role: string
      content: string
      threadId: string
    }
    expect(data.threadId).toBe("t1")
    expect(data.role).toBe("ASSISTANT")
    expect(data.content).toContain("Support team")
    expect(data.content).toContain("Do this")
    expect(notify).toHaveBeenCalledOnce()
    const upd = d.supportItem.update.mock.calls[0][0].data as Record<
      string,
      unknown
    >
    expect(upd.status).toBe("DONE")
    expect(upd.reply).toBe("Do this")
    expect(upd.repliedAt).toBeInstanceOf(Date)
  })

  it("report with a user: notification; without: none", async () => {
    current({ door: "REPORT", sourceRef: "issue:5" })
    let json = await (await patch({ id: "i1", reply: "Fixed" })).json()
    expect(json.delivered).toBe("notification")
    expect(notify.mock.calls[0][0]).toMatchObject({
      userId: "u1",
      schoolId: "s1",
      title: "Reply to your report",
      body: "Fixed",
    })
    expect(d.chatbotMessage.create).not.toHaveBeenCalled()

    current({ door: "REPORT", sourceRef: "issue:5", userId: null })
    json = await (await patch({ id: "i1", reply: "Fixed" })).json()
    expect(json.delivered).toBe("none")
    expect(notify).toHaveBeenCalledOnce()
  })

  it("a second reply is not re-delivered", async () => {
    current({ repliedAt: new Date() })
    const json = await (await patch({ id: "i1", reply: "again" })).json()
    expect(json.delivered).toBe("already")
    expect(d.chatbotMessage.create).not.toHaveBeenCalled()
    expect(notify).not.toHaveBeenCalled()
    const upd = d.supportItem.update.mock.calls[0][0].data as Record<
      string,
      unknown
    >
    expect(upd.reply).toBeUndefined()
  })

  it("whatsapp: stored only", async () => {
    current({ door: "WHATSAPP", sourceRef: "wa:1" })
    const json = await (await patch({ id: "i1", reply: "ok" })).json()
    expect(json.delivered).toBe("none")
    expect(notify).not.toHaveBeenCalled()
  })

  it("a failed delivery keeps the stored reply", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    current()
    d.chatbotMessage.create.mockRejectedValue(new Error("boom"))
    const res = await patch({ id: "i1", reply: "x" })
    const json = await res.json()
    expect(json).toMatchObject({ ok: true, delivered: "failed" })
    expect(d.supportItem.update).toHaveBeenCalledOnce()
  })

  it("rejects an empty or oversized reply", async () => {
    expect((await patch({ id: "i1", reply: "   " })).status).toBe(400)
    expect((await patch({ id: "i1", reply: "a".repeat(2001) })).status).toBe(
      400
    )
  })
})

describe("GET", () => {
  it("includes reply, omits userId", async () => {
    d.supportItem.findMany.mockResolvedValue([row({ userId: "u1" })] as never)
    const res = await GET(
      new Request("http://x", { headers: { authorization: "Bearer tok" } })
    )
    const { items } = await res.json()
    expect(items[0].reply).toBe("Do this")
    expect(items[0].repliedAt).toBeTruthy()
    expect("userId" in items[0]).toBe(false)
  })
})

describe("writers", () => {
  it("records userId, never blanks it on re-record", async () => {
    d.supportItem.upsert.mockResolvedValue({ id: "i1" } as never)
    await recordSupportItem({
      door: "CHATBOT",
      sourceRef: "msg:1",
      text: "q",
      userId: "u1",
    })
    let call = d.supportItem.upsert.mock.calls[0][0]
    expect(call.create.userId).toBe("u1")
    expect(call.update).toMatchObject({ userId: "u1" })

    await recordSupportItem({ door: "CHATBOT", sourceRef: "msg:1", text: "q" })
    call = d.supportItem.upsert.mock.calls[1][0]
    expect(call.create.userId).toBeNull()
    expect("userId" in call.update).toBe(false)
    for (const k of ["reply", "repliedAt", "status", "caseId"])
      expect(k in call.update).toBe(false)
  })
})
