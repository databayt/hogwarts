// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { after, NextResponse, type NextRequest } from "next/server"

import {
  cloudConfig,
  eventsFromCloud,
  signatureOk,
} from "@/lib/sales-line/cloud"
import { handleCloudDelivery } from "@/components/sales-agent/inbound"

/**
 * Meta's webhook for the official sales number. GET is Meta's one-time check of
 * the verify token; POST is a delivery, taken only with a valid signature over
 * the raw body. It answers at once and works in `after`, like the old line.
 * With no META_WA_* values set, the address does not exist.
 */
export const dynamic = "force-dynamic"

const MAX_BODY = 3 * 1024 * 1024

export async function GET(request: NextRequest) {
  const c = cloudConfig()
  const q = request.nextUrl.searchParams
  if (
    !c ||
    q.get("hub.mode") !== "subscribe" ||
    q.get("hub.verify_token") !== c.verifyToken
  )
    return new NextResponse(null, { status: 404 })
  return new NextResponse(q.get("hub.challenge") ?? "", {
    headers: { "content-type": "text/plain" },
  })
}

export async function POST(request: NextRequest) {
  if (!cloudConfig()) return new NextResponse(null, { status: 404 })
  const raw = Buffer.from(await request.arrayBuffer())
  if (raw.length > MAX_BODY) return new NextResponse(null, { status: 413 })
  if (!signatureOk(raw, request.headers.get("x-hub-signature-256")))
    return new NextResponse(null, { status: 401 })
  let payload: unknown
  try {
    payload = JSON.parse(raw.toString("utf8"))
  } catch {
    return NextResponse.json({ ok: true })
  }
  const events = eventsFromCloud(payload)
  if (events.messages.length || events.updates.length)
    after(() => handleCloudDelivery(events))
  return NextResponse.json({ ok: true })
}
