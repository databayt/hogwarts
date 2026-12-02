// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import podcastEn from "@/components/internationalization/dictionaries/en/podcast.json"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { useLocale } from "@/components/internationalization/use-locale"
import { useSchoolTimeZone } from "@/components/school-dashboard/context/school-context"

export type PodcastLabels = typeof podcastEn

/** The `podcast` dictionary, the locale, its direction and the school's zone. */
export function usePodcastLabels() {
  const { dictionary } = useDictionary()
  const { locale, isRTL } = useLocale()
  const timeZone = useSchoolTimeZone()
  const labels = (dictionary as unknown as { podcast?: PodcastLabels } | null)
    ?.podcast
  return {
    labels: (labels ?? podcastEn) as PodcastLabels,
    lang: locale,
    dir: (isRTL ? "rtl" : "ltr") as "rtl" | "ltr",
    isRTL,
    timeZone,
  }
}
