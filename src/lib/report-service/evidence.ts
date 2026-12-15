// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Evidence keys. The service accepts only keys it minted for this app
 * (`uploads/hogwarts/...`) and answers 400 on any other, so keys from the S3
 * fallback (`support/...`) are never sent as `evidence`; they stay on the
 * SupportItem as before.
 */

export const SERVICE_EVIDENCE_PREFIX = "uploads/hogwarts/"
export const MAX_SERVICE_EVIDENCE = 5

const SERVICE_KEY = /^uploads\/hogwarts\/[A-Za-z0-9._/-]{1,200}$/

export function isServiceEvidenceKey(key: unknown): key is string {
  return typeof key === "string" && SERVICE_KEY.test(key) && !key.includes("..")
}

/** Accepts `{key}` objects or bare strings; keeps service keys only, deduped, at most five. */
export function serviceEvidenceKeys(attachments: unknown): string[] {
  if (!Array.isArray(attachments)) return []
  const keys = attachments.map((a) =>
    typeof a === "string" ? a : (a as { key?: unknown } | null)?.key
  )
  return [...new Set(keys.filter(isServiceEvidenceKey))].slice(
    0,
    MAX_SERVICE_EVIDENCE
  )
}
