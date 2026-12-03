// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { NextRequest } from "next/server"

import { core, magazineRoute, readJson } from "../../../lib"

/** POST /api/mobile/magazine/issues/:issueId/read  { lastPage } → { ok: true }. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ issueId: string }> }
) {
  const { issueId } = await params
  const body = await readJson(request)
  return magazineRoute(request, (viewer) =>
    core.saveRead(viewer, issueId, body)
  )
}
