// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { NextResponse } from "next/server"

import { denyUnlessSalesKey } from "@/lib/sales-line/auth"
import { sweepChats } from "@/components/sales-agent/answer"

export const dynamic = "force-dynamic"

/**
 * The safety net under the webhook's burst wait: answers inbound lines a
 * container restart left unanswered. Run it every few minutes from the Mac loop
 * (or by hand); the claim keeps it from racing a live run.
 */
export async function POST(req: Request) {
  const denied = denyUnlessSalesKey(req)
  if (denied) return denied
  return NextResponse.json(await sweepChats())
}
