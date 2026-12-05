"use server"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { Prisma, type Invoice } from "@prisma/client"
import { z } from "zod"

import { invoiceShareText, type PayMethod } from "@/lib/billing/copy"
import { nextNumber } from "@/lib/billing/numbering"
import { db } from "@/lib/db"
import { formatDate } from "@/lib/i18n-format"
import { refreshPage } from "@/lib/refresh-page"
import {
  logOperatorAudit,
  requireNotImpersonating,
  requireOperator,
} from "@/components/saas-dashboard/lib/operator-auth"

import type { InvoiceStatus } from "./types"
import { canPayInvoice, canVoidInvoice } from "./util"

// ============= Type Definitions =============

type ActionResult<T> =
  | { success: true; data: T }
  | { success: false; error: Error }

// ============= Validation Schemas =============

const updateInvoiceStatusSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["paid", "void", "open", "uncollectible"]),
})

// ============= Invoice Actions =============

// NOTE: Manual override by design for bank transfers — operators can mark invoices as paid
export async function invoiceUpdateStatus(input: {
  id: string
  status: "paid" | "void" | "open" | "uncollectible"
}): Promise<ActionResult<Invoice>> {
  try {
    const operator = await requireOperator()
    await requireNotImpersonating()

    const validated = updateInvoiceStatusSchema.parse(input)

    // State-machine guard: only legal transitions. Prevents voiding a paid
    // invoice or marking a void/uncollectible one paid — the UI previously
    // showed both buttons regardless of state. Uses the same canPayInvoice /
    // canVoidInvoice helpers the columns now gate the buttons with.
    const current = await db.invoice.findUnique({
      where: { id: validated.id },
      select: { status: true },
    })
    if (!current) {
      return { success: false, error: new Error("Invoice not found") }
    }
    const from = current.status as InvoiceStatus
    if (validated.status === "paid" && !canPayInvoice(from)) {
      return {
        success: false,
        error: new Error("Only an open or draft invoice can be marked paid"),
      }
    }
    if (validated.status === "void" && !canVoidInvoice(from)) {
      return {
        success: false,
        error: new Error("A paid or already-void invoice cannot be voided"),
      }
    }

    // Atomic CAS: re-assert the source status in the WHERE so a concurrent
    // operator who already transitioned this invoice between the read above and
    // this write can't be silently overwritten. Prisma throws P2025 when no row
    // matches the (id, status) pair (handled in the catch below).
    const invoice = await db.invoice.update({
      where: { id: validated.id, status: from },
      data: {
        status: validated.status,
        updatedAt: new Date(),
      },
    })

    await logOperatorAudit({
      userId: operator.userId,
      schoolId: invoice.schoolId,
      action: `BILLING_INVOICE_${validated.status.toUpperCase()}`,
    })

    refreshPage("/billing")

    return { success: true, data: invoice }
  } catch (error) {
    // P2025 = the CAS WHERE matched no row: a concurrent operator already
    // transitioned this invoice. Report it instead of a generic failure.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      return {
        success: false,
        error: new Error(
          "Invoice status changed since you loaded the page — please refresh"
        ),
      }
    }
    console.error("Failed to update invoice status:", error)
    return {
      success: false,
      error:
        error instanceof Error ? error : new Error("Failed to update invoice"),
    }
  }
}

// ============= Transfer-lane invoices (#565) =============

/**
 * Issue a contract invoice: number it from the per-year counter, point it at
 * its PDF, mark it sent, and hand back the text to paste with the file.
 * Idempotent — an already issued invoice returns the same number and PDF.
 * Money is never touched here; the receipt review is the only way to "paid".
 */
export async function invoiceIssue(input: { id: string }): Promise<
  | {
      success: true
      number: string
      pdfUrl: string
      shareText: string
    }
  | { success: false; error: { message: string } }
