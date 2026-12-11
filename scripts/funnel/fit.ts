/**
 * Fit scores in-process (hogwarts#594) — the bridge between Twenty's company
 * rows and the pure `scoreSchool`. Shared by score.ts (the census / --apply)
 * and next-wave.ts (the inverted draw), so both rank the same way and a draw
 * works before --apply has ever written a field.
 */
import {
  branchCounts,
  scoreSchool,
  type ScoreInput,
  type ScoreResult,
} from "@/lib/funnel/score"

import { emailOf, isMobile, toE164 } from "./lib"
import { isHeld, isJunkName, type Company } from "./queue"

export type FitCompany = Company & {
  googleRating?: number | null
  googleReviews?: number | null
  facebook?: { primaryLinkUrl?: string | null } | null
  address?: { addressCity?: string | null; addressState?: string | null } | null
}

export function fitInput(c: FitCompany, hold: readonly string[] = []): ScoreInput {
  const e164 = toE164(c.schoolPhone, c.country)
  return {
    name: c.name,
    country: c.country,
    originCountry: c.originCountry,
    sourceReference: c.sourceReference,
    facebook: c.facebook,
    address: c.address,
    googleReviews: c.googleReviews,
    googleRating: c.googleRating,
    hasMobile: !!e164 && isMobile(e164),
    hasEmail: !!emailOf(c.principalContact),
    junk: isJunkName(c.name ?? ""),
    held: isHeld(c.name ?? "", hold),
  }
}

/** Score every company; the branch family is counted over ALL rows given. */
export function fitScores(
  rows: readonly FitCompany[],
  hold: readonly string[] = []
): Map<string, ScoreResult> {
  const branches = branchCounts(rows.map((c) => c.name ?? ""))
  return new Map(rows.map((c) => [c.id, scoreSchool(fitInput(c, hold), { branches })]))
}
