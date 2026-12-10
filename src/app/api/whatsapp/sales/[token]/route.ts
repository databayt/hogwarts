// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { after, NextResponse, type NextRequest } from "next/server"

import { hookTokenOk } from "@/lib/sales-line/auth"
import { DEFAULT_INSTANCE } from "@/lib/sales-line/evolution"
import { getLine } from "@/lib/sales-line/store"
import { handleDelivery } from "@/components/sales-agent/inbound"

/**
 * The sales line's webhook: Evolution posts each MESSAGES_UPSERT / MESSAGES_UPDATE
 * here (set by POST /api/sales/line/pair). The path token comes from
 * SALES_LINE_SECRET (auth.ts hookToken); a wrong one is a 404, not a hint.
 * The bridge is answered at once — the agent's turn takes seconds, and a burst
 * waits ~20 s for the chat to go quiet — so the work runs in `after`.
 */
export const dynamic = "force-dynamic"

const MAX_BODY = 512 * 1024

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params
  if (!hookTokenOk(token)) return new NextResponse(null, { status: 404 })
  const raw = await request.text()
  if (raw.length > MAX_BODY) return new NextResponse(null, { status: 413 })
  let payload: unknown
  try {
    payload = JSON.parse(raw)
  } catch {
    return NextResponse.json({ ok: true })
  }
  // The bridge is shared with every school's own line: an event for another instance is not ours.
  const instance = (payload as { instance?: unknown })?.instance
  const ours = (await getLine().catch(() => null))?.instance ?? DEFAULT_INSTANCE
  if (typeof instance === "string" && instance && instance !== ours)
    return NextResponse.json({ ok: true })
  after(async () => {
    await handleDelivery(payload)
  })
  return NextResponse.json({ ok: true })
}
