// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Where a displayable URL comes from. Same rule as the podcast: the upload
 * bucket refuses anonymous reads (`@/lib/s3`), so a stored object key is signed
 * at READ time, after the viewer is authorised. Page images are school content,
 * never a public CDN URL.
 *
 * 48 h: an issue is read over a few evenings; a page open in a tab or app
 * overnight keeps loading. The viewer re-fetches the issue for fresh URLs.
 */

import { getSignedReadUrl } from "@/lib/s3"

export const MEDIA_URL_TTL_SECONDS = 48 * 60 * 60

/** Key prefix every upload of one issue lives under. */
export function issuePrefix(schoolId: string, issueId: string) {
  return `magazine/${schoolId}/${issueId}/`
}
export const pagePrefix = (schoolId: string, issueId: string) =>
  `${issuePrefix(schoolId, issueId)}pages/`
export const coverPrefix = (schoolId: string, issueId: string) =>
  `${issuePrefix(schoolId, issueId)}cover/`
export const pdfPrefix = (schoolId: string, issueId: string) =>
  `${issuePrefix(schoolId, issueId)}pdf/`

/** A bare storage key (not a URL, not a site-relative path). */
export function isStorageKey(value: string | null | undefined): boolean {
  return !!value && !/^https?:\/\//i.test(value) && !value.startsWith("/")
}

/** A client-supplied key must sit under THIS school's and issue's prefix. */
export function isKeyUnderIssue(
  key: string,
  schoolId: string,
  issueId: string
): boolean {
  return key.startsWith(issuePrefix(schoolId, issueId)) && !key.includes("..")
}

/** A displayable image: sign the key, else pass an https URL / path through. */
export async function resolveImageUrl(row: {
  key?: string | null
  url?: string | null
}): Promise<string | null> {
  if (row.key) {
    const signed = await getSignedReadUrl(row.key, MEDIA_URL_TTL_SECONDS, {
      inline: true,
    })
    if (signed) return signed
  }
  return row.url ?? null
}

/** The original PDF as a signed attachment URL. */
export async function resolvePdfUrl(
  key: string | null | undefined,
  number: number
): Promise<string | null> {
  if (!key) return null
  return getSignedReadUrl(key, MEDIA_URL_TTL_SECONDS, {
    downloadFilename: `magazine-${number}.pdf`,
    contentType: "application/pdf",
  })
}
