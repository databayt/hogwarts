// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { createHash, timingSafeEqual } from "node:crypto"

/**
 * Who may drive the sales line. The funnel scripts and the Machine app send
 * `x-sales-key: $SALES_LINE_SECRET`; Evolution reaches the webhook through a
 * path token derived from the same secret (the URL sits in the bridge's
 * database, so it is not the secret itself) — mkan's hookToken pattern.
 */
const secret = () => (process.env.SALES_LINE_SECRET ?? "").trim()

/** Constant-time compare: both sides are hashed first so lengths never leak. */
function same(a: string, b: string): boolean {
  const x = createHash("sha256").update(a).digest()
  const y = createHash("sha256").update(b).digest()
  return timingSafeEqual(x, y)
}

/** True when the request carries the right key. No secret configured = nobody is let in. */
export function salesKeyOk(req: Request): boolean {
  const want = secret()
  const got = req.headers.get("x-sales-key") ?? ""
  if (!want || !got) return false
  return same(got, want)
}

/** A 401 response when the key is wrong, else null — the first line of every sales route. */
export function denyUnlessSalesKey(req: Request): Response | null {
  return salesKeyOk(req)
    ? null
    : Response.json({ error: "unauthorized" }, { status: 401 })
}

export const hookToken = () =>
  createHash("sha256")
    .update(`sales-hook:${secret()}`)
    .digest("hex")
    .slice(0, 32)

export function hookTokenOk(token: string): boolean {
  if (!secret()) return false
  return same(token, hookToken())
}

/** Where Evolution posts this instance's events. */
export function hookUrl(): string | null {
  const base = (
    process.env.SALES_LINE_HOOK_BASE ||
    // The public origin Evolution can reach — what the schools' own WhatsApp lines use.
    process.env.WHATSAPP_WEBHOOK_BASE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "")
  if (!base || !secret()) return null
  return `${base}/api/whatsapp/sales/${hookToken()}`
}
