import { describe, expect, it, vi } from "vitest"

import { confirmReceipt } from "@/lib/billing/confirm-receipt"

type Row = Record<string, unknown>

/** An in-memory transaction: just enough tables for the confirm flow. */
function fakeTx(opts?: {
  receipt?: Partial<Row>
  invoice?: Partial<Row>
  contract?: Partial<Row> | null
  claimCount?: number
}) {
  const receipt: Row = {
    id: "r1",
    status: "pending",
    amount: 150000,
    currency: null,
    invoice: {
      id: "i1",
      schoolId: "s1",
      currency: "SAR",
      method: "transfer",
      contractId: "c1",
    },
    ...opts?.receipt,
  }
  const invoice: Row = {
    amountPaid: 0,
    amountDue: 150000,
    ...opts?.invoice,
  }
  let counter = 0
  const calls: Record<string, unknown[]> = {}
  const log = (k: string, v: unknown) => (calls[k] ??= []).push(v)

  const tx = {
    $queryRaw: vi.fn(async () => [{ last: ++counter }]),
    receipt: {
      findUnique: vi.fn(async () => receipt),
      updateMany: vi.fn(async (a: unknown) => {
        log("claim", a)
        return { count: opts?.claimCount ?? 1 }
      }),
      update: vi.fn(async (a: unknown) => log("receiptUpdate", a)),
    },
    invoice: {
      update: vi.fn(async (a: { data: Row }) => {
        log("invoiceUpdate", a)
        const inc = (a.data.amountPaid as { increment?: number } | undefined)
          ?.increment
        if (inc) invoice.amountPaid = (invoice.amountPaid as number) + inc
        return { ...invoice }
      }),
      aggregate: vi.fn(async () => ({
        _sum: { amountPaid: invoice.amountPaid as number },
      })),
    },
    schoolContract: {
      updateMany: vi.fn(async (a: unknown) => {
        log("contractActivate", a)
        return { count: 1 }
      }),
      findUnique: vi.fn(async () =>
        opts?.contract === null
          ? null
          : { crmCompanyId: "crm-1", ...opts?.contract }
      ),
    },
  }
  return { tx, calls }
}

const NOW = new Date("2027-01-20T10:00:00.000Z")

describe("confirmReceipt", () => {
  it("numbers the receipt and records who confirmed it and when", async () => {
    const { tx, calls } = fakeTx()
    const out = await confirmReceipt(tx as never, {
      receiptId: "r1",
      confirmedById: "op-1",
      now: NOW,
    })

    expect(out.receiptNumber).toBe("BQR-2027-0001")
    expect(calls.receiptUpdate[0]).toMatchObject({
      where: { id: "r1" },
      data: {
        number: "BQR-2027-0001",
        paidAt: NOW,
        method: "transfer",
        confirmedById: "op-1",
        currency: "SAR",
        pdfUrl: "/api/platform/receipt/r1/pdf",
      },
    })
  })

  it("marks the invoice paid when the receipt covers it", async () => {
    const { tx, calls } = fakeTx()
    const out = await confirmReceipt(tx as never, {
      receiptId: "r1",
      confirmedById: "op-1",
      now: NOW,
    })
    expect(out.invoicePaid).toBe(true)
    expect(calls.invoiceUpdate).toHaveLength(2)
    expect(calls.invoiceUpdate[1]).toMatchObject({ data: { status: "paid" } })
  })

  it("leaves the invoice open on a partial payment", async () => {
    const { tx, calls } = fakeTx({ receipt: { amount: 50000 } })
    const out = await confirmReceipt(tx as never, {
      receiptId: "r1",
      confirmedById: "op-1",
      now: NOW,
    })
    expect(out.invoicePaid).toBe(false)
    expect(calls.invoiceUpdate).toHaveLength(1)
    expect(out.collectedMinor).toBe(50000)
  })

  it("accumulates onto an earlier part-payment", async () => {
    const { tx } = fakeTx({
      receipt: { amount: 100000 },
      invoice: { amountPaid: 50000 },
    })
    const out = await confirmReceipt(tx as never, {
      receiptId: "r1",
      confirmedById: "op-1",
      now: NOW,
    })
    expect(out.invoicePaid).toBe(true)
  })

  it("makes a signed contract ACTIVE and reports the CRM company", async () => {
    const { tx, calls } = fakeTx()
    const out = await confirmReceipt(tx as never, {
      receiptId: "r1",
      confirmedById: "op-1",
      now: NOW,
    })
    expect(calls.contractActivate[0]).toMatchObject({
      where: { id: "c1", status: "SIGNED" },
      data: { status: "ACTIVE" },
    })
    expect(out.contractId).toBe("c1")
    expect(out.crmCompanyId).toBe("crm-1")
    expect(out.collectedMinor).toBe(150000)
  })

  it("treats a proof on a Stripe-shaped invoice as a transfer", async () => {
    const { tx, calls } = fakeTx({
      receipt: {
        invoice: {
          id: "i1",
          schoolId: "s1",
          currency: "USD",
          method: "stripe",
          contractId: null,
        },
      },
    })
    const out = await confirmReceipt(tx as never, {
      receiptId: "r1",
      confirmedById: "op-1",
      now: NOW,
    })
    expect(calls.receiptUpdate[0]).toMatchObject({
      data: { method: "transfer", currency: "USD" },
    })
    expect(out.contractId).toBeNull()
    expect(tx.schoolContract.updateMany).not.toHaveBeenCalled()
  })

  it("refuses a receipt that was already reviewed", async () => {
    const { tx } = fakeTx({ receipt: { status: "approved" } })
    await expect(
      confirmReceipt(tx as never, { receiptId: "r1", confirmedById: "op-1" })
    ).rejects.toThrow("already reviewed")
    expect(tx.invoice.update).not.toHaveBeenCalled()
  })

  it("loses a race gracefully: a second claim credits nothing", async () => {
    const { tx } = fakeTx({ claimCount: 0 })
    await expect(
      confirmReceipt(tx as never, { receiptId: "r1", confirmedById: "op-1" })
    ).rejects.toThrow("already reviewed")
    expect(tx.invoice.update).not.toHaveBeenCalled()
    expect(tx.$queryRaw).not.toHaveBeenCalled()
  })

  it("fails on a missing receipt", async () => {
    const { tx } = fakeTx()
    tx.receipt.findUnique.mockResolvedValueOnce(null as never)
    await expect(
      confirmReceipt(tx as never, { receiptId: "x", confirmedById: "op-1" })
    ).rejects.toThrow("not found")
  })
})
