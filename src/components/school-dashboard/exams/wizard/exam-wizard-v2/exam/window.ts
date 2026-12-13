// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

const toMinutes = (hhmm: string): number | null => {
  const [h, m] = hhmm.split(":").map(Number)
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null
}

/**
 * When the exam stops letting students start ("HH:MM", school clock). Each
 * student still gets the full `duration` from the moment they start. A
 * teacher may keep the exam open all day ("available until 20:00") with a
 * 40-minute timer; left empty, or not after the start, it is start + duration
 * (one sitting, as before).
 */
export function examWindowEnd(
  startTime: string,
  duration: number,
  availableUntil?: string | null
): string {
  const start = toMinutes(startTime) ?? 9 * 60
  const until = availableUntil ? toMinutes(availableUntil) : null
  const end =
    until !== null && until > start ? until : Math.min(start + duration, 23 * 60 + 59)
  return `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`
}
