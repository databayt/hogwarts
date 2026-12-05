// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Contract pricing and the instalment schedule (#565). Pure: no database, no
 * clock. The price comes ONLY from saas-marketing/pricing/rates.ts — a number
 * typed by hand never reaches a contract. All money here is in minor units
 * (x100), the same unit Invoice.amountDue already uses.
 */
import {
  FALLBACK_RATES,
  INSTALMENT_COUNT,
  INSTALMENT_SHARE,
  quote,
  TRIAL_MONTHS,
  withParallelRates,
  type Currency,
} from "@/components/saas-marketing/pricing/rates"

/** The two currencies the manual-transfer lane bills in. */
export const CONTRACT_CURRENCIES = ["SAR", "SDG"] as const
export type ContractCurrency = (typeof CONTRACT_CURRENCIES)[number]

/** market -> the currency it pays in. SD pays Bankak in SDG; the rest SAR. */
export function currencyForMarket(market: string): ContractCurrency {
  return market.toUpperCase() === "SD" ? "SDG" : "SAR"
}

/** The yearly total in minor units, from the one price source. */
export function contractYearlyTotal(
  students: number,
  currency: ContractCurrency
): number {
  const rates = withParallelRates(FALLBACK_RATES)
  const annual = quote(students, currency as Currency, rates).annual
  return Math.round(annual) * 100
}

/** Add whole months to a UTC date, clamping the day (31 Jan + 1 = 28/29 Feb). */
export function addMonthsUTC(date: Date, months: number): Date {
  const y = date.getUTCFullYear()
  const m = date.getUTCMonth() + months
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return new Date(
    Date.UTC(
      y,
      m,
      Math.min(date.getUTCDate(), lastDay),
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds()
    )
  )
}

/** The last day of the month the date falls in, at 00:00 UTC. */
export function monthEndUTC(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)
  )
}

/** First day of the month the date falls in, at 00:00 UTC. */
function monthStartUTC(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1))
}

/** The day billing starts: the end of the free months, or the start itself. */
export function billingStartFor(
  startsAt: Date,
  trialMonths: number = TRIAL_MONTHS
): Date {
  return trialMonths > 0 ? addMonthsUTC(startsAt, trialMonths) : startsAt
}

export interface ScheduledInstalment {
  /** 1-based. */
  instalment: number
  instalments: number
  /** Minor units. The last one absorbs the rounding remainder. */
  amount: number
  /** Last day of its month, 00:00 UTC. */
  dueAt: Date
  /** The month the instalment covers. */
  periodStart: Date
  periodEnd: Date
}

/**
 * 4 x 25% on 4 consecutive month-ends, the first in the month billing starts.
 * The four amounts always add up to the yearly total exactly.
 */
export function instalmentSchedule(input: {
  yearlyTotal: number
  billingStart: Date
}): ScheduledInstalment[] {
  const n = INSTALMENT_COUNT
  const each = Math.floor(input.yearlyTotal * INSTALMENT_SHARE)
  const out: ScheduledInstalment[] = []
  let allocated = 0
  for (let i = 0; i < n; i++) {
    const month = addMonthsUTC(monthStartUTC(input.billingStart), i)
    const dueAt = monthEndUTC(month)
    const amount = i === n - 1 ? input.yearlyTotal - allocated : each
    allocated += amount
    out.push({
      instalment: i + 1,
      instalments: n,
      amount,
      dueAt,
      periodStart: monthStartUTC(month),
      periodEnd: dueAt,
    })
  }
  return out
}

/** School.trialEndsAt for a contract: where the free months stop. */
export function trialEndsAtFor(
  startsAt: Date,
  trialMonths: number = TRIAL_MONTHS
): Date | null {
  return trialMonths > 0 ? addMonthsUTC(startsAt, trialMonths) : null
}
