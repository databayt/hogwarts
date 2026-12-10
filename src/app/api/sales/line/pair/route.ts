// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { NextResponse } from "next/server"

import { denyUnlessSalesKey, hookUrl } from "@/lib/sales-line/auth"
import { lineState, pairLine } from "@/lib/sales-line/evolution"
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

/**
 * Create the Evolution instance when it is missing, point its webhook at
 * /api/whatsapp/sales/<token> (MESSAGES_UPSERT + MESSAGES_UPDATE), and return the
 * QR to scan — or, with body {number}, an 8-character pairing code. Safe to call
 * again: an instance that is already open is left alone.
 */
export async function POST(req: Request) {
  const denied = denyUnlessSalesKey(req)
  if (denied) return denied
  const url = hookUrl()
  if (!url)
    return NextResponse.json({ error: "hook_url_unset" }, { status: 500 })
  const body = (await req.json().catch(() => null)) as {
    number?: unknown
  } | null
  const number = typeof body?.number === "string" ? body.number : undefined
  const line = await getLine()
  try {
    const r = await pairLine(line.instance, url, number)
    return NextResponse.json({
      state: r.state,
      qrBase64: r.qrBase64,
      pairingCode: r.pairingCode,
    })
  } catch (err) {
    console.error("[sales-line] pair failed", (err as Error).message)
    return NextResponse.json({ error: "line_down" }, { status: 503 })
  }
}
