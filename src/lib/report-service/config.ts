// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * The shared report service's address and credentials, from the environment.
 * Every read is trimmed: a newline pasted into a Cloudflare secret is the
 * classic silent breakage (see the GITHUB_REPO note in lib/report/adapter.ts).
 * Missing or malformed means "not configured" and the caller falls back to
 * hogwarts's own pipeline, so this never throws.
 */

export interface ServiceEnv {
  /** No trailing slash. */
  url: string
  appId: string
  appKey: string
}

const read = (v: string | undefined) => v?.trim() || undefined

export function readServiceEnv(
  env: Record<string, string | undefined> = process.env
): ServiceEnv | null {
  const rawUrl = read(env.REPORT_SERVICE_URL)
  const appId = read(env.REPORT_APP_ID)
  const appKey = read(env.REPORT_APP_KEY)
  if (!rawUrl || !appId || !appKey) return null
  try {
    const u = new URL(rawUrl)
    const local = u.hostname === "localhost" || u.hostname === "127.0.0.1"
    if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) {
      return null
    }
    return {
      url: `${u.origin}${u.pathname}`.replace(/\/+$/, ""),
      appId,
      appKey,
    }
  } catch {
    return null
  }
}

/** Headers every service call carries; the visitor's IP rides as x-forwarded-for, as kun's proxy sends it. */
export function serviceHeaders(
  env: ServiceEnv,
  opts: { json?: boolean; ip?: string } = {}
): Headers {
  const h = new Headers()
  h.set("x-app-id", env.appId)
  h.set("x-app-key", env.appKey)
  if (opts.json) h.set("content-type", "application/json")
  // "0.0.0.0" is the placeholder for "no address", not an address.
  if (opts.ip && opts.ip !== "0.0.0.0") h.set("x-forwarded-for", opts.ip)
  return h
}
