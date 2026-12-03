// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * /api/payment/[paymentId]/proof — a payer's transfer slip, served only to
 * finance staff, the student or their guardian, as a short-lived signed link.
 */

import { auth } from "@/auth"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import { getSignedReadUrl } from "@/lib/s3"
import { getTenantContext } from "@/lib/tenant-context"
import { checkCurrentUserPermission } from "@/components/school-dashboard/finance/lib/permissions"
import { proofKeyFromUrl } from "@/lib/payment/proof-key"
import { GET } from "@/app/api/payment/[paymentId]/proof/route"

vi.mock("@/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/tenant-context", () => ({ getTenantContext: vi.fn() }))
vi.mock("@/lib/db", () => ({ db: { payment: { findFirst: vi.fn() } } }))
vi.mock("@/lib/s3", () => ({ getSignedReadUrl: vi.fn() }))
vi.mock("@/lib/action-errors", () => ({
  ACTION_ERRORS: {
    NOT_AUTHENTICATED: "NOT_AUTHENTICATED",
    MISSING_SCHOOL: "MISSING_SCHOOL",
    NOT_FOUND: "NOT_FOUND",
    UNAUTHORIZED: "UNAUTHORIZED",
  },
}))
vi.mock("@/components/school-dashboard/finance/lib/permissions", () => ({
  checkCurrentUserPermission: vi.fn(),
}))

const SLIP =
  "https://d1dlwtcfl0db67.cloudfront.net/payment-proof/school-1/fa-1/17_bankak-slip.png"

function ctx(id = "pay-1") {
  return { params: Promise.resolve({ paymentId: id }) }
}
const req = {} as never

function payment(over: Record<string, unknown> = {}) {
  return {
    depositSlipUrl: SLIP,
    student: {
      userId: "student-user",
      studentGuardians: [{ guardian: { userId: "parent-user" } }],
    },
    ...over,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getTenantContext).mockResolvedValue({
    schoolId: "school-1",
  } as never)
  vi.mocked(getSignedReadUrl).mockResolvedValue("https://s3.example/signed")
})

describe("proofKeyFromUrl", () => {
  it("takes the object key from a CDN- or S3-shaped URL", () => {
    expect(proofKeyFromUrl(SLIP)).toBe(
      "payment-proof/school-1/fa-1/17_bankak-slip.png"
    )
    expect(
      proofKeyFromUrl(
        "https://hogwarts-databayt.s3.us-east-1.amazonaws.com/payment-proof/s/x/a%20b.pdf"
      )
    ).toBe("payment-proof/s/x/a b.pdf")
  })

  it("refuses anything outside payment-proof/", () => {
    expect(proofKeyFromUrl("https://cdn.example/stream/x.mp4")).toBeNull()
    expect(proofKeyFromUrl("not a url")).toBeNull()
  })
})

describe("GET /api/payment/[paymentId]/proof", () => {
  it("401 when signed out", async () => {
    vi.mocked(auth).mockResolvedValue(null as never)
    expect((await GET(req, ctx())).status).toBe(401)
  })

  it("finance staff get a signed redirect, never the CDN URL", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "acct" } } as never)
    vi.mocked(db.payment.findFirst).mockResolvedValue(payment() as never)
    vi.mocked(checkCurrentUserPermission).mockResolvedValue(true)
    const res = await GET(req, ctx())
    expect(res.status).toBe(302)
    expect(res.headers.get("location")).toBe("https://s3.example/signed")
    expect(getSignedReadUrl).toHaveBeenCalledWith(
      "payment-proof/school-1/fa-1/17_bankak-slip.png",
      300,
      { inline: true }
    )
  })

  it("the guardian of the student may open it", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "parent-user" } } as never)
    vi.mocked(db.payment.findFirst).mockResolvedValue(payment() as never)
    vi.mocked(checkCurrentUserPermission).mockResolvedValue(false)
    expect((await GET(req, ctx())).status).toBe(302)
  })

  it("403 for anyone else in the school", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "other" } } as never)
    vi.mocked(db.payment.findFirst).mockResolvedValue(payment() as never)
    vi.mocked(checkCurrentUserPermission).mockResolvedValue(false)
    const res = await GET(req, ctx())
    expect(res.status).toBe(403)
    expect(getSignedReadUrl).not.toHaveBeenCalled()
  })

  it("404 for another school's payment or a payment without a slip", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "acct" } } as never)
    vi.mocked(checkCurrentUserPermission).mockResolvedValue(true)
    vi.mocked(db.payment.findFirst).mockResolvedValue(null as never)
    expect((await GET(req, ctx())).status).toBe(404)
    vi.mocked(db.payment.findFirst).mockResolvedValue(
      payment({ depositSlipUrl: null }) as never
    )
    expect((await GET(req, ctx())).status).toBe(404)
  })
})
