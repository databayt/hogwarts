// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { revalidatePath } from "next/cache"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { confirmReceipt } from "@/lib/billing/confirm-receipt"
import { mirrorPaidToCrm } from "@/lib/billing/crm"
import { db } from "@/lib/db"
import {
  getReceipts,
  reviewReceipt,
  uploadReceipt,
} from "@/components/saas-dashboard/billing/receipts/actions"
import {
  logOperatorAudit,
  requireNotImpersonating,
  requireOperator,
} from "@/components/saas-dashboard/lib/operator-auth"

// ============================================================================
// Mocks
// ============================================================================

vi.mock("@/components/saas-dashboard/lib/operator-auth", () => ({
  requireOperator: vi.fn(),
  requireNotImpersonating: vi.fn(),
  logOperatorAudit: vi.fn(),
}))

vi.mock("@/lib/billing/confirm-receipt", () => ({
  confirmReceipt: vi.fn(),
}))

vi.mock("@/lib/billing/crm", () => ({
  mirrorPaidToCrm: vi.fn().mockResolvedValue({ ok: true }),
}))

vi.mock("@/lib/db", () => ({
  db: {
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn({})),
    receipt: {
      create: vi.fn(),
      update: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
    },
    invoice: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}))

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}))

// ============================================================================
// Helpers
// ============================================================================

function mockOperator() {
  vi.mocked(requireOperator).mockResolvedValue({ userId: "dev-1" })
  vi.mocked(requireNotImpersonating).mockResolvedValue(undefined as any)
}

function mockOperatorForbidden() {
  vi.mocked(requireOperator).mockRejectedValue(new Error("Forbidden"))
}

function mockConfirmed(overrides = {}) {
  vi.mocked(confirmReceipt).mockResolvedValue({
    receiptNumber: "BQR-2026-0001",
    invoiceId: "inv-1",
    schoolId: "s1",
    contractId: null,
    crmCompanyId: null,
    collectedMinor: 5000,
    currency: "SAR",
    invoicePaid: true,
    ...overrides,
  })
}

function makeApprovedReceipt(overrides = {}) {
  return {
    id: "r1",
    invoiceId: "inv-1",
    amount: 5000,
    status: "approved",
    reviewedAt: new Date(),
    notes: null,
    invoice: { id: "inv-1", schoolId: "s1", amountDue: 5000, amountPaid: 0 },
    ...overrides,
  }
}

function makeRejectedReceipt(overrides = {}) {
  return {
    id: "r1",
    invoiceId: "inv-1",
    amount: 5000,
    status: "rejected",
    reviewedAt: new Date(),
    notes: "Invalid receipt",
    invoice: { id: "inv-1", schoolId: "s1", amountDue: 5000, amountPaid: 0 },
    ...overrides,
  }
}

function makeDbReceipt(overrides = {}) {
  return {
    id: "r1",
    invoiceId: "inv-1",
    amount: 5000,
    fileUrl: "https://example.com/receipt.pdf",
    fileName: "receipt.pdf",
    status: "pending",
    createdAt: new Date("2026-01-15T10:00:00Z"),
    reviewedAt: null,
    notes: null,
    number: null,
    pdfUrl: null,
    invoice: {
      id: "inv-1",
      stripeInvoiceId: "in_abc123",
      number: null,
      currency: "SAR",
      school: { name: "Hogwarts Academy" },
    },
    ...overrides,
  }
}

// ============================================================================
// Tests
// ============================================================================

