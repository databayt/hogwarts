// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { Metadata } from "next"

import { type Locale } from "@/components/internationalization/config"
import { getMagazineDictionary } from "@/components/internationalization/dictionaries"
import MagazineManageContent from "@/components/school-dashboard/magazine/manage-content"

interface Props {
  params: Promise<{ lang: Locale; subdomain: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params
  const dictionary = await getMagazineDictionary(lang)
  return { title: dictionary.magazine.manage.title }
}

export default async function MagazineManagePage({ params }: Props) {
  const { lang } = await params
  return <MagazineManageContent lang={lang} />
}
