// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { NextResponse } from "next/server"
import { z } from "zod"

import { doorReport, markAnswered, recordEmailLead } from "@/lib/doors/store"
import { denyUnlessSalesKey } from "@/lib/sales-line/auth"

export const dynamic = "force-dynamic"

/**
 * The door ledger for the funnel and the Machine app (hogwarts#660/#661).
 * Per door per week: clicks, leads, answered, notAnswered, trials, paid, plus
 * the open unanswered leads as id, door and age only. `?weeks=` (1-26, default
 * 8). `ready:false` means the lead_doors table is not created yet.
 */
export async function GET(req: Request) {
  const denied = denyUnlessSalesKey(req)
  if (denied) return denied
  const asked = Number(new URL(req.url).searchParams.get("weeks"))
  const weeks = Number.isInteger(asked) && asked >= 1 && asked <= 26 ? asked : 8
  return NextResponse.json(await doorReport(weeks))
}

const Body = z.object({
  id: z.string().min(1).max(64),
  answeredBy: z.string().trim().min(1).max(60),
  stage: z.enum(["none", "trial", "paid"]).optional(),
})

/** Someone wrote to sales@ or hi@: the mail sorter sends a keyed hash, never the address. */
const EmailLead = z.object({
  emailLead: z.object({
    key: z.string().regex(/^[a-f0-9]{32}$/),
    door: z.enum(["email-sales", "email-hi"]),
    receivedAt: z.coerce.date(),
    companyId: z.string().uuid().optional(),
    answered: z.boolean(),
  }),
})

/**
 * Mark one lead answered (the first answer time is kept; a second call changes
 * nothing), or record a person who wrote by email.
 */
export async function POST(req: Request) {
  const denied = denyUnlessSalesKey(req)
  if (denied) return denied
  const body: unknown = await req.json().catch(() => null)
  const mail = EmailLead.safeParse(body)
  if (mail.success) {
    return (await recordEmailLead(mail.data.emailLead))
      ? NextResponse.json({ ok: true })
      : NextResponse.json({ error: "unavailable" }, { status: 503 })
  }
  const parsed = Body.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 })
  }
  const result = await markAnswered(
    parsed.data.id,
    parsed.data.answeredBy,
    parsed.data.stage
  )
  if (result === "not_found") {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }
  if (result === "error") {
    return NextResponse.json({ error: "unavailable" }, { status: 503 })
  }
  return NextResponse.json({ ok: true })
}
