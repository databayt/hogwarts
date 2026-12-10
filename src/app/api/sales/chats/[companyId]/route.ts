// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { NextResponse } from "next/server"

import { db } from "@/lib/db"
import { denyUnlessSalesKey } from "@/lib/sales-line/auth"
import { maskPhone } from "@/lib/sales-line/phone"

export const dynamic = "force-dynamic"

/** One school's conversation(s), oldest first. */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ companyId: string }> }
) {
  const denied = denyUnlessSalesKey(req)
  if (denied) return denied
  const { companyId } = await params
  const chats = await db.salesChat.findMany({
    where: { companyId },
    include: { messages: { orderBy: { createdAt: "asc" }, take: 500 } },
  })
  if (chats.length === 0)
    return NextResponse.json({ error: "no_chat" }, { status: 404 })
  return NextResponse.json(
    chats.flatMap((c) =>
      c.messages.map((m) => ({
        id: m.id,
        phoneMasked: maskPhone(c.phone),
        direction: m.direction,
        text: m.text,
        status: m.status,
        by: m.by,
        at: m.createdAt.toISOString(),
      }))
    )
  )
}
