// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { NextRequest } from "next/server"

import { core, podcastRoute, readJson } from "../../../lib"

/** POST /api/mobile/podcast/episodes/:episodeId/progress  { positionSec, completed } → { ok: true }. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ episodeId: string }> }
) {
  const { episodeId } = await params
  const body = await readJson(request)
  return podcastRoute(request, (viewer) =>
    core.saveProgress(viewer, episodeId, body)
  )
}
