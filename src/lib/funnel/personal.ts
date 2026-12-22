// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
/**
 * What makes a standard message this school's own: its country's price and one
 * line a person wrote. The price comes from the approved funnel file, so a
 * country that is not listed there gets no price rather than another country's.
 */
import funnel from "@/components/sales-agent/funnel.json"

export interface Personal {
  /** ISO country code of where the school is. */
  country?: string | null
  /** The line a person wrote for this school. */
  line?: string | null
}

const MARKETS: Record<
  string,
  { perStudentYear: number; currency: { ar: string; en: string } }
> = funnel.price.markets

export const priceTable = (): string => JSON.stringify(MARKETS)

/** "$6.40 per student a year." or "" when the country has no approved price. */
export function priceClause(
  country: string | null | undefined,
  lang: "ar" | "en"
): string {
  const m = MARKETS[(country ?? "").toLowerCase()]
  if (!m) return ""
  if (lang === "ar")
    // The approved message says «ريال», not «ريال سعودي».
    return `${m.perStudentYear} ${m.currency.ar.split(" ")[0]} للطالب في السنة.`
  const amount =
    m.currency.en === "USD"
      ? `$${m.perStudentYear.toFixed(2)}`
      : `${m.perStudentYear} ${m.currency.en}`
  return `${amount} per student a year.`
}

export const MAX_LINE = 160

/** Why this line may not go into a message, or null. The kun route keeps the same rules. */
export function lineProblem(text: string): string | null {
  const s = text.trim()
  if (!s) return null
  if (/[\r\n]/.test(s)) return "one line only"
  if (s.length > MAX_LINE) return `over ${MAX_LINE} characters`
  if (/https?:|www\.|[\w-]+\.(com|org|net|io|me|sd|sa|ae|eg|qa)\b/i.test(s))
    return "no links"
  if (/[{}]/.test(s)) return "no placeholders"
  if (/[$€£]|\b(SAR|AED|USD|EGP|SDG|QAR)\b|ريال|دولار|درهم|جنيه/i.test(s))
    return "no prices"
  return null
}

/** The personal parts of a CRM company. A line that breaks the rules is left out. */
export function personalOf(
  c: { country?: string | null; openingLine?: string | null },
  rail: string
): { country: string; line: string } {
  const line = (c.openingLine ?? "").trim()
  return {
    // A +249 or +20 number places a school whose country was never recorded.
    country:
      (c.country ?? "").toUpperCase() ||
      (rail === "sd" ? "SD" : rail === "eg" ? "EG" : ""),
    line: lineProblem(line) ? "" : line,
  }
}
