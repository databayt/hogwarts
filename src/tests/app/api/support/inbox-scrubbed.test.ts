// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import { GET } from "@/app/api/support/inbox/route"

vi.mock("@/lib/db", () => ({ db: { supportItem: { findMany: vi.fn() } } }))
vi.mock("@/lib/support/evidence-url", () => ({
  withEvidenceUrls: vi.fn(async (a: unknown) => a),
}))

const findMany = vi.mocked(db.supportItem.findMany)

const row = (over: Record<string, unknown> = {}) => ({
  id: "i1",
  schoolId: "s1",
  door: "CHATBOT",
  senderRole: null,
  lang: "en",
  text: "the fees page is blank",
  attachments: [{ url: "https://x/y.png" }],
  status: "NEW",
  caseId: null,
  issueNumber: null,
  sourceRef: "msg:1",
  reply: null,
  repliedAt: null,
  createdAt: new Date("2026-12-01"),
  updatedAt: new Date("2026-12-02"),
  school: { domain: "demo" },
  ...over,
})

const get = (qs = "") =>
  GET(
    new Request(`http://x/api/support/inbox${qs}`, {
      headers: { authorization: "Bearer tok" },
    })
  )

beforeEach(() => {
  vi.stubEnv("SUPPORT_INBOX_TOKEN", "tok")
  findMany.mockReset()
})

describe("GET /api/support/inbox scrubbed", () => {
  it("leaves the default response unchanged", async () => {
    findMany.mockResolvedValue([row({ text: "call +249 912 345 678" })] as never)
    const body = await (await get()).json()
    expect(body.items[0].text).toBe("call +249 912 345 678")
    expect(body.items[0].attachments).toHaveLength(1)
    expect(body.items[0]).not.toHaveProperty("scrubbed")
  })

  it("withholds unclean text and reply, keeps clean ones, drops evidence", async () => {
    findMany.mockResolvedValue([
      row({ id: "a", text: "call +249 912 345 678", reply: "write to a@b.com" }),
      row({ id: "b" }),
    ] as never)
    const body = await (await get("?scrubbed=1")).json()
    const [a, b] = body.items
    expect(a.text).toBe("[withheld: personal data]")
    expect(a.reply).toBe("[withheld: personal data]")
    expect(a.scrubHits.sort()).toEqual(["email", "phone"])
    expect(a.attachments).toEqual([])
    expect(b.text).toBe("the fees page is blank")
    expect(b.reply).toBeNull()
    expect(b.scrubbed).toBe(true)
  })

  it("rejects a bad scrubbed value", async () => {
    expect((await get("?scrubbed=maybe")).status).toBe(400)
  })
})
