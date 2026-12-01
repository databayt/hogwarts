// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { NextResponse, type NextRequest } from "next/server"

import { recordConnectionTrace } from "@/components/school-dashboard/live/actions/connection-trace"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const NO_STORE = { "Cache-Control": "no-store" }

/**
 * POST /api/live/connection-trace  { sessionId, events }
 *
 * The room's connection trace, as a route handler and NOT a server action:
 * an action that calls `auth()` makes Next ship a full RSC re-render of the
 * current page (~1 MB) with the response, and the trace flushes every 20 s
 * for the length of the class. As a POST it is a tiny JSON body.
 *
 * It calls the action's own function, so validation, the seat check (the
 * caller holds a seat in THIS tenant's class), the per-seat row cap and the
 * tenant scoping are the same code, not a copy of it.
 */
export async function POST(req: NextRequest) {
  let body: { sessionId?: unknown; events?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid JSON", code: "BAD_REQUEST" },
      { status: 400, headers: NO_STORE }
    )
  }

  const result = await recordConnectionTrace({
    sessionId: body?.sessionId as string,
    events: body?.events,
  })

  if (result && "success" in result && result.success) {
    return NextResponse.json(result, { headers: NO_STORE })
  }
  const code = (result as { error?: string } | undefined)?.error
  const status =
    code === "NOT_AUTHENTICATED" || code === "MISSING_SCHOOL"
      ? 401
      : code === "UNAUTHORIZED"
        ? 403
        : 400
  return NextResponse.json(result ?? { success: false }, {
    status,
    headers: NO_STORE,
  })
}
