// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * What the page knows about itself when someone reports a problem, gathered
 * without asking them anything: the last console errors, the last failed
 * same-origin requests, the last pages visited, and the device at submit time.
 *
 * Rules the collector keeps:
 *  - installed once, idempotent (HMR, two mounts), state kept on `window`;
 *  - never throws into the page: every hook is wrapped, and the original
 *    console.error / fetch run exactly as before;
 *  - `fetch` returns the original's promise untouched. A response is only
 *    asked for `status` and `cf-ray`; its body is never read or cloned;
 *  - requests are recorded as method + path + status only, never a query,
 *    a body or a header value (except the cf-ray id); same-origin only;
 *  - nothing here runs on the server.
 */

import type {
  FailedRequest,
  ReportClientContext,
} from "@/lib/report-service/client-context"
import { safePath } from "@/lib/report-service/paths"

export const RING = { consoleErrors: 10, failedRequests: 5, pages: 5 } as const
const MAX_ERROR_CHARS = 300
const INSTALLED = Symbol.for("hogwarts.report.collector")
const HIGH_ENTROPY_TIMEOUT_MS = 300

interface CollectorState {
  consoleErrors: string[]
  failedRequests: FailedRequest[]
  pages: string[]
  /** The digest an error page showed, and where and when: it describes that page, that moment. */
  digest?: { value: string; path: string; at: number }
}

/** A digest older than this, or seen on another page, is not about the report being sent. */
export const DIGEST_TTL_MS = 15 * 60 * 1000

/** The slice of `window` the collector touches: structural, so tests pass a plain object. */
export interface CollectorWindow {
  console: { error: (...args: unknown[]) => void }
  fetch?: typeof fetch
  location: { origin: string; href: string }
  addEventListener?: (type: string, fn: (e: never) => void) => void
}

type Flagged = CollectorWindow & { [INSTALLED]?: CollectorState }

const fallbackState: CollectorState = {
  consoleErrors: [],
  failedRequests: [],
  pages: [],
}

function realWindow(): CollectorWindow | undefined {
  return typeof window === "undefined"
    ? undefined
    : (window as unknown as CollectorWindow)
}

function stateOf(win?: CollectorWindow): CollectorState {
  return (
    ((win ?? realWindow()) as Flagged | undefined)?.[INSTALLED] ?? fallbackState
  )
}

function push<T>(list: T[], item: T, max: number): void {
  list.push(item)
  while (list.length > max) list.shift()
}

export function describeError(value: unknown): string {
  try {
    if (value instanceof Error) return `${value.name}: ${value.message}`
    if (typeof value === "string") return value
    // No JSON.stringify of an arbitrary object: it can be huge or cyclic, and
    // this runs inside the page's own console.error.
    if (value && typeof value === "object") {
      const message = (value as { message?: unknown }).message
      return typeof message === "string" ? message : "[object]"
    }
    return String(value)
  } catch {
    return String(value)
  }
}

function digestOf(value: unknown): string | undefined {
  const d = (value as { digest?: unknown } | null)?.digest
  return typeof d === "string" && d ? d : undefined
}

export function recordConsoleError(
  message: string,
  win?: CollectorWindow
): void {
  const text = message.replace(/\s+/g, " ").trim().slice(0, MAX_ERROR_CHARS)
  if (text) push(stateOf(win).consoleErrors, text, RING.consoleErrors)
}

export function recordFailedRequest(
  request: FailedRequest,
  win?: CollectorWindow
): void {
  push(stateOf(win).failedRequests, request, RING.failedRequests)
}

/** Consecutive repeats of one path count once. */
export function recordPage(pathname: string, win?: CollectorWindow): void {
  const path = safePath(pathname)
  const pages = stateOf(win).pages
  if (!path || pages[pages.length - 1] === path) return
  push(pages, path, RING.pages)
}

function pathOf(win?: CollectorWindow): string {
  try {
    const w = win ?? realWindow()
    return w ? new URL(w.location.href).pathname : ""
  } catch {
    return ""
  }
}

/**
 * An error boundary (or the error event) hands over the digest the error page
 * shows the reader. It is kept with the path it appeared on, and sent only
 * from that path while fresh, so a later unrelated report never carries it.
 */
export function setReportDigest(
  digest: string | undefined,
  win?: CollectorWindow,
  now: number = Date.now()
): void {
  if (digest) {
    stateOf(win).digest = { value: digest, path: pathOf(win), at: now }
  }
}

function currentDigest(
  state: CollectorState,
  win: CollectorWindow,
  now: number = Date.now()
): string | undefined {
  const d = state.digest
  return d && d.path === pathOf(win) && now - d.at <= DIGEST_TTL_MS
    ? d.value
    : undefined
}

/** Method, path and same-origin test for a fetch call, or null when it cannot be read. */
function describeRequest(
  win: CollectorWindow,
  input: unknown,
  init: unknown
): { method: string; path: string } | null {
  try {
    const raw =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : ((input as { url?: unknown } | null)?.url as string | undefined)
    if (typeof raw !== "string") return null
    const url = new URL(raw, win.location.href)
    if (url.origin !== win.location.origin) return null
    const method =
      (init as { method?: unknown } | null | undefined)?.method ??
      (input as { method?: unknown } | null)?.method ??
      "GET"
    return {
      method: String(method).toUpperCase().slice(0, 7),
      path: safePath(url.pathname),
    }
  } catch {
    return null
  }
}

