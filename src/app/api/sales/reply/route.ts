// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { NextResponse } from "next/server"
import { z } from "zod"

import { db } from "@/lib/db"
import { denyUnlessSalesKey } from "@/lib/sales-line/auth"
import { ReplyRefusedError, sendReply } from "@/lib/sales-line/cloud"
import { recordOut } from "@/lib/sales-line/store"

export const dynamic = "force-dynamic"

const Body = z.object({
  chatId: z.string().min(1),
  text: z.string().trim().min(1).max(4096),
})

/**
 * A person's answer in a chat. On the official API there is no phone to type on,
 * so this is how someone replies. The chat becomes theirs and the agent stops.
 * The same limits hold: 409 with the reason when the person has not written in
 * the last 24 hours, asked us to stop, or the free replies are used up.
 */
export async function POST(req: Request) {
  const denied = denyUnlessSalesKey(req)
  if (denied) return denied
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success)
    return NextResponse.json({ error: "bad_body" }, { status: 400 })
  const { chatId, text } = parsed.data
  const chat = await db.salesChat.findUnique({ where: { id: chatId } })
  if (!chat) return NextResponse.json({ error: "not_found" }, { status: 404 })
  let id: string
  try {
    id = (await sendReply(chat, text)).id
  } catch (err) {
    if (err instanceof ReplyRefusedError)
      return NextResponse.json({ error: err.reason }, { status: 409 })
    console.error("[sales-line] person reply failed", (err as Error).message)
    return NextResponse.json({ error: "line_down" }, { status: 503 })
  }
  await recordOut({ chatId, evolutionId: id, text, by: "human" })
  if (chat.mode !== "human")
    await db.salesChat.update({
      where: { id: chatId },
      data: { mode: "human" },
    })
  return NextResponse.json({ messageId: id })
}
