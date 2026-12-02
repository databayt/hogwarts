// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { NextRequest, NextResponse } from "next/server"

import { saveProgress } from "@/components/school-dashboard/podcast/core"
import { getWebViewer } from "@/components/school-dashboard/podcast/viewer"

/**
 * POST /api/podcast/progress  { episodeId, positionSec, completed }
 *
 * The web player's last save, sent with `navigator.sendBeacon` on `pagehide`
 * (a server action cannot ride a beacon). Cookie session, same core as the
 * action and the mobile route.
 */
export async function POST(request: NextRequest) {
  const viewer = await getWebViewer()
  if (!viewer) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 })
  let body: { episodeId?: unknown; positionSec?: unknown; completed?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "VALIDATION_ERROR" }, { status: 400 })
  }
  if (typeof body.episodeId !== "string") {
    return NextResponse.json({ error: "VALIDATION_ERROR" }, { status: 400 })
  }
  const result = await saveProgress(viewer, body.episodeId, {
    positionSec: body.positionSec,
    completed: body.completed,
  })
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.error === "NOT_FOUND" ? 404 : 400 }
    )
  }
  return NextResponse.json({ ok: true })
}
