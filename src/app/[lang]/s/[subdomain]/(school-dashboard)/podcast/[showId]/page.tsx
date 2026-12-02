// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { Metadata } from "next"

import { type Locale } from "@/components/internationalization/config"
import { getPodcastDictionary } from "@/components/internationalization/dictionaries"
import PodcastShowContent from "@/components/school-dashboard/podcast/show-content"

interface Props {
  params: Promise<{ lang: Locale; subdomain: string; showId: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params
  const dictionary = await getPodcastDictionary(lang)
  return { title: dictionary.podcast.title }
}

export default async function PodcastShowPage({ params }: Props) {
  const { lang, showId } = await params
  return <PodcastShowContent lang={lang} showId={showId} />
}
