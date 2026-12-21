// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { NextResponse } from "next/server"
import { z } from "zod"

import { db } from "@/lib/db"
import { denyUnlessSalesKey } from "@/lib/sales-line/auth"
import {
  isBadNumber,
  LineClosedError,
  sendLineText,
} from "@/lib/sales-line/evolution"
import { toE164 } from "@/lib/sales-line/phone"
import {
  chatForSend,
  findDuplicateTouch,
  getLine,
  recordOut,
  sentToday,
} from "@/lib/sales-line/store"
import { inSendWindow } from "@/lib/sales-line/time"

export const dynamic = "force-dynamic"

const Body = z.object({
  companyId: z.string().min(1),
  wave: z.string().min(1),
  variantId: z.string().min(1),
  touch: z.number().int().min(0),
  to: z.string().min(6),
  text: z.string().min(1).max(4096),
  bodyHash: z.string().min(1).max(128),
})

/**
 * A wave's first touch, from the funnel scripts. Gates in order: the kill
 * switch (423 paused), a stopped wave (423 wave_stopped), an opted-out number
 * (409), the same touch already sent (200, duplicate), the send window (423
 * quiet_hours) and the daily cap (429 daily_cap) — then Evolution, which down
 * is 503 line_down. Nothing here retries: the caller owns the schedule.
 */
export async function POST(req: Request) {
  const denied = denyUnlessSalesKey(req)
  if (denied) return denied
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success)
    return NextResponse.json(
      { error: "bad_body", issues: parsed.error.issues.length },
      { status: 400 }
    )
  const b = parsed.data
  const phone = toE164(b.to)
  if (!phone) return NextResponse.json({ error: "bad_number" }, { status: 422 })

  const line = await getLine()
  if (line.paused)
    return NextResponse.json({ error: "paused" }, { status: 423 })
  if (line.stoppedWaves.includes(b.wave))
    return NextResponse.json({ error: "wave_stopped" }, { status: 423 })

  const existing = await db.salesChat.findUnique({ where: { phone } })
  if (existing?.optedOut)
    return NextResponse.json({ error: "opted_out" }, { status: 409 })

  if (existing) {
    const dup = await findDuplicateTouch(existing.id, b.bodyHash, b.touch)
    if (dup)
      return NextResponse.json({ messageId: dup.evolutionId, duplicate: true })
    // A school that answered is in a conversation: the agent or a person owns
    // it now, and a scripted follow-up on top of their reply reads as a bot.
    const replied = await db.salesMessage.count({
      where: { chatId: existing.id, direction: "in" },
    })
    if (replied > 0)
      return NextResponse.json({ error: "replied" }, { status: 409 })
  }

  const now = new Date()
  if (!inSendWindow(now, line))
    return NextResponse.json({ error: "quiet_hours" }, { status: 423 })
  if ((await sentToday(now, line.tz)) >= line.dailyCap)
    return NextResponse.json({ error: "daily_cap" }, { status: 429 })

  let id: string
  try {
    id = (await sendLineText(line.instance, phone, b.text)).id
  } catch (err) {
    if (err instanceof LineClosedError)
      return NextResponse.json({ error: "line_closed" }, { status: 423 })
    if (isBadNumber(err))
      return NextResponse.json({ error: "bad_number" }, { status: 422 })
    console.error("[sales-line] send failed", (err as Error).message)
    return NextResponse.json({ error: "line_down" }, { status: 503 })
  }

  const chat = await chatForSend({
    phone,
    companyId: b.companyId,
    wave: b.wave,
  })
  await recordOut({
    chatId: chat.id,
    evolutionId: id,
    text: b.text,
    by: "line",
    bodyHash: b.bodyHash,
    touch: b.touch,
  })
  return NextResponse.json({ messageId: id })
}
