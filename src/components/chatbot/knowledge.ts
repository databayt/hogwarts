// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import "server-only"

import type { SupportEntry } from "@prisma/client"

import { db } from "@/lib/db"

import { SUPPORT_TOPICS, type SupportTopic } from "./support"

/**
 * Live support knowledge: solved cases stored in `support_entries` (see
 * scripts/support/kb.ts), read at runtime so an answer reaches the bot and
 * the help center with no deploy. The MDX guide stays canonical — a nightly
 * script promotes global entries into it.
 *
 * Reads never throw: a database hiccup must cost the bot an extra answer,
 * never the whole reply.
 */

export type LiveEntry = Pick<
  SupportEntry,
  | "id"
  | "schoolId"
  | "guideSlug"
  | "symptom"
  | "keywords"
  | "answerAr"
  | "answerEn"
  | "createdAt"
>

/**
 * Ships dark: live knowledge is read only when SUPPORT_LIVE_KB=1. Off, nothing
 * here touches the database and the bot and help center behave exactly as
 * they did before support_entries existed.
 */
export function liveKbEnabled(): boolean {
  return process.env.SUPPORT_LIVE_KB === "1"
}

const TTL_MS = 60_000
const MAX_ENTRIES = 200

const cache = new Map<string, { at: number; entries: LiveEntry[] }>()

/**
 * LIVE entries for one desk: global ones (schoolId null) plus that school's
 * own. `null` = global only (the sales bot, the public help center). Oldest
 * first and id-ordered, so the prompt block built from them is stable until an
 * entry actually changes. Cached 60 s per school.
 */
export async function loadLiveEntries(
  schoolId: string | null
): Promise<LiveEntry[]> {
  if (!liveKbEnabled()) return []
  const key = schoolId ?? "*"
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.entries
  try {
    const entries = await db.supportEntry.findMany({
      where: {
        status: "LIVE",
        OR: schoolId
          ? [{ schoolId: null }, { schoolId }]
          : [{ schoolId: null }],
      },
      select: {
        id: true,
        schoolId: true,
        guideSlug: true,
        symptom: true,
        keywords: true,
        answerAr: true,
        answerEn: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: MAX_ENTRIES,
    })
    cache.set(key, { at: Date.now(), entries })
    return entries
  } catch (error) {
    console.error("[chatbot] live entries unavailable", error)
    // Keep a stale copy if there is one: better than none.
    return hit?.entries ?? []
  }
}

/** For tests: forget everything cached. */
export function clearLiveEntries() {
  cache.clear()
}

/**
 * Entries as topics the matcher can score. The slug is `entry:<id>`; the guide
 * is the entry's own guide when it names a real one, else the support index.
 * The symptom is both the title and the one-line summary, so a question in the
 * symptom's own words scores even when no keyword was written.
 */
export function toTopics(entries: LiveEntry[]): SupportTopic[] {
  return entries.map((e) => {
    const guide = e.guideSlug
      ? SUPPORT_TOPICS.find((t) => t.slug === e.guideSlug)
      : undefined
    return {
      slug: `entry:${e.id}`,
      title: { ar: e.symptom, en: e.symptom },
      summary: { ar: e.symptom, en: e.symptom },
      answer: { ar: e.answerAr, en: e.answerEn },
      keywords: e.keywords,
      guide: guide?.guide ?? "/docs/support",
      ...(guide?.roles ? { roles: guide.roles } : {}),
    }
  })
}
