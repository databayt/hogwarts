// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { NextResponse } from "next/server"
import { z } from "zod"

import { denyUnlessSalesKey } from "@/lib/sales-line/auth"
import {
  agentMayAnswer,
  cloudReady,
  FREE_REPLIES_PER_MONTH,
  repliesThisMonth,
} from "@/lib/sales-line/cloud"
import { getLine, sentToday, updateLine } from "@/lib/sales-line/store"

export const dynamic = "force-dynamic"

async function state() {
  const line = await getLine()
  return {
    paused: line.paused,
    dailyCap: line.dailyCap,
    quietStart: line.quietStart,
    quietEnd: line.quietEnd,
    tz: line.tz,
    stoppedWaves: line.stoppedWaves,
    instance: line.instance,
    sentToday: await sentToday(new Date(), line.tz),
    official: cloudReady(),
    aiAnswers: cloudReady() && agentMayAnswer(),
    repliesThisMonth: await repliesThisMonth(),
    freeReplies: FREE_REPLIES_PER_MONTH,
  }
}

export async function GET(req: Request) {
  const denied = denyUnlessSalesKey(req)
  if (denied) return denied
  return NextResponse.json(await state())
}

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pause") }),
  z.object({ action: z.literal("resume") }),
  z.object({ action: z.literal("stopWave"), wave: z.string().min(1) }),
  z.object({ action: z.literal("startWave"), wave: z.string().min(1) }),
  z.object({
    action: z.literal("setCap"),
    cap: z.number().int().min(0).max(500),
  }),
])

/** The kill switch and the per-wave brake. Every action is idempotent. */
export async function POST(req: Request) {
  const denied = denyUnlessSalesKey(req)
  if (denied) return denied
  const parsed = Action.safeParse(await req.json().catch(() => null))
  if (!parsed.success)
    return NextResponse.json({ error: "bad_body" }, { status: 400 })
  const a = parsed.data
  const line = await getLine()
  switch (a.action) {
    case "pause":
      await updateLine({ paused: true })
      break
    case "resume":
      // Only Meta's official API may open the line again (hogwarts#643, #649).
      if (!cloudReady())
        return NextResponse.json({ error: "line_closed" }, { status: 409 })
      await updateLine({ paused: false })
      break
    case "stopWave":
      await updateLine({
        stoppedWaves: [...new Set([...line.stoppedWaves, a.wave])],
      })
      break
    case "startWave":
      await updateLine({
        stoppedWaves: line.stoppedWaves.filter((w) => w !== a.wave),
      })
      break
    case "setCap":
      await updateLine({ dailyCap: a.cap })
      break
  }
  return NextResponse.json(await state())
}
