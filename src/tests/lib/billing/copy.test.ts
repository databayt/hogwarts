import { afterEach, describe, expect, it } from "vitest"

import {
  formatMinor,
  invoiceShareText,
  paymentAccount,
} from "@/lib/billing/copy"

const base = {
  number: "BQ-2027-0001",
  schoolName: "Test School",
  instalment: 1,
  instalments: 4,
  amount: 150000,
  currency: "SAR",
  dueAt: new Date("2027-01-31T00:00:00.000Z"),
  method: "transfer" as const,
}

afterEach(() => {
  delete process.env.BILLING_ACCOUNT_SAR
  delete process.env.BILLING_ACCOUNT_SDG
})

describe("formatMinor", () => {
  it("shows minor units as whole currency with the site's label", () => {
    expect(formatMinor(600000, "SAR", "en")).toBe("6,000 SAR")
    expect(formatMinor(600000, "SAR", "ar")).toBe("6,000 ر.س")
    expect(formatMinor(150050, "SDG", "en")).toBe("1,500.50 SDG")
  })
})

describe("paymentAccount", () => {
  it("comes from env per currency, never from source", () => {
    expect(paymentAccount("SAR")).toBeNull()
    process.env.BILLING_ACCOUNT_SAR = "  ACCT-SAR  "
    process.env.BILLING_ACCOUNT_SDG = "ACCT-SDG"
    expect(paymentAccount("SAR")).toBe("ACCT-SAR")
    expect(paymentAccount("SDG")).toBe("ACCT-SDG")
  })
})

describe("invoiceShareText", () => {
  it("is Arabic first with the English mirror below", () => {
    const t = invoiceShareText(base)
    expect(t.indexOf("السلام عليكم")).toBeLessThan(t.indexOf("Hello"))
    expect(t).toContain("BQ-2027-0001")
    expect(t).toContain("1,500 ر.س")
    expect(t).toContain("1,500 SAR")
    expect(t).toContain("الدفعة 1 من 4")
    expect(t).toContain("instalment 1 of 4")
  })

  it("says the account follows when none is configured", () => {
    expect(invoiceShareText(base)).toContain("يُرسل رقم الحساب مع الفاتورة")
  })

  it("carries the configured account, and the Bankak wording for SDG", () => {
    process.env.BILLING_ACCOUNT_SDG = "ACCT-SDG"
    const t = invoiceShareText({ ...base, currency: "SDG", method: "bankak" })
    expect(t).toContain("ACCT-SDG")
    expect(t).toContain("بنكك")
    expect(t).toContain("Bankak")
  })
})