> {
  try {
    const operator = await requireOperator()
    await requireNotImpersonating()
    const id = z.string().min(1).parse(input.id)

    const issued = await db.$transaction(async (tx) => {
      const inv = await tx.invoice.findUnique({
        where: { id },
        select: {
          id: true,
          schoolId: true,
          status: true,
          number: true,
          method: true,
          contractId: true,
          instalment: true,
          instalments: true,
          amountDue: true,
          currency: true,
          dueAt: true,
          school: { select: { name: true } },
          contract: { select: { status: true } },
        },
      })
      if (!inv) throw new Error("Invoice not found")
      if (inv.method === "stripe" || !inv.contractId) {
        throw new Error("Only a contract invoice can be issued here")
      }
      if (!inv.contract || !["SIGNED", "ACTIVE"].includes(inv.contract.status)) {
        throw new Error("The contract is not signed")
      }
      if (!inv.number && inv.status !== "draft") {
        throw new Error("Only a draft invoice can be issued")
      }

      const now = new Date()
      const number =
        inv.number ?? (await nextNumber(tx, "invoice", now.getUTCFullYear()))
      const pdfUrl = `/api/platform/invoice/${inv.id}/pdf`
      if (!inv.number) {
        await tx.invoice.update({
          where: { id: inv.id },
          data: { number, pdfUrl, status: "open", sentAt: now },
        })
      }
      return { inv, number, pdfUrl }
    })

    const { inv, number, pdfUrl } = issued
    await logOperatorAudit({
      userId: operator.userId,
      schoolId: inv.schoolId,
      action: "BILLING_INVOICE_ISSUED",
      reason: `Invoice ${number} issued`,
    })
    refreshPage("/billing")

    return {
      success: true,
      number,
      pdfUrl,
      shareText: invoiceShareText({
        number,
        schoolName: inv.school.name,
        instalment: inv.instalment ?? 1,
        instalments: inv.instalments ?? 4,
        amount: inv.amountDue,
        currency: inv.currency,
        dueAt: inv.dueAt ?? new Date(),
        method: inv.method as PayMethod,
      }),
    }
  } catch (error) {
    console.error("Failed to issue invoice:", error)
    return {
      success: false,
      error: {
        message: error instanceof Error ? error.message : "Failed to issue",
      },
    }
  }
}

/**
 * Void a transfer-lane invoice that has taken no money. A paid or part-paid
 * invoice cannot be voided; the compare-and-set keeps a concurrent receipt
 * approval from racing it.
 */
export async function invoiceVoid(input: {
  id: string
}): Promise<
  { success: true } | { success: false; error: { message: string } }
> {
  try {
    const operator = await requireOperator()
    await requireNotImpersonating()
    const id = z.string().min(1).parse(input.id)

    const inv = await db.invoice.findUnique({
      where: { id },
      select: { schoolId: true, number: true, method: true },
    })
    if (!inv) throw new Error("Invoice not found")
    if (inv.method === "stripe") {
      throw new Error("Stripe invoices are voided from Stripe")
    }

    const moved = await db.invoice.updateMany({
      where: { id, status: { in: ["draft", "open"] }, amountPaid: 0 },
      data: { status: "void", updatedAt: new Date() },
    })
    if (moved.count !== 1) {
      throw new Error("Only an unpaid draft or open invoice can be voided")
    }

    await logOperatorAudit({
      userId: operator.userId,
      schoolId: inv.schoolId,
      action: "BILLING_INVOICE_VOID",
      reason: `Invoice ${inv.number ?? id} voided`,
    })
    refreshPage("/billing")
    return { success: true }
  } catch (error) {
    console.error("Failed to void invoice:", error)
    return {
      success: false,
      error: {
        message: error instanceof Error ? error.message : "Failed to void",
      },
    }
  }
}

// ============= Receipt Actions =============
// Moved to @/components/saas-dashboard/billing/receipts/actions.ts for better organization

// ============= Get Invoices Action =============

