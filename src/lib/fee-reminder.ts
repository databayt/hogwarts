// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/** Helpers for the fee-due reminder: which instalment, how many days left. */

type ScheduleEntry = { amount?: number | string; dueDate?: string }

/**
 * The instalment a reminder is about: the earliest schedule entry due inside
 * [now, windowEnd]. Null when none is.
 */
export function dueSoonEntry(
  schedule: unknown,
  now: Date,
  windowEnd: Date
): { amount: number | null; dueDate: Date } | null {
  if (!Array.isArray(schedule)) return null
  let best: { amount: number | null; dueDate: Date } | null = null
  for (const entry of schedule as ScheduleEntry[]) {
    if (!entry?.dueDate) continue
    const d = new Date(entry.dueDate)
    if (d < now || d > windowEnd) continue
    if (!best || d < best.dueDate) {
      const n = Number(entry.amount)
      best = { amount: Number.isFinite(n) && n > 0 ? n : null, dueDate: d }
    }
  }
  return best
}

/** Whole days from now until `due`, at least 1. */
export function daysUntil(due: Date, now: Date): number {
  return Math.max(1, Math.ceil((due.getTime() - now.getTime()) / 86_400_000))
}
