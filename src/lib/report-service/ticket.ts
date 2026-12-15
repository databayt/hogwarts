// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import "server-only"

import { readServiceEnv, serviceHeaders, type ServiceEnv } from "./config"
import { isServiceEvidenceKey } from "./evidence"

export const TICKET_TIMEOUT_MS = 5_000

export type TicketResult =
  | { ok: true; presignedUrl: string; key: string; expiresIn: number }
  | { ok: false }

/**
 * POST /v1/uploads/ticket {contentType, size}. `{ok:false}` for anything but a
 * usable ticket (not configured, refused, down, a key that is not ours), so the
 * caller falls back to the S3 presign. Never throws.
 */
export async function requestUploadTicket(
  file: { contentType: string; size: number },
  opts: { env?: ServiceEnv | null; fetchImpl?: typeof fetch; ip?: string } = {}
): Promise<TicketResult> {
  try {
    const env = opts.env === undefined ? readServiceEnv() : opts.env
    if (!env) return { ok: false }
    const res = await (opts.fetchImpl ?? fetch)(
      `${env.url}/v1/uploads/ticket`,
      {
        method: "POST",
        headers: serviceHeaders(env, { json: true, ip: opts.ip }),
        body: JSON.stringify(file),
        cache: "no-store",
        signal: AbortSignal.timeout(TICKET_TIMEOUT_MS),
      }
    )
    if (!res.ok) return { ok: false }
    const data = (await res.json()) as {
      url?: unknown
      key?: unknown
      expiresIn?: unknown
    }
    if (
      typeof data.url !== "string" ||
      !data.url ||
      !isServiceEvidenceKey(data.key)
    ) {
      return { ok: false }
    }
    return {
      ok: true,
      presignedUrl: data.url,
      key: data.key,
      expiresIn: typeof data.expiresIn === "number" ? data.expiresIn : 900,
    }
  } catch {
    return { ok: false }
  }
}
