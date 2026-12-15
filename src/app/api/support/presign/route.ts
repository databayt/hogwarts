// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Presigned PUT for feedback evidence (screenshots, recordings, voice notes).
 *
 *   POST { filename, contentType, size }  → { presignedUrl, key, expiresIn }
 *
 * Signed-in users only — anonymous reports stay text-only (401). The URL
 * comes from the shared report service (POST /v1/uploads/ticket): the file
 * lands in its private store under `uploads/hogwarts/` and rides the report as
 * `evidence`. When the service is not configured or refuses, the object lands
 * under the private `support/` prefix of our own bucket as before, and the
 * engine reads it through /api/support/inbox (presigned GET). No public URL is
 * ever returned.
 */

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/auth"

import { rateLimit } from "@/lib/rate-limit"
import { requestUploadTicket } from "@/lib/report-service/ticket"
import { getTenantContext } from "@/lib/tenant-context"
import { presignUpload, supportEvidenceCap } from "@/lib/upload/presign"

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
      /** "s3": the browser could not use the service's URL; use our bucket. */
      store?: unknown
    }
    const contentType =
      typeof body.contentType === "string" ? body.contentType : ""
    const size = typeof body.size === "number" ? body.size : 0
    // The service decides what it accepts; this only keeps an obviously
    // oversized or malformed ask from costing a round trip.
    if (
      body.store !== "s3" &&
      contentType &&
      Number.isInteger(size) &&
      size > 0 &&
      size <= supportEvidenceCap(contentType).maxBytes
    ) {
      const ticket = await requestUploadTicket(
        { contentType, size },
        { ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() }
      )
      if (ticket.ok) {
        return NextResponse.json({
          presignedUrl: ticket.presignedUrl,
          key: ticket.key,
          expiresIn: ticket.expiresIn,
        })
      }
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
