// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { NextRequest, NextResponse } from "next/server"

import { runReportPipeline } from "@/lib/report"
import { submitReport } from "@/lib/report-service/submit"
import { hogwartsReportAdapterFor } from "@/lib/report/adapter"
import { sanitizePageUrl } from "@/lib/report/sanitize"
import { isSupportEvidenceKey } from "@/lib/support/evidence"

import { authenticate, isAuthError } from "../lib/authenticate"

/**
 * "Report an issue" from the phone — the web's footer link, whose server
 * action is `reportIssue`.
 *
 * The report goes to the shared report service; if that is not configured or
 * fails, hogwarts's own pipeline takes it (one road per report, never both).
 * The same fields, either way: the description, the page it was
 * seen on (the web URL of the screen, so a report lands against the page a
 * browser user would name), the viewport, the direction and the client. The
 * one difference is who is reporting: the web reads that from its session,
 * and this route hands the pipeline the user the bearer token proved, via
 * `hogwartsReportAdapterFor`. Scoring, limits and the human gate after it are
 * untouched.
 *
 * POST /api/mobile/report
 * Body: { description, page_url, viewport, direction: "ltr"|"rtl", client,
 *         context?: { surface, build, os, deviceModel, screen, ... },
 *         console_errors?: string[], attachments?: [{ key }] }
 * `context` and what follows it are optional: today's body still works.
 * Without `context.surface` the surface is "android".
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await authenticate(request)
    if (isAuthError(auth)) return auth

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== "object") {
      return NextResponse.json({ ok: false }, { status: 400 })
    }

    const ip =
      request.headers.get("cf-connecting-ip") ||
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "0.0.0.0"

    const pageUrl = sanitizePageUrl(String(body.page_url ?? ""))
    const direction = body.direction === "rtl" ? "rtl" : "ltr"
    const viewport = String(body.viewport ?? "0x0")
    const client = String(body.client ?? "hogwarts-android")

    const out = await submitReport({
      input: {
        description: String(body.description ?? ""),
        pageUrl,
        viewport,
        direction,
        browser: client,
        attachments: body.attachments,
        context: body.context,
        consoleErrors: body.console_errors,
      },
      reporter: { id: auth.userId, email: auth.email, role: auth.role },
      meta: { ip, tenantId: auth.schoolId, defaultSurface: "android" },
      fallback: () =>
        runReportPipeline(
          {
            description: String(body.description ?? ""),
            pageUrl,
            category: "other",
            viewport,
            direction,
            browser: client,
            hasScreenshot: false,
            attachments: Array.isArray(body.attachments)
              ? body.attachments.filter((a: { key?: unknown } | null) =>
                  isSupportEvidenceKey(a?.key)
                )
              : undefined,
          },
          hogwartsReportAdapterFor({
            id: auth.userId,
            role: auth.role,
            email: auth.email ?? null,
          }),
          { ip }
        ),
    })

    // As `reportIssue` answers the dialog: an issue number only when one
    // exists, and nothing that tells a prober why a report was dropped.
    if (out.via === "service") {
      return NextResponse.json(
        out.issueNumber
          ? { ok: true, issue_number: out.issueNumber }
          : { ok: true }
      )
    }
    if (out.via === "fallback") {
      const result = out.result
      if (
        result.ok &&
        result.bucket === "verified-report" &&
        result.issueNumber
      ) {
        return NextResponse.json({ ok: true, issue_number: result.issueNumber })
      }
      return NextResponse.json({ ok: result.ok })
    }
    return NextResponse.json({ ok: false })
  } catch (error) {
    console.error("[mobile/report] POST failed:", error)
    return NextResponse.json({ ok: false }, { status: 500 })
  }
}
