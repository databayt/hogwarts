// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Where a playable URL comes from.
 *
 * The upload bucket refuses anonymous reads (see `@/lib/s3`), so a stored
 * object key is signed at READ time — in this mapper, per viewer, after the
 * viewer has been authorised. A public CDN URL was rejected for that reason:
 * it would make every episode and cover world-readable, and `cdn.databayt.org`
 * is the curated-media lane, never a user-upload one (`@/lib/cdn`).
 *
 * The TTL is 48 h: well past a 4-hour listen (a signed URL is checked when the
 * request STARTS, so a long stream survives expiry) and past a phone that was
 * left paused overnight. SigV4 allows up to 7 days; shorter keeps a URL lifted
 * out of devtools from living long. S3 honours HTTP range requests on a
 * presigned URL, which `<audio>` and ExoPlayer need to seek.
 */

import { getSignedReadUrl } from "@/lib/s3"

export const MEDIA_URL_TTL_SECONDS = 48 * 60 * 60

/** Key prefix every upload of this block lives under: `podcast/<schoolId>/…`. */
export function mediaPrefix(schoolId: string) {
  return `podcast/${schoolId}/media/`
}
export function coverPrefix(schoolId: string) {
  return `podcast/${schoolId}/cover/`
}

/** A bare storage key (not a URL, not a site-relative path). */
export function isStorageKey(value: string | null | undefined): boolean {
  return !!value && !/^https?:\/\//i.test(value) && !value.startsWith("/")
}

/** A playable URL for an episode: sign the key, else pass the URL through. */
export async function resolveMediaUrl(row: {
  mediaKey: string | null
  mediaUrl: string
}): Promise<string> {
  if (row.mediaKey) {
    const signed = await getSignedReadUrl(row.mediaKey, MEDIA_URL_TTL_SECONDS, {
      inline: true,
    })
    if (signed) return signed
  }
  return row.mediaUrl
}

/** A displayable cover: sign a key, pass an https URL or a /path through. */
export async function resolveCoverUrl(
  value: string | null | undefined
): Promise<string | null> {
  if (!value) return null
  if (!isStorageKey(value)) return value
  return getSignedReadUrl(value, MEDIA_URL_TTL_SECONDS, { inline: true })
}
