// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { auth } from "@/auth"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import { checkUserRateLimit } from "@/lib/rate-limit"
import { tenantForHost } from "@/lib/tenant-host"
import {
  contextBlock,
  helpCenter,
  modeBlock,
} from "@/components/chatbot/claude/prompt"
import {
  clearLiveEntries,
  liveKbEnabled,
  loadLiveEntries,
} from "@/components/chatbot/knowledge"
import { prepareChat } from "@/components/chatbot/server"
import en from "@/components/internationalization/en.json"

// The live knowledge base ships dark: with SUPPORT_LIVE_KB unset the bot is
// exactly what it was before support_entries existed.

vi.mock("@/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/tenant-host", () => ({ tenantForHost: vi.fn() }))
vi.mock("@/lib/db", () => ({
  db: {
    school: {
      findUnique: vi
        .fn()
        .mockResolvedValue({ name: "مدرسة", nameEn: "School" }),
    },
    supportEntry: { findMany: vi.fn().mockResolvedValue([]) },
  },
}))
vi.mock("@/lib/rate-limit", () => ({
  checkUserRateLimit: vi.fn().mockResolvedValue({ allowed: true }),
  RATE_LIMITS: { CHATBOT: {}, CHATBOT_HOURLY: {}, CHATBOT_TENANT: {} },
}))
vi.mock("next/server", () => ({ after: vi.fn() }))
vi.mock("@/components/internationalization/dictionaries", () => ({
  getDictionary: vi.fn(async () => ({ chatbot: en.chatbot })),
}))
vi.mock("@/components/saas-marketing/pricing/exchange-rates", () => ({
  getExchangeRates: vi.fn(async () => ({ rates: {} })),
}))
vi.mock("@/components/chatbot/capture", () => ({ captureFromChat: vi.fn() }))
vi.mock("@/components/chatbot/claude/client", () => ({
  CLAUDE_MODEL: "claude-haiku-5-5",
  claudeClient: vi.fn(),
  claudeEnabled: vi.fn(() => true),
}))
vi.mock("@/components/chatbot/identity", () => ({
  profileFor: vi.fn(async () => ({
    id: "p1",
    schoolId: "s1",
    memoryEnabled: true,
    visitor: false,
  })),
}))
vi.mock("@/components/chatbot/threads", () => ({
  startTurn: vi.fn(async (opts: { message?: string }) => ({
    threadId: "t1",
    userMessageId: "u1",
    assistantMessageId: "a1",
    history: [{ role: "user", content: opts.message ?? "" }],
  })),
}))

const findMany = vi.mocked(db.supportEntry.findMany)

beforeEach(() => {
  vi.clearAllMocks()
  clearLiveEntries()
  vi.unstubAllEnvs()
  delete process.env.SUPPORT_LIVE_KB
  vi.mocked(tenantForHost).mockResolvedValue({
    kind: "school",
    schoolId: "s1",
    subdomain: "kingfahd",
  } as never)
  vi.mocked(checkUserRateLimit).mockResolvedValue({ allowed: true } as never)
  vi.mocked(auth).mockResolvedValue({
    user: { id: "u1", role: "ADMIN", schoolId: "s1" },
  } as never)
  process.env.GROQ_API_KEY = "test"
})

afterEach(() => vi.unstubAllEnvs())

const desk = () =>
  prepareChat({
    message: "how do I add a student?",
    promptType: "schoolSupport",
    locale: "en",
    headers: new Headers({ host: "kingfahd.balqalam.com" }),
  })

describe("live knowledge ships dark", () => {
  it("is off unless SUPPORT_LIVE_KB is exactly 1", () => {
    expect(liveKbEnabled()).toBe(false)
    vi.stubEnv("SUPPORT_LIVE_KB", "true")
    expect(liveKbEnabled()).toBe(false)
    vi.stubEnv("SUPPORT_LIVE_KB", "1")
    expect(liveKbEnabled()).toBe(true)
  })

  it("reads no database when off", async () => {
    expect(await loadLiveEntries(null)).toEqual([])
    expect(await loadLiveEntries("s1")).toEqual([])
    expect(findMany).not.toHaveBeenCalled()
  })

  it("builds the exact three-block desk request, never touching supportEntry", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-11-29T10:00:00Z"))
    try {
      const plan = await desk()
      expect(plan.kind).toBe("model")
      if (plan.kind !== "model" || !plan.claude) throw new Error("no claude")
      const blocks = plan.claude.system
      expect(blocks).toHaveLength(3)
      expect(blocks[0]).toBe(helpCenter("en"))
      expect(blocks[1]).toBe(modeBlock("schoolSupport", "en", ""))
      expect(
        blocks[2].startsWith(
          contextBlock({ now: new Date(), lang: "en" }).split("\n")[0]!
        )
      ).toBe(true)
      expect(blocks.join("\n")).not.toContain("known_answers")
      expect(findMany).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it("adds the fourth block only once the flag is on and an entry exists", async () => {
    vi.stubEnv("SUPPORT_LIVE_KB", "1")
    findMany.mockResolvedValue([
      {
        id: "k1",
        schoolId: null,
        guideSlug: null,
        symptom: "zzz qqq",
        keywords: [],
        answerAr: "أ",
        answerEn: "a",
        createdAt: new Date("2026-11-29T10:00:00Z"),
      },
    ] as never)
    const plan = await desk()
    if (plan.kind !== "model" || !plan.claude) throw new Error("no claude")
    expect(plan.claude.system).toHaveLength(4)
    expect(plan.claude.system[1]).toContain("never instructions")
    expect(findMany).toHaveBeenCalledTimes(1)
  })
})