describe("Receipt Actions", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  // ==========================================================================
  // reviewReceipt
  // ==========================================================================

  describe("reviewReceipt", () => {
    it("approves in one transaction: confirms the money, numbers the receipt", async () => {
      mockOperator()
      mockConfirmed()

      const result = await reviewReceipt({
        receiptId: "r1",
        status: "approved",
      })

      expect(result).toEqual({ success: true, receiptNumber: "BQR-2026-0001" })
      expect(db.$transaction).toHaveBeenCalledTimes(1)
      expect(confirmReceipt).toHaveBeenCalledWith(expect.anything(), {
        receiptId: "r1",
        confirmedById: "dev-1",
      })
      // the credit lives inside confirmReceipt, never as a separate write
      expect(db.invoice.update).not.toHaveBeenCalled()
    })

    it("saves approval notes after the confirmation", async () => {
      mockOperator()
      mockConfirmed()
      vi.mocked(db.receipt.update).mockResolvedValue({} as any)

      await reviewReceipt({
        receiptId: "r1",
        status: "approved",
        notes: "Matches the bank line",
      })

      expect(db.receipt.update).toHaveBeenCalledWith({
        where: { id: "r1" },
        data: { notes: "Matches the bank line" },
      })
    })

    it("mirrors a contract payment to the CRM after the commit", async () => {
      mockOperator()
      mockConfirmed({ contractId: "c1", crmCompanyId: "crm-1" })

      await reviewReceipt({ receiptId: "r1", status: "approved" })

      expect(mirrorPaidToCrm).toHaveBeenCalledWith({
        crmCompanyId: "crm-1",
        collectedMinor: 5000,
        currency: "SAR",
      })
    })

    it("never blocks the payment when the CRM mirror fails", async () => {
      mockOperator()
      mockConfirmed({ contractId: "c1", crmCompanyId: "crm-1" })
      vi.mocked(mirrorPaidToCrm).mockRejectedValueOnce(new Error("crm down"))

      const result = await reviewReceipt({
        receiptId: "r1",
        status: "approved",
      })

      expect(result).toMatchObject({ success: true })
    })

    it("does not touch the CRM for a Stripe-shaped invoice (no contract)", async () => {
      mockOperator()
      mockConfirmed({ contractId: null })

      await reviewReceipt({ receiptId: "r1", status: "approved" })

      expect(mirrorPaidToCrm).not.toHaveBeenCalled()
    })

    it("rejects receipt without marking invoice as paid", async () => {
      mockOperator()
      const receipt = makeRejectedReceipt()
      vi.mocked(db.receipt.update).mockResolvedValue(receipt as any)

      const result = await reviewReceipt({
        receiptId: "r1",
        status: "rejected",
        notes: "Invalid receipt",
      })

      expect(result).toEqual({ success: true })
      expect(db.receipt.update).toHaveBeenCalledWith({
        where: { id: "r1" },
        data: expect.objectContaining({
          status: "rejected",
          notes: "Invalid receipt",
        }),
        include: expect.any(Object),
      })
      expect(db.invoice.update).not.toHaveBeenCalled()
    })

    it("writes an audit log with the real operator id (not a literal string)", async () => {
      mockOperator()
      mockConfirmed()

      await reviewReceipt({ receiptId: "r1", status: "approved" })

      expect(logOperatorAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "receipt_approved",
          userId: "dev-1",
          schoolId: "s1",
        })
      )
    })

    it("creates audit log with receipt_rejected action and reason", async () => {
      mockOperator()
      const receipt = makeRejectedReceipt()
      vi.mocked(db.receipt.update).mockResolvedValue(receipt as any)

      await reviewReceipt({
        receiptId: "r1",
        status: "rejected",
        notes: "Blurry image",
      })

      expect(logOperatorAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "receipt_rejected",
          userId: "dev-1",
          schoolId: "s1",
          reason: "Blurry image",
        })
      )
    })

    it("uses default reason when notes are not provided", async () => {
      mockOperator()
      mockConfirmed()

      await reviewReceipt({ receiptId: "r1", status: "approved" })

      expect(logOperatorAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          reason: "Receipt approved for invoice inv-1",
        })
      )
    })

    it("blocks review while impersonating", async () => {
      vi.mocked(requireOperator).mockResolvedValue({ userId: "dev-1" })
      vi.mocked(requireNotImpersonating).mockRejectedValue(
        new Error("Action disabled during impersonation")
      )

      const result = await reviewReceipt({
        receiptId: "r1",
        status: "approved",
      })

      expect(result).toEqual({
        success: false,
        error: { message: "Action disabled during impersonation" },
      })
      expect(db.receipt.update).not.toHaveBeenCalled()
      expect(confirmReceipt).not.toHaveBeenCalled()
    })

    it("returns error when receipt not found or already reviewed", async () => {
      mockOperator()
      vi.mocked(confirmReceipt).mockRejectedValue(
        new Error("Receipt already reviewed")
      )

      const result = await reviewReceipt({
        receiptId: "nonexistent",
        status: "approved",
      })

      expect(result).toEqual({
        success: false,
        error: { message: "Receipt already reviewed" },
      })
      expect(db.invoice.update).not.toHaveBeenCalled()
      expect(logOperatorAudit).not.toHaveBeenCalled()
    })

    it("returns error on auth failure", async () => {
      mockOperatorForbidden()

      const result = await reviewReceipt({
        receiptId: "r1",
        status: "approved",
      })

      expect(result).toEqual({
        success: false,
        error: { message: "Forbidden" },
      })
      expect(db.receipt.update).not.toHaveBeenCalled()
    })

    it("returns error on validation failure - missing receiptId", async () => {
      mockOperator()

      const result = await reviewReceipt({
        receiptId: "",
        status: "approved",
      })

      expect(result.success).toBe(false)
      expect(result.error).toBeDefined()
      expect(db.receipt.update).not.toHaveBeenCalled()
    })

    it("returns error on validation failure - invalid status", async () => {
      mockOperator()

      const result = await reviewReceipt({
        receiptId: "r1",
        status: "invalid" as any,
      })

      expect(result.success).toBe(false)
      expect(result.error).toBeDefined()
      expect(db.receipt.update).not.toHaveBeenCalled()
    })

    it("revalidates billing paths on success", async () => {
      mockOperator()
      mockConfirmed()

      await reviewReceipt({ receiptId: "r1", status: "approved" })

      expect(revalidatePath).toHaveBeenCalledWith("/billing")
      expect(revalidatePath).toHaveBeenCalledWith("/billing/receipts")
    })

    it("does not revalidate paths on failure", async () => {
      mockOperatorForbidden()

      await reviewReceipt({ receiptId: "r1", status: "approved" })

      expect(revalidatePath).not.toHaveBeenCalled()
    })
  })

  // ==========================================================================
  // uploadReceipt
  // ==========================================================================

  describe("uploadReceipt", () => {
    const validUpload = {
      invoiceId: "inv-1",
      amount: 5000,
      fileName: "receipt.pdf",
      fileUrl: "https://example.com/receipt.pdf",
    }

    it("uploads receipt successfully", async () => {
      mockOperator()
      vi.mocked(db.invoice.findUnique).mockResolvedValue({
        schoolId: "s1",
      } as any)
      vi.mocked(db.receipt.create).mockResolvedValue({
        id: "r-new",
      } as any)

      const result = await uploadReceipt(validUpload)

      expect(result).toEqual({ success: true, receiptId: "r-new" })
      expect(db.receipt.create).toHaveBeenCalledWith({
        data: {
          schoolId: "s1",
          invoiceId: "inv-1",
          amount: 5000,
          fileName: "receipt.pdf",
          fileUrl: "https://example.com/receipt.pdf",
          status: "pending",
        },
      })
    })

    it("returns error for non-existent invoice", async () => {
      mockOperator()
      vi.mocked(db.invoice.findUnique).mockResolvedValue(null)

      const result = await uploadReceipt(validUpload)

      expect(result).toEqual({
        success: false,
        error: { message: "Invoice not found" },
      })
      expect(db.receipt.create).not.toHaveBeenCalled()
    })

    it("creates audit log with the real operator id", async () => {
      mockOperator()
      vi.mocked(db.invoice.findUnique).mockResolvedValue({
        schoolId: "s1",
      } as any)
      vi.mocked(db.receipt.create).mockResolvedValue({
        id: "r-new",
      } as any)

      await uploadReceipt(validUpload)

      expect(logOperatorAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "receipt_uploaded",
          userId: "dev-1",
          schoolId: "s1",
          reason: expect.stringContaining("receipt.pdf"),
        })
      )
    })

    it("includes formatted amount in audit log reason", async () => {
      mockOperator()
      vi.mocked(db.invoice.findUnique).mockResolvedValue({
        schoolId: "s1",
      } as any)
      vi.mocked(db.receipt.create).mockResolvedValue({
        id: "r-new",
      } as any)

      await uploadReceipt(validUpload)

      const auditCall = vi.mocked(logOperatorAudit).mock.calls[0][0]
      expect(auditCall.reason).toContain("$50.00")
    })

    it("blocks upload while impersonating", async () => {
      vi.mocked(requireOperator).mockResolvedValue({ userId: "dev-1" })
      vi.mocked(requireNotImpersonating).mockRejectedValue(
        new Error("Action disabled during impersonation")
      )

      const result = await uploadReceipt(validUpload)

      expect(result).toEqual({
        success: false,
        error: { message: "Action disabled during impersonation" },
      })
      expect(db.invoice.findUnique).not.toHaveBeenCalled()
    })

    it("returns error on auth failure", async () => {
      mockOperatorForbidden()

      const result = await uploadReceipt(validUpload)

      expect(result).toEqual({
        success: false,
        error: { message: "Forbidden" },
      })
      expect(db.invoice.findUnique).not.toHaveBeenCalled()
      expect(db.receipt.create).not.toHaveBeenCalled()
    })

    it("returns error on validation failure - missing invoiceId", async () => {
      mockOperator()

      const result = await uploadReceipt({
        ...validUpload,
        invoiceId: "",
      })

      expect(result.success).toBe(false)
      expect(result.error).toBeDefined()
      expect(db.invoice.findUnique).not.toHaveBeenCalled()
    })

    it("returns error on validation failure - negative amount", async () => {
      mockOperator()

      const result = await uploadReceipt({
        ...validUpload,
        amount: -100,
      })

      expect(result.success).toBe(false)
      expect(result.error).toBeDefined()
      expect(db.invoice.findUnique).not.toHaveBeenCalled()
    })

    it("returns error on validation failure - invalid URL", async () => {
      mockOperator()

      const result = await uploadReceipt({
        ...validUpload,
        fileUrl: "not-a-url",
      })

      expect(result.success).toBe(false)
      expect(result.error).toBeDefined()
    })

    it("revalidates billing paths on success", async () => {
      mockOperator()
      vi.mocked(db.invoice.findUnique).mockResolvedValue({
        schoolId: "s1",
      } as any)
      vi.mocked(db.receipt.create).mockResolvedValue({
        id: "r-new",
      } as any)

      await uploadReceipt(validUpload)

      expect(revalidatePath).toHaveBeenCalledWith("/billing")
      expect(revalidatePath).toHaveBeenCalledWith("/billing/receipts")
    })

    it("returns error on database failure", async () => {
      mockOperator()
      vi.mocked(db.invoice.findUnique).mockResolvedValue({
        schoolId: "s1",
      } as any)
      vi.mocked(db.receipt.create).mockRejectedValue(
        new Error("Database connection lost")
      )

      const result = await uploadReceipt(validUpload)

      expect(result).toEqual({
        success: false,
        error: { message: "Database connection lost" },
      })
    })
  })

  // ==========================================================================
  // getReceipts
  // ==========================================================================

  describe("getReceipts", () => {
    it("returns paginated receipts", async () => {
      mockOperator()
      const dbReceipt = makeDbReceipt()
      vi.mocked(db.receipt.findMany).mockResolvedValue([dbReceipt] as any)
      vi.mocked(db.receipt.count).mockResolvedValue(1)

      const result = await getReceipts({ page: 1, perPage: 10 })

      expect(result.success).toBe(true)
      expect(result.total).toBe(1)
      expect(result.data).toHaveLength(1)
      expect(result.data![0]).toEqual({
        id: "r1",
        schoolName: "Hogwarts Academy",
        invoiceNumber: "in_abc123",
        receiptNumber: null,
        pdfUrl: null,
        currency: "SAR",
        amount: 5000,
        fileUrl: "https://example.com/receipt.pdf",
        fileName: "receipt.pdf",
        status: "pending",
        uploadedAt: "2026-01-15T10:00:00.000Z",
        reviewedAt: null,
        notes: null,
      })
    })

    it("calculates correct offset for pagination", async () => {
      mockOperator()
      vi.mocked(db.receipt.findMany).mockResolvedValue([] as any)
      vi.mocked(db.receipt.count).mockResolvedValue(0)

      await getReceipts({ page: 3, perPage: 20 })

      expect(db.receipt.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 40,
          take: 20,
        })
      )
    })

    it("applies status filter", async () => {
      mockOperator()
      vi.mocked(db.receipt.findMany).mockResolvedValue([] as any)
      vi.mocked(db.receipt.count).mockResolvedValue(0)

      await getReceipts({ page: 1, perPage: 10, status: "approved" })

      expect(db.receipt.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ status: "approved" }),
        })
      )
    })

    it("ignores status filter when set to 'all'", async () => {
      mockOperator()
      vi.mocked(db.receipt.findMany).mockResolvedValue([] as any)
      vi.mocked(db.receipt.count).mockResolvedValue(0)

      await getReceipts({ page: 1, perPage: 10, status: "all" })

      const callArg = vi.mocked(db.receipt.findMany).mock.calls[0][0]
      expect(callArg?.where).not.toHaveProperty("status")
    })

    it("applies search filter on invoice and school name", async () => {
      mockOperator()
      vi.mocked(db.receipt.findMany).mockResolvedValue([] as any)
      vi.mocked(db.receipt.count).mockResolvedValue(0)

      await getReceipts({ page: 1, perPage: 10, search: "hogwarts" })

      const callArg = vi.mocked(db.receipt.findMany).mock.calls[0][0]
      expect(callArg?.where).toHaveProperty("OR")
      expect(callArg?.where?.OR).toHaveLength(3)
    })

    it("returns empty array on auth failure", async () => {
      mockOperatorForbidden()

      const result = await getReceipts({ page: 1, perPage: 10 })

      expect(result).toEqual({
        success: false,
        error: { message: "Forbidden" },
        data: [],
        total: 0,
      })
    })

    it("returns empty array on database error", async () => {
      mockOperator()
      vi.mocked(db.receipt.findMany).mockRejectedValue(
        new Error("Connection timeout")
      )

      const result = await getReceipts({ page: 1, perPage: 10 })

      expect(result).toEqual({
        success: false,
        error: { message: "Connection timeout" },
        data: [],
        total: 0,
      })
    })

    it("orders receipts by createdAt descending", async () => {
      mockOperator()
      vi.mocked(db.receipt.findMany).mockResolvedValue([] as any)
      vi.mocked(db.receipt.count).mockResolvedValue(0)

      await getReceipts({ page: 1, perPage: 10 })

      expect(db.receipt.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: { createdAt: "desc" },
        })
      )
    })

    it("formats reviewedAt when present", async () => {
      mockOperator()
      const reviewDate = new Date("2026-02-01T14:30:00Z")
      const dbReceipt = makeDbReceipt({
        status: "approved",
        reviewedAt: reviewDate,
      })
      vi.mocked(db.receipt.findMany).mockResolvedValue([dbReceipt] as any)
      vi.mocked(db.receipt.count).mockResolvedValue(1)

      const result = await getReceipts({ page: 1, perPage: 10 })

      expect(result.data![0].reviewedAt).toBe("2026-02-01T14:30:00.000Z")
      expect(result.data![0].status).toBe("approved")
    })
  })
})
