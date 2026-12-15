// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
"use server"

/**
 * Report-issue server action.
 *
 * The report goes to the shared report service (report.databayt.org), which
 * owns scoring, triage, de-duplication and the GitHub issue. When the service
 * is not configured, is down, or is slow, the report runs through hogwarts's
 * own pipeline instead (`@/lib/report`, kept for one clean week): one report,
 * one road, never both. The client receives the same symmetric shape either
 * way, so a spammer cannot probe the filters.
 */
import { headers } from "next/headers"
import { auth } from "@/auth"

import { runReportPipeline } from "@/lib/report"
import { submitReport } from "@/lib/report-service/submit"
import { hogwartsReportAdapter } from "@/lib/report/adapter"
import { sanitizePageUrl } from "@/lib/report/sanitize"
import { isSupportEvidenceKey } from "@/lib/support/evidence"
import type {
  ReportIssueSubmitInput,
  ReportIssueSubmitResult,
} from "@/components/report-issue/dialog"

async function clientIp(): Promise<string> {
  try {
    const h = await headers()
    // Cloudflare's own header first: the visitor can write x-forwarded-for.
    const cf = h.get("cf-connecting-ip")?.trim()
    if (cf) return cf
    const fwd = h.get("x-forwarded-for")
    if (fwd) return fwd.split(",")[0]!.trim()
    return h.get("x-real-ip") || "0.0.0.0"
  } catch {
    return "0.0.0.0"
  }
}

export async function reportIssue(
  data: ReportIssueSubmitInput
): Promise<ReportIssueSubmitResult> {
  const ip = await clientIp()
  // Origin and path only: the query string can carry a one-time token.
  const pageUrl = sanitizePageUrl(data.pageUrl)

  const session = await auth().catch(() => null)
  const user = session?.user as
    | {
        id?: string
        email?: string | null
        role?: string
        schoolId?: string | null
      }
    | undefined
  const reporter = user?.id
    ? { id: user.id, email: user.email, role: user.role }
    : null

  const out = await submitReport({
    input: {
      description: data.description,
      pageUrl,
      category: data.category,
      reproSteps: data.reproSteps,
      expected: data.expected,
      actual: data.actual,
      severityHint: data.severityHint,
      viewport: data.viewport,
      direction: data.direction,
      browser: data.browser,
      locale: data.locale,
      captchaToken: data.captchaToken,
      attachments: data.attachments,
      context: data.context,
      consoleErrors: data.consoleErrors,
    },
    reporter,
    meta: { ip, tenantId: user?.schoolId ?? null },
    fallback: async () => {
      const result = await runReportPipeline(
        {
          description: data.description,
          pageUrl,
          category: data.category ?? "other",
          reproSteps: data.reproSteps,
          expected: data.expected,
          actual: data.actual,
          severityHint: data.severityHint,
          viewport: data.viewport,
          direction: data.direction,
          browser: data.browser,
          hasScreenshot: data.hasScreenshot,
          captchaToken: data.captchaToken,
          // The old pipeline only knows `support/` keys.
          attachments: data.attachments?.filter((a) =>
            isSupportEvidenceKey(a.key)
          ),
        },
        hogwartsReportAdapter,
        { ip }
      )
      if (
        result.ok &&
        result.bucket === "verified-report" &&
        result.issueNumber
      ) {
        return { ok: true, issueNumber: result.issueNumber } as const
      }
      return result.ok ? ({ ok: true } as const) : ({ ok: false } as const)
    },
  })

  if (out.via === "service") {
    return out.issueNumber
      ? { ok: true, issueNumber: out.issueNumber }
      : { ok: true }
  }
  if (out.via === "fallback") return out.result
  return { ok: false }
}
