// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { Locale } from "@/components/internationalization/config"

/** The slice of the `podcast` dictionary the formatters read. */
export interface TimeLabels {
  now: string
  minutes: string
  hours: string
  days: string
  h: string
  m: string
  s: string
}

export const fill = (
  template: string,
  values: Record<string, string | number>
) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) =>
    k in values ? String(values[k]) : `{${k}}`
  )

const numberFormat = (lang: Locale | string) =>
  new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-US", {
    useGrouping: false,
  })

/** "3h 53m" / «٣ س ٥٣ د». Under an hour: minutes; under a minute: seconds. */
export function formatDuration(
  totalSec: number,
  lang: Locale | string,
  t: Pick<TimeLabels, "h" | "m" | "s">
): string {
  const nf = numberFormat(lang)
  const sec = Math.max(0, Math.round(totalSec))
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  if (h > 0) {
    return m > 0
      ? `${nf.format(h)} ${t.h} ${nf.format(m)} ${t.m}`
      : `${nf.format(h)} ${t.h}`
  }
  if (m > 0) return `${nf.format(m)} ${t.m}`
  return `${nf.format(sec)} ${t.s}`
}

/** "12:05" / "1:02:03" for the scrubber (always Latin digits, like a clock). */
export function formatClock(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec))
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m)
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`
}

/**
 * "22h ago" / «منذ ٢٢ ساعة». Elapsed time, so it needs no zone; past a week it
 * prints the date in the SCHOOL's zone (a family abroad reads the school's day).
 */
export function relativeTime(
  iso: string | null,
  lang: Locale | string,
  t: TimeLabels,
  timeZone?: string,
  now = Date.now()
): string {
  if (!iso) return ""
  const then = new Date(iso).getTime()
  const diff = Math.max(0, now - then)
  const nf = numberFormat(lang)
  const min = Math.floor(diff / 60000)
  if (min < 1) return t.now
  const hours = Math.floor(min / 60)
  const days = Math.floor(hours / 24)
  // Arabic needs the dual and plural forms («منذ ٣ أيام», not «منذ ٣ يوم»).
  if (lang === "ar" && days < 7) {
    const rtf = new Intl.RelativeTimeFormat("ar-EG", { numeric: "always" })
    if (min < 60) return rtf.format(-min, "minute")
    if (hours < 24) return rtf.format(-hours, "hour")
    return rtf.format(-days, "day")
  }
  if (min < 60) return fill(t.minutes, { n: nf.format(min) })
  if (hours < 24) return fill(t.hours, { n: nf.format(hours) })
  if (days < 7) return fill(t.days, { n: nf.format(days) })
  try {
    return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-US", {
      dateStyle: "medium",
      timeZone,
    }).format(then)
  } catch {
    return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-US", {
      dateStyle: "medium",
    }).format(then)
  }
}

/** Seconds left to play given saved progress. */
export function remainingSec(
  durationSec: number,
  progress: { positionSec: number; completed: boolean } | null
): number {
  if (!progress || progress.completed) return durationSec
  return Math.max(0, durationSec - progress.positionSec)
}

/** "2 episodes" / «حلقتان» — Arabic count agreement, the school's digits. */
export function episodeCountLabel(
  count: number,
  lang: Locale | string,
  template: string
): string {
  if (lang !== "ar") return fill(template, { count })
  const n = numberFormat(lang).format(count)
  if (count === 1) return "حلقة واحدة"
  if (count === 2) return "حلقتان"
  if (count >= 3 && count <= 10) return `${n} حلقات`
  return `${n} حلقة`
}
