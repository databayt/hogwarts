// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import "server-only"

import { sendReport } from "./client"
import { recordFiledReport } from "./inbox"
import type {
  ReportServiceInput,
  ReportServiceMeta,
  ReportServiceReporter,
  SendOutcome,
} from "./types"

export type SubmitResult<T> =
  | { via: "service"; ref: string; issueNumber?: number }
  | { via: "invalid" }
  | { via: "fallback"; result: T }

export interface SubmitDeps {
  send?: typeof sendReport
  record?: typeof recordFiledReport
}

/**
 * One report, one road. The service takes it, or (not configured, down, slow,
 * refused) `fallback` runs hogwarts's own pipeline: never both, never neither.
 * A 422 means the body is not a report at all, so it ends there.
 */
export async function submitReport<T>(
  args: {
    input: ReportServiceInput
    reporter: ReportServiceReporter | null
    meta: ReportServiceMeta
    fallback: () => Promise<T>
  },
  deps: SubmitDeps = {}
): Promise<SubmitResult<T>> {
  const send = deps.send ?? sendReport
  const record = deps.record ?? recordFiledReport

  let out: SendOutcome
  try {
    out = await send(args.input, args.reporter, args.meta)
  } catch {
    out = { ok: false, reason: "unavailable" }
  }

  if (out.ok) {
    // The service owns the report now. Whatever happens next cannot reopen the fallback.
    try {
      await record({
        outcome: out,
        input: args.input,
        reporter: args.reporter,
        tenantId: args.meta.tenantId ?? null,
      })
    } catch (error) {
      console.warn("[report-service] support inbox write failed:", error)
    }
    return {
      via: "service",
      ref: out.ref,
      ...(out.issue ? { issueNumber: out.issue.number } : {}),
    }
  }
  if (out.reason === "invalid") return { via: "invalid" }
  return { via: "fallback", result: await args.fallback() }
}
