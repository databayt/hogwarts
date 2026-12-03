// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { Metadata } from "next"

import { type Locale } from "@/components/internationalization/config"
import { getMagazineDictionary } from "@/components/internationalization/dictionaries"
import MagazineShelfContent from "@/components/school-dashboard/magazine/content"

interface Props {
  params: Promise<{ lang: Locale; subdomain: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params
  const dictionary = await getMagazineDictionary(lang)
  return { title: dictionary.magazine.title }
}

export default async function MagazinePage({ params }: Props) {
  const { lang } = await params
  return <MagazineShelfContent lang={lang} />
}