export async function getInvoices(input: {
  page: number
  perPage: number
  status?: string
  search?: string
}) {
  try {
    await requireOperator()

    const offset = (input.page - 1) * input.perPage
    const where = {
      ...(input.status && input.status !== "all"
        ? { status: input.status }
        : {}),
      ...(input.search
        ? {
            OR: [
              {
                stripeInvoiceId: {
                  contains: input.search,
                  mode: "insensitive" as const,
                },
              },
              {
                number: {
                  contains: input.search,
                  mode: "insensitive" as const,
                },
              },
              {
                school: {
                  name: {
                    contains: input.search,
                    mode: "insensitive" as const,
                  },
                },
              },
            ],
          }
        : {}),
    }

    const [invoices, total] = await Promise.all([
      db.invoice.findMany({
        where,
        include: {
          school: {
            select: {
              id: true,
              name: true,
            },
          },
          receipts: {
            select: {
              id: true,
              status: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip: offset,
        take: input.perPage,
      }),
      db.invoice.count({ where }),
    ])

    const rows = invoices.map((invoice) => ({
      id: invoice.id,
      number: invoice.number ?? invoice.stripeInvoiceId,
      currency: invoice.currency,
      method: invoice.method,
      instalment: invoice.instalment,
      instalments: invoice.instalments,
      dueAt: invoice.dueAt?.toISOString() || null,
      pdfUrl: invoice.number ? invoice.pdfUrl : null,
      tenantName: invoice.school.name,
      periodStart: invoice.periodStart?.toISOString() || null,
      periodEnd: invoice.periodEnd?.toISOString() || null,
      amount: invoice.amountDue,
      status: invoice.status as "open" | "paid" | "void" | "uncollectible",
      createdAt: invoice.createdAt.toISOString(),
    }))

    return { success: true, data: rows, total }
  } catch (error) {
    console.error("Failed to fetch invoices:", error)
    return {
      success: false,
      error: {
        message:
          error instanceof Error ? error.message : "Failed to fetch invoices",
      },
      data: [],
      total: 0,
    }
  }
}

// ============= CSV Export =============

export async function getInvoicesCSV(filters?: {
  status?: string
  search?: string
}): Promise<string> {
  await requireOperator()

  const where = {
    ...(filters?.status && filters.status !== "all"
      ? { status: filters.status }
      : {}),
    ...(filters?.search
      ? {
          OR: [
            {
              stripeInvoiceId: {
                contains: filters.search,
                mode: "insensitive" as const,
              },
            },
            {
              school: {
                name: {
                  contains: filters.search,
                  mode: "insensitive" as const,
                },
              },
            },
          ],
        }
      : {}),
  }

  const invoices = await db.invoice.findMany({
    where,
    include: {
      school: {
        select: {
          name: true,
          domain: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 10000, // Limit to prevent memory issues
  })

  // CSV header
  const headers = [
    "Invoice Number",
    "School Name",
    "School Domain",
    "Amount Due",
    "Amount Paid",
    "Status",
    "Period Start",
    "Period End",
    "Created At",
    "Updated At",
  ]

  // CSV rows
  const rows = invoices.map((invoice) => [
    invoice.number || invoice.stripeInvoiceId || "",
    invoice.school.name,
    invoice.school.domain,
    (invoice.amountDue / 100).toFixed(2),
    (invoice.amountPaid / 100).toFixed(2),
    invoice.status,
    formatDate(invoice.periodStart, "ar") || "",
    formatDate(invoice.periodEnd, "ar") || "",
    formatDate(invoice.createdAt, "ar"),
    formatDate(invoice.updatedAt, "ar"),
  ])

  // Combine into CSV. csvCell() neutralizes spreadsheet formula injection
  // (school name/domain are operator-untrusted) and escapes embedded quotes.
  const csv = [
    headers.map(csvCell).join(","),
    ...rows.map((row) => row.map(csvCell).join(",")),
  ].join("\n")

  return csv
}

/**
 * Escape a value for safe CSV output: prefix formula-trigger characters with a
 * single quote and double any embedded quotes.
 */
function csvCell(value: unknown): string {
  let s = value == null ? "" : String(value)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}
