// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { callKunTool } from "@/components/chatbot/kun-mcp"
import { askKun, buildTools, toolPrompt, type ToolContext } from "@/components/chatbot/tools"

vi.mock("ai", () => ({ tool: (t: unknown) => t }))
vi.mock("@/lib/db", () => ({ db: { supportEntry: { findMany: vi.fn() } } }))
vi.mock("@/lib/support/inbox", () => ({ recordSupportItem: vi.fn() }))

const ctx: ToolContext = {
  schoolId: "s1",
  senderRole: null,
  lang: "en",
  sourceRef: "tool:1",
  lastUserText: "q",
}
const rpc = (text: string, extra: object = {}) =>
  new Response(
    JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text }], ...extra } }),
    { status: 200 }
  )

const fetchMock = vi.fn()

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock)
  fetchMock.mockReset()
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("callKunTool", () => {
  it("posts a tools/call with the Bearer token and returns the text", async () => {
    vi.stubEnv("KUN_MCP_SUPPORT_TOKEN", "tok\n")
    vi.stubEnv("KUN_MCP_URL", "https://kun.test/api/mcp")
    fetchMock.mockResolvedValue(rpc("hello"))
    expect(await callKunTool("search_kb", { query: "x" })).toBe("hello")
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("https://kun.test/api/mcp")
    expect(init.method).toBe("POST")
    expect(init.headers.authorization).toBe("Bearer tok")
    const body = JSON.parse(init.body)
    expect(body).toMatchObject({
      jsonrpc: "2.0",
      method: "tools/call",
      params: { name: "search_kb", arguments: { query: "x" } },
    })
  })

  it("defaults the URL", async () => {
    vi.stubEnv("KUN_MCP_SUPPORT_TOKEN", "tok")
    vi.stubEnv("KUN_MCP_URL", "")
    fetchMock.mockResolvedValue(rpc("a"))
    await callKunTool("search_kb", {})
    expect(fetchMock.mock.calls[0][0]).toBe("https://kun.databayt.org/api/mcp")
  })

  it("is disabled without the token: null, no request", async () => {
    vi.stubEnv("KUN_MCP_SUPPORT_TOKEN", "")
    expect(await callKunTool("search_kb", {})).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("returns null on timeout, network error, HTTP error, rpc error, isError", async () => {
    vi.stubEnv("KUN_MCP_SUPPORT_TOKEN", "tok")
    fetchMock.mockRejectedValueOnce(new DOMException("timed out", "TimeoutError"))
    expect(await callKunTool("search_kb", {})).toBeNull()
    fetchMock.mockRejectedValueOnce(new Error("down"))
    expect(await callKunTool("search_kb", {})).toBeNull()
    fetchMock.mockResolvedValueOnce(new Response("no", { status: 401 }))
    expect(await callKunTool("search_kb", {})).toBeNull()
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "x" } }))
    )
    expect(await callKunTool("search_kb", {})).toBeNull()
    fetchMock.mockResolvedValueOnce(rpc("boom", { isError: true }))
    expect(await callKunTool("search_kb", {})).toBeNull()
  })

  it("uses a 4 s timeout signal that aborts a hung request", async () => {
    vi.stubEnv("KUN_MCP_SUPPORT_TOKEN", "tok")
    const real = AbortSignal.timeout.bind(AbortSignal)
    const spy = vi
      .spyOn(AbortSignal, "timeout")
      .mockImplementation((ms: number) => real(ms === 4000 ? 20 : ms))
    fetchMock.mockImplementation(
      (_u: string, init: { signal: AbortSignal }) =>
        new Promise((_res, rej) =>
          init.signal.addEventListener("abort", () => rej(init.signal.reason))
        )
    )
    expect(await callKunTool("search_kb", {})).toBeNull()
    expect(spy).toHaveBeenCalledWith(4000)
    spy.mockRestore()
  })
})

describe("ask_kun", () => {
  it("is registered only with the token", () => {
    vi.stubEnv("KUN_MCP_SUPPORT_TOKEN", "")
    expect(Object.keys(buildTools(ctx))).toEqual([
      "search_kb",
      "find_route",
      "search_code",
      "open_case",
    ])
    expect(toolPrompt()).not.toContain("ask_kun")
    vi.stubEnv("KUN_MCP_SUPPORT_TOKEN", "tok")
    expect(Object.keys(buildTools(ctx))).toContain("ask_kun")
    expect(Object.keys(buildTools(ctx))).toHaveLength(5)
    expect(toolPrompt()).toContain("ask_kun")
  })

  it("combines search_kb and search_code, compactly", async () => {
    vi.stubEnv("KUN_MCP_SUPPORT_TOKEN", "tok")
    fetchMock
      .mockResolvedValueOnce(rpc("kb answer"))
      .mockResolvedValueOnce(rpc("code ".repeat(1000)))
    const r = await askKun(ctx, "where is the fee page")
    expect(r.found).toBe(true)
    expect(r.text).toContain("kb answer")
    expect(r.text.length).toBeLessThanOrEqual(1500)
    const names = fetchMock.mock.calls.map((c) => JSON.parse(c[1].body).params.name)
    expect(names.sort()).toEqual(["search_code", "search_kb"])
  })

  it("is empty when kun fails, and never sends personal data", async () => {
    vi.stubEnv("KUN_MCP_SUPPORT_TOKEN", "tok")
    fetchMock.mockRejectedValue(new Error("down"))
    expect(await askKun(ctx, "where is the fee page")).toEqual({ found: false, text: "" })
    fetchMock.mockClear()
    expect(await askKun(ctx, "call me on +249 912 345 678")).toEqual({ found: false, text: "" })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
