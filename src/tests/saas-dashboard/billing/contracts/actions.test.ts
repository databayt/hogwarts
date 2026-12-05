import { beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import {
  contractCreate,
  contractMarkSent,
  contractSign,
} from "@/components/saas-dashboard/billing/contracts/actions"
import {
  requireNotImpersonating,
  requireOperator,
} from "@/components/saas-dashboard/lib/operator-auth"

vi.mock("@/components/saas-dashboard/lib/operator-auth", () => ({
  requireOperator: vi.fn(),
  requireNotImpersonating: vi.fn(),
  logOperatorAudit: vi.fn(),
}))

vi.mock("@/lib/refresh-page", () => ({ refreshPage: vi.fn() }))

const tx = {
  schoolContract: { updateMany: vi.fn() },
  invoice: { createMany: vi.fn() },
  school: { update: vi.fn() },
}

vi.mock("@/lib/db", () => ({
  db: {
    $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
    school: { findUnique: vi.fn() },
    schoolContract: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
      findMany: vi.fn(),
    },
  },
}))

const ok = () => {
  vi.mocked(requireOperator).mockResolvedValue({ userId: "op-1" })
  vi.mocked(requireNotImpersonating).mockResolvedValue(undefined as never)
}

describe("contractCreate", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ok()
    vi.mocked(db.school.findUnique).mockResolvedValue({ id: "s1" } as never)
    vi.mocked(db.schoolContract.findFirst).mockResolvedValue(null)
    vi.mocked(db.schoolContract.create).mockResolvedValue({ id: "c1" } as never)
  })

  it("prices from the rate card, never from the caller", async () => {
    const r = await contractCreate({
      schoolId: "s1",
      students: 300,
      market: "sa",
      startsAt: "2026-12-10",
      endsAt: "2027-08-31",
      // a hand-typed price must be ignored, not stored
      ...({ yearlyTotal: 1 } as object),
    } as never)
    expect(r).toMatchObject({ success: true, yearlyTotal: 7200 * 100 })
    expect(db.schoolContract.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        currency: "SAR",
        yearlyTotal: 720000,
        trialMonths: 1,
        billingStart: new Date("2027-01-10T00:00:00.000Z"),
      }),
      select: { id: true },
    })
  })

  it("bills Sudan in SDG", async () => {
    await contractCreate({
      schoolId: "s1",
      students: 100,
      market: "SD",
      startsAt: "2026-12-10",
      endsAt: "2027-08-31",
    })
    expect(db.schoolContract.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ currency: "SDG" }),
      select: { id: true },
    })
  })

  it("refuses a second live contract for the same school", async () => {
    vi.mocked(db.schoolContract.findFirst).mockResolvedValue({
      id: "old",
    } as never)
    const r = await contractCreate({
      schoolId: "s1",
      students: 100,
      market: "SA",
      startsAt: "2026-12-10",
      endsAt: "2027-08-31",
    })
    expect(r).toMatchObject({ success: false })
    expect(db.schoolContract.create).not.toHaveBeenCalled()
  })

  it("is operator-only", async () => {
    vi.mocked(requireOperator).mockRejectedValue(new Error("Forbidden"))
    const r = await contractCreate({
      schoolId: "s1",
      students: 100,
      market: "SA",
      startsAt: "2026-12-10",
      endsAt: "2027-08-31",
    })
    expect(r).toEqual({ success: false, error: { message: "Forbidden" } })
  })
})

describe("contractMarkSent", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ok()
  })

  it("only moves a draft", async () => {
    vi.mocked(db.schoolContract.updateMany).mockResolvedValue({ count: 0 })
    const r = await contractMarkSent({ id: "c1" })
    expect(r.success).toBe(false)
    expect(db.schoolContract.updateMany).toHaveBeenCalledWith({
      where: { id: "c1", status: "DRAFT" },
      data: expect.objectContaining({ status: "SENT" }),
    })
  })
})

describe("contractSign", () => {
  const contract = {
    id: "c1",
    schoolId: "s1",
    currency: "SAR",
    yearlyTotal: 600000,
    billingStart: new Date("2027-01-10T00:00:00.000Z"),
    startsAt: new Date("2026-12-10T00:00:00.000Z"),
    trialMonths: 1,
  }

  beforeEach(() => {
    vi.clearAllMocks()
    ok()
    vi.mocked(db.schoolContract.findUnique).mockResolvedValue(contract as never)
    tx.schoolContract.updateMany.mockResolvedValue({ count: 1 })
    tx.invoice.createMany.mockResolvedValue({ count: 4 })
    tx.school.update.mockResolvedValue({})
  })

  it("creates 4 x 25% invoices on 4 month-ends and sets the trial end", async () => {
    const r = await contractSign({
      id: "c1",
      signedFileUrl: "https://cdn.example/signed.jpg",
    })
    expect(r).toEqual({ success: true, invoices: 4 })

    const { data } = tx.invoice.createMany.mock.calls[0][0]
    expect(data).toHaveLength(4)
    expect(data.map((i: { amountDue: number }) => i.amountDue)).toEqual([
      150000, 150000, 150000, 150000,
    ])
    expect(
      data.map((i: { dueAt: Date }) => i.dueAt.toISOString().slice(0, 10))
    ).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"])
    expect(data[0]).toMatchObject({
      status: "draft",
      method: "transfer",
      contractId: "c1",
      schoolId: "s1",
      instalment: 1,
      instalments: 4,
      amountPaid: 0,
    })
    expect(tx.school.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { trialEndsAt: new Date("2027-01-10T00:00:00.000Z") },
    })
  })

  it("is a compare-and-set: a second sign creates nothing", async () => {
    tx.schoolContract.updateMany.mockResolvedValue({ count: 0 })
    const r = await contractSign({
      id: "c1",
      signedFileUrl: "https://cdn.example/signed.jpg",
    })
    expect(r).toMatchObject({ success: false })
    expect(tx.invoice.createMany).not.toHaveBeenCalled()
    expect(tx.school.update).not.toHaveBeenCalled()
  })

  it("rejects a signed file that is not a URL", async () => {
    const r = await contractSign({ id: "c1", signedFileUrl: "not-a-url" })
    expect(r.success).toBe(false)
    expect(tx.invoice.createMany).not.toHaveBeenCalled()
  })
})
