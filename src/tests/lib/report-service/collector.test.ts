// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
// @vitest-environment node

import { describe, expect, it, vi } from "vitest"

import {
  describeError,
  DIGEST_TTL_MS,
  installReportCollector,
  recordConsoleError,
  recordFailedRequest,
  recordPage,
  setReportDigest,
  type CollectorWindow,
} from "@/components/report-issue/context"

type Fake = CollectorWindow & {
  listeners: Record<string, (e: never) => void>
  consoleCalls: unknown[][]
}

function fakeWindow(fetchImpl?: typeof fetch): Fake {
  const consoleCalls: unknown[][] = []
  const listeners: Record<string, (e: never) => void> = {}
  return {
    consoleCalls,
    listeners,
    console: { error: (...a: unknown[]) => void consoleCalls.push(a) },
    fetch: fetchImpl,
    location: {
      origin: "https://s.balqalam.com",
      href: "https://s.balqalam.com/en/a",
    },
    addEventListener: (t, fn) => void (listeners[t] = fn),
  }
}

/** The collector keeps its state on the window; read it back through a throwaway report. */
async function stateOf(win: Fake) {
  const { collectReportContext } =
    await import("@/components/report-issue/context")
  const g = globalThis as Record<string, unknown>
  const saved = {
    window: g.window,
    document: g.document,
    navigator: g.navigator,
    screen: g.screen,
    performance: g.performance,
  }
  Object.assign(g, {
    window: Object.assign(win, {
      devicePixelRatio: 2,
      matchMedia: () => ({ matches: false }),
    }),
    document: { documentElement: { lang: "ar" } },
    screen: { width: 390, height: 844 },
  })
  Object.defineProperty(g, "navigator", {
    value: {
      maxTouchPoints: 5,
      onLine: true,
      language: "ar",
      connection: { effectiveType: "4g" },
    },
    configurable: true,
  })
  try {
    return await collectReportContext()
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete g[k]
      else
        Object.defineProperty(g, k, {
          value: v,
          configurable: true,
          writable: true,
        })
    }
  }
}

describe("installReportCollector", () => {
  it("is idempotent: a second install changes nothing", () => {
    const win = fakeWindow(async () => new Response("ok"))
    expect(installReportCollector(win)).toBe(true)
    const wrapped = { error: win.console.error, fetch: win.fetch }
    expect(installReportCollector(win)).toBe(false)
    expect(win.console.error).toBe(wrapped.error)
    expect(win.fetch).toBe(wrapped.fetch)
  })

  it("keeps the last 10 console errors, 300 chars each, and still logs", async () => {
    const win = fakeWindow()
    installReportCollector(win)
    for (let i = 0; i < 14; i++) win.console.error(`boom ${i}`)
    win.console.error(new TypeError("x".repeat(500)))
    expect(win.consoleCalls).toHaveLength(15)
    const { consoleErrors } = await stateOf(win)
    expect(consoleErrors).toHaveLength(10)
    expect(consoleErrors[0]).toBe("boom 5")
    expect(consoleErrors[9]!.startsWith("TypeError: xxx")).toBe(true)
    expect(consoleErrors[9]!.length).toBe(300)
  })

  it("never lets a hostile console argument break the page's own logging", () => {
    const win = fakeWindow()
    installReportCollector(win)
    const hostile = {
      get message(): string {
        throw new Error("getter")
      },
    }
    expect(() => win.console.error(hostile, Symbol("s"))).not.toThrow()
    expect(win.consoleCalls).toHaveLength(1)
  })

  it("captures the digest of an error that is logged", async () => {
    const win = fakeWindow()
    installReportCollector(win)
    win.console.error(
      Object.assign(new Error("Server render failed"), { digest: "99887766" })
    )
    expect((await stateOf(win)).context.digest).toBe("99887766")
  })

  it("records window errors and unhandled rejections", async () => {
    const win = fakeWindow()
    installReportCollector(win)
    win.listeners.error!({
      message: "Script error",
      error: new RangeError("deep"),
    } as never)
    win.listeners.unhandledrejection!({ reason: "nope" } as never)
    const { consoleErrors } = await stateOf(win)
    expect(consoleErrors).toEqual([
      "RangeError: deep",
      "Unhandled rejection: nope",
    ])
  })

  it("records the last 5 failed same-origin requests: method, path, status, cf-ray only", async () => {
    const responses: Record<string, Response> = {
      "/api/a": new Response("secret body", {
        status: 500,
        headers: { "cf-ray": "abc123-KHR", authorization: "Bearer x" },
      }),
      "/api/ok": new Response("fine", { status: 200 }),
      "/api/b": new Response("nope", { status: 404 }),
    }
    const win = fakeWindow((async (input: RequestInfo | URL) => {
      const u = new URL(String(input), "https://s.balqalam.com")
      return responses[u.pathname]!.clone()
    }) as typeof fetch)
    installReportCollector(win)
    await win.fetch!("/api/ok")
    await win.fetch!("/api/a?token=SECRET", {
      method: "post",
      body: "pw=hunter2",
    })
    await win.fetch!("https://s.balqalam.com/api/b")
    await win.fetch!("https://elsewhere.com/api/a")
    const { context } = await stateOf(win)
    expect(context.failedRequests).toEqual([
      { method: "POST", path: "/api/a", status: 500, requestId: "abc123-KHR" },
      { method: "GET", path: "/api/b", status: 404 },
    ])
    expect(JSON.stringify(context)).not.toMatch(/SECRET|hunter2|Bearer/)
  })

  it("records a network error as status 0 and keeps only the newest 5", async () => {
    const win = fakeWindow((async () => {
      throw new TypeError("Failed to fetch")
    }) as typeof fetch)
    installReportCollector(win)
    for (let i = 0; i < 7; i++) await win.fetch!(`/api/r${i}`).catch(() => {})
    const { context } = await stateOf(win)
    expect(context.failedRequests).toHaveLength(5)
    expect(context.failedRequests![0]).toEqual({
      method: "GET",
      path: "/api/r2",
      status: 0,
    })
  })

  it("does not count an aborted request as a failure", async () => {
    const win = fakeWindow((async () => {
      throw new DOMException("aborted", "AbortError")
    }) as typeof fetch)
    installReportCollector(win)
    await win.fetch!("/api/x").catch(() => {})
    expect((await stateOf(win)).context.failedRequests).toBeUndefined()
  })

  it("a rejected fetch still rejects with the same error", async () => {
    const boom = new TypeError("Failed to fetch")
    const win = fakeWindow((async () => {
      throw boom
    }) as typeof fetch)
    installReportCollector(win)
    await expect(win.fetch!("/api/x")).rejects.toBe(boom)
  })

  it("returns the original promise untouched and leaves the response body unread", async () => {
    const response = new Response("payload", {
      status: 500,
      headers: { "cf-ray": "r1" },
    })
    const text = vi.spyOn(response, "text")
    const json = vi.spyOn(response, "json")
    const clone = vi.spyOn(response, "clone")
    const original = Promise.resolve(response)
    const win = fakeWindow((() => original) as unknown as typeof fetch)
    installReportCollector(win)
    const returned = win.fetch!("/api/x")
    expect(returned).toBe(original)
    expect(await returned).toBe(response)
    expect(response.bodyUsed).toBe(false)
    expect(text).not.toHaveBeenCalled()
    expect(json).not.toHaveBeenCalled()
    expect(clone).not.toHaveBeenCalled()
    expect(await response.text()).toBe("payload")
  })

  it("passes the call's arguments and this through unchanged", async () => {
    const seen: unknown[][] = []
    const win = fakeWindow(((...a: unknown[]) => {
      seen.push(a)
      return Promise.resolve(new Response("x"))
    }) as unknown as typeof fetch)
    installReportCollector(win)
    const init = { method: "PUT", headers: { a: "b" } }
    await win.fetch!("/api/z", init)
    expect(seen[0]![0]).toBe("/api/z")
    expect(seen[0]![1]).toBe(init)
  })

  it("does nothing without a window (server)", () => {
    expect(installReportCollector(undefined)).toBe(false)
  })
})

