// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { safePath } from "./paths"

/**
 * What the browser (or the phone) knows without asking the reporter. Field
 * names and limits mirror `context.ts` of services/report. The server re-cleans
 * everything here because the browser's claim is untrusted: a bad field is
 * dropped, never an error, and a list keeps its good items.
 */

export const SURFACES = ["web", "pwa", "android", "ios", "desktop"] as const
export type Surface = (typeof SURFACES)[number]

export interface FailedRequest {
  method: string
  path: string
  status: number
  requestId?: string
}

export interface ReportClientContext {
  surface?: Surface
  build?: string
  os?: string
  deviceModel?: string
  screen?: string
  pixelRatio?: number
  touch?: boolean
  online?: boolean
  connection?: string
  sincePageLoadSec?: number
  timeZone?: string
  lastPages?: string[]
  failedRequests?: FailedRequest[]
  digest?: string
}

const WORD = /^[\w .:+/()-]+$/

function word(v: unknown, max: number, re: RegExp = WORD): string | undefined {
  if (typeof v !== "string") return undefined
  const s = v.trim()
  return s && s.length <= max && re.test(s) ? s : undefined
}

function num(v: unknown, min: number, max: number): number | undefined {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max
    ? v
    : undefined
}

function bool(v: unknown): boolean | undefined {
  return typeof v === "boolean" ? v : undefined
}

function list<T>(v: unknown, max: number, item: (x: unknown) => T | undefined) {
  if (!Array.isArray(v)) return undefined
  const out = v.flatMap((x) => {
    const r = item(x)
    return r === undefined ? [] : [r]
  })
  return out.length ? out.slice(-max) : undefined
}

function request(x: unknown): FailedRequest | undefined {
  if (!x || typeof x !== "object") return undefined
  const r = x as Record<string, unknown>
  const status = num(r.status, 0, 599)
  const path = safePath(r.path)
  if (status === undefined || !path) return undefined
  const method =
    typeof r.method === "string" && /^[A-Za-z]{3,7}$/.test(r.method.trim())
      ? r.method.trim().toUpperCase()
      : "GET"
  const requestId = word(r.requestId, 64, /^[\w-]+$/)
  return {
    method,
    path,
    status: Math.round(status),
    ...(requestId ? { requestId } : {}),
  }
}

export function sanitizeContext(
  raw: unknown,
  defaults: { surface?: Surface } = {}
): ReportClientContext {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >
  const surface =
    typeof r.surface === "string" &&
    (SURFACES as readonly string[]).includes(r.surface)
      ? (r.surface as Surface)
      : defaults.surface
  const screen =
    typeof r.screen === "string" && /^\d{2,5}x\d{2,5}$/.test(r.screen)
      ? r.screen
      : undefined
  const pixelRatio = num(r.pixelRatio, 0.5, 8)
  const since = num(r.sincePageLoadSec, 0, 1e6)
  const ctx: ReportClientContext = {
    surface,
    build: word(r.build, 40, /^[\w.-]+$/),
    os: word(r.os, 40),
    deviceModel: word(r.deviceModel, 60),
    screen,
    pixelRatio,
    touch: bool(r.touch),
    online: bool(r.online),
    connection: word(r.connection, 20),
    sincePageLoadSec: since === undefined ? undefined : Math.round(since),
    timeZone: word(r.timeZone, 60, /^[\w/+-]+$/),
    lastPages: list(r.lastPages, 5, (x) => safePath(x) || undefined),
    failedRequests: list(r.failedRequests, 5, request),
    digest: word(r.digest, 64, /^[\w@-]+$/),
  }
  return Object.fromEntries(
    Object.entries(ctx).filter(([, v]) => v !== undefined)
  ) as ReportClientContext
}

/** Up to 10 strings of 300 chars, newest last. */
export function sanitizeConsoleErrors(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((s): s is string => typeof s === "string" && s.trim() !== "")
    .slice(-10)
    .map((s) => s.slice(0, 300))
}
