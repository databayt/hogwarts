// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import magazineEn from "@/components/internationalization/dictionaries/en/magazine.json"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { useLocale } from "@/components/internationalization/use-locale"
import { useSchoolTimeZone } from "@/components/school-dashboard/context/school-context"

export type MagazineLabels = typeof magazineEn

/** The `magazine` dictionary, the locale, its direction and the school's zone. */
export function useMagazineLabels() {
  const { dictionary } = useDictionary()
  const { locale, isRTL } = useLocale()
  const timeZone = useSchoolTimeZone()
  const labels = (dictionary as unknown as { magazine?: MagazineLabels } | null)
    ?.magazine
  return {
    labels: (labels ?? magazineEn) as MagazineLabels,
    lang: locale,
    dir: (isRTL ? "rtl" : "ltr") as "rtl" | "ltr",
    isRTL,
    timeZone,
  }
}
