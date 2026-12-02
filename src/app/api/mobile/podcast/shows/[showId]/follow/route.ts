// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { NextRequest } from "next/server"

import { core, podcastRoute, readJson } from "../../../lib"

/** POST /api/mobile/podcast/shows/:showId/follow  { follow } → { isFollowing }. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ showId: string }> }
) {
  const { showId } = await params
  const body = await readJson(request)
  return podcastRoute(request, (viewer) => core.setFollow(viewer, showId, body))
}
