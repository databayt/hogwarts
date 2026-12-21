// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { NextResponse } from "next/server"

import { denyUnlessSalesKey } from "@/lib/sales-line/auth"
import { lineState } from "@/lib/sales-line/evolution"
import { getLine } from "@/lib/sales-line/store"

export const dynamic = "force-dynamic"

/** The connection state of the line's WhatsApp instance. */
export async function GET(req: Request) {
  const denied = denyUnlessSalesKey(req)
  if (denied) return denied
  const line = await getLine()
  try {
    return NextResponse.json({ state: await lineState(line.instance) })
  } catch (err) {
    console.error("[sales-line] state failed", (err as Error).message)
    return NextResponse.json({ error: "line_down" }, { status: 503 })
  }
}

/** Linking the sales number to the unofficial bridge is what got it restricted: always refused (hogwarts#643). */
export async function POST(req: Request) {
  const denied = denyUnlessSalesKey(req)
  if (denied) return denied
  return NextResponse.json({ error: "bridge_retired" }, { status: 410 })
}
