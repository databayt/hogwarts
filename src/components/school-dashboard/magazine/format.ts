// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

export const fill = (
  template: string,
  values: Record<string, string | number>
) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) =>
    k in values ? String(values[k]) : `{${k}}`
  )

/** Digits of the reader's language, no grouping: «٣» / "3". */
export function formatNumber(n: number, lang: string): number | string {
  return new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-US", {
    useGrouping: false,
  }).format(n)
}

/** The issue date in the SCHOOL's zone: «٢ ديسمبر ٢٠٢٦» / "Dec 2, 2026". */
export function formatIssueDate(
  iso: string | null,
  lang: string,
  timeZone?: string
): string {
  if (!iso) return ""
  const at = new Date(iso)
  const locale = lang === "ar" ? "ar-EG" : "en-US"
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeZone,
    }).format(at)
  } catch {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(at)
  }
}
