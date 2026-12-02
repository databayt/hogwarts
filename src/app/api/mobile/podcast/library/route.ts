// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { NextRequest } from "next/server"

import { core, podcastRoute } from "../lib"

/** GET /api/mobile/podcast/library → { shows, inProgress }. */
export async function GET(request: NextRequest) {
  return podcastRoute(request, (viewer, lang) => core.readLibrary(viewer, lang))
}
