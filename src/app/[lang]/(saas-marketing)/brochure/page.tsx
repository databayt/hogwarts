// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { Metadata } from "next"

import { type Locale } from "@/components/internationalization/config"
import BrochureContent from "@/components/saas-marketing/brochure/content"
import { brochureFontClass } from "@/components/saas-marketing/brochure/fonts"

// The school brochure: six A4 sheets on screen and the same sheets as a PDF
// (public/brochure/balqalam-brochure-{lang}.pdf). Copy lives in brochure/data.ts.
const COPY = {
  ar: {
    title: "كتيّب بالقلم",
    description:
      "نظام بالقلم لإدارة المدارس: ما يقدمه، وشاشات حقيقية، وكل الوحدات، والسعر.",
    download: "تنزيل PDF",
  },
  en: {
    title: "Bilqalam brochure",
    description:
      "Bilqalam school management: what it does, real screens, every module and the price.",
    download: "Download PDF",
  },
}

interface Props {
  params: Promise<{ lang: Locale }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params
  const { title, description } = COPY[lang === "ar" ? "ar" : "en"]
  return { title, description }
}

export default async function Brochure({ params }: Props) {
  const { lang } = await params
  return (
    <BrochureContent
      lang={lang}
      fontClass={brochureFontClass}
      {...COPY[lang === "ar" ? "ar" : "en"]}
    />
  )
}
