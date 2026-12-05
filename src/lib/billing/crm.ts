// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Best-effort mirror of a paid instalment onto the school's Twenty company
 * (#565). Postgres is the source of truth; this only keeps the board in step.
 * It never throws and never blocks a payment: call it AFTER the database
 * transaction has committed. A no-op while TWENTY_API_URL / TWENTY_API_KEY are
 * unset (the Worker carries neither today).
 */

export interface CrmMirrorResult {
  ok: boolean
  skipped?: "unconfigured" | "no-company"
  error?: string
}

export async function mirrorPaidToCrm(input: {
  crmCompanyId: string | null | undefined
  /** Everything collected so far on the contract, minor units. */
  collectedMinor: number
  currency: string
}): Promise<CrmMirrorResult> {
  const base = process.env.TWENTY_API_URL?.trim().replace(/\/$/, "")
  const key = process.env.TWENTY_API_KEY?.trim()
  if (!base || !key) return { ok: false, skipped: "unconfigured" }
  if (!input.crmCompanyId) return { ok: false, skipped: "no-company" }
  try {
    const res = await fetch(
      `${base}/rest/companies/${encodeURIComponent(input.crmCompanyId)}`,
      {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          // The PAID gate: a school that has paid an instalment is a customer.
          stage: "PAID",
          // Amount collected, in Twenty's currency shape (micros = major x 1e6).
          annualRecurringRevenue: {
            amountMicros: Math.round(input.collectedMinor * 10_000),
            currencyCode: input.currency,
          },
        }),
        signal: AbortSignal.timeout(8000),
      }
    )
    if (!res.ok) return { ok: false, error: `Twenty ${res.status}` }
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "failed" }
  }
}
