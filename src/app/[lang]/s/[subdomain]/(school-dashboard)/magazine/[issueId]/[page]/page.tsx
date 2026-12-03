// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { Metadata } from "next"

import { type Locale } from "@/components/internationalization/config"
import { getMagazineDictionary } from "@/components/internationalization/dictionaries"
import MagazineReaderContent from "@/components/school-dashboard/magazine/reader-content"

interface Props {
  params: Promise<{
    lang: Locale
    subdomain: string
    issueId: string
    page: string
  }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params
  const dictionary = await getMagazineDictionary(lang)
  return { title: dictionary.magazine.title }
}

export default async function MagazineReaderPage({ params }: Props) {
  const { lang, issueId, page } = await params
  return <MagazineReaderContent lang={lang} issueId={issueId} page={page} />
}
