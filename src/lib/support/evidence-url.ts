// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { getSignedReadUrl } from "@/lib/s3"

/** Evidence links the engine Mac may follow: presigned GET, 15 minutes. */
const EVIDENCE_URL_TTL_SECONDS = 15 * 60

/**
 * Each stored attachment ({kind,key,mime,size}) gains a presigned `url`
 * (empty when the key is missing or signing is unavailable). Legacy rows
 * without a key pass through with url "".
 */
export async function withEvidenceUrls(raw: unknown) {
  if (!Array.isArray(raw)) return []
  return Promise.all(
    raw.map(async (a) => {
      const att = (a ?? {}) as Record<string, unknown>
      const key = typeof att.key === "string" ? att.key : ""
      const url = key
        ? ((await getSignedReadUrl(key, EVIDENCE_URL_TTL_SECONDS, {
            contentType: typeof att.mime === "string" ? att.mime : undefined,
          })) ?? "")
        : ""
      return {
        kind: att.kind,
        key,
        mime: att.mime,
        size: att.size,
        url,
      }
    })
  )
}
