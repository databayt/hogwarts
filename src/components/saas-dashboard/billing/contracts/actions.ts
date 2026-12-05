"use server"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { Prisma } from "@prisma/client"

import {
  billingStartFor,
  contractYearlyTotal,
  currencyForMarket,
  instalmentSchedule,
  trialEndsAtFor,
} from "@/lib/billing/instalments"
import { db } from "@/lib/db"
import { refreshPage } from "@/lib/refresh-page"
import { TRIAL_MONTHS } from "@/components/saas-marketing/pricing/rates"
import {
  logOperatorAudit,
  requireNotImpersonating,
  requireOperator,
} from "@/components/saas-dashboard/lib/operator-auth"

import {
  contractCreateSchema,
  contractIdSchema,
  contractSignSchema,
  type ContractCreateInput,
} from "./validation"

type Result<T = unknown> =
  | ({ success: true } & T)
  | { success: false; error: { message: string } }

function fail(error: unknown, fallback: string) {
  console.error(fallback, error)
  return {
    success: false as const,
    error: { message: error instanceof Error ? error.message : fallback },
  }
}

/** A school has one live contract at a time. */
const LIVE = ["DRAFT", "SENT", "SIGNED", "ACTIVE"]

/**
 * Create a DRAFT contract. The price is computed from rates.ts for the
 * student count and the market's currency — there is no way to type a number.
 */
export async function contractCreate(
  input: ContractCreateInput
): Promise<Result<{ contractId: string; yearlyTotal: number }>> {
  try {
    const operator = await requireOperator()
    await requireNotImpersonating()
    const v = contractCreateSchema.parse(input)

    const school = await db.school.findUnique({
      where: { id: v.schoolId },
      select: { id: true },
    })
    if (!school) throw new Error("School not found")

    const open = await db.schoolContract.findFirst({
      where: { schoolId: v.schoolId, status: { in: LIVE } },
      select: { id: true },
    })
    if (open) throw new Error("This school already has a live contract")

    const currency = currencyForMarket(v.market)
    const trialMonths = v.trialMonths ?? TRIAL_MONTHS
    const yearlyTotal = contractYearlyTotal(v.students, currency)

    const contract = await db.schoolContract.create({
      data: {
        schoolId: v.schoolId,
        students: v.students,
        market: v.market,
        currency,
        yearlyTotal,
        trialMonths,
        startsAt: v.startsAt,
        billingStart: billingStartFor(v.startsAt, trialMonths),
        endsAt: v.endsAt,
        crmCompanyId: v.crmCompanyId,
        createdById: operator.userId,
      },
      select: { id: true },
    })

    await logOperatorAudit({
      userId: operator.userId,
      schoolId: v.schoolId,
      action: "BILLING_CONTRACT_CREATED",
      reason: `Contract ${contract.id}: ${v.students} students, ${currency}`,
    })
    refreshPage("/billing")
    return { success: true, contractId: contract.id, yearlyTotal }
  } catch (error) {
    return fail(error, "Failed to create contract")
  }
}

/** DRAFT -> SENT. Compare-and-set so a double click cannot rewind a state. */
export async function contractMarkSent(input: {
  id: string
}): Promise<Result> {
  try {
    const operator = await requireOperator()
    await requireNotImpersonating()
    const { id } = contractIdSchema.parse(input)

    const moved = await db.schoolContract.updateMany({
      where: { id, status: "DRAFT" },
      data: { status: "SENT", sentAt: new Date() },
    })
    if (moved.count !== 1) throw new Error("Only a draft contract can be sent")

    const c = await db.schoolContract.findUnique({
      where: { id },
      select: { schoolId: true },
    })
    await logOperatorAudit({
      userId: operator.userId,
      schoolId: c?.schoolId,
      action: "BILLING_CONTRACT_SENT",
      reason: `Contract ${id} marked sent`,
    })
    refreshPage("/billing")
    return { success: true }
  } catch (error) {
    return fail(error, "Failed to mark contract sent")
  }
}

/**
 * The signed photo arrived: DRAFT/SENT -> SIGNED, four 25% invoices on four
 * consecutive month-ends, and School.trialEndsAt set — all in one transaction,
 * behind a compare-and-set, so a retry cannot create the invoices twice.
 * The invoices are born "draft" with no number; invoiceIssue numbers them.
 */
export async function contractSign(input: {
  id: string
  signedFileUrl: string
  signedAt?: Date | string
}): Promise<Result<{ invoices: number }>> {
  try {
    const operator = await requireOperator()
    await requireNotImpersonating()
    const v = contractSignSchema.parse(input)

    const contract = await db.schoolContract.findUnique({ where: { id: v.id } })
    if (!contract) throw new Error("Contract not found")

    const method = contract.currency === "SDG" ? "bankak" : "transfer"
    const schedule = instalmentSchedule({
      yearlyTotal: contract.yearlyTotal,
      billingStart: contract.billingStart,
    })

    await db.$transaction(async (tx) => {
      const claimed = await tx.schoolContract.updateMany({
        where: { id: v.id, status: { in: ["DRAFT", "SENT"] } },
        data: {
          status: "SIGNED",
          signedAt: v.signedAt ?? new Date(),
          signedFileUrl: v.signedFileUrl,
        },
      })
      if (claimed.count !== 1) throw new Error("Contract is already signed")

      await tx.invoice.createMany({
        data: schedule.map((i) => ({
          schoolId: contract.schoolId,
          contractId: contract.id,
          instalment: i.instalment,
          instalments: i.instalments,
          amountDue: i.amount,
          amountPaid: 0,
          currency: contract.currency,
          status: "draft",
          method,
          dueAt: i.dueAt,
          periodStart: i.periodStart,
          periodEnd: i.periodEnd,
        })),
      })

      await tx.school.update({
        where: { id: contract.schoolId },
        data: { trialEndsAt: trialEndsAtFor(contract.startsAt, contract.trialMonths) },
      })
    })

    await logOperatorAudit({
      userId: operator.userId,
      schoolId: contract.schoolId,
      action: "BILLING_CONTRACT_SIGNED",
      reason: `Contract ${contract.id} signed; ${schedule.length} invoices created`,
    })
    refreshPage("/billing")
    return { success: true, invoices: schedule.length }
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return fail(new Error("Invoices for this contract already exist"), "")
    }
    return fail(error, "Failed to sign contract")
  }
}

/** The operator's contracts list, newest first. */
export async function getContracts() {
  try {
    await requireOperator()
    const rows = await db.schoolContract.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
      include: {
        school: { select: { name: true } },
        invoices: {
          select: { amountDue: true, amountPaid: true, status: true },
        },
      },
    })
    return {
      success: true as const,
      data: rows.map((c) => ({
        id: c.id,
        schoolId: c.schoolId,
        schoolName: c.school.name,
        students: c.students,
        market: c.market,
        currency: c.currency,
        yearlyTotal: c.yearlyTotal,
        status: c.status,
        startsAt: c.startsAt.toISOString(),
        endsAt: c.endsAt.toISOString(),
        signedFileUrl: c.signedFileUrl,
        collected: c.invoices.reduce((a, i) => a + i.amountPaid, 0),
        invoiceCount: c.invoices.length,
      })),
    }
  } catch (error) {
    return { ...fail(error, "Failed to load contracts"), data: [] as never[] }
  }
}
