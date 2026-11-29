// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { liveKbEnabled, loadLiveEntries } from "@/components/chatbot/knowledge"

const MAX = 8

const COPY = {
  ar: {
    title: "أحدث الإجابات",
    hint: "حالات حُلّت مؤخرًا، تظهر هنا قبل أن تُضاف إلى الدليل.",
  },
  en: {
    title: "Latest answers",
    hint: "Recently solved cases, shown here before they are written into the guide.",
  },
} as const

/**
 * The help center's "Latest answers" strip: global live support entries
 * (solved cases that go live with no deploy), newest first. On the support
 * index it lists the latest of any guide; on a guide it lists the entries
 * written for that guide. Renders nothing when there are none — and when the
 * database is down, since the read never throws.
 *
 * Ships dark: renders nothing, with no query, unless SUPPORT_LIVE_KB=1.
 * Turning the flag on also needs `export const revalidate = 60` back on the
 * docs page (src/app/[lang]/(saas-marketing)/docs/[[...slug]]/page.tsx), or
 * the static pages never refresh the strip.
 *
 * Server component. The docs page is statically generated and revalidates
 * every 60 s, so the strip is at most a minute (plus the 60 s read cache)
 * behind the database, without making the docs dynamic.
 */
export async function LatestAnswers({
  lang,
  guideSlug,
}: {
  lang: string
  /** The support guide this page is; omit on the support index. */
  guideSlug?: string
}) {
  if (!liveKbEnabled()) return null
  const locale = lang === "ar" ? "ar" : "en"
  // Global only (schoolId null): a school's own answers never reach the
  // public docs.
  const entries = (await loadLiveEntries(null))
    .filter((e) => (guideSlug ? e.guideSlug === guideSlug : true))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, MAX)
  if (!entries.length) return null
  const t = COPY[locale]

  return (
    <section
      aria-labelledby="latest-answers"
      dir={locale === "ar" ? "rtl" : "ltr"}
      lang={locale}
      className="border-border bg-muted/40 mt-10 rounded-lg border p-5"
    >
      <h2
        id="latest-answers"
        className="text-foreground text-xl font-semibold tracking-tight"
      >
        {t.title}
      </h2>
      <p className="text-muted-foreground mt-1 text-base">{t.hint}</p>
      <ul className="mt-4 flex flex-col gap-4">
        {entries.map((e) => (
          <li key={e.id} className="flex flex-col gap-1">
            <p className="text-foreground text-base font-medium">{e.symptom}</p>
            <p className="text-muted-foreground text-base whitespace-pre-line">
              {locale === "ar" ? e.answerAr : e.answerEn}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}
