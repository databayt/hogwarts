// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { Metadata } from "next"

import { type Locale } from "@/components/internationalization/config"
import { getPodcastDictionary } from "@/components/internationalization/dictionaries"
import PodcastLibraryContent from "@/components/school-dashboard/podcast/library-content"

interface Props {
  params: Promise<{ lang: Locale; subdomain: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params
  const dictionary = await getPodcastDictionary(lang)
  return { title: dictionary.podcast.library.title }
}

export default async function PodcastLibraryPage({ params }: Props) {
  const { lang } = await params
  return <PodcastLibraryContent lang={lang} />
}
