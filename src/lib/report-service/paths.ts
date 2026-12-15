// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * A path a report may carry: pathname only. No query string, no fragment, no
 * credentials, no `;params`, and a segment that looks like a secret (a JWT, a
 * long opaque token) is replaced by `:token`. The service strips queries again
 * on its side; this keeps them from ever leaving hogwarts.
 */

const MAX = 500
const JWT = /^[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}$/
const OPAQUE = /^[A-Za-z0-9_-]{40,}$/

function maskSegment(seg: string): string {
  return JWT.test(seg) || OPAQUE.test(seg) ? ":token" : seg
}

export function safePath(raw: unknown): string {
  if (typeof raw !== "string") return ""
  const input = raw.trim()
  if (!input) return ""
  let pathname: string
  try {
    pathname = new URL(input, "http://placeholder.invalid").pathname
  } catch {
    pathname = input.split(/[?#]/)[0] ?? ""
  }
  pathname = pathname.split(";")[0] ?? ""
  if (!pathname.startsWith("/")) pathname = `/${pathname}`
  return pathname.split("/").map(maskSegment).join("/").slice(0, MAX)
}
