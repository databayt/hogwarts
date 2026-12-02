// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { NextRequest } from "next/server"

import { core, podcastRoute } from "../../lib"

/** GET /api/mobile/podcast/episodes/:episodeId → { episode, show }. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ episodeId: string }> }
) {
  const { episodeId } = await params
  return podcastRoute(request, (viewer, lang) =>
    core.readEpisode(viewer, episodeId, lang)
  )
}
