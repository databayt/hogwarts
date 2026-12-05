// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Official receipt PDF (#565): exists only once the operator confirmed the
 * money arrived (receipt approved, number set). Auth: the platform operator,
 * or the billing admin of the receipt's own school.
 */
import { renderToBuffer } from "@react-pdf/renderer"

import { ACTION_ERRORS } from "@/lib/action-errors"
import { authorizeBillingDoc, docError } from "@/lib/billing/doc-auth"
import { ReceiptDocument } from "@/lib/billing/pdf"
import { db } from "@/lib/db"

interface RouteContext {
  params: Promise<{ id: string }>
}

export async function GET(_req: Request, ctx: RouteContext) {
  const { id } = await ctx.params

  const receipt = await db.receipt.findUnique({
    where: { id },
    select: {
      number: true,
      schoolId: true,
      status: true,
      amount: true,
      currency: true,
      paidAt: true,
      method: true,
      invoice: {
        select: { number: true, currency: true, method: true },
      },
      school: { select: { name: true } },
    },
  })
  if (!receipt) return docError(ACTION_ERRORS.NOT_FOUND, 404)

  const access = await authorizeBillingDoc(receipt.schoolId)
  if (!access.ok) return docError(access.code, access.status)

  if (receipt.status !== "approved" || !receipt.number || !receipt.paidAt) {
    return docError("RECEIPT_NOT_AVAILABLE", 409)
  }

  const buffer = await renderToBuffer(
    ReceiptDocument({
      data: {
        number: receipt.number,
        paidAt: receipt.paidAt,
        schoolName: receipt.school.name,
        invoiceNumber: receipt.invoice.number ?? "—",
        amount: receipt.amount,
        currency: receipt.currency ?? receipt.invoice.currency,
        method: receipt.method ?? receipt.invoice.method,
      },
    })
  )

  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${receipt.number}.pdf"`,
      "cache-control": "private, max-age=300",
    },
  })
}
