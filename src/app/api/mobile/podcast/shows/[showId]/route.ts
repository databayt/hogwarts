// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { NextRequest } from "next/server"

import { core, podcastRoute } from "../../lib"

/** GET /api/mobile/podcast/shows/:showId → { show, episodes, isFollowing }. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ showId: string }> }
) {
  const { showId } = await params
  return podcastRoute(request, (viewer, lang) =>
    core.readShow(viewer, showId, lang)
  )
}
