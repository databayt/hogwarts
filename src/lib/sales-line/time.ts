// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

function parts(now: Date, tz: string) {
  const out: Record<string, string> = {}
  for (const p of new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now))
    out[p.type] = p.value
  return out
}

/** Wall-clock "HH:MM" and "YYYY-MM-DD" in an IANA zone. */
export function zonedParts(
  now: Date,
  tz: string
): { hhmm: string; day: string } {
  const p = parts(now, tz)
  return { hhmm: `${p.hour}:${p.minute}`, day: `${p.year}-${p.month}-${p.day}` }
}

/** quietStart..quietEnd is the window in which first touches may go out. */
export function inSendWindow(
  now: Date,
  line: { quietStart: string; quietEnd: string; tz: string }
): boolean {
  const { hhmm } = zonedParts(now, line.tz)
  return hhmm >= line.quietStart && hhmm < line.quietEnd
}

/** The instant the current zoned day began (for "sent today" counts). */
export function startOfZonedDay(now: Date, tz: string): Date {
  const p = parts(now, tz)
  const localAsUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second)
  )
  const offset = localAsUtc - Math.floor(now.getTime() / 1000) * 1000
  const midnightLocal = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day)
  )
  return new Date(midnightLocal - offset)
}
