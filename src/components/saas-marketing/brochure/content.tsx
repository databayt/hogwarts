"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import type { Locale } from "@/components/internationalization/config"

import { SheetBook } from "./book"
import { brochure } from "./data"
import { SHEETS } from "./sheet"

export default function BrochureContent(props: {
  lang: Locale
  title: string
  description: string
  download: string
  fontClass: string
}) {
  return (
    <SheetBook
      {...props}
      pdf={`/brochure/balqalam-brochure-${props.lang}.pdf`}
      sheets={SHEETS}
      data={brochure[props.lang === "ar" ? "ar" : "en"]}
    />
  )
}
