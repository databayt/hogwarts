// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { NextRequest } from "next/server"

import { core, magazineRoute } from "./lib"

/** GET /api/mobile/magazine → { issues: IssueSummary[] } — published, newest first. */
export async function GET(request: NextRequest) {
  return magazineRoute(request, async (viewer) => {
    const res = await core.readIssues(viewer)
    return res.ok ? { ok: true, data: { issues: res.data } } : res
  })
}
