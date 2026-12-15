// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import "server-only"

import { readServiceEnv, serviceHeaders, type ServiceEnv } from "./config"
import { buildServiceBody } from "./payload"
import type {
  ReportServiceInput,
  ReportServiceMeta,
  ReportServiceReporter,
  SendOutcome,
} from "./types"

export const SEND_TIMEOUT_MS = 8_000

export interface SendOptions extends ReportServiceMeta {
  env?: ServiceEnv | null
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

/**
 * POST /v1/reports. Never throws: every failure is a value, so the caller can
 * fall back to the old pipeline without a try/catch. Only a 422 (the body
 * itself is refused) is `invalid`; a 401/403 is an integration error, loud in
 * the server log and `unavailable` to the caller, so the report still lands.
 */
export async function sendReport(
  input: ReportServiceInput,
  reporter: ReportServiceReporter | null,
  opts: SendOptions = {}
): Promise<SendOutcome> {
  try {
    const env = opts.env === undefined ? readServiceEnv() : opts.env
    if (!env) return { ok: false, reason: "unconfigured" }

    const body = buildServiceBody(input, reporter, opts)
    const res = await (opts.fetchImpl ?? fetch)(`${env.url}/v1/reports`, {
      method: "POST",
      headers: serviceHeaders(env, { json: true, ip: opts.ip }),
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(opts.timeoutMs ?? SEND_TIMEOUT_MS),
    })

    if (res.status === 422) return { ok: false, reason: "invalid" }
    if (res.status === 401 || res.status === 403) {
      console.error(
        `[report-service] credentials or origin rejected (${res.status}); falling back`
      )
    }
    if (!res.ok) return { ok: false, reason: "unavailable" }

    const data = (await res.json()) as {
      ref?: unknown
      status?: unknown
      issue?: { number?: unknown; url?: unknown }
    }
    if (typeof data.ref !== "string" || !data.ref) {
      return { ok: false, reason: "unavailable" }
    }
    // Only a real issue number is ever shown as one.
    const issue =
      data.status === "filed" &&
      typeof data.issue?.number === "number" &&
      typeof data.issue.url === "string"
        ? { number: data.issue.number, url: data.issue.url }
        : undefined
    return {
      ok: true,
      ref: data.ref,
      status: issue ? "filed" : "received",
      ...(issue ? { issue } : {}),
    }
  } catch (error) {
    console.error(
      "[report-service] send failed:",
      error instanceof Error ? error.name : "unknown"
    )
    return { ok: false, reason: "unavailable" }
  }
}
