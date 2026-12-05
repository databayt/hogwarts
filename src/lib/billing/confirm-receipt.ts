// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * The operator confirms the money arrived (#565): one transaction that turns a
 * pending transfer proof into an official receipt — number, paidAt, method,
 * who confirmed it, its PDF — and credits the invoice. Run it inside
 * db.$transaction; everything here either all lands or none of it does. The
 * CRM mirror is NOT here: it runs after the commit (see mirrorPaidToCrm).
 */
import { nextNumber, type SequenceClient } from "./numbering"

type Tx = SequenceClient & {
  receipt: {
    findUnique(args: unknown): Promise<ReceiptRow | null>
    updateMany(args: unknown): Promise<{ count: number }>
    update(args: unknown): Promise<unknown>
  }
  invoice: {
    update(args: unknown): Promise<{ amountPaid: number; amountDue: number }>
    aggregate(args: unknown): Promise<{ _sum: { amountPaid: number | null } }>
  }
  schoolContract: {
    updateMany(args: unknown): Promise<{ count: number }>
    findUnique(args: unknown): Promise<{ crmCompanyId: string | null } | null>
  }
}

interface ReceiptRow {
  id: string
  status: string
  amount: number
  currency: string | null
  invoice: {
    id: string
    schoolId: string
    currency: string
    method: string
    contractId: string | null
  }
}

export interface ConfirmedReceipt {
  receiptNumber: string
  invoiceId: string
  schoolId: string
  contractId: string | null
  crmCompanyId: string | null
  collectedMinor: number
  currency: string
  invoicePaid: boolean
}

export async function confirmReceipt(
  tx: Tx,
  input: { receiptId: string; confirmedById: string; now?: Date }
): Promise<ConfirmedReceipt> {
  const now = input.now ?? new Date()

  const receipt = await tx.receipt.findUnique({
    where: { id: input.receiptId },
    select: {
      id: true,
      status: true,
      amount: true,
      currency: true,
      invoice: {
        select: {
          id: true,
          schoolId: true,
          currency: true,
          method: true,
          contractId: true,
        },
      },
    },
  })
  if (!receipt) throw new Error("Receipt not found")
  if (receipt.status !== "pending") throw new Error("Receipt already reviewed")

  // Compare-and-set: two operators clicking approve cannot both credit it.
  const claimed = await tx.receipt.updateMany({
    where: { id: receipt.id, status: "pending" },
    data: { status: "approved", reviewedAt: now },
  })
  if (claimed.count !== 1) throw new Error("Receipt already reviewed")

  const receiptNumber = await nextNumber(tx, "receipt", now.getUTCFullYear())
  const { invoice } = receipt
  // A proof uploaded against a Stripe-shaped invoice is still a transfer.
  const method = invoice.method === "stripe" ? "transfer" : invoice.method
  const currency = receipt.currency ?? invoice.currency

  await tx.receipt.update({
    where: { id: receipt.id },
    data: {
      number: receiptNumber,
      paidAt: now,
      method,
      confirmedById: input.confirmedById,
      currency,
      pdfUrl: `/api/platform/receipt/${receipt.id}/pdf`,
    },
  })

  // Atomic increment, then derive the status from the row that came back.
  const after = await tx.invoice.update({
    where: { id: invoice.id },
    data: { amountPaid: { increment: receipt.amount }, updatedAt: now },
    select: { amountPaid: true, amountDue: true },
  })
  const invoicePaid = after.amountPaid >= after.amountDue
  if (invoicePaid) {
    await tx.invoice.update({
      where: { id: invoice.id },
      data: { status: "paid" },
      select: { amountPaid: true, amountDue: true },
    })
  }

  let collectedMinor = after.amountPaid
  let crmCompanyId: string | null = null
  if (invoice.contractId) {
    // The first money in is what makes a signed contract live.
    await tx.schoolContract.updateMany({
      where: { id: invoice.contractId, status: "SIGNED" },
      data: { status: "ACTIVE" },
    })
    const sum = await tx.invoice.aggregate({
      where: { contractId: invoice.contractId, status: { not: "void" } },
      _sum: { amountPaid: true },
    })
    collectedMinor = sum._sum.amountPaid ?? after.amountPaid
    crmCompanyId =
      (
        await tx.schoolContract.findUnique({
          where: { id: invoice.contractId },
          select: { crmCompanyId: true },
        })
      )?.crmCompanyId ?? null
  }

  return {
    receiptNumber,
    invoiceId: invoice.id,
    schoolId: invoice.schoolId,
    contractId: invoice.contractId,
    crmCompanyId,
    collectedMinor,
    currency,
    invoicePaid,
  }
}
