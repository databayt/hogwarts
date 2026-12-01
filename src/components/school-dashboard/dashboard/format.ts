// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Locale-aware formatting for the role dashboards.
 *
 * Every function takes the page's language ("ar" | "en") and passes it to Intl
 * as is: dates stay Gregorian, digits follow the page, and nothing falls back
 * to the server's locale. Money uses the SCHOOL's currency (`School.currency`),
 * never a literal "$".
 */
import { formatCurrency } from "@/lib/i18n-format"
import type { Locale } from "@/components/internationalization/config"

const asLocale = (locale: string): Locale => (locale === "ar" ? "ar" : "en")

/** "12" / "١٢" — a count or plain number in the page's digits. */
export function fmtNumber(
  value: number,
  locale: string,
  options?: Intl.NumberFormatOptions
): string {
  return new Intl.NumberFormat(asLocale(locale), options).format(value)
}

/** An amount in the school's currency; whole units (no cents) for dashboards. */
export function fmtMoney(
  value: number,
  locale: string,
  currency: string,
  options?: Intl.NumberFormatOptions
): string {
  return formatCurrency(value, asLocale(locale), currency || "USD", {
    maximumFractionDigits: 0,
    minimumFractionDigits: 0,
    ...options,
  })
}

/** A compact amount ("1.2M", "45K") in the school's currency. */
export function fmtMoneyCompact(
  value: number,
  locale: string,
  currency: string
): string {
  return formatCurrency(value, asLocale(locale), currency || "USD", {
    notation: "compact",
    maximumFractionDigits: 1,
    minimumFractionDigits: 0,
  })
}

/** "Dec 1" / "١ ديسمبر" */
export function fmtDay(date: Date | string, locale: string): string {
  return new Intl.DateTimeFormat(asLocale(locale), {
    month: "short",
    day: "numeric",
  }).format(typeof date === "string" ? new Date(date) : date)
}

/** "Monday" / "الاثنين" */
export function fmtWeekday(
  date: Date | string,
  locale: string,
  style: "long" | "short" = "long"
): string {
  return new Intl.DateTimeFormat(asLocale(locale), {
    weekday: style,
  }).format(typeof date === "string" ? new Date(date) : date)
}

/** A numeric percent, "86%" / "٨٦٪". */
export function fmtPercent(value: number, locale: string): string {
  return new Intl.NumberFormat(asLocale(locale), {
    style: "percent",
    maximumFractionDigits: 0,
  }).format(value / 100)
}

/** "yyyy-mm-dd" (a calendar date, no zone) to its weekday in the page's language. */
export function fmtWeekdayFromIso(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(asLocale(locale), {
    weekday: "short",
    timeZone: "UTC",
  }).format(new Date(`${iso}T12:00:00Z`))
}

/** Fills `{name}` placeholders: fill("Review {count} items", { count: 3 }). */
export function fill(
  template: string | undefined,
  vars: Record<string, string | number>
): string {
  if (!template) return ""
  return template.replace(/\{(\w+)\}/g, (m, k) =>
    k in vars ? String(vars[k]) : m
  )
}

/** "2:30 PM" / "٢:٣٠ م" */
export function fmtTime(date: Date | string, locale: string): string {
  return new Intl.DateTimeFormat(asLocale(locale), {
    hour: "numeric",
    minute: "2-digit",
  }).format(typeof date === "string" ? new Date(date) : date)
}
