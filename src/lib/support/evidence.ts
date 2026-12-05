// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Support evidence attachments — the shape stored on SupportItem.attachments.
 *
 * Pure (zod only) so the report schema, the pipeline, the inbox writer and the
 * tests can all import it. Only the bucket KEY is stored, never a URL: the
 * engine inbox route mints a 15-minute presigned GET per read, and the public
 * GitHub issue never sees a key (see buildBody in the report pipeline).
 */

import { z } from "zod"

export const EVIDENCE_PREFIX = "support/"
export const MAX_EVIDENCE_ATTACHMENTS = 5

/** `support/<schoolId|platform>/<yyyy-mm>/<name>` — no traversal, no extras. */
const KEY_RE =
  /^support\/[A-Za-z0-9_-]{1,64}\/\d{4}-\d{2}\/[A-Za-z0-9._-]{1,128}$/

export function isSupportEvidenceKey(key: unknown): key is string {
  return typeof key === "string" && KEY_RE.test(key) && !key.includes("..")
}

export const attachmentSchema = z.object({
  kind: z.enum(["image", "audio", "video", "file"]),
  key: z.string().refine(isSupportEvidenceKey, "bad evidence key"),
  mime: z.string().max(100),
  size: z.number().int().min(0),
})
export type SupportAttachment = z.infer<typeof attachmentSchema>

/** What a report may carry: at most five, every key under `support/`. */
export const reportAttachmentsSchema = z
  .array(attachmentSchema)
  .max(MAX_EVIDENCE_ATTACHMENTS)
