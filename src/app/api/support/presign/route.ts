// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Presigned PUT for feedback evidence (screenshots, recordings, voice notes).
 *
 *   POST { filename, contentType, size }  → { presignedUrl, key, expiresIn }
 *
 * Signed-in users only — anonymous reports stay text-only (401). The object
 * lands under the private `support/` prefix and no public URL is returned:
 * the engine reads it later through /api/support/inbox (presigned GET).
 */

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/auth"

import { rateLimit } from "@/lib/rate-limit"
import { getTenantContext } from "@/lib/tenant-context"
import { presignUpload } from "@/lib/upload/presign"

export const dynamic = "force-dynamic"

export async function POST(request: NextRequest) {
  try {
    const session = await auth()
    if (!session?.user) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      )
    }

    // Up to 5 files + a voice note per report; 30/min leaves headroom.
    const limited = await rateLimit(
      request,
      { windowMs: 60 * 1000, maxRequests: 30 },
      "support-presign"
    )
    if (limited) return limited

    // A platform page (no school) is allowed: the key then uses "platform".
    const { schoolId } = await getTenantContext().catch(() => ({
      schoolId: null as string | null,
    }))

    const body = (await request.json().catch(() => ({}))) as {
      filename?: unknown
      contentType?: unknown
      size?: unknown
    }
    const out = await presignUpload({
      kind: "support_evidence",
      schoolId,
      filename: body.filename,
      contentType: body.contentType,
      size: body.size,
    })
    if (!out.ok) {
      return NextResponse.json({ error: out.error }, { status: out.status })
    }
    return NextResponse.json({
      presignedUrl: out.presignedUrl,
      key: out.key,
      expiresIn: out.expiresIn,
    })
  } catch (error) {
    console.error("Support presign failed:", error)
    return NextResponse.json(
      { error: "Failed to generate upload URL" },
      { status: 500 }
    )
  }
}
