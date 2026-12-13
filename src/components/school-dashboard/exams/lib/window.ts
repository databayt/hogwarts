// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { schoolCalendarDayOf, schoolWallTimeToUtc } from "@/lib/timezone"

/**
 * The instant an exam's "HH:MM" start or end time denotes, on the school's
 * own clock. The server runs on UTC, so `Date#setHours` would read 09:00 as
 * 09:00 UTC — 11:00 in Khartoum — and open every exam two hours late.
 *
 * `examDate` is the exam's calendar day: the date input stores it as UTC
 * midnight, older rows as the teacher's local midnight; both fall on the same
 * day in the school's zone.
 */
export function examInstant(
  examDate: Date,
  time: string | null | undefined,
  timeZone: string
): Date | null {
  if (!time) return null
  const [h, m] = time.split(":").map(Number)
  if (!Number.isFinite(h)) return null
  const { year, month, day } = schoolCalendarDayOf(new Date(examDate), timeZone)
  return schoolWallTimeToUtc(
    timeZone,
    year,
    month,
    day,
    h,
    Number.isFinite(m) ? m : 0
  )
}
