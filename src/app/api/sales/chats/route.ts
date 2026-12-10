// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { NextResponse } from "next/server"
import { z } from "zod"

import { db } from "@/lib/db"
import { denyUnlessSalesKey } from "@/lib/sales-line/auth"
import { maskPhone } from "@/lib/sales-line/phone"

export const dynamic = "force-dynamic"

/** Every conversation, newest first. Phones leave this API masked to the last 3 digits. */
export async function GET(req: Request) {
  const denied = denyUnlessSalesKey(req)
  if (denied) return denied
  const rows = await db.salesChat.findMany({
    orderBy: [
      { lastAt: { sort: "desc", nulls: "last" } },
      { createdAt: "desc" },
    ],
    take: 500,
  })
  return NextResponse.json(
    rows.map((c) => ({
      companyId: c.companyId,
      phoneMasked: maskPhone(c.phone),
      wave: c.wave,
      stage: c.stage,
      mode: c.mode,
      lastAt: c.lastAt?.toISOString() ?? null,
      lastFrom: c.lastFrom,
      optedOut: c.optedOut,
      qualify: c.qualify,
    }))
  )
}

const Body = z.object({
  companyId: z.string().min(1),
  action: z.enum(["takeover", "giveback"]),
})

/** takeover: a person owns the chat, the agent goes silent. giveback: the agent answers again. */
export async function POST(req: Request) {
  const denied = denyUnlessSalesKey(req)
  if (denied) return denied
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success)
    return NextResponse.json({ error: "bad_body" }, { status: 400 })
  const { companyId, action } = parsed.data
  const res = await db.salesChat.updateMany({
    // An opted-out school is never handed back to the agent.
    where: { companyId, ...(action === "giveback" ? { optedOut: false } : {}) },
    data: { mode: action === "takeover" ? "human" : "agent" },
  })
  if (res.count === 0)
    return NextResponse.json({ error: "no_chat" }, { status: 404 })
  return NextResponse.json({
    updated: res.count,
    mode: action === "takeover" ? "human" : "agent",
  })
}
