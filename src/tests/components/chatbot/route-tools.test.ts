// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { streamText } from "ai"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { prepareChat } from "@/components/chatbot/server"
import { readEvents } from "@/components/chatbot/sse"
import { POST } from "@/app/api/chatbot/route"

vi.mock("@/components/chatbot/server", () => ({
  CHAT_MODEL: "openai/gpt-oss-20b",
  prepareChat: vi.fn(),
}))
vi.mock("@/components/chatbot/threads", () => ({ finishTurn: vi.fn() }))
vi.mock("@/components/chatbot/spend", () => ({
  reserve: vi.fn(async () => true),
  settle: vi.fn(async () => {}),
}))
vi.mock("@/lib/db", () => ({ db: { supportEntry: { findMany: vi.fn() } } }))
vi.mock("@/lib/support/inbox", () => ({ recordSupportItem: vi.fn() }))
vi.mock("ai", () => ({
  tool: (t: unknown) => t,
  stepCountIs: (n: number) => ({ stepCount: n }),
  streamText: vi.fn(),
}))

const plan = (tools: unknown) => ({
  kind: "model" as const,
  meta: { resources: [], fallback: "FALLBACK", cutOff: "C" },
  system: "base system",
  messages: [{ role: "user" as const, content: "attendance?" }],
  dropAsk: false,
  turn: null,
  topicSlugs: [],
  claude: null,
  cardsFor: () => [],
  tools,
})
const toolCtx = {
  schoolId: "s1",
  senderRole: "admin",
  lang: "en",
  sourceRef: "tool:a1",
  lastUserText: "attendance?",
}
const post = () =>
  POST(
    new Request("https://kingfahd.balqalam.com/api/chatbot", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "attendance?" }),
    })
  )
const collect = async (res: Response) => {
  const out = []
  for await (const e of readEvents(res.body!)) out.push(e)
  return out
}
const texts = async (res: Response) =>
  (await collect(res))
    .filter((e) => e.event === "delta")
    .map((e) => (e.data as { t: string }).t)
    .join("")
const streams = (...parts: unknown[]) => ({
  fullStream: (async function* () {
    for (const p of parts) yield p
  })(),
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv("GROQ_API_KEY", "k")
  vi.stubEnv("CHATBOT_CLAUDE_ENABLED", "")
})

describe("answer path with tools", () => {
  it("gives the model the tools, a 3-step cap and the tool prompt", async () => {
    vi.mocked(prepareChat).mockResolvedValue(plan(toolCtx) as never)
    vi.mocked(streamText).mockReturnValue(
      streams(
        { type: "tool-call", toolName: "search_kb" },
        { type: "tool-result" },
        { type: "text-delta", text: "Open Attendance." }
      ) as never
    )
    expect(await texts(await post())).toBe("Open Attendance.")
    const args = vi.mocked(streamText).mock.calls[0][0] as Record<string, any>
    expect(Object.keys(args.tools).sort()).toEqual([
      "find_route",
      "open_case",
      "search_code",
      "search_kb",
    ])
    expect(args.stopWhen).toEqual({ stepCount: 3 })
    expect(args.system).toContain("base system")
    expect(args.system).toContain("open_case")
    expect(args.prepareStep({ stepNumber: 2 })).toEqual({ toolChoice: "none" })
    expect(args.prepareStep({ stepNumber: 0 })).toBeUndefined()
  })

  it("answers without tools when the mode has none", async () => {
    vi.mocked(prepareChat).mockResolvedValue(plan(null) as never)
    vi.mocked(streamText).mockReturnValue(
      streams({ type: "text-delta", text: "Plain." }) as never
    )
    expect(await texts(await post())).toBe("Plain.")
    expect(vi.mocked(streamText).mock.calls[0][0]).not.toHaveProperty("tools")
  })

  it("retries once without tools when the tool call fails before any text", async () => {
    vi.mocked(prepareChat).mockResolvedValue(plan(toolCtx) as never)
    vi.mocked(streamText)
      .mockReturnValueOnce(
        streams({ type: "error", error: new Error("tool_use_failed") }) as never
      )
      .mockReturnValueOnce(
        streams({ type: "text-delta", text: "From the prompt." }) as never
      )
    expect(await texts(await post())).toBe("From the prompt.")
    expect(streamText).toHaveBeenCalledTimes(2)
    expect(vi.mocked(streamText).mock.calls[1][0]).not.toHaveProperty("tools")
  })

  it("falls back to the guide's fallback when both attempts throw", async () => {
    vi.mocked(prepareChat).mockResolvedValue(plan(toolCtx) as never)
    vi.mocked(streamText).mockImplementation(() => {
      throw new Error("groq down")
    })
    const evs = await collect(await post())
    expect(evs.some((e) => JSON.stringify(e.data).includes("FALLBACK"))).toBe(true)
  })
})
