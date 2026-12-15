// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import "server-only"

import { isSupportEvidenceKey } from "@/lib/support/evidence"
import type { SupportAttachment } from "@/lib/support/evidence"
import { recordSupportItem } from "@/lib/support/inbox"

import type {
  ReportServiceInput,
  ReportServiceReporter,
  SendOutcome,
} from "./types"

/** Attachments for the inbox: only keys the S3 inbox can sign (`support/...`). Service keys live on the issue. */
function inboxAttachments(raw: unknown): SupportAttachment[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (a): a is SupportAttachment =>
        !!a && isSupportEvidenceKey((a as { key?: unknown }).key)
    )
    .slice(0, 5)
}

/**
 * The SupportItem exists only to deliver the approved reply to the reporter,
 * so it is written when a GitHub issue exists (as the old pipeline did for a
 * filed report), keyed `issue:<n>` exactly as before. `received` answers (a
 * reject cannot be told from them) get no row. Never throws.
 */
export async function recordFiledReport(args: {
  outcome: Extract<SendOutcome, { ok: true }>
  input: ReportServiceInput
  reporter: ReportServiceReporter | null
  tenantId: string | null
}): Promise<void> {
  const { outcome, input, reporter, tenantId } = args
  if (outcome.status !== "filed" || !outcome.issue) return
  await recordSupportItem({
    door: "REPORT",
    sourceRef: `issue:${outcome.issue.number}`,
    issueNumber: outcome.issue.number,
    text: input.description,
    schoolId: tenantId,
    senderRole: reporter?.role ?? null,
    userId: reporter?.id ?? null,
    lang: input.direction === "rtl" ? "ar" : input.direction ? "en" : null,
    attachments: reporter ? inboxAttachments(input.attachments) : [],
  })
}
