// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Invoice PDF for the manual-transfer lane (#565). Arabic first, English
 * mirrored. Auth: the platform operator, or the billing admin of the school
 * the invoice belongs to. Stripe rows (no number) have no PDF here.
 */
import { renderToBuffer } from "@react-pdf/renderer"

import { ACTION_ERRORS } from "@/lib/action-errors"
import { authorizeBillingDoc, docError } from "@/lib/billing/doc-auth"
import { InvoiceDocument } from "@/lib/billing/pdf"
import type { PayMethod } from "@/lib/billing/copy"
import { db } from "@/lib/db"

interface RouteContext {
  params: Promise<{ id: string }>
}

export async function GET(_req: Request, ctx: RouteContext) {
  const { id } = await ctx.params

  const invoice = await db.invoice.findUnique({
    where: { id },
    select: {
      number: true,
      schoolId: true,
      status: true,
      amountDue: true,
      currency: true,
      dueAt: true,
      sentAt: true,
      createdAt: true,
      instalment: true,
      instalments: true,
      method: true,
      school: { select: { name: true } },
      contract: { select: { students: true, yearlyTotal: true } },
    },
  })
  if (!invoice) return docError(ACTION_ERRORS.NOT_FOUND, 404)

  const access = await authorizeBillingDoc(invoice.schoolId)
  if (!access.ok) return docError(access.code, access.status)

  if (!invoice.number || !invoice.contract || !invoice.dueAt) {
    return docError("INVOICE_NOT_ISSUED", 409)
  }

  const buffer = await renderToBuffer(
    InvoiceDocument({
      data: {
        number: invoice.number,
        issuedAt: invoice.sentAt ?? invoice.createdAt,
        dueAt: invoice.dueAt,
        schoolName: invoice.school.name,
        instalment: invoice.instalment ?? 1,
        instalments: invoice.instalments ?? 4,
        amount: invoice.amountDue,
        currency: invoice.currency,
        students: invoice.contract.students,
        yearlyTotal: invoice.contract.yearlyTotal,
        method: invoice.method as PayMethod,
      },
    })
  )

  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${invoice.number}.pdf"`,
      "cache-control": "private, max-age=300",
    },
  })
}
