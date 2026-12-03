// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/** The object key behind a stored proof URL (CDN- or S3-shaped). */
export function proofKeyFromUrl(url: string): string | null {
  try {
    const key = decodeURIComponent(new URL(url).pathname.replace(/^\/+/, ""))
    return key.startsWith("payment-proof/") ? key : null
  } catch {
    return null
  }
}
