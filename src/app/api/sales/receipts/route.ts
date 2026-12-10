// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { NextResponse } from "next/server"

import { db } from "@/lib/db"
import { denyUnlessSalesKey } from "@/lib/sales-line/auth"

export const dynamic = "force-dynamic"

/** Delivery receipts of a wave's first touches: [{messageId, status, at}]. */
export async function GET(req: Request) {
  const denied = denyUnlessSalesKey(req)
  if (denied) return denied
  const wave = new URL(req.url).searchParams.get("wave")
  const rows = await db.salesMessage.findMany({
    where: {
      direction: "out",
      by: "line",
      evolutionId: { not: null },
      ...(wave ? { chat: { wave } } : {}),
    },
    select: { evolutionId: true, status: true, updatedAt: true },
    orderBy: { createdAt: "asc" },
    take: 5000,
  })
  return NextResponse.json(
    rows.map((r) => ({
      messageId: r.evolutionId,
      status: r.status,
      at: r.updatedAt.toISOString(),
    }))
  )
}
