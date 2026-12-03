// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { NextRequest } from "next/server"

import { core, magazineRoute } from "../../lib"

/** GET /api/mobile/magazine/issues/:issueId → { issue: IssueDetail }. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ issueId: string }> }
) {
  const { issueId } = await params
  return magazineRoute(request, async (viewer) => {
    const res = await core.readIssue(viewer, issueId)
    return res.ok ? { ok: true, data: { issue: res.data } } : res
  })
}
