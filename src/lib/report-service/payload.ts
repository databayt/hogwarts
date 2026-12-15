// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { sanitizeConsoleErrors, sanitizeContext } from "./client-context"
import { serviceEvidenceKeys } from "./evidence"
import { safePath } from "./paths"
import {
  CATEGORIES,
  type ReportServiceInput,
  type ReportServiceMeta,
  type ReportServiceReporter,
} from "./types"

/** Origin + path only: a one-time token in `?token=` must never leave hogwarts. */
export function cleanPageUrl(raw: unknown): string {
  if (typeof raw !== "string") return ""
  try {
    const u = new URL(raw.trim())
    if (u.protocol !== "http:" && u.protocol !== "https:") return ""
    return `${u.protocol}//${u.host}${safePath(u.pathname)}`
  } catch {
    return ""
  }
}

function text(v: unknown, max: number): string | undefined {
  if (typeof v !== "string") return undefined
  const s = v.trim().slice(0, max)
  return s || undefined
}

/** True when the reporter attached a picture or a recording. */
export function hasVisualEvidence(attachments: unknown): boolean {
  return (
    Array.isArray(attachments) &&
    attachments.some((a) => {
      const kind = (a as { kind?: unknown } | null)?.kind
      return kind === "image" || kind === "video"
    })
  )
}

/**
 * Dialog or phone fields + who is reporting -> the body of POST /v1/reports.
 * Pure. Empty optionals are omitted; the service drops what it cannot read.
 */
export function buildServiceBody(
  input: ReportServiceInput,
  reporter: ReportServiceReporter | null,
  meta: ReportServiceMeta = {}
): Record<string, unknown> {
  const pageUrl = cleanPageUrl(input.pageUrl)
  const context = sanitizeContext(input.context, {
    surface: meta.defaultSurface,
  })
  const consoleErrors = sanitizeConsoleErrors(input.consoleErrors)
  // Evidence rides only with a signed-in reporter, as before.
  const evidence = reporter?.id ? serviceEvidenceKeys(input.attachments) : []
  const category = CATEGORIES.find((c) => c === input.category)

  const who = reporter
    ? {
        id: reporter.id,
        ...(reporter.email ? { email: reporter.email } : {}),
        ...(reporter.role ? { role: reporter.role } : {}),
      }
    : undefined

  const body: Record<string, unknown> = {
    description: String(input.description ?? "")
      .trim()
      .slice(0, 2000),
    category,
    pageUrl: pageUrl || undefined,
    route: pageUrl ? safePath(pageUrl) : undefined,
    steps: text(input.reproSteps, 1000),
    expected: text(input.expected, 500),
    actual: text(input.actual, 500),
    severityHint: ["low", "medium", "high", "critical"].includes(
      input.severityHint ?? ""
    )
      ? input.severityHint
      : undefined,
    tenantId: meta.tenantId || undefined,
    reporter: who,
    locale: text(input.locale, 20),
    dir:
      input.direction === "rtl" || input.direction === "ltr"
        ? input.direction
        : undefined,
    viewport:
      typeof input.viewport === "string" &&
      /^\d{2,5}x\d{2,5}$/.test(input.viewport)
        ? input.viewport
        : undefined,
    userAgent: text(input.browser, 500),
    appVersion: context.build,
    consoleErrors: consoleErrors.length ? consoleErrors : undefined,
    evidence: evidence.length ? evidence : undefined,
    context: Object.keys(context).length ? context : undefined,
    turnstileToken: reporter?.id ? undefined : text(input.captchaToken, 2048),
  }
  return Object.fromEntries(
    Object.entries(body).filter(([, v]) => v !== undefined && v !== "")
  )
}