describe("the digest describes one page at one moment", () => {
  it("is sent from the page it appeared on and not from another", async () => {
    const win = fakeWindow()
    installReportCollector(win)
    setReportDigest("d-1", win)
    expect((await stateOf(win)).context.digest).toBe("d-1")
    win.location.href = "https://s.balqalam.com/en/elsewhere"
    expect((await stateOf(win)).context.digest).toBeUndefined()
  })
  it("expires, so a later unrelated report on the same page does not carry it", async () => {
    const win = fakeWindow()
    installReportCollector(win)
    setReportDigest("old", win, Date.now() - DIGEST_TTL_MS - 1000)
    expect((await stateOf(win)).context.digest).toBeUndefined()
  })
  it("a newer digest replaces the older one", async () => {
    const win = fakeWindow()
    installReportCollector(win)
    setReportDigest("a", win)
    setReportDigest("b", win)
    expect((await stateOf(win)).context.digest).toBe("b")
  })
})

describe("page and error helpers", () => {
  it("keeps the last 5 distinct pathnames, no query strings", async () => {
    const win = fakeWindow()
    installReportCollector(win)
    for (const p of ["/a", "/a", "/b?x=1", "/c", "/d", "/e", "/f", "/f"])
      recordPage(p, win)
    expect((await stateOf(win)).context.lastPages).toEqual([
      "/b",
      "/c",
      "/d",
      "/e",
      "/f",
    ])
  })
  it("records through the module-level helpers", async () => {
    const win = fakeWindow()
    installReportCollector(win)
    recordConsoleError("  spaced   out  ", win)
    recordFailedRequest({ method: "GET", path: "/x", status: 500 }, win)
    setReportDigest("abc-1", win)
    setReportDigest(undefined, win)
    const meta = await stateOf(win)
    expect(meta.consoleErrors).toEqual(["spaced out"])
    expect(meta.context.digest).toBe("abc-1")
    expect(meta.context.surface).toBe("web")
    expect(meta.context.screen).toBe("390x844")
    expect(meta.context.touch).toBe(true)
    expect(meta.context.connection).toBe("4g")
    expect(meta.locale).toBe("ar")
  })
  it("describes values without serialising objects", () => {
    expect(describeError(new Error("m"))).toBe("Error: m")
    expect(describeError({ message: "from object" })).toBe("from object")
    expect(describeError({ a: 1 })).toBe("[object]")
    expect(describeError(null)).toBe("null")
  })
})