/**
 * Wraps console.error, the window error events and fetch. Safe to call any
 * number of times: only the first call on a window installs anything.
 */
export function installReportCollector(
  win: CollectorWindow | undefined = realWindow()
): boolean {
  if (!win) return false
  const flagged = win as Flagged
  if (flagged[INSTALLED]) return false
  flagged[INSTALLED] = { consoleErrors: [], failedRequests: [], pages: [] }

  const originalError = win.console.error
  win.console.error = function (this: unknown, ...args: unknown[]) {
    try {
      recordConsoleError(args.map(describeError).join(" "), win)
      for (const a of args) setReportDigest(digestOf(a), win)
    } catch {
      /* never break the page's own logging */
    }
    return originalError.apply(this, args)
  }

  win.addEventListener?.("error", ((e: {
    message?: string
    error?: unknown
  }) => {
    try {
      recordConsoleError(
        e.error ? describeError(e.error) : (e.message ?? "error"),
        win
      )
      setReportDigest(digestOf(e.error), win)
    } catch {
      /* ignore */
    }
  }) as (e: never) => void)
  win.addEventListener?.("unhandledrejection", ((e: { reason?: unknown }) => {
    try {
      recordConsoleError(`Unhandled rejection: ${describeError(e.reason)}`, win)
      setReportDigest(digestOf(e.reason), win)
    } catch {
      /* ignore */
    }
  }) as (e: never) => void)

  const originalFetch = win.fetch
  if (typeof originalFetch === "function") {
    win.fetch = function (this: unknown, ...args: Parameters<typeof fetch>) {
      // The caller gets exactly this promise: the original's, not a copy.
      const promise = originalFetch.apply(this, args)
      try {
        const info = describeRequest(win, args[0], args[1])
        if (info && promise && typeof promise.then === "function") {
          promise.then(
            (res) => {
              try {
                if (res.status >= 400) {
                  const requestId = res.headers?.get?.("cf-ray") ?? undefined
                  recordFailedRequest(
                    {
                      ...info,
                      status: res.status,
                      ...(requestId ? { requestId } : {}),
                    },
                    win
                  )
                }
              } catch {
                /* ignore */
              }
            },
            (error: unknown) => {
              // A navigation or an AbortController is not a failure.
              if ((error as { name?: string } | null)?.name !== "AbortError") {
                recordFailedRequest({ ...info, status: 0 }, win)
              }
            }
          )
        }
      } catch {
        /* never break the page's own requests */
      }
      return promise
    } as typeof fetch
  }
  return true
}

/** The best name for the operating system, when the browser will say (Chromium); a short wait, never a hang. */
async function readOs(
  nav: Navigator
): Promise<{ os?: string; deviceModel?: string }> {
  const uad = (
    nav as Navigator & {
      userAgentData?: {
        getHighEntropyValues?: (
          hints: string[]
        ) => Promise<Record<string, string>>
      }
    }
  ).userAgentData
  if (!uad?.getHighEntropyValues) return {}
  try {
    const values = await Promise.race([
      uad.getHighEntropyValues(["platform", "platformVersion", "model"]),
      new Promise<null>((r) =>
        setTimeout(() => r(null), HIGH_ENTROPY_TIMEOUT_MS)
      ),
    ])
    if (!values) return {}
    const os = [values.platform, values.platformVersion]
      .filter(Boolean)
      .join(" ")
    return {
      ...(os ? { os } : {}),
      ...(values.model ? { deviceModel: values.model } : {}),
    }
  } catch {
    return {}
  }
}

export interface CollectedReportMeta {
  context: ReportClientContext
  consoleErrors: string[]
  locale: string
}

/** Everything the page can say about itself, at submit time. Never throws. */
export async function collectReportContext(): Promise<CollectedReportMeta> {
  const win = realWindow()
  const state = stateOf(win)
  const empty = { context: {}, consoleErrors: [], locale: "" }
  if (!win || typeof document === "undefined") return empty
  try {
    const nav = navigator as Navigator & {
      standalone?: boolean
      connection?: { effectiveType?: string }
    }
    const standalone =
      window.matchMedia?.("(display-mode: standalone)")?.matches ||
      nav.standalone === true
    const { os, deviceModel } = await readOs(nav)
    const context: ReportClientContext = {
      surface: standalone ? "pwa" : "web",
      build: process.env.NEXT_PUBLIC_BUILD_COMMIT?.trim() || undefined,
      os,
      deviceModel,
      screen: `${Math.round(screen.width)}x${Math.round(screen.height)}`,
      pixelRatio: window.devicePixelRatio,
      touch: (nav.maxTouchPoints ?? 0) > 0,
      online: nav.onLine,
      connection: nav.connection?.effectiveType,
      sincePageLoadSec: Math.round(performance.now() / 1000),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      lastPages: state.pages.length ? [...state.pages] : undefined,
      failedRequests: state.failedRequests.length
        ? [...state.failedRequests]
        : undefined,
      digest: currentDigest(state, win),
    }
    return {
      context: Object.fromEntries(
        Object.entries(context).filter(([, v]) => v !== undefined)
      ) as ReportClientContext,
      consoleErrors: [...state.consoleErrors],
      locale: document.documentElement.lang || nav.language || "",
    }
  } catch {
    return empty
  }
}
